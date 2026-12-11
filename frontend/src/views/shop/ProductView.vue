<script setup>
import { vReveal } from "../../lib/reveal";
import { computed, onMounted, ref, watch } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";
import { api } from "../../lib/api";
import { money } from "../../lib/format";
import { useCartStore } from "../../stores/cart";
import { useToastStore } from "../../stores/toast";
import LoadingBlock from "../../components/LoadingBlock.vue";
import EmptyState from "../../components/EmptyState.vue";
import AlertBox from "../../components/AlertBox.vue";
import ProductCard from "../../components/ProductCard.vue";
import OneriSeridi from "../../components/OneriSeridi.vue";
import UrunYorumlari from "../../components/UrunYorumlari.vue";
import UrunSorulari from "../../components/UrunSorulari.vue";
import YildizPuan from "../../components/YildizPuan.vue";
import ProductImage from "../../components/ProductImage.vue";
import AppIcon from "../../components/AppIcon.vue";
import FavoriDugmesi from "../../components/FavoriDugmesi.vue";
import { sayfayiTanimla, yapilandirilmisVeri } from "../../lib/sayfaBilgisi";

const route = useRoute();
const cart = useCartStore();
const toast = useToastStore();

const router = useRouter();
const product = ref(null);
const loading = ref(true);
const notFound = ref(false);
const quantity = ref(1);
const adding = ref(false);
const benzerler = ref([]);
/* Yorum bölümü yüklenince başlıktaki yıldız özeti için gönderiyor. */
const puanOzeti = ref(null);

/*
 * Görsel galerisi.
 *
 * Kapak (imageUrl) listenin BAŞINDA: ürün kartında, sepette ve sipariş
 * kaydında görünen görsel o, yani kullanıcının tıklayarak geldiği görsel.
 * Önce başka bir kare göstermek, yanlış ürüne girdim hissi verirdi.
 *
 * Tek görseli olan ürünlerde küçük resim şeridi hiç çizilmiyor: tek karelik
 * bir "galeri" yer kaplamaktan başka bir şey yapmaz.
 */
const seciliGorsel = ref(0);

const gorseller = computed(() => {
  if (!product.value) return [];
  const liste = [product.value.imageUrl, ...(product.value.galleryUrls ?? [])];
  return [...new Set(liste.filter(Boolean))];
});

const acikGorsel = computed(() => gorseller.value[seciliGorsel.value] ?? product.value?.imageUrl);

/**
 * Görseller arasında gezinme.
 *
 * Başa/sona gelince başa dönüyor: sonda "ileri"nin çalışmaması, düğmenin
 * bozuk olduğu izlenimi veriyor. Tek görselli üründe düğmeler hiç çizilmiyor.
 */
function gorselKaydir(adim) {
  const adet = gorseller.value.length;
  if (adet < 2) return;
  seciliGorsel.value = (seciliGorsel.value + adim + adet) % adet;
}

/**
 * Aynı kategorideki diğer ürünler.
 *
 * Ürünün kendisi listeden çıkarılır ve en fazla dört tane gösterilir.
 * Bulunamazsa bölüm hiç çizilmez — boş bir "Benzer ürünler" başlığı
 * göstermek, öneri varmış gibi durup olmamasından daha kötü.
 */
async function benzerleriYukle() {
  benzerler.value = [];
  if (!product.value?.categorySlug) return;
  try {
    const sonuc = await api.get(`/products?category=${encodeURIComponent(product.value.categorySlug)}&pageSize=8`);
    // Aynı ürünün diğer varyantları "benzer" sayılmaz; onlar seçicide.
    const kardesler = new Set([product.value.id, ...(product.value.variants ?? []).map((v) => v.id)]);
    benzerler.value = (sonuc.items ?? []).filter((aday) => !kardesler.has(aday.id)).slice(0, 4);
  } catch {
    /* öneri getirilemezse sayfa olduğu gibi çalışır */
  }
}

/**
 * Schema.org Product. Yalnızca sunucudan gelen GERÇEK alanlar yazılır:
 * fiyat, stok durumu, marka, stok kodu. Puan özeti yorum bölümü yüklenince
 * gelir (puanOzeti izleyicisi bloğu yeniler); hiç yorum yoksa aggregateRating
 * HİÇ yazılmaz — sahte puan Google yönergelerine de aykırıdır.
 */
