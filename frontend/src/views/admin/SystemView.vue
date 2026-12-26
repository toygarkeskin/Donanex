<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { api, query } from "../../lib/api";
import { formatDate } from "../../lib/format";
import { useToastStore } from "../../stores/toast";
import PageHeader from "../../components/PageHeader.vue";
import StatCard from "../../components/StatCard.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import EmptyState from "../../components/EmptyState.vue";
import PaginationBar from "../../components/PaginationBar.vue";
import AlertBox from "../../components/AlertBox.vue";

/*
 * Sistem izleme: bağımlılıkların sağlığı, worker nabzı, gönderilmeyi
 * bekleyen olaylar, bu API kopyasının son 15 dakikalık istek ölçümleri ve
 * gruplanmış hatalar (API'deki beklenmeyen hatalar + tarayıcı hataları).
 * Durum 30 saniyede bir kendiliğinden yenilenir.
 */
const toast = useToastStore();
const durum = ref(null);
const durumHata = ref("");
const hatalar = ref({ items: [], total: 0, page: 1, pages: 1 });
const hataYukleniyor = ref(true);
const filtre = reactive({ status: "open", source: "", page: 1 });
let zamanlayici = null;

const KAYNAK = { api: "Sunucu", web: "Tarayıcı", worker: "Worker" };

async function durumYukle() {
  try {
    durum.value = await api.get("/admin/system");
    durumHata.value = "";
  } catch (e) {
    durumHata.value = e.message;
  }
}

async function hatalariYukle() {
  hataYukleniyor.value = true;
  try {
    hatalar.value = await api.get(`/admin/system/errors${query(filtre)}`);
  } catch (e) {
    toast.error(e.message);
  } finally {
    hataYukleniyor.value = false;
  }
}

async function coz(h) {
  try {
    const r = await api.post(`/admin/system/errors/${h.fingerprint}/resolve`, {});
    toast.success(r.message);
    await Promise.all([hatalariYukle(), durumYukle()]);
  } catch (e) {
    toast.error(e.message);
  }
}

/* Kuyrukta takılan mesajları yeniden dener; aynı mesaj iki kez işlenmez (sunucu denetler). */
const denenen = ref("");
async function yenidenDene(kuyruk) {
  if (denenen.value) return;
  denenen.value = kuyruk;
  try {
    const r = await api.post(`/admin/system/queues/${encodeURIComponent(kuyruk)}/requeue`, {});
    toast.success(r.message);
    await durumYukle();
  } catch (e) {
    toast.error(e.message);
  } finally {
    denenen.value = "";
  }
}

const sure = (sn) => {
  if (sn === null || sn === undefined) return "—";
  if (sn < 60) return `${sn} sn`;
  if (sn < 3600) return `${Math.round(sn / 60)} dk`;
  if (sn < 172800) return `${Math.round(sn / 3600)} sa`;
  return `${Math.round(sn / 86400)} gün`;
};

const kuyrukTonu = computed(() => {
  const o = durum.value?.outbox;
  if (!o) return "neutral";
  if (o.oldestSeconds > 300) return "bad";
  return o.pending > 0 ? "warn" : "good";
});

watch(
  () => [filtre.status, filtre.source],
  () => {
    filtre.page = 1;
    hatalariYukle();
  }
);
watch(() => filtre.page, hatalariYukle);
onMounted(() => {
  durumYukle();
  hatalariYukle();
  zamanlayici = setInterval(durumYukle, 30000);
});
onBeforeUnmount(() => clearInterval(zamanlayici));
</script>

