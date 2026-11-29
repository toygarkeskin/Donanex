<script setup>
import { computed, onMounted, ref, watch } from "vue";
import { api } from "../lib/api";
import { money, formatDate } from "../lib/format";
import PaginationBar from "./PaginationBar.vue";

/*
 * Ürünün alış fiyatı geçmişi (mal kabullerden): son alış, ağırlıklı ortalama
 * ve güncel satış fiyatına göre brüt kâr payı. Yalnızca mağaza paneli.
 */
const props = defineProps({
  storeId: { type: String, required: true },
  productId: { type: String, required: true }
});

const veri = ref(null);
const sayfa = ref(1);
const hata = ref("");

async function yukle() {
  try {
    veri.value = await api.get(`/stores/${props.storeId}/products/${props.productId}/cost-history?page=${sayfa.value}`);
    hata.value = "";
  } catch (e) {
    hata.value = e.message;
  }
}

/** Ortalama alışa göre brüt kâr payı (satış fiyatı içinden). */
const kar = computed(() => {
  const s = veri.value?.price?.cents;
  const a = veri.value?.averageCost?.cents;
  if (!s || a === null || a === undefined) return null;
  return Math.round(((s - a) / s) * 1000) / 10;
});

watch(sayfa, yukle);
onMounted(yukle);
</script>

<template>
  <section class="card p-5" aria-labelledby="alis-baslik">
    <h2 id="alis-baslik" class="text-base font-semibold text-ink-900">Alış fiyatı geçmişi</h2>
    <p v-if="hata" class="mt-3 text-sm text-red-700">{{ hata }}</p>
    <p v-else-if="veri && !veri.items.length" class="mt-3 text-sm text-ink-500">
      Henüz mal kabul yok. Alış fiyatı, Mal kabul sayfasından stoğa alınca burada görünür.
    </p>
    <template v-else-if="veri">
      <dl class="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <div>
          <dt class="text-xs text-ink-500">Son alış</dt>
          <dd class="font-semibold text-ink-900">{{ money(veri.lastCost) }}</dd>
        </div>
        <div>
          <dt class="text-xs text-ink-500">Ortalama alış</dt>
          <dd class="font-semibold text-ink-900">{{ money(veri.averageCost) }}</dd>
        </div>
        <div>
          <dt class="text-xs text-ink-500">Alınan adet</dt>
          <dd class="font-semibold text-ink-900">{{ veri.totalQuantity }}</dd>
        </div>
        <div>
          <dt class="text-xs text-ink-500">Brüt kâr payı</dt>
          <dd class="font-semibold" :class="kar !== null && kar < 0 ? 'text-red-700' : 'text-ink-900'">
            {{ kar === null ? "—" : `%${kar.toLocaleString("tr-TR")}` }}
          </dd>
        </div>
      </dl>
      <ul class="mt-4 divide-y divide-ink-100">
        <li v-for="s in veri.items" :key="`${s.reference}`" class="flex items-center gap-3 py-2 text-sm">
          <div class="min-w-0 flex-1">
            <p class="truncate text-ink-900">{{ s.supplierName }} <span class="font-mono text-xs text-ink-500">· {{ s.reference }}</span></p>
            <p class="text-xs text-ink-500">{{ formatDate(s.createdAt) }}<template v-if="s.invoiceNumber"> · fatura {{ s.invoiceNumber }}</template></p>
          </div>
          <span class="shrink-0 text-right">
            <span class="block font-semibold text-ink-900">{{ money(s.unitCost) }}</span>
            <span class="block text-xs text-ink-500">{{ s.quantity }} adet</span>
          </span>
        </li>
      </ul>
      <PaginationBar v-if="veri.pages > 1" :page="veri.page" :pages="veri.pages" :total="veri.total" unit="kabul" @change="(n) => (sayfa = n)" />
    </template>
  </section>
</template>
