<script setup>
import AnaSlider from "../../components/AnaSlider.vue";
import { computed, onMounted, ref } from "vue";
import { RouterLink } from "vue-router";
import { api } from "../../lib/api";
import ProductCard from "../../components/ProductCard.vue";
import ProductImage from "../../components/ProductImage.vue";
import BrandAvatar from "../../components/BrandAvatar.vue";
import YataySerit from "../../components/YataySerit.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import AppIcon from "../../components/AppIcon.vue";
import { money } from "../../lib/format";
import { useAuthStore } from "../../stores/auth";

const auth = useAuthStore();
const products = ref([]);
const stores = ref([]);
const categories = ref([]);
const brands = ref([]);
const bannerlar = ref([]);
const seritler = ref([]);
const loading = ref(true);
const urunSayisi = ref(0);
const magazaSayisi = ref(0);

// Kahramanın yanındaki vitrin karosu: rafa en son çıkan ürün.
const yeniUrun = computed(() => products.value[0] ?? null);

// Alışverişin dört adımı. Yalnızca sistemin gerçekten yaptığı şeyler yazılır.
const ADIMLAR = [
  { baslik: "Mağazaları gez", metin: "Üye olmadan ürünlere bak, markaya ve fiyata göre süz." },
  { baslik: "Tek sepete ekle", metin: "Farklı mağazaların ürünleri aynı sepette durur." },
  { baslik: "Tek seferde öde", metin: "Bir ödeme yaparsın; her mağaza kendi paketini gönderir." },
  { baslik: "Paketini takip et", metin: "Sipariş numaranla kargo durumunu her an görürsün." }
];

/*
 * Ana sayfa bir LİSTE DEĞİL, bir giriş kapısı.
 *
 * Eskiden burada 12 ürünlük bir ızgara vardı ve ürünler sayfasında da aynı
 * kart, aynı ızgara duruyordu; iki sayfa birbirinden ayırt edilemiyordu.
 * Artık ana sayfa "nereye gitmek istiyorsun?" sorusunu soruyor:
 * kategoriler, markalar, mağazalar. Ürün satırı kaldı ama KISA — sayfanın
 * tamamı değil, bir parçası.
 */
onMounted(async () => {
  try {
    const [latest, storeList, categoryList, brandList, bannerList, seritList] = await Promise.all([
      api.get("/products?pageSize=10"),
      api.get("/storefront/stores?pageSize=4"),
      api.get("/categories"),
      api.get("/brands"),
      // Banner yüklenemezse ana sayfa bozulmaz: kategori tabanlı kaydırıcı gösterilir.
      api.get("/banners?alan=home_hero").catch(() => ({ items: [] })),
      api.get("/banners?alan=home_strip").catch(() => ({ items: [] }))
    ]);
    bannerlar.value = bannerList.items ?? [];
    seritler.value = seritList.items ?? [];
    products.value = latest.items;
    urunSayisi.value = latest.total ?? latest.items.length;
    magazaSayisi.value = storeList.total ?? storeList.items.length;
    stores.value = storeList.items.slice(0, 4);
    // Ürünü olmayan kategori gösterilmiyor: boş bir listeye götüren kutu,
    // kullanıcıya verilmiş boş bir sözdür.
    categories.value = (categoryList.items ?? []).filter((k) => k.productCount > 0);
    brands.value = [...(brandList.items ?? [])].sort((a, b) => b.productCount - a.productCount);
  } finally {
    loading.value = false;
  }
});
</script>

