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
 * Ödeme sağlayıcısına iletilen iadeler. Worker iadeleri kendisi iletir;
 * burada yalnızca sorunlular ele alınır:
 *  - başarısız: sağlayıcı reddetti → yeniden dene (yalnızca kalan tutar);
 *  - incelemede: çağrının sonucu bilinmiyor → sağlayıcı panelinden bakıp,
 *    iade yapılmışsa notla "tamamlandı" işaretleyin. Otomatik tekrar yok
 *    (çift iade riski).
 */
const toast = useToastStore();
const DURUM = {
  needs_review: { ad: "İncelemede", sinif: "bg-red-50 text-red-700" },
  failed: { ad: "Başarısız", sinif: "bg-red-50 text-red-700" },
  processing: { ad: "İşleniyor", sinif: "bg-amber-50 text-amber-800" },
  pending: { ad: "Sırada", sinif: "bg-amber-50 text-amber-800" },
  succeeded: { ad: "İletildi", sinif: "bg-emerald-50 text-emerald-700" }
};
const TUR = { cancellation: "İptal", return: "Ürün iadesi", warranty: "Garanti", manual: "Elle iade", surplus: "Fazla ödeme" };

const filtre = reactive({ status: "" });
const veri = ref(null);
const hata = ref("");
const notlar = reactive({});

async function yukle() {
  try {
    veri.value = await api.get(`/admin/provider-refunds${query(filtre)}`);
    hata.value = "";
  } catch (e) {
    hata.value = e.message;
  }
}

/*
 * İade başına tek işlem: sağlayıcıya giden istek çift tıklamayla iki kez atılmasın
 * (yeniden dene / tamamlandı işaretle). Başka bir iadenin işlemi bu iadeyi engellemez.
 */
const isleniyor = reactive({});
async function iadeIslemi(r, is) {
  if (isleniyor[r.refundId]) return;
  isleniyor[r.refundId] = true;
  try {
    await is();
  } finally {
    delete isleniyor[r.refundId];
  }
}

const yenidenDene = (r) =>
  iadeIslemi(r, async () => {
    try {
      toast.success((await api.post(`/admin/provider-refunds/${r.refundId}/retry`, {})).message);
      await yukle();
    } catch (e) {
      toast.error(e.message);
    }
  });

const tamamla = (r) =>
  iadeIslemi(r, async () => {
    try {
      // Notun zorunluluğunu sunucu denetler (boş not olduğu gibi gider, sunucunun hatası toast olur).
      toast.success((await api.post(`/admin/provider-refunds/${r.refundId}/resolve`, { note: notlar[r.refundId] || "" })).message);
      await yukle();
    } catch (e) {
      toast.error(e.message);
    }
  });

watch(() => filtre.status, yukle);
onMounted(yukle);
</script>

<template>
  <div>
    <PageHeader title="Sağlayıcı iadeleri" description="İadelerin ödeme sağlayıcısına (iyzico) iletimi. Sorunlu olanlar önce." />
    <label class="mb-4 block max-w-xs text-xs text-ink-600">
      Durum
      <select v-model="filtre.status" class="field mt-1">
        <option value="">Hepsi</option>
        <option v-for="(d, k) in DURUM" :key="k" :value="k">{{ d.ad }}</option>
      </select>
    </label>

    <AlertBox v-if="hata" tone="error">{{ hata }}</AlertBox>
    <LoadingBlock v-else-if="!veri" />
    <EmptyState v-else-if="!veri.items.length" title="Kayıt yok" description="Sağlayıcıya iletilecek iade bulunmuyor." icon="iade" />
    <ul v-else class="space-y-3">
      <li v-for="r in veri.items" :key="r.refundId" class="card p-4">
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-mono text-sm font-semibold text-ink-900">{{ r.orderNumber }}</span>
          <span class="rounded-full px-2 py-0.5 text-xs font-semibold" :class="DURUM[r.status]?.sinif">{{ DURUM[r.status]?.ad }}</span>
          <span class="text-xs text-ink-500">{{ [TUR[r.kind] || r.kind, r.storeName].filter(Boolean).join(" · ") }}</span>
          <span class="ml-auto text-sm font-semibold text-ink-900">{{ money(r.amountCents) }}</span>
        </div>
        <p class="mt-1 text-xs text-ink-500">
          İletilen {{ money(r.doneCents) }} · {{ r.attempts }} deneme · {{ formatDate(r.updatedAt) }}
        </p>
        <p v-if="r.lastError" class="mt-1 text-xs text-red-700">{{ r.lastError }}</p>
        <p v-if="r.note" class="mt-1 text-xs text-ink-600">Not: {{ r.note }}</p>

        <div v-if="r.status === 'failed'" class="mt-3">
          <button type="button" class="btn-secondary text-sm" :disabled="isleniyor[r.refundId]" @click="yenidenDene(r)">Yeniden dene</button>
        </div>
        <div v-if="r.status === 'needs_review' || r.status === 'failed'" class="mt-3 flex flex-wrap items-end gap-2">
          <input
            v-model="notlar[r.refundId]"
            type="text"
            class="field min-w-0 flex-1"
            maxlength="500"
            placeholder="Sağlayıcı panelinde ne görüldü (zorunlu)"
            :aria-label="`${r.orderNumber} için not`"
          />
          <button type="button" class="btn-secondary text-sm" :disabled="isleniyor[r.refundId]" @click="tamamla(r)">Tamamlandı işaretle</button>
        </div>
      </li>
    </ul>
  </div>
</template>
