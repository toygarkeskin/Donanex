<script setup>
import { computed, onMounted, reactive, ref, watch } from "vue";
import { api, query } from "../lib/api";
import { formatDate } from "../lib/format";
import { useAuthStore } from "../stores/auth";
import { useToastStore } from "../stores/toast";
import PageHeader from "./PageHeader.vue";
import FormField from "./FormField.vue";
import LoadingBlock from "./LoadingBlock.vue";
import EmptyState from "./EmptyState.vue";
import AlertBox from "./AlertBox.vue";
import ConfirmDialog from "./ConfirmDialog.vue";
import PaginationBar from "./PaginationBar.vue";

/*
 * Medya kütüphanesi (admin ve mağaza panelinde ORTAK).
 *
 * `base` kapsamı belirler: "/admin/media" (platform) ya da
 * "/stores/<id>/media" (mağaza). Yetki kararını sunucu verir; buradaki
 * "yükle / düzenle / arşivle" düğmeleri yalnızca kolaylıktır.
 *
 * Güvenlik: dosyanın türünü/boyutunu tarayıcıda da önden denetleriz (hızlı
 * geri bildirim için), ama sunucu hiçbirine güvenmeden baytlardan doğrular.
 * SVG kabul edilmez.
 */
const props = defineProps({
  base: { type: String, required: true },
  title: { type: String, default: "Medya kütüphanesi" },
  description: { type: String, default: "Görselleri bir kez yükleyin; marka, ürün ve vitrin alanlarında tekrar kullanın." }
});

const toast = useToastStore();
const auth = useAuthStore();

const MAX_MB = 5;
const RIGHTS = [
  { value: "unknown", label: "Bilinmiyor (yayına çıkmaz)" },
  { value: "owned", label: "Bize ait" },
  { value: "licensed", label: "Lisanslı" },
  { value: "permission", label: "İzinle kullanılıyor" }
];

const result = ref({ items: [], total: 0, page: 1, pages: 1 });
const loading = ref(true);
const loadError = ref("");
const filters = reactive({ q: "", etiket: "", arsiv: false, yayinlanabilir: "", sayfa: 1 });

const upload = reactive({ file: null, altText: "", tags: "", source: "", rightsStatus: "unknown" });
const uploadError = ref("");
const uploading = ref(false);
const fileInput = ref(null);

const selected = ref(null);
const draft = reactive({ altText: "", tags: "", source: "", rightsStatus: "unknown" });
const usage = ref([]);
const usageLoading = ref(false);
const saving = ref(false);
const archiving = ref(false);
const confirmArchive = ref(false);

async function load() {
  loading.value = true;
  loadError.value = "";
  try {
    result.value = await api.get(
      `${props.base}${query({
        q: filters.q,
        etiket: filters.etiket,
        arsiv: filters.arsiv ? "1" : "",
        yayinlanabilir: filters.yayinlanabilir,
        sayfa: filters.sayfa
      })}`
    );
  } catch (error) {
    loadError.value = error.message;
  } finally {
    loading.value = false;
  }
}

function onFile(event) {
  uploadError.value = "";
  const file = event.target.files?.[0] ?? null;
  upload.file = null;
  if (!file) return;
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
    uploadError.value = "Yalnızca PNG, JPEG ve WebP yüklenebilir (SVG kabul edilmez).";
    event.target.value = "";
    return;
  }
  if (file.size > MAX_MB * 1024 * 1024) {
    uploadError.value = `Görsel en fazla ${MAX_MB} MB olabilir.`;
    event.target.value = "";
    return;
  }
  upload.file = file;
}

async function submitUpload() {
  if (!upload.file) {
    uploadError.value = "Önce bir görsel seçin.";
    return;
  }
  uploading.value = true;
  uploadError.value = "";
  try {
    const sonuc = await api(props.base, {
      method: "POST",
      raw: upload.file,
      headers: {
        "Content-Type": upload.file.type,
        "X-Dosya-Adi": encodeURIComponent(upload.file.name),
        "X-Alt-Metin": encodeURIComponent(upload.altText),
        "X-Etiketler": encodeURIComponent(upload.tags),
        "X-Kaynak": encodeURIComponent(upload.source),
        "X-Hak-Durumu": upload.rightsStatus
      }
    });
    toast.success(sonuc.message);
    Object.assign(upload, { file: null, altText: "", tags: "", source: "", rightsStatus: "unknown" });
    if (fileInput.value) fileInput.value.value = "";
    filters.sayfa = 1;
    await load();
    select(sonuc.media);
  } catch (error) {
    uploadError.value = error.message;
  } finally {
    uploading.value = false;
  }
}

async function select(media) {
  selected.value = media;
  Object.assign(draft, {
    altText: media.altText,
    tags: (media.tags ?? []).join(", "),
    source: media.source,
    rightsStatus: media.rightsStatus
  });
  usage.value = [];
  usageLoading.value = true;
  try {
    usage.value = (await api.get(`${props.base}/${media.id}/usage`)).usage;
  } catch (error) {
    toast.error(error.message);
  } finally {
    usageLoading.value = false;
  }
}

