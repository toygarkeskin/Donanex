<script setup>
import { computed, onMounted, reactive, ref, watch } from "vue";
import { api, query } from "../lib/api";
import { money, formatDate } from "../lib/format";
import AlertBox from "./AlertBox.vue";
import LoadingBlock from "./LoadingBlock.vue";

/*
 * Mutabakat raporu: günlük satış/tahsilat, indirim, iade ve net; altında
 * tutarsızlıklar. Mağaza ve yönetim paneli aynı bileşeni kullanır; sütunlar
 * `tur`a göre değişir. Telefonda tablo yerine gün kartları.
 */
const props = defineProps({
  /** "/stores/:id/reconciliation" ya da "/admin/reconciliation" */
  yol: { type: String, required: true },
  tur: { type: String, default: "magaza" }
});

const TUTARSIZLIK = {
  missing_refund: "İptal edilmiş ödenmiş paket: iade kaydı eksik",
  excess_refund: "Pakete ödenenden fazla iade",
  missing_payment: "Ödendi görünüyor, başarılı ödeme kaydı yok",
  amount_mismatch: "Tahsil edilen tutar sipariş toplamından farklı",
  duplicate_payment: "Birden çok başarılı ödeme",
  paid_but_unsettled: "Ödeme alınmış, sipariş ödenmemiş görünüyor",
  package_total_mismatch: "Sipariş toplamı paketlerin toplamına eşit değil",
  provider_refund_pending: "İade ödeme kuruluşuna iletilemedi",
  payment_review_unresolved: "Sipariş kapandı, ödeme incelemesinin sonucu gelmedi: iyzico panelinden kontrol edin"
};

const SUTUNLAR = computed(() =>
  props.tur === "magaza"
    ? [
        ["packages", "Paket", false],
        ["gross", "Brüt satış", true],
        ["discount", "Kupon indirimi", true],
        ["sales", "Net satış", true],
        ["cancellations", "İptal iadesi", true],
        ["returns", "Ürün iadesi", true],
        ["warranty", "Garanti iadesi", true],
        ["manual", "Elle iade", true],
        ["net", "Kalan", true],
        ["commission", "Komisyon", true],
        ["payout", "Hakediş", true]
      ]
    : [
        ["payments", "Ödeme", false],
        ["orderTotal", "Sipariş tutarı", true],
        ["discount", "Kupon indirimi", true],
        ["collected", "Tahsilat", true],
        ["refunds", "İade", true],
        ["net", "Net", true],
        ["commission", "Komisyon geliri", true],
        ["payout", "Mağazalara hakediş", true]
      ]
);

const bugun = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
const gunOnce = (n) => new Date(Date.now() + 3 * 3600_000 - n * 86_400_000).toISOString().slice(0, 10);
const aralik = reactive({ from: gunOnce(29), to: bugun() });
const veri = ref(null);
const yukleniyor = ref(false);
const hata = ref("");
const bosGunleriGizle = ref(true);

const gunler = computed(() =>
  (veri.value?.days || []).filter((d) => !bosGunleriGizle.value || SUTUNLAR.value.some(([k]) => d[k]))
);

const tl = (cents) => money(Number(cents || 0));

async function yukle() {
  yukleniyor.value = true;
  hata.value = "";
  try {
    veri.value = await api.get(`${props.yol}${query(aralik)}`);
  } catch (e) {
    hata.value = e.message;
  } finally {
    yukleniyor.value = false;
  }
}

function hazirAralik(gun) {
  aralik.to = bugun();
  aralik.from = gunOnce(gun - 1);
}

watch(() => [aralik.from, aralik.to], yukle);
watch(() => props.yol, yukle);
onMounted(yukle);
</script>