<template>
  <div class="space-y-12 sm:space-y-16">
    <!-- Sayfanın ana başlığı (ekran okuyucu ve arama motoru için); görünen başlık slider'da. -->
    <h1 class="sr-only">Donanex — çok satıcılı teknoloji mağazası</h1>

    <div class="space-y-4">
      <!-- Kahraman: solda geniş kaydırıcı, geniş ekranda sağda iki karo. -->
      <div class="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <AnaSlider :kategoriler="categories" :urun-sayisi="urunSayisi" :magaza-sayisi="magazaSayisi" :bannerlar="bannerlar" />

        <div class="hidden gap-4 sm:grid sm:grid-cols-2 xl:grid-cols-1">
          <RouterLink
            v-if="yeniUrun"
            :to="{ name: 'product', params: { storeSlug: yeniUrun.storeSlug, productSlug: yeniUrun.slug } }"
            class="card card-link flex items-center gap-4 p-4"
          >
            <div class="size-28 shrink-0 overflow-hidden rounded-xl bg-urun">
              <ProductImage :src="yeniUrun.imageUrl" alt="" padding="p-2" />
            </div>
            <div class="min-w-0">
              <p class="text-[11px] font-bold uppercase tracking-widest text-brand-600">Rafta yeni</p>
              <p class="mt-1 line-clamp-2 text-sm font-semibold text-ink-900">{{ yeniUrun.name }}</p>
              <p class="mt-1.5 text-lg font-extrabold tabular-nums text-ink-900">{{ money(yeniUrun.price) }}</p>
            </div>
          </RouterLink>

          <RouterLink
            :to="{ name: auth.hasStorePanel ? 'store-panel' : 'account-store-application' }"
            class="group flex flex-col justify-between gap-4 rounded-2xl bg-brand-600 p-5 text-white"
          >
            <span class="flex size-10 items-center justify-center rounded-xl bg-white/15"><AppIcon name="magaza" :size="20" /></span>
            <span>
              <span class="block text-lg font-extrabold tracking-tight">{{ auth.hasStorePanel ? "Mağazan seni bekliyor" : "Mağazanı Donanex'te aç" }}</span>
              <span class="mt-1 block text-sm text-white/80">Ürünlerini ekle, siparişlerini tek panelden yönet.</span>
              <span class="mt-3 inline-block rounded-xl bg-white px-3.5 py-2 text-sm font-bold text-night transition group-hover:translate-x-1">{{ auth.hasStorePanel ? "Panele git →" : "Başvur →" }}</span>
            </span>
          </RouterLink>
        </div>
      </div>

      <!-- Ana sayfa şeridi: panelden yönetilen tek, alçak tanıtım (home_strip); yoksa hiç görünmez. -->
      <RouterLink v-if="seritler[0]" :to="seritler[0].targetPath" class="relative block overflow-hidden rounded-2xl">
        <img :src="seritler[0].imageUrl" :alt="seritler[0].imageAlt" class="h-24 w-full object-cover sm:h-32" loading="lazy" />
        <span class="absolute inset-0 flex items-center bg-black/35 px-5 text-white">
          <span class="text-lg font-semibold">{{ seritler[0].title }}</span>
        </span>
      </RouterLink>
    </div>

    <!--
      Kategoriler: telefonda tek sıra kayan karolar, geniş ekranda ızgara.
      Görsel o kategorideki en yeni ürünün fotoğrafı; ürünü olmayan kategori çizilmez.
    -->
    <section v-if="categories.length">
      <h2 class="pinli bolum-baslik mb-5">Ne arıyorsunuz?</h2>
      <div class="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-5 sm:gap-4 sm:overflow-visible sm:px-0 lg:grid-cols-[repeat(auto-fill,minmax(7.25rem,1fr))]">
        <RouterLink
          v-for="kategori in categories"
          :key="kategori.id"
          :to="{ name: 'products', query: { kategori: kategori.slug } }"
          class="group w-24 shrink-0 text-center sm:w-auto"
        >
          <div class="card card-link aspect-square overflow-hidden bg-urun">
            <ProductImage v-if="kategori.imageUrl" :src="kategori.imageUrl" alt="" padding="p-3" />
            <div v-else class="h-full w-full bg-ink-100" />
          </div>
          <p class="mt-2 truncate text-sm font-semibold text-ink-800 group-hover:text-brand-600">{{ kategori.name }}</p>
          <p class="text-xs text-ink-400">{{ kategori.productCount }} ürün</p>
        </RouterLink>
      </div>
    </section>

    <!-- "Son gelenler": rafa en son çıkan ürünler, yayına alınma anına göre. -->
    <section>
      <div class="mb-5 flex items-center justify-between gap-3">
        <h2 class="pinli bolum-baslik">Son gelenler</h2>
        <RouterLink :to="{ name: 'products' }" class="btn-secondary shrink-0 py-1.5">Tümünü gör →</RouterLink>
      </div>

      <LoadingBlock v-if="loading" :rows="2" />
      <div v-else class="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-5">
        <ProductCard v-for="product in products" :key="product.id" :product="product" gorunum="vitrin" zaman-goster />
      </div>
    </section>

    <section v-if="brands.length">
      <YataySerit etiket="Markalar" baslik="Markalar" class="pb-2">
        <RouterLink
          v-for="marka in brands"
          :key="marka.id"
          :to="{ name: 'brand', params: { slug: marka.slug } }"
          class="card card-link flex shrink-0 items-center gap-2.5 py-2 pl-2 pr-5"
        >
          <BrandAvatar :brand="marka" size="h-14 w-14" />
          <p class="whitespace-nowrap text-sm font-semibold text-ink-800">{{ marka.name }}</p>
        </RouterLink>
      </YataySerit>
    </section>

    <section v-if="stores.length">
      <div class="mb-5 flex items-center justify-between gap-3">
        <h2 class="pinli bolum-baslik">Mağazalar</h2>
        <RouterLink :to="{ name: 'stores' }" class="btn-secondary shrink-0 py-1.5">Tümünü gör →</RouterLink>
      </div>
      <div class="grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
        <RouterLink
          v-for="store in stores"
          :key="store.id"
          :to="{ name: 'store', params: { slug: store.slug } }"
          class="card card-link flex items-center gap-3 p-4"
        >
          <img v-if="store.logoUrl" :src="store.logoUrl" :alt="store.name" class="h-14 w-14 rounded-xl object-contain" loading="lazy" />
          <div class="min-w-0">
            <p class="truncate font-bold text-ink-900">{{ store.name }}</p>
            <p class="text-xs text-ink-500">{{ store.productCount }} ürün</p>
          </div>
          <AppIcon name="sag" :size="18" class="ml-auto shrink-0 text-ink-300" />
        </RouterLink>
      </div>
    </section>

    <section class="devre rounded-3xl bg-night px-5 py-8 text-white sm:px-10 sm:py-12">
      <p class="text-[11px] font-bold uppercase tracking-widest text-night-accent">Nasıl çalışır?</p>
      <h2 class="mt-2 max-w-lg text-balance text-2xl font-extrabold tracking-tight sm:text-3xl">Birden çok mağaza, tek alışveriş.</h2>
      <ol class="mt-7 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <li v-for="(adim, i) in ADIMLAR" :key="adim.baslik" class="rounded-2xl border border-white/10 bg-white/5 p-5">
          <span class="text-sm font-extrabold tabular-nums text-brand-500">0{{ i + 1 }}</span>
          <p class="mt-3 font-bold">{{ adim.baslik }}</p>
          <p class="mt-1 text-sm text-night-muted">{{ adim.metin }}</p>
        </li>
      </ol>
    </section>
  </div>
</template>
