<script setup>
import { onMounted, reactive, ref } from "vue";
import { api } from "../../lib/api";
import { useToastStore } from "../../stores/toast";
import { BILGI_SAYFALARI } from "../../content/bilgiSayfalari";
import { bolumleriMetneCevir } from "../../lib/sayfaMetni";
import { sssAyristir, sssMetneCevir } from "../../lib/sssMetni";
import PageHeader from "../../components/PageHeader.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import FormField from "../../components/FormField.vue";
import AlertBox from "../../components/AlertBox.vue";

/*
 * Bilgilendirme sayfaları (platform). Adresler sabit; metin düz yazı olarak
 * girilir (HTML değil). Kayıt yoksa ya da taslaksa vitrin koddaki varsayılan
 * metni gösterir. Her kayıt geçmişe düşer; eski sürüm forma geri yüklenip
 * yeni sürüm olarak kaydedilebilir.
 */
const toast = useToastStore();
const items = ref([]);
const loading = ref(true);
const saving = ref(false);
const editing = ref(null); // null = liste; { slug }
const gecmis = ref([]);
const form = reactive({ title: "", description: "", body: "", status: "draft", version: 0 });
// SSS: soru-cevap listesi olarak düzenlenir (kayıtta sayfa metnine çevrilir). Liste biçimine uymayan metin ham düzenlenir.
const sssListe = ref(null);

function sssHazirla() {
  if (editing.value?.slug !== "sss") return (sssListe.value = null);
  const { ok, sorular } = sssAyristir(form.body);
  sssListe.value = ok ? sorular : null;
}
const tasi = (i, yon) => {
  const j = i + yon;
  if (j < 0 || j >= sssListe.value.length) return;
  [sssListe.value[i], sssListe.value[j]] = [sssListe.value[j], sssListe.value[i]];
};

const DURUM = { default: "Varsayılan metin", draft: "Taslak", published: "Yayında" };

function varsayilanBaslik(slug) {
  return BILGI_SAYFALARI[slug]?.baslik ?? slug;
}

async function load() {
  loading.value = true;
  try {
    items.value = (await api.get("/admin/pages")).items;
  } finally {
    loading.value = false;
  }
}

async function duzenle(slug) {
  const { page, revisions } = await api.get(`/admin/pages/${slug}`);
  const varsayilan = BILGI_SAYFALARI[slug];
  gecmis.value = revisions;
  if (page.version === 0) {
    // Kayıt yok: koddaki metin başlangıç olarak forma konur; yayınlanana kadar vitrin değişmez.
    Object.assign(form, {
      title: varsayilan?.baslik ?? slug,
      description: varsayilan?.aciklama ?? "",
      body: bolumleriMetneCevir(varsayilan?.bolumler),
      status: "draft",
      version: 0
    });
  } else {
    Object.assign(form, { title: page.title, description: page.description, body: page.body, status: page.status, version: page.version });
  }
  editing.value = { slug, ornek: Boolean(varsayilan?.ornekMetin) };
  sssHazirla();
}

function surumuYukle(r) {
  Object.assign(form, { title: r.title, description: r.description, body: r.body });
  sssHazirla();
  toast.success(`Sürüm ${r.version} forma yüklendi; kaydedince yeni sürüm olur.`);
}

