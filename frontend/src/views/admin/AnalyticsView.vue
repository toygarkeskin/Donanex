<script setup>
import { onMounted, ref, watch } from "vue";
import { api } from "../../lib/api";
import { money } from "../../lib/format";
import PageHeader from "../../components/PageHeader.vue";
import AlertBox from "../../components/AlertBox.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import AnalitikSerit from "../../components/AnalitikSerit.vue";

/* Platform analitiği: tahsilat, sipariş, ortalama sepet, mağazalar ve kategoriler. */
const gun = ref(30);
const veri = ref(null);
const hata = ref("");

async function yukle() {
  try {
    veri.value = await api.get(`/admin/analytics?days=${gun.value}`);
    hata.value = "";
  } catch (e) {
    hata.value = e.message;
  }
}

watch(gun, yukle);
onMounted(yukle);
</script>

<template>
  <div>
    <PageHeader title="Analitik" description="Platform genelinde ödemesi alınmış satışlar." />
    <div class="mb-4 flex gap-2" role="tablist" aria-label="Dönem">
      <button
        v-for="g in [7, 30, 90]"
        :key="g"
        type="button"
        role="tab"
        :aria-selected="gun === g"
        class="rounded-full px-3 py-1.5 text-sm font-medium"
        :class="gun === g ? 'bg-brand-600 text-white' : 'bg-ink-100 text-ink-700'"
        @click="gun = g"
      >
        Son {{ g }} gün
      </button>
    </div>
    <AlertBox v-if="hata" tone="error">{{ hata }}</AlertBox>
    <LoadingBlock v-else-if="!veri" />
    <div v-else class="space-y-6">
      <section class="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Özet">
        <div class="card p-4">
          <p class="text-xs text-ink-500">Tahsilat</p>
          <p class="mt-1 text-lg font-bold text-ink-900">{{ money(veri.summary.collected) }}</p>
        </div>
        <div class="card p-4">
          <p class="text-xs text-ink-500">Ödenen sipariş</p>
          <p class="mt-1 text-lg font-bold text-ink-900">{{ veri.summary.orders }}</p>
        </div>
        <div class="card p-4">
          <p class="text-xs text-ink-500">Ortalama sepet</p>
          <p class="mt-1 text-lg font-bold text-ink-900">{{ money(veri.summary.averageOrder) }}</p>
        </div>
        <div class="card p-4">
          <p class="text-xs text-ink-500">Yeni üye</p>
          <p class="mt-1 text-lg font-bold text-ink-900">{{ veri.summary.newUsers }}</p>
        </div>
      </section>
      <div class="grid gap-6 lg:grid-cols-2">
        <section class="card min-w-0 p-5">
          <h2 class="mb-3 text-base font-semibold text-ink-900">Mağazalar</h2>
          <AnalitikSerit :satirlar="veri.topStores" :ad="(s) => s.name" :alt="(s) => `${s.units} adet`" />
        </section>
        <section class="card min-w-0 p-5">
          <h2 class="mb-3 text-base font-semibold text-ink-900">Kategoriler</h2>
          <AnalitikSerit :satirlar="veri.categories" :ad="(k) => k.category" :alt="(k) => `${k.units} adet`" />
        </section>
      </div>
    </div>
  </div>
</template>
