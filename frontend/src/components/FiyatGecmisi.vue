<script setup>
import { onMounted, ref, watch } from "vue";
import { api } from "../lib/api";
import { money, formatDate } from "../lib/format";
import PaginationBar from "./PaginationBar.vue";

/*
 * Ürünün satış fiyatı geçmişi. Her fiyat değişikliği veritabanı tetikleyicisiyle
 * kaydedilir (toplu aktarma ve varyant dahil). Yarıdan fazla düşüş ya da iki
 * katı aşan artış "kontrol edin" diye işaretlenir: yanlış fiyat girişinin ilk sinyali.
 */
const props = defineProps({
  storeId: { type: String, required: true },
  productId: { type: String, required: true },
  /** Ürün kaydedilince artırılır: liste yeniden okunur. */
  yenile: { type: Number, default: 0 }
});

const veri = ref(null);
const sayfa = ref(1);
const hata = ref("");

async function yukle() {
  try {
    veri.value = await api.get(`/stores/${props.storeId}/products/${props.productId}/price-history?page=${sayfa.value}`);
    hata.value = "";
  } catch (e) {
    hata.value = e.message;
  }
}

watch([sayfa, () => props.yenile], yukle);
onMounted(yukle);
</script>

<template>
  <section class="card p-5" aria-labelledby="fiyat-baslik">
    <h2 id="fiyat-baslik" class="text-base font-semibold text-ink-900">Satış fiyatı geçmişi</h2>
    <p v-if="hata" class="mt-3 text-sm text-red-700">{{ hata }}</p>
    <p v-else-if="veri && !veri.items.length" class="mt-3 text-sm text-ink-500">Henüz kayıt yok.</p>
    <template v-else-if="veri">
      <ul class="mt-3 divide-y divide-ink-100">
        <li v-for="(s, i) in veri.items" :key="`${s.createdAt}-${i}`" class="flex items-center gap-3 py-2 text-sm">
          <div class="min-w-0 flex-1">
            <p class="text-ink-900">
              <template v-if="s.oldPrice">{{ money(s.oldPrice) }} → </template><strong>{{ money(s.newPrice) }}</strong>
              <span
                v-if="s.changePercent !== null"
                class="ml-2 text-xs font-medium"
                :class="s.changePercent < 0 ? 'text-emerald-700' : 'text-amber-700'"
              >
                {{ s.changePercent > 0 ? "+" : "" }}%{{ s.changePercent.toLocaleString("tr-TR") }}
              </span>
              <span v-if="s.anomaly" class="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-900">Kontrol edin</span>
            </p>
            <p class="text-xs text-ink-500">{{ formatDate(s.createdAt) }}<template v-if="s.actorName"> · {{ s.actorName }}</template><template v-if="!s.oldPrice"> · ilk kayıt</template></p>
          </div>
        </li>
      </ul>
      <PaginationBar v-if="veri.pages > 1" :page="veri.page" :pages="veri.pages" :total="veri.total" unit="kayıt" @change="(n) => (sayfa = n)" />
    </template>
  </section>
</template>
