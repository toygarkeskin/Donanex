<script setup>
import { onMounted, ref, watch } from "vue";
import { RouterLink } from "vue-router";
import { api, query } from "../../lib/api";
import PageHeader from "../../components/PageHeader.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import YuklemeHatasi from "../../components/YuklemeHatasi.vue";
import EmptyState from "../../components/EmptyState.vue";
import PaginationBar from "../../components/PaginationBar.vue";

const result = ref({ items: [], total: 0, page: 1, pages: 1 });
const page = ref(1);
const search = ref("");
const loading = ref(true);
const yuklemeHatasi = ref("");

// Hızlı arama değişiminde yavaş eski yanıt yenisinin üzerine yazmasın.
let istekNo = 0;

async function load() {
  const no = ++istekNo;
  loading.value = true;
  yuklemeHatasi.value = "";
  try {
    const yanit = await api.get(`/storefront/stores${query({ q: search.value, page: page.value > 1 ? page.value : null })}`);
    if (no === istekNo) result.value = yanit;
  } catch (e) {
    if (no === istekNo) yuklemeHatasi.value = e.message || "Mağazalar yüklenemedi.";
  } finally {
    if (no === istekNo) loading.value = false;
  }
}

function sayfayaGit(no) {
  page.value = no;
  load();
}

// Yeni arama hep ilk sayfadan başlar.
let debounce;
watch(search, () => {
  clearTimeout(debounce);
  debounce = setTimeout(() => sayfayaGit(1), 350);
});

onMounted(load);
</script>

<template>
  <div>
    <PageHeader title="Mağazalar" description="Donanex'te satış yapan onaylı mağazalar." />

    <div class="mb-6 max-w-md">
      <label for="store-search" class="sr-only">Mağaza ara</label>
      <input id="store-search" v-model="search" type="search" class="field" placeholder="Mağaza ara…" maxlength="100" />
    </div>

    <LoadingBlock v-if="loading" :rows="3" />

    <YuklemeHatasi v-else-if="yuklemeHatasi" :mesaj="yuklemeHatasi" @tekrar="load" />

    <EmptyState v-else-if="!result.items.length" title="Mağaza bulunamadı" icon="magaza" />

    <div v-else class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <RouterLink
        v-for="store in result.items"
        :key="store.id"
        :to="{ name: 'store', params: { slug: store.slug } }"
        class="card card-link flex gap-4 p-5"
      >
        <img
          v-if="store.logoUrl"
          :src="store.logoUrl"
          :alt="store.name"
          class="h-14 w-14 shrink-0 rounded-lg object-contain"
          loading="lazy"
        />
        <div class="min-w-0">
          <p class="font-semibold text-ink-900">{{ store.name }}</p>
          <p class="mt-1 line-clamp-2 text-sm text-ink-500">{{ store.description }}</p>
          <p class="mt-2 text-xs font-medium text-brand-600">{{ store.productCount }} ürün</p>
        </div>
      </RouterLink>
    </div>

    <PaginationBar
      v-if="!loading && !yuklemeHatasi && result.pages > 1"
      :page="result.page"
      :pages="result.pages"
      :total="result.total"
      unit="mağaza"
      @change="sayfayaGit"
    />
  </div>
</template>