<template>
  <div class="space-y-6">
    <section class="card flex flex-wrap items-end gap-3 p-4">
      <label class="text-xs text-ink-600">
        Başlangıç
        <input v-model="aralik.from" type="date" class="field mt-1" :max="aralik.to" />
      </label>
      <label class="text-xs text-ink-600">
        Bitiş
        <input v-model="aralik.to" type="date" class="field mt-1" :min="aralik.from" />
      </label>
      <div class="flex flex-wrap gap-2">
        <button type="button" class="btn-secondary text-xs" @click="hazirAralik(7)">7 gün</button>
        <button type="button" class="btn-secondary text-xs" @click="hazirAralik(30)">30 gün</button>
        <button type="button" class="btn-secondary text-xs" @click="hazirAralik(90)">90 gün</button>
      </div>
    </section>

    <AlertBox v-if="hata" tone="error">{{ hata }}</AlertBox>
    <LoadingBlock v-else-if="!veri" />
    <template v-else>
      <!-- Toplamlar -->
      <section aria-label="Dönem toplamı" class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" :class="{ 'opacity-60': yukleniyor }">
        <div v-for="[k, ad, para] in SUTUNLAR" :key="k" class="card p-4">
          <p class="text-xs text-ink-500">{{ ad }}</p>
          <p class="mt-1 text-lg font-bold" :class="k === 'net' ? 'text-brand-700' : 'text-ink-900'">
            {{ para ? tl(veri.totals[k]) : veri.totals[k] || 0 }}
          </p>
        </div>
      </section>

      <!-- Tutarsızlıklar -->
      <section class="card p-5" aria-labelledby="tutarsizlik-baslik">
        <h2 id="tutarsizlik-baslik" class="text-base font-semibold text-ink-900">
          Tutarsızlıklar
          <span
            class="ml-2 rounded-full px-2 py-0.5 text-xs font-semibold"
            :class="veri.issues.length ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'"
          >
            {{ veri.issues.length ? veri.issues.length : "Yok ✓" }}
          </span>
        </h2>
        <p class="mt-1 text-xs text-ink-500">Tarih aralığından bağımsız: tüm kayıtlar denetlenir.</p>
        <ul v-if="veri.issues.length" class="mt-3 divide-y divide-ink-100">
          <li v-for="(t, i) in veri.issues" :key="`${t.code}-${t.orderNumber}-${i}`" class="py-2 text-sm">
            <p class="font-medium text-ink-900">{{ TUTARSIZLIK[t.code] || t.code }}</p>
            <p class="text-xs text-ink-500">
              <span class="font-mono">{{ t.orderNumber }}</span>
              <template v-if="t.storeName"> · {{ t.storeName }}</template>
              · beklenen {{ tl(t.expected) }}, kayıtlı {{ tl(t.actual) }}
              <template v-if="t.at"> · {{ formatDate(t.at) }}</template>
            </p>
          </li>
        </ul>
      </section>

      <!-- Günlük -->
      <section class="card p-5" aria-labelledby="gunluk-baslik">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 id="gunluk-baslik" class="text-base font-semibold text-ink-900">Günlük</h2>
          <label class="flex items-center gap-2 text-xs text-ink-600">
            <input v-model="bosGunleriGizle" type="checkbox" /> Hareketsiz günleri gizle
          </label>
        </div>
        <p v-if="!gunler.length" class="mt-3 text-sm text-ink-500">Bu aralıkta hareket yok.</p>

        <!-- Telefon: kartlar -->
        <ul v-if="gunler.length" class="mt-3 space-y-3 md:hidden">
          <li v-for="d in gunler" :key="d.day" class="rounded-lg border border-ink-200 p-3">
            <p class="text-sm font-semibold text-ink-900">{{ formatDate(d.day, false) }}</p>
            <dl class="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
              <template v-for="[k, ad, para] in SUTUNLAR" :key="k">
                <dt class="text-ink-500">{{ ad }}</dt>
                <dd class="text-right" :class="k === 'net' ? 'font-semibold text-ink-900' : 'text-ink-700'">
                  {{ para ? tl(d[k]) : d[k] }}
                </dd>
              </template>
            </dl>
          </li>
        </ul>

        <!-- Geniş ekran: tablo -->
        <div v-if="gunler.length" class="mt-3 hidden overflow-x-auto md:block">
          <table class="w-full text-sm">
            <thead>
              <tr class="text-left text-xs text-ink-500">
                <th class="py-2 pr-3 font-medium">Gün</th>
                <th v-for="[k, ad] in SUTUNLAR" :key="k" class="py-2 pr-3 text-right font-medium">{{ ad }}</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-ink-100">
              <tr v-for="d in gunler" :key="d.day">
                <td class="py-2 pr-3 whitespace-nowrap text-ink-900">{{ formatDate(d.day, false) }}</td>
                <td
                  v-for="[k, , para] in SUTUNLAR"
                  :key="k"
                  class="py-2 pr-3 text-right whitespace-nowrap"
                  :class="k === 'net' ? 'font-semibold text-ink-900' : 'text-ink-700'"
                >
                  {{ para ? tl(d[k]) : d[k] }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
  </div>
</template>