async function saveMeta() {
  saving.value = true;
  try {
    const sonuc = await api.patch(`${props.base}/${selected.value.id}`, {
      altText: draft.altText,
      tags: draft.tags,
      source: draft.source,
      rightsStatus: draft.rightsStatus
    });
    toast.success(sonuc.message);
    selected.value = sonuc.media;
    await load();
  } catch (error) {
    toast.error(error.message);
  } finally {
    saving.value = false;
  }
}

async function archive() {
  archiving.value = true;
  try {
    const sonuc = await api.post(`${props.base}/${selected.value.id}/archive`);
    toast.success(sonuc.message);
    selected.value = null;
    await load();
  } catch (error) {
    // Kullanımdaki medya arşivlenemez: sunucunun açıklaması aynen gösterilir.
    toast.error(error.message);
  } finally {
    archiving.value = false;
    confirmArchive.value = false;
  }
}

const sizeText = (bytes) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`);
const isArchived = computed(() => Boolean(selected.value?.archivedAt));
const usageLabel = { product: "Ürün", brand: "Marka", store: "Mağaza", category: "Kategori", banner: "Banner" };

let timer;
watch(
  () => [filters.q, filters.etiket],
  () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      filters.sayfa = 1;
      load();
    }, 300);
  }
);
watch(
  () => [filters.arsiv, filters.yayinlanabilir],
  () => {
    filters.sayfa = 1;
    selected.value = null;
    load();
  }
);
onMounted(load);
</script>

<template>
  <div>
    <PageHeader :title="title" :description="description" />

    <form class="card mb-6 space-y-4 p-5" @submit.prevent="submitUpload">
      <h2 class="font-semibold text-ink-800">Görsel yükle</h2>
      <div class="grid gap-4 md:grid-cols-2">
        <FormField id="medya-dosya" label="Görsel (PNG, JPEG, WebP · en fazla 5 MB)" required>
          <input
            id="medya-dosya"
            ref="fileInput"
            type="file"
            class="field"
            accept="image/png,image/jpeg,image/webp"
            @change="onFile"
          />
        </FormField>
        <FormField id="medya-alt" label="Alt metin" hint="Görseli görmeyenler için kısa açıklama.">
          <input id="medya-alt" v-model="upload.altText" class="field" maxlength="250" />
        </FormField>
        <FormField id="medya-etiket" label="Etiketler" hint="Virgülle ayırın (en fazla 10).">
          <input id="medya-etiket" v-model="upload.tags" class="field" />
        </FormField>
        <FormField id="medya-kaynak" label="Kaynak / lisans notu" hint="Kaynağı bilinmeyen görsel yayına çıkmaz.">
          <input id="medya-kaynak" v-model="upload.source" class="field" maxlength="200" />
        </FormField>
        <FormField id="medya-hak" label="Kullanım hakkı">
          <select id="medya-hak" v-model="upload.rightsStatus" class="field">
            <option v-for="r in RIGHTS" :key="r.value" :value="r.value">{{ r.label }}</option>
          </select>
        </FormField>
      </div>
      <AlertBox v-if="uploadError" tone="error">{{ uploadError }}</AlertBox>
      <button type="submit" class="btn-primary" :disabled="uploading">
        {{ uploading ? "Yükleniyor…" : "Yükle" }}
      </button>
    </form>

    <div class="mb-4 flex flex-wrap items-end gap-3">
      <div class="min-w-52 flex-1">
        <label class="sr-only" for="medya-ara">Ara</label>
        <input id="medya-ara" v-model="filters.q" class="field" placeholder="Dosya adı, alt metin ya da kaynak ara" />
      </div>
      <div class="w-40">
        <label class="sr-only" for="medya-etiket-filtre">Etiket</label>
        <input id="medya-etiket-filtre" v-model="filters.etiket" class="field" placeholder="Etiket" />
      </div>
      <div class="w-48">
        <label class="sr-only" for="medya-yayin">Yayın durumu</label>
        <select id="medya-yayin" v-model="filters.yayinlanabilir" class="field">
          <option value="">Tümü</option>
          <option value="1">Yayınlanabilir</option>
          <option value="0">Hakkı belirsiz</option>
        </select>
      </div>
      <label class="flex items-center gap-2 text-sm text-ink-600">
        <input v-model="filters.arsiv" type="checkbox" /> Arşivdekiler
      </label>
    </div>

    <AlertBox v-if="loadError" tone="error" class="mb-4">
      {{ loadError }}
      <button type="button" class="btn-ghost ml-2 text-xs" @click="load">Tekrar dene</button>
    </AlertBox>

    <div class="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <div>
        <LoadingBlock v-if="loading" :rows="3" />
        <EmptyState
          v-else-if="!loadError && result.items.length === 0"
          :title="filters.arsiv ? 'Arşivde görsel yok' : 'Henüz görsel yok'"
          :description="filters.arsiv ? '' : 'Yukarıdaki formdan ilk görselinizi yükleyin.'"
          icon="urunler"
        />
        <ul v-else-if="!loadError" class="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
          <li v-for="media in result.items" :key="media.id">
            <button
              type="button"
              class="card block w-full overflow-hidden text-left transition focus-visible:ring-2"
              :class="selected?.id === media.id ? 'ring-2 ring-brand-500' : ''"
              :aria-label="`${media.originalName} seç`"
              @click="select(media)"
            >
              <img
                :src="media.url"
                :alt="media.altText || media.originalName"
                class="aspect-square w-full bg-ink-100 object-contain"
                loading="lazy"
              />
              <span class="block truncate px-2 pt-1.5 text-xs font-medium text-ink-800">{{ media.originalName }}</span>
              <span class="block px-2 pb-2 text-[11px]" :class="media.publishable ? 'text-emerald-700' : 'text-amber-700'">
                {{ media.publishable ? "Yayınlanabilir" : "Hakkı belirsiz" }}
              </span>
            </button>
          </li>
        </ul>
        <PaginationBar
          :page="result.page"
          :pages="result.pages"
          :total="result.total"
          unit="görsel"
          @change="(p) => { filters.sayfa = p; load(); }"
        />
      </div>

      <aside v-if="selected" class="card h-fit space-y-4 p-4" aria-label="Görsel ayrıntısı">
        <img
          :src="selected.url"
          :alt="selected.altText || selected.originalName"
          class="max-h-56 w-full rounded-lg bg-ink-100 object-contain"
        />
        <dl class="space-y-1 text-xs text-ink-600">
          <div><dt class="inline font-medium">Ad:</dt> <dd class="inline">{{ selected.originalName }}</dd></div>
          <div>
            <dt class="inline font-medium">Ölçü:</dt>
            <dd class="inline">{{ selected.width }}×{{ selected.height }} · {{ sizeText(selected.sizeBytes) }}</dd>
          </div>
          <div><dt class="inline font-medium">Tür:</dt> <dd class="inline">{{ selected.mimeType }}</dd></div>
          <div><dt class="inline font-medium">Yüklenme:</dt> <dd class="inline">{{ formatDate(selected.createdAt) }}</dd></div>
          <div><dt class="inline font-medium">Adres:</dt> <dd class="inline break-all">{{ selected.url }}</dd></div>
        </dl>

        <form v-if="!isArchived" class="space-y-3" @submit.prevent="saveMeta">
          <FormField id="d-alt" label="Alt metin">
            <input id="d-alt" v-model="draft.altText" class="field" maxlength="250" />
          </FormField>
          <FormField id="d-etiket" label="Etiketler">
            <input id="d-etiket" v-model="draft.tags" class="field" />
          </FormField>
          <FormField id="d-kaynak" label="Kaynak / lisans notu">
            <input id="d-kaynak" v-model="draft.source" class="field" maxlength="200" />
          </FormField>
          <FormField id="d-hak" label="Kullanım hakkı">
            <select id="d-hak" v-model="draft.rightsStatus" class="field">
              <option v-for="r in RIGHTS" :key="r.value" :value="r.value">{{ r.label }}</option>
            </select>
          </FormField>
          <AlertBox v-if="!selected.publishable" tone="warn">
            Kaynak notu ve kullanım hakkı birlikte bilinmeden bu görsel yayına çıkamaz.
          </AlertBox>
          <div class="flex gap-2">
            <button type="submit" class="btn-primary" :disabled="saving">{{ saving ? "Kaydediliyor…" : "Kaydet" }}</button>
            <button v-if="!auth.isContentEditor || base !== '/admin/media'" type="button" class="btn-ghost text-red-600" @click="confirmArchive = true">Arşivle</button>
          </div>
        </form>
        <AlertBox v-else tone="info">Bu görsel arşivde; düzenlenemez.</AlertBox>

        <section aria-label="Kullanım yerleri">
          <h3 class="mb-1 text-sm font-semibold text-ink-800">Kullanıldığı yerler</h3>
          <LoadingBlock v-if="usageLoading" :rows="1" />
          <p v-else-if="usage.length === 0" class="text-xs text-ink-500">Henüz hiçbir yerde kullanılmıyor.</p>
          <ul v-else class="space-y-1 text-xs text-ink-700">
            <li v-for="(u, i) in usage" :key="`${u.kind}-${u.id}-${i}`">
              <span class="font-medium">{{ usageLabel[u.kind] ?? u.kind }}:</span> {{ u.name }}
              <span class="text-ink-500">({{ u.field }})</span>
            </li>
          </ul>
        </section>
      </aside>
    </div>

    <ConfirmDialog
      :open="confirmArchive"
      title="Görsel arşivlensin mi?"
      message="Arşivlenen görsel listeden kalkar; dosya silinmez. Bir yerde kullanılıyorsa arşivlenemez."
      confirm-label="Arşivle"
      @confirm="archive"
      @cancel="confirmArchive = false"
    />
  </div>
</template>
