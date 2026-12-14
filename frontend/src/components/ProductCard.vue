<script setup>
import { computed, ref } from "vue";
import { RouterLink } from "vue-router";
import { money } from "../lib/format";
import ProductImage from "./ProductImage.vue";
import FavoriDugmesi from "./FavoriDugmesi.vue";
import YildizPuan from "./YildizPuan.vue";

/*
 * Ürün kartı.
 *
 * SEPETE EKLE DÜĞMESİ YOK — bilinçli.
 *
 * Listedeki kart ürünün adını, fotoğrafını ve fiyatını gösterir; stok
 * durumu, açıklaması, satıcısının kargo koşulu ve kaç adet alınacağı ürün
 * sayfasındadır. Listeden tek tıkla sepete atmak, kullanıcıyı neyi
 * aldığını görmeden karar vermeye itiyordu. Trendyol da dahil büyük
 * pazar yerleri kartı bir DAVET olarak kullanır, bir kasa olarak değil.
 *
 * Yan faydası: kart artık yalnızca bağlantılardan oluşuyor; sepete ekleme
 * tek bir yerde (ürün sayfası) yaşıyor.
 */
/*
 * İki görünüm, tek bileşen.
 *
 * "liste": ürün listesinde. Kullanıcı KARŞILAŞTIRIYOR — satıcı kim, stok
 *   az mı, tam ad ne? Bu yüzden yoğun: mağaza adı, iki satırlık başlık ve
 *   stok uyarısı var.
 *
 * "vitrin": ana sayfada. Kullanıcı henüz karşılaştırmıyor, GEZİNİYOR. Orada
 *   mağaza adı ve stok uyarısı gürültü; fotoğraf ve fiyat yeter. Başlık tek
 *   satır, böylece altı altı kart aynı yükseklikte duruyor ve sıra düzgün
 *   görünüyor.
 *
 * İki ayrı bileşen yazmak, ileride kartın bir yerini düzeltip diğerini
 * unutmak demekti.
 */
const props = defineProps({
  product: { type: Object, required: true },
  gorunum: {
    type: String,
    default: "liste",
    validator: (deger) => ["liste", "vitrin"].includes(deger)
  }
});

const vitrin = computed(() => props.gorunum === "vitrin");

/*
 * Görselin altındaki şerit: yalnızca veride karşılığı olan bilgi.
 * Stok uyarısı önce gelir; yoksa son 30 günde yayınlanan ürün "Yeni"dir.
 */
const YENI_SURESI = 30 * 24 * 60 * 60 * 1000;
const serit = computed(() => {
  const { stock, publishedAt } = props.product;
  if (!vitrin.value && stock <= 5) {
    return stock > 0 ? { metin: `Son ${stock} ürün`, sinif: "bg-amber-400 text-night" } : { metin: "Stokta yok", sinif: "bg-night text-white" };
  }
  if (publishedAt && Date.now() - new Date(publishedAt).getTime() < YENI_SURESI) {
    return { metin: "Rafta yeni", sinif: "bg-brand-600 text-white" };
  }
  return null;
});

/*
 * Fareyle fotoğraf gezme.
 *
 * Ürünün diğer fotoğraflarını görmek için ürün sayfasına girmek gerekiyordu.
 * Artık fare görselin üstünde YATAY gezdikçe fotoğraf değişiyor: görsel
 * alanı fotoğraf sayısı kadar dilime bölünüyor, fare hangi dilimdeyse o
 * fotoğraf görünüyor. Alttaki çizgiler kaçıncı fotoğrafta olunduğunu söylüyor.
 *
 * YALNIZCA FARE. Dokunmatikte parmak görselin üstünde kaydırırken sayfa
 * kayıyor; aynı hareketi fotoğraf değiştirmeye bağlamak kaydırmayı bozardı.
 * Telefonda görsele dokunmak doğrudan ürün sayfasına götürüyor.
 *
 * Fotoğraflar önceden İNDİRİLMİYOR: yalnızca adresleri listede geliyor,
 * görsel ancak fare o dilime geldiğinde iniyor.
 */
const gorseller = computed(() => {
  const liste = [...new Set([props.product.imageUrl, ...(props.product.previewUrls ?? [])].filter(Boolean))];
  return liste.length ? liste : [props.product.imageUrl];
});
const sira = ref(0);
const cokluGorsel = computed(() => gorseller.value.length > 1);

function gez(olay) {
  if (olay.pointerType && olay.pointerType !== "mouse") return;
  if (!cokluGorsel.value) return;
  const kutu = olay.currentTarget.getBoundingClientRect();
  const oran = Math.min(0.999, Math.max(0, (olay.clientX - kutu.left) / kutu.width));
  sira.value = Math.floor(oran * gorseller.value.length);
}

const birak = () => {
  sira.value = 0;
};

/**
 * Ürün adının marka ÇIKARILMIŞ hâli.
 *
 * Marka ayrı yazıldığı için ad olduğu gibi bırakılsaydı "Logitech Logitech
 * MX Master 3S" çıkardı. Yalnızca ad gerçekten markayla BAŞLIYORSA kırpılır:
 * markası "Microsoft" olup adı "Xbox ..." ile başlayan üründe kırpacak bir
 * şey yok ve "Microsoft Xbox ..." doğru okunuyor.
 */
const adSiz = computed(() => {
  const marka = props.product.brandName ?? "";
  const ad = props.product.name ?? "";
  return marka && ad.toLowerCase().startsWith(`${marka.toLowerCase()} `) ? ad.slice(marka.length + 1) : ad;
});
</script>

