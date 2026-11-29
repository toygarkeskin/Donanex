<script setup>
import { onMounted, ref, watch } from "vue";
import { api } from "../lib/api";
import { formatDate } from "../lib/format";
import PaginationBar from "./PaginationBar.vue";

/*
 * Ürünün stok hareket defteri (mağaza paneli, ürün düzenleme). Her satır
 * veritabanı tetikleyicisinin yazdığı bir stok değişimi: neden, fark,
 * sonraki stok, ilgili kayıt ve kim yaptıysa adı. Altta mutabakat: defter
 * toplamı mevcut stoğa eşit olmalı.
 */
const props = defineProps({
  storeId: { type: String, required: true },
  productId: { type: String, required: true },
  /** Form kaydedilince yeniden yüklemek için artan sayaç. */
  yenile: { type: Number, default: 0 }
});

const NEDEN = {
  opening_balance: "Açılış bakiyesi",
  product_created: "Ürün oluşturuldu",
  manual_adjustment: "Elle düzeltme",
  import: "CSV aktarımı",
  goods_receipt: "Mal kabul",
  order_placed: "Sipariş",
  order_cancelled: "İptal: stoğa döndü",
  return_restock: "İade: stoğa kabul",
  warranty_replacement: "Garanti değişimi",
  seed: "Demo verisi",
  unspecified: "Nedeni bilinmiyor"
};

const veri = ref(null);
const sayfa = ref(1);
const hata = ref("");

async function yukle() {
  try {
    veri.value = await api.get(`/stores/${props.storeId}/products/${props.productId}/stock-movements?page=${sayfa.value}`);
    hata.value = "";
  } catch (e) {
    hata.value = e.message;
  }
}

watch(() => [props.yenile, sayfa.value], yukle);
onMounted(yukle);
</script>

<template>
  <section class="card p-5" aria-labelledby="stok-gecmisi-baslik">
    <div class="flex flex-wrap items-baseline justify-between gap-2">
      <h2 id="stok-gecmisi-baslik" class="text-base font-semibold text-ink-900">Stok geçmişi</h2>
      <p
        v-if="veri"
        class="text-xs"
        :class="veri.ledgerTotal === veri.currentStock ? 'text-emerald-700' : 'font-semibold text-red-700'"
      >
        Defter toplamı {{ veri.ledgerTotal }} · stok {{ veri.currentStock }}
        {{ veri.ledgerTotal === veri.currentStock ? "✓ tutuyor" : "— uyuşmuyor, destek ekibine bildirin" }}
      </p>
    </div>
    <p v-if="hata" class="mt-3 text-sm text-red-700">{{ hata }}</p>
    <p v-else-if="veri && !veri.items.length" class="mt-3 text-sm text-ink-500">Henüz hareket yok.</p>
    <ul v-else-if="veri" class="mt-3 divide-y divide-ink-100">
      <li v-for="m in veri.items" :key="m.id" class="flex items-center gap-3 py-2 text-sm">
        <span
          class="w-14 shrink-0 text-right font-mono font-semibold"
          :class="m.delta > 0 ? 'text-emerald-700' : 'text-red-700'"
        >
          {{ m.delta > 0 ? `+${m.delta}` : m.delta }}
        </span>
        <div class="min-w-0 flex-1">
          <p class="text-ink-900">
            {{ NEDEN[m.reason] || m.reason }}
            <span v-if="m.reference" class="font-mono text-xs text-ink-500"> · {{ m.reference }}</span>
          </p>
          <p class="text-xs text-ink-500">{{ formatDate(m.createdAt) }}<template v-if="m.actorName"> · {{ m.actorName }}</template></p>
        </div>
        <span class="shrink-0 text-xs text-ink-500">stok {{ m.stockAfter }}</span>
      </li>
    </ul>
    <PaginationBar v-if="veri && veri.pages > 1" :page="veri.page" :pages="veri.pages" :total="veri.total" unit="hareket" @change="(n) => (sayfa = n)" />
  </section>
</template>
