<script setup>
import { onMounted, reactive, ref, watch } from "vue";
import { RouterLink } from "vue-router";
import { api, query } from "../../lib/api";
import { useMagaza } from "../../lib/magaza";
import { money, formatDate, RETURN_STATUS, RETURN_REASONS } from "../../lib/format";
import PageHeader from "../../components/PageHeader.vue";
import StatusBadge from "../../components/StatusBadge.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import YuklemeHatasi from "../../components/YuklemeHatasi.vue";
import EmptyState from "../../components/EmptyState.vue";
import PaginationBar from "../../components/PaginationBar.vue";

/*
 * Mağazanın iade talepleri. Açık olanlar (bekleyen, onaylanan) listenin
 * başında; sekme ile duruma göre süzülüyor. Telefonda tablo yerine kart
 * listesi: satırda dört bilgi var, yatay kaydırma gerektirmesin.
 */
const { id: storeId, params: magazaParams } = useMagaza();

const SEKMELER = [
  { deger: "", ad: "Hepsi" },
  { deger: "requested", ad: "Bekleyen" },
  { deger: "approved", ad: "Ürün bekleniyor" },
  { deger: "completed", ad: "Tamamlanan" },
  { deger: "rejected", ad: "Reddedilen" }
];

const result = ref({ items: [], total: 0, page: 1, pages: 1 });
const loading = ref(true);
const yuklemeHatasi = ref("");
const filters = reactive({ status: "", page: 1 });

async function load() {
  loading.value = true;
  yuklemeHatasi.value = "";
  try {
    result.value = await api.get(`/stores/${storeId.value}/returns${query(filters)}`);
  } catch (e) {
    yuklemeHatasi.value = e.message || "İadeler yüklenemedi.";
  } finally {
    loading.value = false;
  }
}

watch(
  () => filters.status,
  () => {
    filters.page = 1;
    load();
  }
);
watch(() => filters.page, load);
watch(() => storeId.value, load);
onMounted(load);
</script>

<template>
  <div>
    <PageHeader title="İadeler" description="Müşterilerin teslim aldıkları ürünler için açtığı iade talepleri." />

    <div class="mb-4 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]" role="tablist" aria-label="Durum">
      <button
        v-for="s in SEKMELER"
        :key="s.deger"
        type="button"
        role="tab"
        :aria-selected="filters.status === s.deger"
        class="shrink-0 rounded-full border px-3 py-1.5 text-sm font-medium"
        :class="filters.status === s.deger ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-ink-200 text-ink-600 hover:bg-ink-100'"
        @click="filters.status = s.deger"
      >
        {{ s.ad }}
      </button>
    </div>

    <LoadingBlock v-if="loading" :rows="4" />

    <YuklemeHatasi v-else-if="yuklemeHatasi" :mesaj="yuklemeHatasi" @tekrar="load" />

    <EmptyState
      v-else-if="!result.items.length"
      title="İade talebi yok"
      description="Müşteri teslim aldığı paket için talep açınca burada görünür."
      icon="iade"
    />

    <template v-else>
      <ul class="space-y-3">
        <li v-for="r in result.items" :key="r.id">
          <RouterLink
            :to="{ name: 'store-return', params: { ...magazaParams, returnRef: r.reference } }"
            class="card flex flex-col gap-2 p-4 transition hover:border-brand-300 sm:flex-row sm:items-center"
          >
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <span class="font-mono font-semibold text-ink-900">{{ r.reference }}</span>
                <StatusBadge :map="RETURN_STATUS" :value="r.status" />
              </div>
              <p class="mt-1 text-sm text-ink-600">
                {{ r.orderNumber }} · {{ r.customerName }} · {{ RETURN_REASONS[r.reason] || r.reason }}
              </p>
              <p class="mt-0.5 truncate text-xs text-ink-500">
                {{ r.items.map((i) => `${i.quantity} × ${i.name}`).join(", ") }}
              </p>
            </div>
            <div class="flex shrink-0 items-center justify-between gap-4 sm:flex-col sm:items-end sm:gap-1">
              <span class="font-semibold text-ink-900">{{ money(r.refund || r.total) }}</span>
              <span class="text-xs text-ink-500">{{ formatDate(r.createdAt) }}</span>
            </div>
          </RouterLink>
        </li>
      </ul>

      <PaginationBar
        :page="result.page"
        :pages="result.pages"
        :total="result.total"
        unit="talep"
        @change="(next) => (filters.page = next)"
      />
    </template>
  </div>
</template>
