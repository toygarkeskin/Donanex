<script setup>
import { onMounted, reactive, ref, watch } from "vue";
import { api, query } from "../../lib/api";
import { money, formatDate } from "../../lib/format";
import { useToastStore } from "../../stores/toast";
import PageHeader from "../../components/PageHeader.vue";
import AlertBox from "../../components/AlertBox.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import EmptyState from "../../components/EmptyState.vue";

/*
 * Sipariş risk incelemesi. Puan YALNIZCA inceleme desteği: sistem hiçbir
 * siparişi kendiliğinden durdurmaz. Karar (meşru / şüpheli) kayıt olarak
 * tutulur; iptal ya da müşteriyle iletişim ayrıca insanın işi.
 */
const toast = useToastStore();
const SEVIYE = {
  high: { ad: "Yüksek", sinif: "bg-red-50 text-red-700" },
  medium: { ad: "Orta", sinif: "bg-amber-50 text-amber-800" },
  low: { ad: "Düşük", sinif: "bg-emerald-50 text-emerald-700" }
};

const filtre = reactive({ level: "", reviewed: "false" });
const veri = ref(null);
const hata = ref("");
const acik = ref(null);
const karar = reactive({ note: "" });
const gonderiliyor = ref(false);

async function yukle() {
  hata.value = "";
  try {
    veri.value = await api.get(`/admin/risk${query(filtre)}`);
  } catch (e) {
    hata.value = e.message;
  }
}

async function incele(siparis, decision) {
  gonderiliyor.value = true;
  try {
    const r = await api.post(`/admin/orders/${siparis.orderNumber}/risk-review`, { decision, note: karar.note || undefined });
    toast.success(r.message);
    acik.value = null;
    karar.note = "";
    await yukle();
  } catch (e) {
    toast.error(e.message);
  } finally {
    gonderiliyor.value = false;
  }
}

watch(() => [filtre.level, filtre.reviewed], yukle);
onMounted(yukle);
</script>

<template>
  <div>
    <PageHeader
      title="Risk incelemesi"
      description="Son 30 günün siparişleri açıklanabilir sinyallerle puanlanır. Puan yalnızca inceleme desteğidir; hiçbir sipariş otomatik durdurulmaz."
    />

    <section class="card mb-4 flex flex-wrap items-end gap-3 p-4">
      <label class="text-xs text-ink-600">
        Seviye
        <select v-model="filtre.level" class="field mt-1">
          <option value="">Orta ve yüksek</option>
          <option value="high">Yüksek</option>
          <option value="medium">Orta</option>
          <option value="low">Düşük</option>
        </select>
      </label>
      <label class="text-xs text-ink-600">
        İnceleme
        <select v-model="filtre.reviewed" class="field mt-1">
          <option value="false">İncelenmemiş</option>
          <option value="">Hepsi</option>
        </select>
      </label>
      <p v-if="veri" class="text-xs text-ink-500">
        {{ veri.scanned }} sipariş tarandı · yüksek {{ veri.counts.high }} · orta {{ veri.counts.medium }} · incelenmemiş
        {{ veri.counts.unreviewed }}
      </p>
    </section>

    <AlertBox v-if="hata" tone="error">{{ hata }}</AlertBox>
    <LoadingBlock v-else-if="!veri" />
    <EmptyState v-else-if="!veri.items.length" title="İncelenecek sipariş yok" description="Seçili ölçütlere uyan sipariş bulunmadı." icon="kalkan" />
    <ul v-else class="space-y-3">
      <li v-for="s in veri.items" :key="s.orderId" class="card p-4">
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-mono text-sm font-semibold text-ink-900">{{ s.orderNumber }}</span>
          <span class="rounded-full px-2 py-0.5 text-xs font-semibold" :class="SEVIYE[s.level].sinif">
            {{ SEVIYE[s.level].ad }} · {{ s.score }}
          </span>
          <span v-if="s.review" class="rounded-full bg-ink-100 px-2 py-0.5 text-xs text-ink-700">
            {{ s.review.decision === "legit" ? "Meşru" : "Şüpheli" }} · {{ s.review.reviewerName || "yönetici" }}
          </span>
          <span class="ml-auto text-sm font-semibold text-ink-900">{{ money(s.totalCents) }}</span>
        </div>
        <p class="mt-1 text-xs text-ink-500">
          {{ formatDate(s.placedAt) }} · {{ s.contactFullName }} · {{ s.isGuest ? "üyeliksiz" : "üye" }} · {{ s.status }}
        </p>
        <ul class="mt-2 space-y-0.5 text-sm">
          <li v-for="r in s.reasons" :key="r.code" class="flex justify-between gap-3">
            <span class="text-ink-700">{{ r.label }}</span>
            <span class="shrink-0 font-mono text-xs" :class="r.weight < 0 ? 'text-emerald-700' : 'text-ink-500'">
              {{ r.weight > 0 ? `+${r.weight}` : r.weight }}
            </span>
          </li>
        </ul>
        <p v-if="s.review?.note" class="mt-2 text-xs text-ink-600">Not: {{ s.review.note }}</p>

        <div v-if="acik === s.orderId" class="mt-3 space-y-2">
          <textarea v-model="karar.note" rows="2" class="field" maxlength="500" placeholder="Not (şüpheli işaretlemede zorunlu)" aria-label="İnceleme notu" />
          <div class="flex flex-wrap gap-2">
            <button type="button" class="btn-secondary text-sm" :disabled="gonderiliyor" @click="incele(s, 'legit')">Meşru</button>
            <button type="button" class="btn-secondary text-sm text-red-700" :disabled="gonderiliyor" @click="incele(s, 'suspicious')">Şüpheli</button>
            <button type="button" class="btn-ghost text-sm" @click="acik = null">Vazgeç</button>
          </div>
        </div>
        <button v-else type="button" class="btn-secondary mt-3 text-sm" @click="(acik = s.orderId), (karar.note = '')">
          {{ s.review ? "Yeniden incele" : "İncele" }}
        </button>
      </li>
    </ul>
  </div>
</template>
