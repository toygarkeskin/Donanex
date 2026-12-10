<script setup>
import { vReveal } from "../../lib/reveal";
import { onMounted, ref, watch } from "vue";
import { RouterLink, useRoute } from "vue-router";
import { api } from "../../lib/api";
import { sayfayiTanimla } from "../../lib/sayfaBilgisi";
import LoadingBlock from "../../components/LoadingBlock.vue";
import EmptyState from "../../components/EmptyState.vue";
import ProductCard from "../../components/ProductCard.vue";
import BrandAvatar from "../../components/BrandAvatar.vue";
import AppIcon from "../../components/AppIcon.vue";

const route = useRoute();
const marka = ref(null);
const urunler = ref([]);
const yukleniyor = ref(true);
const bulunamadi = ref(false);

async function yukle() {
  yukleniyor.value = true;
  bulunamadi.value = false;
  try {
    marka.value = await api.get(`/brands/${route.params.slug}`);
    sayfayiTanimla(`${marka.value.name} ürünleri`, marka.value.description);
    // Ürünler ürün listesi ucundan geliyor: sıralama, sayfalama ve stok
    // kuralları orada zaten çalışıyor, ikinci kez yazmaya gerek yok.
    const sonuc = await api.get(`/products?brand=${encodeURIComponent(route.params.slug)}&pageSize=20`);
    urunler.value = sonuc.items ?? [];
  } catch {
    bulunamadi.value = true;
    sayfayiTanimla("Marka bulunamadı", undefined, { indeksle: false });
  } finally {
    yukleniyor.value = false;
  }
}

onMounted(yukle);
watch(() => route.params.slug, yukle);
</script>

<template>
  <LoadingBlock v-if="yukleniyor" :rows="4" />

  <EmptyState
    v-else-if="bulunamadi"
    baslik-etiketi="h1"
    title="Marka bulunamadı"
    description="Aradığınız marka kaldırılmış olabilir."
    icon="etiket"
  >
    <RouterLink :to="{ name: 'products' }" class="btn-primary">Ürünlere dön</RouterLink>
  </EmptyState>

  <div v-else>
    <!--
      Yol ÜRÜNLERE çıkıyor, markalar listesine değil: marka sayfasına ürünün
      üstündeki marka bağlantısından geliniyor, tüm markaları listeleyen bir
      sayfa yok.
    -->
    <nav class="mb-3 flex flex-wrap items-center gap-2 text-sm text-ink-500" aria-label="Yol">
      <RouterLink :to="{ name: 'products' }" class="hover:text-brand-600">Ürünler</RouterLink>
      <span aria-hidden="true">/</span>
      <span class="text-ink-700">{{ marka.name }}</span>
    </nav>

    <!-- Marka başlığı: işaret, ad, açıklama. -->
    <header class="devre flex flex-col gap-4 rounded-[28px] bg-night p-6 text-white sm:flex-row sm:items-center sm:p-8">
      <BrandAvatar :brand="marka" size="h-20 w-20" />
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-2">
          <h1 class="text-2xl font-semibold tracking-[-0.022em] sm:text-3xl">{{ marka.name }}</h1>
          <!--
            Rozet YALNIZCA sunucu doğruladığını söylediğinde çiziliyor.
            Şu an hiçbir akış bunu true yapmıyor, yani sahada görünmüyor;
            olmayan bir denetimi varmış gibi göstermemek için böyle.
          -->
          <span
            v-if="marka.verified"
            class="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700"
          >
            <AppIcon name="onay" :size="13" /> Doğrulanmış marka
          </span>
        </div>
        <p v-if="marka.description" class="mt-1.5 max-w-2xl text-sm leading-relaxed text-night-muted">{{ marka.description }}</p>
        <p class="mt-2 text-sm text-night-muted">
          Vitrinde <strong class="font-bold text-white">{{ marka.productCount }}</strong> ürün
        </p>
      </div>
    </header>

    <!--
      Bu markayı satan mağazalar.
      "Onaylı satıcı" uydurma bir rozet değil: mağaza, yöneticinin
      başvurusunu onaylamasıyla yayına giriyor. Sistemin gerçekten bildiği
      tek güven işareti bu, o yüzden rozetin ne anlama geldiği de yazıyor.
    -->
    <section v-if="marka.stores?.length" class="mt-6">
      <h2 class="pinli bolum-baslik mb-1">Bu markayı satan mağazalar</h2>
      <p class="mb-3 text-xs text-ink-500">
        Onaylı satıcı: başvurusu yönetici tarafından incelenip yayına alınmış mağaza.
      </p>
      <div class="grid gap-3 sm:grid-cols-2">
        <RouterLink
          v-for="magaza in marka.stores"
          :key="magaza.id"
          :to="{ name: 'store', params: { slug: magaza.slug } }"
          class="card card-link flex items-start gap-3 p-4"
        >
          <span class="mt-0.5 text-ink-500"><AppIcon name="magaza" :size="20" /></span>
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <p class="truncate font-semibold text-ink-800">{{ magaza.name }}</p>
              <span
                v-if="magaza.approved"
                class="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700"
              >
                <AppIcon name="onay" :size="13" /> Onaylı satıcı
              </span>
            </div>
            <p class="mt-0.5 line-clamp-2 text-xs text-ink-500">{{ magaza.description }}</p>
            <p class="mt-1 text-xs text-ink-500">{{ magaza.productCount }} {{ marka.name }} ürünü</p>
          </div>
        </RouterLink>
      </div>
    </section>

    <section class="mt-6">
      <div class="mb-3 flex items-center justify-between gap-3">
        <h2 class="pinli bolum-baslik">{{ marka.name }} ürünleri</h2>
        <RouterLink
          :to="{ name: 'products', query: { marka: marka.slug } }"
          class="text-sm font-medium text-brand-600 hover:text-brand-700"
        >
          Filtreleyerek gör →
        </RouterLink>
      </div>

      <EmptyState
        v-if="!urunler.length"
        title="Bu markanın vitrinde ürünü yok"
        description="Mağazalar ürün ekledikçe burada görünecek."
        icon="arama"
      />
      <div v-else class="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] sm:gap-4">
        <ProductCard v-for="(urun, i) in urunler" :key="urun.id" v-reveal="i % 6" :product="urun" />
      </div>
    </section>
  </div>
</template>