function urunVerisiniYaz() {
  const u = product.value;
  if (!u) return;
  const mutlak = (adres) => (adres ? new URL(adres, window.location.origin).href : null);
  const gorseller = [u.imageUrl, ...(u.galleryUrls ?? [])].map(mutlak).filter(Boolean);
  const veri = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: u.name,
    description: u.description || undefined,
    image: gorseller.length ? gorseller : undefined,
    sku: u.sku || undefined,
    brand: u.brandName ? { "@type": "Brand", name: u.brandName } : undefined,
    offers: {
      "@type": "Offer",
      url: window.location.origin + window.location.pathname,
      priceCurrency: u.price?.currency || "TRY",
      price: u.price?.amount,
      availability: u.stock > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      seller: { "@type": "Organization", name: u.storeName }
    }
  };
  if (puanOzeti.value?.count) {
    veri.aggregateRating = {
      "@type": "AggregateRating",
      ratingValue: puanOzeti.value.average,
      reviewCount: puanOzeti.value.count
    };
  }
  yapilandirilmisVeri("urun", veri);
}

watch(puanOzeti, urunVerisiniYaz);

async function load() {
  loading.value = true;
  notFound.value = false;
  try {
    product.value = await api.get(`/products/${route.params.storeSlug}/${route.params.productSlug}`);
    quantity.value = 1;
    // Başka bir ürüne geçildiğinde seçim sıfırlanmazsa, yeni üründe
    // 3. görsel seçili kalır ya da hiç olmayan bir karenin indisi gösterilir.
    seciliGorsel.value = 0;
    // Sekme başlığı ve açıklama ürünün kendi adıyla yazılır; router genel
    // bir başlık koymuştu, veri gelince onun yerini alır.
    sayfayiTanimla(`${product.value.name} — ${product.value.storeName}`, product.value.description, {
      gorsel: product.value.imageUrl,
      tur: "product"
    });
    urunVerisiniYaz();
    benzerleriYukle();
  } catch {
    notFound.value = true;
    sayfayiTanimla("Ürün bulunamadı", undefined, { indeksle: false });
    yapilandirilmisVeri("urun", null);
  } finally {
    loading.value = false;
  }
}

async function addToCart() {
  adding.value = true;
  try {
    await cart.add(product.value.id, Number(quantity.value));
    toast.success(`${product.value.name} sepete eklendi.`);
  } catch (error) {
    toast.error(error.message);
  } finally {
    adding.value = false;
  }
}

onMounted(load);
/*
 * Yalnızca ürünün kimliği değişince yeniden yükle. Eskiden `route.fullPath`
 * izleniyordu: "#yorumlar" gibi bir bağlantı hash'i değiştirince ürün baştan
 * yükleniyor (iskelet ekran, 2 gereksiz istek), sayfa da yorumlara inmiyordu.
 * Sayfadan çıkarken parametreler kalkar; o durumda istek atılmaz.
 */
watch(
  () => `${route.params.storeSlug}/${route.params.productSlug}`,
  () => {
    if (route.params.storeSlug && route.params.productSlug) load();
  }
);

/*
 * Varyant seçici. Her varyant ayrı bir ürün (kendi SKU'su, stoğu, fiyatı);
 * seçim kardeş ürünün adresine gider. Bir eksende değer seçilince diğer
 * eksenler korunmaya çalışılır; o birleşim yoksa o değere sahip ilk varyant.
 */
const eksenler = computed(() => product.value?.variantAxes || []);
const varyantlar = computed(() => product.value?.variants || []);
function eksenDegerleri(eksen) {
  return [...new Set(varyantlar.value.map((v) => v.options?.[eksen]).filter(Boolean))];
}
function varyantBul(eksen, deger) {
  const secili = { ...(product.value?.variantOptions || {}), [eksen]: deger };
  return (
    varyantlar.value.find((v) => eksenler.value.every((e) => v.options?.[e] === secili[e])) ||
    varyantlar.value.find((v) => v.options?.[eksen] === deger)
  );
}
function varyantSec(eksen, deger) {
  const v = varyantBul(eksen, deger);
  if (v && v.slug !== product.value.slug) {
    router.replace({ name: "product", params: { storeSlug: product.value.storeSlug, productSlug: v.slug } });
  }
}
</script>

