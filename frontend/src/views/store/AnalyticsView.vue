<script setup>
import { onMounted, ref, watch } from "vue";
import { RouterLink } from "vue-router";
import { api } from "../../lib/api";
import { useMagaza } from "../../lib/magaza";
import { money } from "../../lib/format";
import PageHeader from "../../components/PageHeader.vue";
import AlertBox from "../../components/AlertBox.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import AnalitikSerit from "../../components/AnalitikSerit.vue";

/*
 * Mağaza analitiği. Satış = ödemesi alınmış, iptal edilmemiş paketler (kupon
 * indirimi düşülmüş, komisyon öncesi). Müşteriler yalnızca sayılır.
 */
const { id: storeId, params: magazaParams } = useMagaza();
const gun = ref(30);
const veri = ref(null);
const hata = ref("");

async function yukle() {
  try {
    veri.value = await api.get(`/stores/${storeId.value}/analytics?days=${gun.value}`);
    hata.value = "";
  } catch (e) {
    hata.value = e.message;
  }
}

const urunAdi = (p) => (p.variantLabel ? `${p.name} — ${p.variantLabel}` : p.name);

watch([gun, () => storeId.value], yukle);
onMounted(yukle);
</script>

<template>
  <div>
    <PageHeader title="Analitik" description="Ödemesi alınmış satışlar: en çok satanlar, kategoriler, iade oranları ve stok tükenme tahmini." />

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
          <p class="text-xs text-ink-500">Net satış</p>
          <p class="mt-1 text-lg font-bold text-ink-900">{{ money(veri.summary.revenue) }}</p>
        </div>
        <div class="card p-4">
          <p class="text-xs text-ink-500">Satılan adet</p>
          <p class="mt-1 text-lg font-bold text-ink-900">{{ veri.summary.units }}</p>
        </div>
        <div class="card p-4">
          <p class="text-xs text-ink-500">Müşteri</p>
          <p class="mt-1 text-lg font-bold text-ink-900">{{ veri.summary.customers }}</p>
        </div>
        <div class="card p-4">
          <p class="text-xs text-ink-500">Tekrar eden müşteri</p>
          <p class="mt-1 text-lg font-bold text-ink-900">
            {{ veri.summary.returningCustomers }}
            <span v-if="veri.summary.customers" class="text-xs font-normal text-ink-500">
              (%{{ Math.round((veri.summary.returningCustomers / veri.summary.customers) * 100) }})
            </span>
          </p>
        </div>
      </section>

      <section v-if="veri.stockForecast.length" class="card p-5" aria-labelledby="tukenecek-baslik">
        <h2 id="tukenecek-baslik" class="text-base font-semibold text-ink-900">14 gün içinde tükenebilecekler</h2>
        <p class="mt-1 text-xs text-ink-500">Son 30 günün günlük satış hızına göre tahmin.</p>
        <ul class="mt-3 divide-y divide-ink-100">
          <li v-for="p in veri.stockForecast" :key="p.id" class="flex flex-wrap items-center gap-3 py-2 text-sm">
            <RouterLink
              :to="{ name: 'store-product-edit', params: { ...magazaParams, productId: p.id } }"
              class="min-w-0 flex-1 truncate text-ink-900 hover:underline"
            >
              {{ urunAdi(p) }}
            </RouterLink>
            <span class="shrink-0 text-xs text-ink-500">stok {{ p.stock }} · günde {{ p.dailySales }}</span>
            <span
              class="shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold"
              :class="p.daysLeft <= 3 ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'"
            >
              ~{{ p.daysLeft }} gün
            </span>
          </li>
        </ul>
      </section>

      <div class="grid gap-6 lg:grid-cols-2">
        <section class="card min-w-0 p-5" aria-labelledby="enCok-baslik">
          <h2 id="enCok-baslik" class="mb-3 text-base font-semibold text-ink-900">En çok satanlar</h2>
          <AnalitikSerit :satirlar="veri.topProducts" :ad="urunAdi" :alt="(p) => `${p.units} adet${p.sku ? ` · ${p.sku}` : ''}`" />
        </section>
        <section class="card min-w-0 p-5" aria-labelledby="kategori-baslik">
          <h2 id="kategori-baslik" class="mb-3 text-base font-semibold text-ink-900">Kategoriler</h2>
          <AnalitikSerit :satirlar="veri.categories" :ad="(k) => k.category" :alt="(k) => `${k.units} adet`" />
        </section>
      </div>

      <section class="card p-5" aria-labelledby="iade-baslik">
        <h2 id="iade-baslik" class="text-base font-semibold text-ink-900">İade oranı yüksek ürünler</h2>
        <p class="mt-1 text-xs text-ink-500">Dönemde en az 3 satılan ve iadesi tamamlanan ürünler.</p>
        <p v-if="!veri.returnRates.length" class="mt-3 text-sm text-ink-500">Bu dönemde iade yok.</p>
        <ul v-else class="mt-3 divide-y divide-ink-100">
          <li v-for="p in veri.returnRates" :key="p.id" class="flex items-center gap-3 py-2 text-sm">
            <span class="min-w-0 flex-1 truncate text-ink-900">{{ urunAdi(p) }}</span>
            <span class="shrink-0 text-xs text-ink-500">{{ p.returned }}/{{ p.sold }}</span>
            <span class="shrink-0 font-semibold" :class="p.rate >= 20 ? 'text-red-700' : 'text-ink-900'">%{{ p.rate }}</span>
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>