async function kaydet() {
  if (sssListe.value) {
    if (!sssListe.value.length || sssListe.value.some((s) => !s.soru.trim() || !s.cevap.trim())) {
      return toast.error("Her sorunun metni ve cevabı dolu olmalı; en az bir soru gerekir.");
    }
    form.body = sssMetneCevir(sssListe.value);
  }
  saving.value = true;
  try {
    await api.put(`/admin/pages/${editing.value.slug}`, {
      version: form.version || undefined,
      title: form.title,
      description: form.description,
      body: form.body,
      status: form.status
    });
    toast.success(form.status === "published" ? "Sayfa yayında." : "Taslak kaydedildi.");
    editing.value = null;
    await load();
  } catch (error) {
    toast.error(error.message);
    if (/değiştirildi|bulunamadı/.test(error.message)) {
      editing.value = null;
      await load();
    }
  } finally {
    saving.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div>
    <PageHeader title="Sayfalar" description="Hakkımızda, KVKK, SSS gibi bilgilendirme sayfalarının metni." />

    <form v-if="editing" class="card mt-4 max-w-3xl space-y-4 p-5" @submit.prevent="kaydet">
      <h2 class="text-base font-semibold text-ink-900">{{ varsayilanBaslik(editing.slug) }}</h2>
      <p class="text-xs text-ink-500">Adres: /{{ editing.slug }} (değişmez)</p>
      <AlertBox v-if="editing.ornek" tone="warn">
        Koddaki varsayılan metin örnektir. Hukuki sayfalarda (KVKK, gizlilik, çerez, mesafeli satış, iptal-iade) gerçek
        şirket bilgilerini ve hukuki metni sorumlu kişi girmelidir; yayınlamadan önce hukuk danışmanından geçirin.
      </AlertBox>
      <FormField id="sy-baslik" label="Başlık" required>
        <input id="sy-baslik" v-model="form.title" class="field" maxlength="120" required />
      </FormField>
      <FormField id="sy-acik" label="Kısa açıklama" hint="Arama sonuçlarında ve sekme açıklamasında görünür. En fazla 300 karakter.">
        <textarea id="sy-acik" v-model="form.description" class="field" rows="2" maxlength="300" />
      </FormField>
      <fieldset v-if="sssListe" class="space-y-3">
        <legend class="text-sm font-semibold text-ink-900">Sorular ve cevaplar</legend>
        <p class="text-xs text-ink-500">
          Sıra, listedeki sıradır. Cevapta boş satır yeni paragraf, “- ” ile başlayan satır madde olur. HTML yazılamaz.
          Sayfadaki arama motoru soru-cevap verisi bu listeden üretilir.
        </p>
        <div v-for="(s, i) in sssListe" :key="i" class="space-y-2 rounded-lg border border-ink-200 p-3">
          <div class="flex gap-2">
            <input v-model="s.soru" class="field" maxlength="200" :placeholder="`Soru ${i + 1}`" :aria-label="`Soru ${i + 1}`" required />
            <button type="button" class="btn-ghost" aria-label="Yukarı" @click="tasi(i, -1)">↑</button>
            <button type="button" class="btn-ghost" aria-label="Aşağı" @click="tasi(i, 1)">↓</button>
            <button type="button" class="btn-ghost" @click="sssListe.splice(i, 1)">Sil</button>
          </div>
          <textarea v-model="s.cevap" class="field" rows="4" maxlength="3000" :aria-label="`Cevap ${i + 1}`" required />
        </div>
        <button type="button" class="btn-secondary" @click="sssListe.push({ soru: '', cevap: '' })">Soru ekle</button>
      </fieldset>
      <FormField
        v-else
        id="sy-metin"
        label="Sayfa metni"
        hint="Boş satır yeni paragraf açar. “## ” ile başlayan satır ara başlık, “- ” ile başlayan satırlar madde olur. HTML yazılamaz."
        required
      >
        <textarea id="sy-metin" v-model="form.body" class="field font-mono text-sm" rows="18" maxlength="30000" required />
      </FormField>
      <FormField id="sy-durum" label="Durum" hint="Taslakta vitrin koddaki varsayılan metni göstermeye devam eder.">
        <select id="sy-durum" v-model="form.status" class="field">
          <option value="draft">Taslak</option>
          <option value="published">Yayında</option>
        </select>
      </FormField>
      <div class="flex gap-2">
        <button type="submit" class="btn-primary" :disabled="saving">{{ saving ? "Kaydediliyor…" : "Kaydet" }}</button>
        <button type="button" class="btn-secondary" @click="editing = null">Vazgeç</button>
      </div>

      <div v-if="gecmis.length">
        <h3 class="text-sm font-semibold text-ink-900">Sürüm geçmişi</h3>
        <ul class="mt-2 divide-y divide-ink-200 text-sm">
          <li v-for="r in gecmis" :key="r.version" class="flex items-center justify-between gap-3 py-2">
            <span class="text-ink-600">
              Sürüm {{ r.version }} · {{ new Date(r.createdAt).toLocaleString("tr-TR") }} · {{ DURUM[r.status] }}
            </span>
            <button type="button" class="btn-ghost" @click="surumuYukle(r)">Forma yükle</button>
          </li>
        </ul>
      </div>
    </form>

    <LoadingBlock v-else-if="loading" :rows="5" />
    <div v-else class="table-wrap mt-4">
      <table class="table">
        <thead>
          <tr>
            <th>Sayfa</th>
            <th>Durum</th>
            <th>Son değişiklik</th>
            <th><span class="sr-only">İşlem</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="s in items" :key="s.slug">
            <td>
              <p class="font-medium text-ink-900">{{ varsayilanBaslik(s.slug) }}</p>
              <p class="text-xs text-ink-500">/{{ s.slug }}</p>
            </td>
            <td>{{ DURUM[s.status] ?? s.status }}</td>
            <td class="text-ink-600">{{ s.updatedAt ? new Date(s.updatedAt).toLocaleString("tr-TR") : "—" }}</td>
            <td class="text-right">
              <button type="button" class="btn-secondary" @click="duzenle(s.slug)">Düzenle</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
