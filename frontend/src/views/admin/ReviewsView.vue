<script setup>
import { onMounted, reactive, ref } from "vue";
import { api, query } from "../../lib/api";
import { formatDate } from "../../lib/format";
import { useToastStore } from "../../stores/toast";
import PageHeader from "../../components/PageHeader.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import EmptyState from "../../components/EmptyState.vue";
import PaginationBar from "../../components/PaginationBar.vue";
import FormField from "../../components/FormField.vue";
import YildizPuan from "../../components/YildizPuan.vue";
import ConfirmDialog from "../../components/ConfirmDialog.vue";

/* Yorum moderasyonu: durum süzgeci, gerekçeli reddet/gizle, yayına al. */
const toast = useToastStore();

const DURUMLAR = {
  published: "Yayında",
  reported: "Raporlandı",
  hidden: "Gizli",
  rejected: "Reddedildi",
  pending: "Bekliyor"
};
const GEREKCELER = {
  spam: "Spam",
  personal_data: "Kişisel veri",
  abuse: "Hakaret",
  illegal: "Hukuka aykırı",
  policy: "Politika ihlali"
};

const result = ref({ items: [], total: 0, page: 1, pages: 1 });
const loading = ref(true);
const error = ref("");
const filters = reactive({ status: "reported", page: 1 });
const selected = ref(null);
const karar = reactive({ reason: "", saving: false });

async function load() {
  loading.value = true;
  error.value = "";
  try {
    result.value = await api.get(`/admin/reviews${query(filters)}`);
  } catch (e) {
    error.value = e.message || "Yorumlar yüklenemedi.";
  } finally {
    loading.value = false;
  }
}

function sec(yorum) {
  selected.value = yorum;
  karar.reason = "";
}

const redOnayi = ref(false);

// Reddedilen yorum geri açılamaz: gerekçe seçildikten sonra ayrıca onay ister.
function reddetIste() {
  if (!karar.reason) {
    toast.error("Reddetmek ya da gizlemek için bir gerekçe seçin.");
    return;
  }
  redOnayi.value = true;
}

async function uygula(action) {
  redOnayi.value = false;
  if (karar.saving) return;
  if ((action === "reject" || action === "hide") && !karar.reason) {
    toast.error("Reddetmek ya da gizlemek için bir gerekçe seçin.");
    return;
  }
  karar.saving = true;
  try {
    const sonuc = await api.post(`/admin/reviews/${selected.value.id}/moderate`, {
      action,
      reason: action === "publish" ? undefined : karar.reason
    });
    toast.success(sonuc.message || "Yorum durumu güncellendi.");
    selected.value = null;
    await load();
  } catch (e) {
    toast.error(e.message);
  } finally {
    karar.saving = false;
  }
}

onMounted(load);
</script>

