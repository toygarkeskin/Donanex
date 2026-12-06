<script setup>
import { onMounted, ref, watch } from "vue";
import { RouterLink } from "vue-router";
import { api } from "../../lib/api";
import { useMagaza } from "../../lib/magaza";
import { formatDate, money } from "../../lib/format";
import { useToastStore } from "../../stores/toast";
import PageHeader from "../../components/PageHeader.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import EmptyState from "../../components/EmptyState.vue";

/*
 * Satın alma önerisi ve tedarikçi performansı. Yalnız okur: sipariş vermez.
 * Öneri adedi: eşiğin iki katına tamamlamak ya da son 30 günlük satışı
 * karşılamak, hangisi büyükse. Maliyet içerdiği için yalnız ürün yazma
 * yetkisi olan mağaza kullanıcısı görür.
 */
const { id: storeId, params: magazaParams } = useMagaza();
const toast = useToastStore();

const esik = ref(5);
const oneriler = ref([]);
const tedarikciler = ref([]);
const loading = ref(true);

async function yukle() {
  loading.value = true;
  try {
    const [o, t] = await Promise.all([
      api.get(`/stores/${storeId.value}/reorder-suggestions?esik=${encodeURIComponent(esik.value)}`),
      api.get(`/stores/${storeId.value}/supplier-performance`)
    ]);
    oneriler.value = o.items;
    tedarikciler.value = t.items;
  } catch (e) {
    toast.error(e.message);
  } finally {
    loading.value = false;
  }
}

onMounted(yukle);
watch(storeId, yukle);
</script>

<template>
  <div>
    <PageHeader title="Satın alma önerisi" description="Stoğu eşikte ya da altında olan ürünler ve tedarikçi performansı." />

    <form class="mt-4 flex items-end gap-3" @submit.prevent="yukle">
      <label class="text-sm text-ink-700" for="ro-esik">
        Kritik stok eşiği
        <input id="ro-esik" v-model.number="esik" type="number" min="0" max="1000" step="1" class="field mt-1 w-28" />
      </label>
      <button type="submit" class="btn-secondary">Yenile</button>
    </form>

    <LoadingBlock v-if="loading" :rows="3" />
    <template v-else>
      <EmptyState v-if="!oneriler.length" title="Kritik stokta ürün yok" description="Eşiği yükselterek daha fazla ürünü görebilirsiniz." />
      <div v-else class="card mt-4 overflow-x-auto">
        <table class="w-full text-left text-sm">
          <thead class="text-xs uppercase text-ink-500">
            <tr>
              <th class="p-3">Ürün</th><th class="p-3">Stok</th><th class="p-3">30 gün satış</th><th class="p-3">Önerilen adet</th>
              <th class="p-3">Son tedarikçi</th><th class="p-3">Son alış</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-ink-200">
            <tr v-for="o in oneriler" :key="o.id">
              <td class="p-3 font-medium text-ink-900">{{ o.name }}<span v-if="o.sku" class="block text-xs text-ink-500">{{ o.sku }}</span></td>
              <td class="p-3" :class="o.stock === 0 ? 'font-semibold text-red-700' : ''">{{ o.stock }}</td>
              <td class="p-3">{{ o.sold30 }}</td>
              <td class="p-3 font-semibold">{{ o.suggestedQuantity }}</td>
              <td class="p-3">{{ o.lastSupplier ?? "—" }}</td>
              <td class="p-3">{{ o.lastUnitCost ? money(o.lastUnitCost) : "—" }}<span v-if="o.lastReceiptAt" class="block text-xs text-ink-500">{{ formatDate(o.lastReceiptAt) }}</span></td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="mt-2 text-sm"><RouterLink :to="{ name: 'store-goods-receipts', params: magazaParams }" class="text-brand-700 underline">Mal kabul gir</RouterLink></p>

      <h2 class="mt-8 text-base font-semibold text-ink-900">Tedarikçi performansı</h2>
      <EmptyState v-if="!tedarikciler.length" title="Henüz tedarikçi yok" description="Mal kabul sayfasından tedarikçi ekleyin." />
      <div v-else class="card mt-3 overflow-x-auto">
        <table class="w-full text-left text-sm">
          <thead class="text-xs uppercase text-ink-500">
            <tr><th class="p-3">Tedarikçi</th><th class="p-3">Kabul</th><th class="p-3">Adet</th><th class="p-3">Ürün çeşidi</th><th class="p-3">Toplam alış</th><th class="p-3">Kabul aralığı (gün)</th><th class="p-3">Sipariş (alınan/verilen)</th><th class="p-3">Ort. teslim (gün)</th><th class="p-3">Zamanında</th><th class="p-3">Son kabul</th></tr>
          </thead>
          <tbody class="divide-y divide-ink-200">
            <tr v-for="t in tedarikciler" :key="t.id" :class="t.active ? '' : 'text-ink-500'">
              <td class="p-3 font-medium">{{ t.name }}<span v-if="!t.active" class="ml-1 text-xs">(pasif)</span></td>
              <td class="p-3">{{ t.receipts }}</td><td class="p-3">{{ t.totalQuantity }}</td><td class="p-3">{{ t.products }}</td>
              <td class="p-3">{{ money(t.totalCost) }}</td>
              <td class="p-3">{{ t.avgDaysBetweenReceipts ?? "—" }}</td>
              <td class="p-3">{{ t.ordersReceived }}/{{ t.ordersPlaced }}</td>
              <td class="p-3">{{ t.avgLeadDays ?? "—" }}</td>
              <td class="p-3">{{ t.onTimePercent == null ? "—" : "%" + t.onTimePercent }}</td>
              <td class="p-3">{{ t.lastReceiptAt ? formatDate(t.lastReceiptAt) : "—" }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </div>
</template>