<template>
  <!--
    Görsel kartın kenarına kadar uzanan kare alan: ürün fotoğrafları çoğunlukla
    kare çekiliyor ve kartta en çok yeri onlar hak ediyor.

    Kartın TAMAMI ürüne götürür: ürün adı bağlantısı ::after ile kartı kaplıyor,
    marka, mağaza, favori ve görsel bağlantıları z-10 ile onun üstünde duruyor.
    Böylece bağlantılar iç içe girmeden boş alana tıklamak da çalışıyor.
  -->
  <article class="card card-link group relative flex h-full min-w-0 flex-col overflow-hidden">
    <!--
      Tek fotoğraflı üründe eski hafif büyüme duruyor; çok fotoğraflıda
      büyüme kapalı, çünkü fare gezdikçe hem değişen hem büyüyen görsel
      gözü yoruyordu.
    -->
    <RouterLink
      :to="{ name: 'product', params: { storeSlug: product.storeSlug, productSlug: product.slug } }"
      class="urun-zemin relative z-10 block aspect-square overflow-hidden"
      @pointermove="gez"
      @pointerleave="birak"
    >
      <div
        class="h-full w-full transition duration-500 ease-out"
        :class="[cokluGorsel ? '' : 'group-hover:scale-[1.07]', product.stock === 0 ? 'opacity-55' : '']"
      >
        <ProductImage :src="gorseller[sira]" :alt="product.name" />
      </div>

      <!-- Kaçıncı fotoğrafta olunduğu: yalnızca fare üstündeyken ve birden
           çok fotoğraf varsa. -->
      <span
        v-if="cokluGorsel"
        class="pointer-events-none absolute inset-x-2 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100"
        :class="serit ? 'bottom-8' : 'bottom-2'"
        aria-hidden="true"
      >
        <span
          v-for="(_, i) in gorseller"
          :key="i"
          class="h-1 flex-1 rounded-full"
          :class="i === sira ? 'bg-brand-600' : 'bg-ink-300/70'"
        />
      </span>

      <span v-if="serit" class="absolute inset-x-0 bottom-0 py-1.5 text-center text-xs font-bold" :class="serit.sinif">
        {{ serit.metin }}
      </span>
    </RouterLink>

    <!-- Kalp, görsel bağlantısının DIŞINDA: <a> içine <button> koymak geçersiz HTML. -->
    <div class="absolute right-3 top-3 z-10">
      <FavoriDugmesi :product-id="product.id" :boyut="18" />
    </div>

    <div class="flex flex-1 flex-col gap-1 border-t border-ink-200/70 px-3.5 pb-3.5 pt-3 sm:px-4 sm:pb-4">
      <p v-if="product.variantCount > 1" class="text-[11px] font-medium text-brand-600">{{ product.variantCount }} seçenek</p>

      <!-- Mağaza adı yalnızca listede: vitrinde karşılaştırma yapılmıyor. -->
      <RouterLink
        v-if="!vitrin"
        :to="{ name: 'store', params: { slug: product.storeSlug } }"
        class="relative z-10 self-start text-xs font-medium text-ink-500 hover:text-brand-600"
      >
        {{ product.storeName }}
      </RouterLink>

      <!--
        Marka ürün adının BAŞINDA ve yalnızca marka adı bağlantılı; gerisi
        ürüne gider. Trendyol'daki "Defacto %100 Pamuk ... Tişört" kalıbı:
        kullanıcı markayı okurken aynı anda ürünü de okuyor, marka için ayrı
        bir satır ya da ayrı bir sayfa gezmek gerekmiyor.

        İki bağlantı İÇ İÇE DEĞİL, yan yana: <a> içine <a> koymak geçersiz
        HTML ve tarayıcı iç bağlantıyı dışarı taşıyıp kartı bozuyor.
        Markası olmayan üründe yalnızca ad yazılıyor.
      -->
      <h3
        class="flex-1 text-sm leading-snug text-ink-800 sm:text-[15px]"
        :class="vitrin ? 'line-clamp-2 sm:line-clamp-1' : 'line-clamp-2'"
      >
        <RouterLink
          v-if="product.brandSlug"
          :to="{ name: 'brand', params: { slug: product.brandSlug } }"
          class="relative z-10 font-bold text-ink-900 hover:text-brand-600 hover:underline"
          @click.stop
        >
          {{ product.brandName }}
        </RouterLink>
        <!--
          Açık boşluk: Vue şablonu iki etiket ARASINDAKİ satır sonunu siler,
          bu yüzden marka ile ürün adı "LogitechMX Master 3S" diye bitişik
          çıkıyordu. &#32; de işe yaramıyor — derleyici onu çözüp boşluk
          sıkıştırmasına takılıyor. İFADE olarak yazılan boşluk duruyor.
        -->
        <span>{{ " " }}</span>
        <RouterLink
          :to="{ name: 'product', params: { storeSlug: product.storeSlug, productSlug: product.slug } }"
          class="font-medium after:absolute after:inset-0 group-hover:text-brand-600"
        >
          {{ product.brandSlug ? adSiz : product.name }}
        </RouterLink>
      </h3>

      <p v-if="product.ratingCount" class="flex items-center gap-1.5 text-xs text-ink-500">
        <span class="font-semibold text-ink-700">{{ product.ratingAverage.toLocaleString("tr-TR") }}</span>
        <YildizPuan :puan="product.ratingAverage" :boyut="13" />
        <span>({{ product.ratingCount }})</span>
      </p>

      <!--
        Fiyat kartın en güçlü öğesi: düğme gittiği için kullanıcının aradığı
        bilgi bu. Marka mavisiyle yazılıyor, böylece ızgarada göz fiyattan
        fiyata atlayabiliyor.
      -->
      <p class="mt-2 text-lg font-bold leading-tight tracking-[-0.02em] tabular-nums text-ink-900 sm:text-xl">{{ money(product.price) }}</p>
    </div>
  </article>
</template>