<template>
  <LoadingBlock v-if="loading" :rows="4" />

  <EmptyState
    v-else-if="notFound"
    baslik-etiketi="h1"
    title="Ürün bulunamadı"
    description="Ürün kaldırılmış ya da satıcı mağazasını kapatmış olabilir."
    icon="arama"
  >
    <RouterLink :to="{ name: 'products' }" class="btn-primary">Ürünlere dön</RouterLink>
  </EmptyState>

  <div v-else class="grid grid-cols-1 gap-5 pb-16 lg:grid-cols-2 lg:gap-8 lg:pb-0">
    <!--
      Telefonda görsel alçak tutuluyor: 420px'te "Sepete ekle" katlamanın
      altında kalıyor ve satın almak için kaydırmak gerekiyordu. Geniş ekranda
      iki sütun yan yana olduğu için böyle bir sorun yok, görsel büyük kalıyor.
    -->
    <div>
      <!--
        Sabit oran: fotoğrafın oranına göre kutu boy değiştirdiğinde, ürün
        değiştikçe ya da galeride geçiş yapıldıkça altındaki her şey zıplıyordu.
        Kare kutu + ProductImage, geniş fotoğrafta da boş bant bırakmıyor.
      -->
      <div class="group relative">
        <div class="card aspect-square overflow-hidden">
          <ProductImage :src="acikGorsel" :alt="product.name" padding="p-4 sm:p-8" :lazy="false" />
        </div>

        <!--
          Ok düğmeleri görselin ÜSTÜNDE duruyor: küçük resimlere nişan almak
          yerine kocaman bir hedefe basılıyor. Telefonda hep görünür, fareyle
          gezilen ekranda görselin üstüne gelince beliriyor.
        -->
        <template v-if="gorseller.length > 1">
          <button
            type="button"
            class="absolute left-2 top-1/2 -translate-y-1/2 rounded-full border border-ink-200 bg-surface/90 p-2 text-ink-700 shadow-sm backdrop-blur transition hover:bg-surface sm:opacity-0 sm:group-hover:opacity-100"
            aria-label="Önceki görsel"
            @click="gorselKaydir(-1)"
          >
            <AppIcon name="sol" :size="18" />
          </button>
          <button
            type="button"
            class="absolute right-2 top-1/2 -translate-y-1/2 rounded-full border border-ink-200 bg-surface/90 p-2 text-ink-700 shadow-sm backdrop-blur transition hover:bg-surface sm:opacity-0 sm:group-hover:opacity-100"
            aria-label="Sonraki görsel"
            @click="gorselKaydir(1)"
          >
            <AppIcon name="sag" :size="18" />
          </button>
        </template>
      </div>

      <!--
        Geçiş çubuğu: kaçıncı görselde olunduğunu ve kaç tane olduğunu tek
        bakışta gösterir. Küçük resimler de bunu söylüyor ama dar ekranda
        şerit kayabildiği için seçili kare görüş dışında kalabiliyor.
        Süsleme değil, konum göstergesi — bu yüzden küçük resimler gizlense
        bile kalıyor.
      -->
      <div v-if="gorseller.length > 1" class="mt-2 flex gap-1" aria-hidden="true">
        <span
          v-for="(adres, sira) in gorseller"
          :key="`cubuk-${adres}`"
          class="h-1 flex-1 rounded-full transition-colors duration-200"
          :class="sira === seciliGorsel ? 'bg-brand-600' : 'bg-ink-200'"
        />
      </div>

      <!-- Küçük resimler yalnızca birden çok görsel varsa. -->
      <div v-if="gorseller.length > 1" class="mt-3 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <button
          v-for="(adres, sira) in gorseller"
          :key="adres"
          type="button"
          class="h-16 w-16 shrink-0 overflow-hidden rounded-lg border transition"
          :class="sira === seciliGorsel ? 'border-brand-500 ring-2 ring-brand-500/30' : 'border-ink-200 hover:border-ink-300'"
          :aria-label="`${sira + 1}. görseli göster`"
          :aria-pressed="sira === seciliGorsel"
          @click="seciliGorsel = sira"
        >
          <ProductImage :src="adres" padding="p-1" />
        </button>
      </div>
    </div>

    <div>
      <nav class="mb-3 flex flex-wrap items-center gap-2 text-sm text-ink-500" aria-label="Yol">
        <RouterLink :to="{ name: 'products' }" class="hover:text-brand-600">Ürünler</RouterLink>
        <span aria-hidden="true">/</span>
        <RouterLink
          v-if="product.categorySlug"
          :to="{ name: 'products', query: { kategori: product.categorySlug } }"
          class="hover:text-brand-600"
        >
          {{ product.categoryName }}
        </RouterLink>
      </nav>

      <!--
        Marka BAŞLIĞIN ÜSTÜNDE: ürünü kim üretti sorusunun cevabı, hangi
        mağazanın sattığından önce geliyor. Markası atanmamış ürünlerde
        satır hiç çizilmiyor — boş bir bağlantı hiçbir yere götürmez.
      -->
      <RouterLink
        v-if="product.brandSlug"
        :to="{ name: 'brand', params: { slug: product.brandSlug } }"
        class="text-sm font-semibold text-brand-600 hover:text-brand-700"
      >
        {{ product.brandName }}
      </RouterLink>

      <div class="flex items-start justify-between gap-3">
        <h1 class="text-2xl font-semibold tracking-[-0.022em] text-ink-900 sm:text-3xl">{{ product.name }}</h1>
        <FavoriDugmesi :product-id="product.id" :boyut="22" />
      </div>

      <!-- Puan özeti başlığın altında; tıklayınca yorumlara iniyor. -->
      <a
        v-if="puanOzeti?.count"
        href="#yorumlar"
        class="mt-1.5 inline-flex items-center gap-2 text-sm text-ink-600 hover:text-brand-600"
      >
        <YildizPuan :puan="puanOzeti.average" :boyut="16" />
        <span class="font-semibold text-ink-800">{{ puanOzeti.average.toLocaleString("tr-TR") }}</span>
        <span>({{ puanOzeti.count }} değerlendirme)</span>
      </a>

      <RouterLink
        :to="{ name: 'store', params: { slug: product.storeSlug } }"
        class="mt-2 inline-flex items-center gap-2 text-sm font-medium text-brand-600 hover:text-brand-700"
      >
        <AppIcon name="magaza" :size="16" />{{ product.storeName }}
      </RouterLink>

      <!--
        Açıklama fiyatın ÜSTÜNDE.
        Önceden sıra şöyleydi: fiyat, stok, adet, sepete ekle, uyarı — ve
        ancak ondan sonra açıklama. Oysa kullanıcı bir ürüne tıkladığında
        önce "bu ne?" diye bakar, fiyata kararını ondan sonra verir. Telefonda
        açıklama katlamanın çok altında kalıyordu.
      -->
      <div class="mt-4">
        <h2 class="mb-1.5 text-xs font-semibold uppercase tracking-wide text-ink-400">Ürün açıklaması</h2>
        <p class="whitespace-pre-line text-sm leading-relaxed text-ink-700">{{ product.description }}</p>
      </div>

      <!--
        Satın alma kutusu: SOLDA adet ve düğme, SAĞDA fiyat — telefonda da
        aynı satırda. Ölçüler 375px'e göre seçildi (adet 56px + düğme ~105px
        + fiyat ~112px), bu yüzden alta atmıyor. 320px gibi daha dar bir
        ekranda flex-wrap devreye girer: yatay kaydırma yerine düzgün bir
        alt satır.
      -->
      <!-- Varyant seçici: her eksen için değer düğmeleri. -->
      <div v-if="eksenler.length && varyantlar.length > 1" class="mt-4 space-y-3">
        <div v-for="eksen in eksenler" :key="eksen">
          <p class="mb-1.5 text-xs font-semibold text-ink-600">
            {{ eksen }}: <span class="font-normal text-ink-900">{{ product.variantOptions?.[eksen] }}</span>
          </p>
          <div class="flex flex-wrap gap-2" role="radiogroup" :aria-label="eksen">
            <button
              v-for="deger in eksenDegerleri(eksen)"
              :key="deger"
              type="button"
              role="radio"
              :aria-checked="product.variantOptions?.[eksen] === deger"
              class="rounded-lg border px-3 py-1.5 text-sm transition"
              :class="[
                product.variantOptions?.[eksen] === deger
                  ? 'border-brand-600 bg-brand-50 font-semibold text-brand-700'
                  : 'border-ink-200 text-ink-700 hover:border-brand-300',
                varyantBul(eksen, deger)?.stock > 0 ? '' : 'opacity-50 line-through'
              ]"
              @click="varyantSec(eksen, deger)"
            >
              {{ deger }}
            </button>
          </div>
        </div>
      </div>

      <div class="card mt-4 border-ink-300 p-4 sm:p-5">
        <div class="flex flex-wrap items-end justify-between gap-3">
          <div v-if="product.stock > 0" class="flex items-end gap-2">
            <div>
              <label for="quantity" class="mb-1 block text-[11px] font-medium text-ink-500">Adet</label>
              <input
                id="quantity"
                v-model="quantity"
                type="number"
                min="1"
                :max="Math.min(99, product.stock)"
                class="field h-10 w-14 px-2 text-center"
              />
            </div>
            <button
              type="button"
              class="btn-primary h-10 shrink-0 px-4 text-sm sm:px-6"
              :disabled="adding"
              @click="addToCart"
            >
              {{ adding ? "Ekleniyor…" : "Sepete ekle" }}
            </button>
          </div>
          <p v-else class="text-sm font-medium text-red-600">Bu ürün şu anda stokta yok.</p>

          <div class="ml-auto text-right">
            <p class="text-xl font-bold text-ink-900 sm:text-3xl">{{ money(product.price) }}</p>
            <p v-if="product.stock > 0" class="mt-0.5 text-xs text-ink-500">
              Stokta <strong class="font-semibold text-ink-700">{{ product.stock }}</strong> adet
            </p>
          </div>
        </div>
      </div>

      <AlertBox v-if="product.stock > 0 && product.stock <= 5" tone="warn" class="mt-3">
        Son {{ product.stock }} ürün — stok bitmeden sipariş verin.
      </AlertBox>

      <dl v-if="product.sku" class="mt-4 flex gap-2 text-sm">
        <dt class="text-ink-500">Stok kodu:</dt>
        <dd class="font-medium text-ink-800">{{ product.sku }}</dd>
      </dl>

      <!--
        Teslimat ve satıcı bilgisi. Burada yalnızca sistemin GERÇEKTEN
        bildiği şeyler yazıyor: kargo ücretsiz (sepet de böyle hesaplıyor),
        gönderim satıcıdan yapılıyor ve sipariş takip edilebiliyor.
        Tahmini teslim tarihi YOK — öyle bir veri tutulmuyor, uydurmak
        müşteriye yanlış söz vermek olurdu.
      -->
      <div class="mt-5 space-y-3">
        <div class="card flex items-start gap-3 p-4">
          <AppIcon name="kargo" :size="18" class="text-ink-400" />
          <div class="text-sm">
            <p class="font-semibold text-ink-800">Kargo ücretsiz</p>
            <p class="mt-0.5 text-ink-500">
              Ürün <strong class="font-medium text-ink-700">{{ product.storeName }}</strong> tarafından gönderilir.
              Siparişiniz kargoya verildikten sonra takip edebilirsiniz.
            </p>
          </div>
        </div>

        <div class="card flex items-center justify-between gap-3 p-4">
          <div class="min-w-0 text-sm">
            <p class="text-ink-500">Satıcı</p>
            <p class="truncate font-semibold text-ink-800">{{ product.storeName }}</p>
          </div>
          <RouterLink
            :to="{ name: 'store', params: { slug: product.storeSlug } }"
            class="btn-secondary shrink-0 py-1.5 text-sm"
          >
            Mağazaya git
          </RouterLink>
        </div>
      </div>
    </div>

    <!--
      "Bunları da sepete ekleyebilirsiniz" — benzer ürünlerin ÜSTÜNDE.
      Benzer ürünler bu ürünün ALTERNATİFİ (başka bir mouse), bu şerit ise
      onu TAMAMLAYAN ürünler (klavye, mousepad). Karar vermiş kullanıcıya
      önce tamamlayıcıyı göstermek, onu yeniden seçim yapmaya itmekten iyi.
    -->
    <!-- Telefonda satın alma düğmesi kaydırınca da elin altında: alt gezinmenin hemen üstünde. -->
    <div
      v-if="product.stock > 0"
      class="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-20 flex items-center justify-between gap-3 border-t border-ink-200 bg-surface/95 px-4 py-2.5 backdrop-blur lg:hidden"
    >
      <p class="text-lg font-semibold tabular-nums text-ink-900">{{ money(product.price) }}</p>
      <button type="button" class="btn-primary flex-1 py-2.5" :disabled="adding" @click="addToCart">
        {{ adding ? "Ekleniyor…" : "Sepete ekle" }}
      </button>
    </div>

    <OneriSeridi v-if="product" class="lg:col-span-2" :urun-idleri="[product.id]" />

    <!--
      Değerlendirmeler ve soru-cevap. Geniş ekranda yan yana: ikisi de uzun
      bir liste ve alt alta dizildiğinde soru-cevap sayfanın çok aşağısında
      kalıyordu.
    -->
    <div v-if="product" class="grid grid-cols-1 gap-8 lg:col-span-2 xl:grid-cols-2">
      <UrunYorumlari :urun="product" @ozet="(ozet) => (puanOzeti = ozet)" />
      <UrunSorulari :urun="product" />
    </div>

    <section v-if="benzerler.length" class="lg:col-span-2">
      <h2 class="pinli bolum-baslik mb-5">Benzer ürünler</h2>
      <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <ProductCard v-for="(benzer, i) in benzerler" :key="benzer.id" v-reveal="i % 6" :product="benzer" />
      </div>
    </section>
  </div>
</template>
