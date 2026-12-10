<script setup>
import { vReveal } from "../../lib/reveal";
import { onMounted, ref, watch } from "vue";
import { RouterLink, useRoute } from "vue-router";
import { api, query } from "../../lib/api";
import ProductCard from "../../components/ProductCard.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import EmptyState from "../../components/EmptyState.vue";
import PaginationBar from "../../components/PaginationBar.vue";
import { sayfayiTanimla } from "../../lib/sayfaBilgisi";

const route = useRoute();
const store = ref(null);
const result = ref({ items: [], total: 0, page: 1, pages: 1 });
const loading = ref(true);
const notFound = ref(false);
const page = ref(1);

async function load() {
  loading.value = true;
  notFound.value = false;
  try {
    store.value = await api.get(`/storefront/stores/${route.params.slug}`);
    sayfayiTanimla(store.value.name, store.value.description);
    result.value = await api.get(`/products${query({ store: route.params.slug, page: page.value, pageSize: 20 })}`);
  } catch {
    notFound.value = true;
    sayfayiTanimla("Mağaza bulunamadı", undefined, { indeksle: false });
  } finally {
    loading.value = false;
  }
}

watch(() => route.params.slug, () => {
  page.value = 1;
  load();
});
watch(page, load);
onMounted(load);
</script>

<template>
  <LoadingBlock v-if="loading && !store" :rows="4" />

  <EmptyState v-else-if="notFound" baslik-etiketi="h1" title="Mağaza bulunamadı" icon="magaza">
    <RouterLink :to="{ name: 'stores' }" class="btn-primary">Mağazalara dön</RouterLink>
  </EmptyState>

  <div v-else>
    <header class="devre mb-8 flex flex-wrap items-center gap-5 rounded-[28px] bg-night p-6 text-white sm:p-8">
      <img
        v-if="store.logoUrl"
        :src="store.logoUrl"
        :alt="store.name"
        class="h-20 w-20 rounded-2xl bg-white object-contain p-2"
      />
      <div class="min-w-0 flex-1">
        <h1 class="text-2xl font-semibold tracking-[-0.022em] sm:text-3xl">{{ store.name }}</h1>
        <p class="mt-1.5 max-w-2xl text-sm text-night-muted">{{ store.description }}</p>
        <p class="mt-3 inline-block rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-bold text-night-accent">{{ store.productCount }} ürün satışta</p>
      </div>
    </header>

    <LoadingBlock v-if="loading" :rows="3" />
    <EmptyState v-else-if="!result.items.length" title="Bu mağazada henüz ürün yok" icon="etiket" />
    <div v-else class="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] sm:gap-4">
      <ProductCard v-for="(product, i) in result.items" :key="product.id" v-reveal="i % 6" :product="product" />
    </div>

    <PaginationBar
      :page="result.page"
      :pages="result.pages"
      :total="result.total"
      unit="ürün"
      @change="(next) => (page = next)"
    />
  </div>
</template>
