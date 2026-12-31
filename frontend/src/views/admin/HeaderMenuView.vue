<script setup>
import { computed, onMounted, reactive, ref } from "vue";
import { api } from "../../lib/api";
import { useAuthStore } from "../../stores/auth";
import { useToastStore } from "../../stores/toast";
import { varsayilanMenu, menuYukle } from "../../lib/footerAyari";
import PageHeader from "../../components/PageHeader.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import YuklemeHatasi from "../../components/YuklemeHatasi.vue";
import FormField from "../../components/FormField.vue";
import AlertBox from "../../components/AlertBox.vue";

/*
 * Üst menü (platform). Yalnız site içi yol yazılır (/urunler); sunucu başka
 * her şeyi reddeder. Yayında kayıt yoksa vitrin koddaki varsayılan menüyü
 * gösterir. Kayıt sürüm kilitlidir, geçmişe düşer, yayınlanınca vitrin hemen güncellenir.
 */
const toast = useToastStore();
const auth = useAuthStore();
const loading = ref(true);
const yuklemeHatasi = ref("");
const saving = ref(false);
const kayitVar = ref(false);
const gecmis = ref([]);
const form = reactive({ links: [], status: "draft", version: 0 });
/** Yayındaki kaydı değiştirmek yayın yetkisi ister; editör görür ama kaydedemez. */
const kilitli = computed(() => !auth.canPublish && form.status === "published");

const DURUM = { default: "Varsayılan", draft: "Taslak", published: "Yayında" };
const SIMGELER = [
  { v: "urunler", t: "Ürünler" },
  { v: "magaza", t: "Mağaza" },
  { v: "kargo", t: "Kargo" },
  { v: "sepet", t: "Sepet" },
  { v: "onay", t: "Onay" }
];
const kopya = (o) => JSON.parse(JSON.stringify(o));

async function load() {
  loading.value = true;
  yuklemeHatasi.value = "";
  try {
    const { setting, revisions } = await api.get("/admin/site-settings/header");
    gecmis.value = revisions;
    kayitVar.value = setting.version > 0;
    form.links = kopya(kayitVar.value ? setting.data.links : varsayilanMenu().links);
    Object.assign(form, kayitVar.value ? { status: setting.status, version: setting.version } : { status: "draft", version: 0 });
  } catch (e) {
    yuklemeHatasi.value = e.message || "Üst menü yüklenemedi.";
  } finally {
    loading.value = false;
  }
}

function tasi(i, yon) {
  const j = i + yon;
  if (j < 0 || j >= form.links.length) return;
  [form.links[i], form.links[j]] = [form.links[j], form.links[i]];
}

async function kaydet() {
  saving.value = true;
  try {
    await api.put("/admin/site-settings/header", {
      version: form.version || undefined,
      status: form.status,
      data: { links: form.links }
    });
    toast.success(form.status === "published" ? "Menü yayında." : "Taslak kaydedildi.");
    await load();
    await menuYukle(true);
  } catch (error) {
    toast.error(error.message);
    if ([404, 409].includes(error.status)) await load();
  } finally {
    saving.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div>
    <PageHeader title="Üst menü" description="Sitenin üstündeki ve telefondaki açılır menünün bağlantıları." />
    <LoadingBlock v-if="loading" :rows="4" />
    <YuklemeHatasi v-else-if="yuklemeHatasi" :mesaj="yuklemeHatasi" @tekrar="load" />
    <form v-else class="card form-izgara mt-4 p-5" @submit.prevent="kaydet">
      <p class="tam text-sm text-ink-600">
        Durum: <strong>{{ DURUM[kayitVar ? form.status : "default"] }}</strong>
        <span v-if="kayitVar"> · sürüm {{ form.version }}</span>
      </p>
      <AlertBox tone="info" class="tam">
        Yalnız site içi yol yazılır (<code>/urunler</code>, <code>/magazalar</code>). En fazla 8 bağlantı, en az 1.
        Var olmayan bir yol yazarsanız ziyaretçi “sayfa bulunamadı” görür; yayınlamadan önce vitrinde deneyin.
      </AlertBox>
      <div class="space-y-3">
      <div v-for="(l, i) in form.links" :key="i" class="grid gap-2 sm:grid-cols-[1fr_1.2fr_8rem_auto]">
        <input v-model="l.label" class="field" maxlength="40" placeholder="Etiket" :aria-label="`Etiket ${i + 1}`" required />
        <input v-model="l.href" class="field font-mono text-sm" maxlength="300" placeholder="/urunler" :aria-label="`Adres ${i + 1}`" required />
        <select v-model="l.icon" class="field" :aria-label="`Simge ${i + 1}`">
          <option v-for="s in SIMGELER" :key="s.v" :value="s.v">{{ s.t }}</option>
        </select>
        <span class="flex gap-1">
          <button type="button" class="btn-ghost" aria-label="Yukarı" @click="tasi(i, -1)">↑</button>
          <button type="button" class="btn-ghost" aria-label="Aşağı" @click="tasi(i, 1)">↓</button>
          <button type="button" class="btn-ghost" :disabled="form.links.length < 2" @click="form.links.splice(i, 1)">Sil</button>
        </span>
      </div>
      <button v-if="form.links.length < 8" type="button" class="btn-secondary" @click="form.links.push({ label: '', href: '/', icon: 'urunler' })">
        Bağlantı ekle
      </button>
      </div>
      <div class="space-y-5">
      <FormField id="mn-durum" label="Durum" hint="Taslakta vitrin koddaki varsayılan menüyü göstermeye devam eder.">
        <select id="mn-durum" v-model="form.status" class="field" :disabled="!auth.canPublish">
          <option value="draft">Taslak</option>
          <option value="published">Yayında</option>
        </select>
        <p v-if="!auth.canPublish" class="mt-1 text-xs text-ink-500">
          {{ kilitli ? "Yayındaki içeriği yalnızca sistem yöneticisi değiştirebilir." : "Taslak kaydedersiniz; yayına sistem yöneticisi alır." }}
        </p>
      </FormField>
      <div class="flex gap-2">
        <button type="submit" class="btn-primary" :disabled="saving || kilitli">{{ saving ? "Kaydediliyor…" : "Kaydet" }}</button>
        <button type="button" class="btn-secondary" @click="form.links = kopya(varsayilanMenu().links)">Varsayılanı yükle</button>
      </div>
      <div v-if="gecmis.length">
        <h3 class="text-sm font-semibold text-ink-900">Sürüm geçmişi</h3>
        <ul class="mt-2 divide-y divide-ink-200 text-sm">
          <li v-for="r in gecmis" :key="r.version" class="flex items-center justify-between gap-3 py-2">
            <span class="text-ink-600">Sürüm {{ r.version }} · {{ new Date(r.createdAt).toLocaleString("tr-TR") }} · {{ DURUM[r.status] }}</span>
            <button type="button" class="btn-ghost" @click="form.links = kopya(r.data.links)">Forma yükle</button>
          </li>
        </ul>
      </div>
      </div>
    </form>
  </div>
</template>
