<script setup>
import { onMounted, ref, watch } from "vue";
import { RouterLink, useRoute } from "vue-router";
import { api } from "../../lib/api";
import { useMagaza } from "../../lib/magaza";
import { money, formatDate } from "../../lib/format";
import PageHeader from "../../components/PageHeader.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import AlertBox from "../../components/AlertBox.vue";

/** Mal kabul ayrıntısı (değiştirilemez kayıt). */
const route = useRoute();
const { id: storeId, params: magazaParams } = useMagaza();
const kayit = ref(null);
const hata = ref("");

async function yukle() {
  try {
    kayit.value = await api.get(`/stores/${storeId.value}/goods-receipts/${route.params.receiptRef}`);
    hata.value = "";
  } catch (e) {
    hata.value = e.message;
  }
}

watch(() => [storeId.value, route.params.receiptRef], yukle);
onMounted(yukle);
</script>

<template>
  <div>
    <PageHeader :title="kayit?.reference || 'Mal kabul'" :description="kayit ? formatDate(kayit.createdAt) : ''">
      <template #actions>
        <RouterLink :to="{ name: 'store-goods-receipts', params: magazaParams }" class="btn-secondary">← Mal kabul</RouterLink>
      </template>
    </PageHeader>

    <AlertBox v-if="hata" tone="error">{{ hata }}</AlertBox>
    <LoadingBlock v-else-if="!kayit" />
    <div v-else class="space-y-6">
      <section class="card grid gap-3 p-5 text-sm sm:grid-cols-3">
        <div>
          <p class="text-xs text-ink-500">Tedarikçi</p>
          <p class="font-medium text-ink-900">{{ kayit.supplierName }}</p>
          <p v-if="kayit.supplierTaxNumber" class="text-xs text-ink-500">VKN {{ kayit.supplierTaxNumber }}</p>
        </div>
        <div>
          <p class="text-xs text-ink-500">Fatura</p>
          <p class="font-medium text-ink-900">{{ kayit.invoiceNumber || "—" }}</p>
          <p v-if="kayit.invoiceDate" class="text-xs text-ink-500">{{ formatDate(kayit.invoiceDate) }}</p>
        </div>
        <div>
          <p class="text-xs text-ink-500">Kaydeden</p>
          <p class="font-medium text-ink-900">{{ kayit.createdBy || "—" }}</p>
        </div>
        <p v-if="kayit.note" class="text-ink-700 sm:col-span-3">{{ kayit.note }}</p>
      </section>

      <section class="card overflow-hidden">
        <ul class="divide-y divide-ink-100">
          <li v-for="k in kayit.items" :key="k.productId" class="flex items-center gap-3 px-4 py-3 text-sm">
            <div class="min-w-0 flex-1">
              <RouterLink
                :to="{ name: 'store-product-edit', params: { ...magazaParams, productId: k.productId } }"
                class="block truncate font-medium text-ink-900 hover:underline"
              >
                {{ k.name }}
              </RouterLink>
              <p class="text-xs text-ink-500">{{ k.quantity }} × {{ money(k.unitCost) }}<template v-if="k.sku"> · {{ k.sku }}</template></p>
            </div>
            <span class="shrink-0 font-semibold text-ink-900">{{ money(k.lineTotal) }}</span>
          </li>
        </ul>
        <div class="flex items-baseline justify-between border-t border-ink-100 bg-ink-50 px-4 py-3">
          <span class="text-sm text-ink-600">Toplam alış</span>
          <span class="text-lg font-bold text-ink-900">{{ money(kayit.totalCost) }}</span>
        </div>
      </section>
      <p class="text-xs text-ink-500">Bu kayıt değiştirilemez. Hatalı girişi ürün formundaki stokla düzeltin; iki hareket de stok geçmişinde görünür.</p>
    </div>
  </div>
</template>