<template>
  <div class="space-y-6">
    <PageHeader title="Sistem" description="Servislerin sağlığı, istek süreleri ve hatalar. 30 saniyede bir yenilenir." />

    <AlertBox v-if="durumHata" tone="error">{{ durumHata }}</AlertBox>
    <LoadingBlock v-else-if="!durum" :rows="3" />

    <template v-else>
      <AlertBox v-if="durum.problems?.length" tone="error" title="İlgilenilmesi gereken sorunlar">
        <ul class="list-disc space-y-1 pl-5">
          <li v-for="p in durum.problems" :key="p.code"><strong>{{ p.title }}.</strong> {{ p.detail }}</li>
        </ul>
      </AlertBox>

      <div class="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard label="Veritabanı" :value="durum.checks.database ? 'Çalışıyor' : 'Yanıt yok'" :tone="durum.checks.database ? 'good' : 'bad'" />
        <StatCard label="Önbellek (Redis)" :value="durum.checks.cache ? 'Çalışıyor' : 'Yanıt yok'" :tone="durum.checks.cache ? 'good' : 'bad'" />
        <StatCard
          label="Worker"
          :value="durum.checks.worker ? 'Çalışıyor' : 'Yanıt vermiyor'"
          :tone="durum.checks.worker ? 'good' : 'bad'"
          :hint="`son nabız ${sure(durum.worker.lastHeartbeatSeconds)} önce`"
        />
        <StatCard
          label="Bekleyen olay"
          :value="durum.outbox?.pending ?? '—'"
          :tone="kuyrukTonu"
          :hint="durum.outbox?.pending ? `en eskisi ${sure(durum.outbox.oldestSeconds)}` : 'e-posta ve bildirimler gidiyor'"
        />
      </div>

      <AlertBox v-if="durum.outbox?.lastError" tone="warn" title="Olay gönderiminde son hata">
        {{ durum.outbox.lastError }}
      </AlertBox>

      <div class="grid gap-6 xl:grid-cols-2">
        <section v-if="durum.queues !== undefined" class="card p-5" aria-labelledby="kuyruk-baslik">
          <h2 id="kuyruk-baslik" class="text-base font-semibold text-ink-900">Mesaj kuyrukları</h2>
          <p v-if="!durum.queues" class="mt-3 text-sm text-red-700">Kuyruk sunucusuna ulaşılamıyor.</p>
          <ul v-else class="mt-3 divide-y divide-ink-100">
            <li v-for="k in durum.queues" :key="k.name" class="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
              <div>
                <p class="font-medium text-ink-900">{{ k.label }}</p>
                <p class="text-xs text-ink-500">{{ k.waiting }} bekliyor · {{ k.consumers }} dinleyici</p>
              </div>
              <div class="flex items-center gap-3">
                <span :class="k.failed ? 'font-semibold text-red-700' : 'text-ink-500'">{{ k.failed }} işlenemeyen</span>
                <button v-if="k.failed" type="button" class="btn-secondary text-sm" :disabled="Boolean(denenen)" @click="yenidenDene(k.name)">
                  {{ denenen === k.name ? "Deneniyor…" : "Yeniden dene" }}
                </button>
              </div>
            </li>
          </ul>
        </section>

        <section v-if="durum.jobs" class="card p-5" aria-labelledby="is-baslik">
          <h2 id="is-baslik" class="text-base font-semibold text-ink-900">Yedek ve bakım işleri</h2>
          <p v-if="!durum.jobs.length" class="mt-3 text-sm text-ink-500">Henüz kayıt yok; işler ilk kez çalışınca görünür.</p>
          <ul v-else class="mt-3 divide-y divide-ink-100">
            <li v-for="i in durum.jobs" :key="i.name" class="py-3 text-sm">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <p class="font-medium text-ink-900">{{ i.label }}</p>
                <p :class="i.stale || i.consecutiveFailures ? 'font-semibold text-red-700' : 'text-ink-500'">
                  {{ i.neverSucceeded ? "henüz başarılı olmadı" : `son başarı ${sure(i.minutesSinceSuccess * 60)} önce` }}
                </p>
              </div>
              <p v-if="i.lastError" class="mt-1 break-words text-xs text-red-700">{{ i.lastError }}</p>
            </li>
          </ul>
        </section>
      </div>

      <section class="card p-5" aria-labelledby="olcum-baslik">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="olcum-baslik" class="text-base font-semibold text-ink-900">İstek süreleri (son {{ durum.metrics.windowMinutes }} dk)</h2>
          <p class="text-xs text-ink-500">
            {{ durum.metrics.instance }} · {{ durum.metrics.totalRequests }} istek · {{ durum.metrics.serverErrors }} sunucu hatası ·
            {{ durum.metrics.memoryMb }} MB · açık {{ sure(durum.metrics.uptimeSeconds) }}
          </p>
        </div>
        <p v-if="!durum.metrics.routes.length" class="mt-3 text-sm text-ink-500">Henüz ölçüm yok.</p>
        <div v-else class="table-wrap mt-3">
          <table class="table">
            <thead>
              <tr>
                <th>Uç</th>
                <th class="text-right">İstek</th>
                <th class="text-right">Hata</th>
                <th class="text-right">p50</th>
                <th class="text-right">p95</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in durum.metrics.routes" :key="r.route">
                <td class="max-w-xs truncate font-mono text-xs">{{ r.route }}</td>
                <td class="text-right">{{ r.count }}</td>
                <td class="text-right" :class="r.serverErrors ? 'font-semibold text-red-700' : 'text-ink-500'">
                  {{ r.serverErrors }}<span class="text-ink-400"> / {{ r.clientErrors }}</span>
                </td>
                <td class="text-right">{{ r.p50 }} ms</td>
                <td class="text-right" :class="r.p95 > 1000 ? 'font-semibold text-amber-700' : ''">{{ r.p95 }} ms</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-2 text-xs text-ink-500">Hata sütunu: sunucu (5xx) / istemci (4xx). Ölçüm bu API kopyasına ait; ayrıntılı geçmiş Seq günlüğünde.</p>
      </section>
    </template>

    <section class="space-y-3" aria-labelledby="hata-baslik">
      <div class="flex flex-wrap items-center gap-3">
        <h2 id="hata-baslik" class="text-base font-semibold text-ink-900">
          Hatalar<span v-if="durum?.errors" class="ml-1 text-sm font-normal text-ink-500">({{ durum.errors.open }} açık, son 24 saatte {{ durum.errors.last24h }})</span>
        </h2>
        <select v-model="filtre.status" class="field ml-auto w-auto" aria-label="Durum">
          <option value="open">Açık</option>
          <option value="resolved">Çözülen</option>
          <option value="all">Hepsi</option>
        </select>
        <select v-model="filtre.source" class="field w-auto" aria-label="Kaynak">
          <option value="">Bütün kaynaklar</option>
          <option v-for="(ad, k) in KAYNAK" :key="k" :value="k">{{ ad }}</option>
        </select>
      </div>

      <LoadingBlock v-if="hataYukleniyor" :rows="3" />
      <EmptyState v-else-if="!hatalar.items.length" title="Hata yok" description="Kayıtlı bir hata görünmüyor." icon="onay" />
      <template v-else>
        <ul class="card divide-y divide-ink-100">
          <li v-for="h in hatalar.items" :key="h.fingerprint" class="flex flex-col gap-2 p-4 sm:flex-row sm:items-start">
            <div class="min-w-0 flex-1">
              <p class="flex flex-wrap items-center gap-2 text-xs">
                <span class="rounded-full bg-ink-100 px-2 py-0.5 font-semibold text-ink-700">{{ KAYNAK[h.source] || h.source }}</span>
                <span v-if="h.status" class="font-mono text-ink-500">{{ h.status }}</span>
                <span class="font-semibold text-ink-900">{{ h.count }} kez</span>
                <span v-if="h.resolvedAt" class="text-emerald-700">çözüldü</span>
              </p>
              <p class="mt-1 break-words font-mono text-sm text-ink-900">{{ h.message }}</p>
              <p class="mt-0.5 text-xs text-ink-500">
                {{ h.path || "yol yok" }} · ilk {{ formatDate(h.firstSeen) }} · son {{ formatDate(h.lastSeen) }}
                <template v-if="h.lastRequestId"> · istek {{ h.lastRequestId }}</template>
              </p>
            </div>
            <button v-if="!h.resolvedAt" type="button" class="btn-secondary shrink-0 text-sm" @click="coz(h)">Çözüldü</button>
          </li>
        </ul>
        <PaginationBar :page="hatalar.page" :pages="hatalar.pages" :total="hatalar.total" unit="hata" @change="(n) => (filtre.page = n)" />
      </template>
    </section>
  </div>
</template>