<template>
  <div>
    <PageHeader title="Yorum moderasyonu" description="Raporlanan ve tüm ürün yorumları. Düşük puan tek başına gerekçe değildir." />

    <div class="mb-4 flex flex-wrap gap-3">
      <select v-model="filters.status" class="field w-auto" aria-label="Durum" @change="filters.page = 1; selected = null; load()">
        <option value="">Tüm durumlar</option>
        <option v-for="(etiket, key) in DURUMLAR" :key="key" :value="key">{{ etiket }}</option>
      </select>
    </div>

    <LoadingBlock v-if="loading" :rows="3" />
    <div v-else-if="error" class="card p-6 text-center text-sm text-red-700" role="alert">
      {{ error }}
      <button type="button" class="btn-secondary ml-3" @click="load">Yeniden dene</button>
    </div>
    <EmptyState v-else-if="!result.items.length" title="Bu süzgeçte yorum yok" icon="destek" />

    <div v-else class="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
      <div>
        <ul class="space-y-3">
          <li
            v-for="yorum in result.items"
            :key="yorum.id"
            class="card cursor-pointer p-4 hover:bg-ink-50"
            :class="{ 'ring-2 ring-brand-300': selected?.id === yorum.id }"
            @click="sec(yorum)"
          >
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
              <YildizPuan :puan="yorum.rating" :boyut="14" />
              <!-- Gerçek düğme: klavye ve ekran okuyucu için; kartın fare tıklaması duruyor (.stop çift işlemi önler). -->
              <button
                type="button"
                class="text-sm font-semibold text-ink-800 hover:underline focus-visible:underline"
                :aria-label="`Yorumu incele: ${yorum.authorName}`"
                :aria-current="selected?.id === yorum.id ? 'true' : undefined"
                @click.stop="sec(yorum)"
              >
                {{ yorum.authorName }}
              </button>
              <span class="rounded-full bg-ink-100 px-2 py-0.5 text-[11px] font-semibold text-ink-700">
                {{ DURUMLAR[yorum.status] || yorum.status }}
              </span>
              <span v-if="yorum.reportCount" class="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                {{ yorum.reportCount }} rapor · {{ GEREKCELER[yorum.lastReportReason] || yorum.lastReportReason }}
              </span>
              <span class="ml-auto text-xs text-ink-400">{{ formatDate(yorum.createdAt, false) }}</span>
            </div>
            <p class="mt-1 text-xs text-ink-500">{{ yorum.productName }} · {{ yorum.storeName }}</p>
            <p class="mt-2 line-clamp-3 whitespace-pre-line text-sm text-ink-700">{{ yorum.body }}</p>
            <p v-if="yorum.moderationReason" class="mt-2 text-xs text-ink-500">
              Son karar gerekçesi: {{ GEREKCELER[yorum.moderationReason] || yorum.moderationReason }}
            </p>
          </li>
        </ul>
        <PaginationBar
          :page="result.page"
          :pages="result.pages"
          :total="result.total"
          unit="yorum"
          @change="(next) => { filters.page = next; load(); }"
        />
      </div>

      <aside v-if="selected" class="card h-fit p-5">
        <h2 class="text-base font-semibold text-ink-900">Karar ver</h2>
        <p class="mt-1 text-xs text-ink-500">{{ selected.productName }} · {{ DURUMLAR[selected.status] }}</p>
        <p class="mt-3 whitespace-pre-line rounded-lg bg-ink-50 p-3 text-sm text-ink-700">{{ selected.body }}</p>

        <form class="mt-4 space-y-3" @submit.prevent>
          <FormField id="reason" label="Gerekçe" hint="Reddetmek ve gizlemek için zorunlu; yayına almak için gerekmez.">
            <select id="reason" v-model="karar.reason" class="field">
              <option value="">Seçin…</option>
              <option v-for="(etiket, key) in GEREKCELER" :key="key" :value="key">{{ etiket }}</option>
            </select>
          </FormField>
          <div class="grid grid-cols-2 gap-2">
            <button type="button" class="btn-secondary" :disabled="karar.saving" @click="uygula('hide')">Gizle</button>
            <button type="button" class="btn-secondary" :disabled="karar.saving" @click="reddetIste">Reddet</button>
          </div>
          <button type="button" class="btn-primary w-full" :disabled="karar.saving" @click="uygula('publish')">
            {{ selected.status === "reported" ? "Raporu reddet, yayında kalsın" : "Yayına al" }}
          </button>
          <p class="text-xs text-ink-500">Reddedilen yorum geri açılamaz. Yorum sahibine bildirim gider.</p>
        </form>
      </aside>
    </div>

    <ConfirmDialog
      :open="redOnayi"
      :busy="karar.saving"
      title="Yorum reddedilsin mi?"
      message="Reddedilen yorum geri açılamaz. Yorum sahibine bildirim gider."
      confirm-label="Reddet"
      @confirm="uygula('reject')"
      @cancel="redOnayi = false"
    />
  </div>
</template>
