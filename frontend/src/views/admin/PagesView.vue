<script setup>
import { computed, onMounted, reactive, ref } from "vue";
import { api } from "../../lib/api";
import { useAuthStore } from "../../stores/auth";
import { useToastStore } from "../../stores/toast";
import { BILGI_SAYFALARI } from "../../content/bilgiSayfalari";
import { bolumleriMetneCevir } from "../../lib/sayfaMetni";
import { sssAyristir, sssMetneCevir } from "../../lib/sssMetni";
import PageHeader from "../../components/PageHeader.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import YuklemeHatasi from "../../components/YuklemeHatasi.vue";
import FormField from "../../components/FormField.vue";
import AlertBox from "../../components/AlertBox.vue";

/*
 * Bilgilendirme sayfaları (platform). Dokuz sabit adres koddadır; "Yeni sayfa"
 * ile /sayfa/<adres> altında ek sayfa açılır (karar 95). Metin düz yazı olarak
 * girilir (HTML değil). Kayıt yoksa ya da taslaksa vitrin koddaki varsayılan
 * metni gösterir. Her kayıt geçmişe düşer; eski sürüm forma geri yüklenip
 * yeni sürüm olarak kaydedilebilir.
 */
const toast = useToastStore();
const auth = useAuthStore();
const items = ref([]);
const loading = ref(true);
const yuklemeHatasi = ref("");
const saving = ref(false);
const editing = ref(null); // null = liste; { slug }
const gecmis = ref([]);
const form = reactive({ title: "", description: "", body: "", status: "draft", version: 0 });
/** Yayındaki kaydı değiştirmek yayın yetkisi ister; editör görür ama kaydedemez. */
const kilitli = computed(() => !auth.canPublish && form.status === "published");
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
  return BILGI_SAYFALARI[slug]?.baslik ?? items.value.find((s) => s.slug === slug)?.title ?? slug;
}

const ADRES_KURALI = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const yeniAdres = ref("");
const yeniAcik = ref(false);
const yeniHata = ref("");

/** Ek sayfa: adres kurala uyuyorsa boş formla düzenleyici açılır; ilk kayıt sayfayı oluşturur. */
async function yeniSayfa() {
  const adres = yeniAdres.value.trim();
  yeniHata.value = "";
  if (adres.length < 3 || adres.length > 40 || !ADRES_KURALI.test(adres)) {
    yeniHata.value = "Adres 3–40 karakter; küçük harf, rakam ve tire olmalı (Türkçe karakter yok). Örnek: kargo-bilgisi";
    return;
  }
  if (items.value.some((s) => s.slug === adres)) {
    yeniHata.value = "Bu adreste zaten bir sayfa var; listeden düzenleyin.";
    return;
  }
  // Sayfa açılamadıysa "yeni sayfa" formu açık kalır; kullanıcı yeniden deneyebilir.
  if (!(await duzenle(adres))) return;
  yeniAcik.value = false;
  yeniAdres.value = "";
}

async function load() {
  loading.value = true;
  yuklemeHatasi.value = "";
  try {
    items.value = (await api.get("/admin/pages")).items;
  } catch (e) {
    yuklemeHatasi.value = e.message || "Sayfalar yüklenemedi.";
  } finally {
    loading.value = false;
  }
}

/** Sayfayı forma açar; açılamazsa bildirim gösterir ve false döner. */
async function duzenle(slug) {
  let yanit;
  try {
    yanit = await api.get(`/admin/pages/${slug}`);
  } catch (e) {
    toast.error(e.message || "Sayfa açılamadı.");
    return false;
  }
  const { page, revisions } = yanit;
  const varsayilan = BILGI_SAYFALARI[slug];
  gecmis.value = revisions;
  if (page.version === 0) {
    // Kayıt yok: koddaki metin başlangıç olarak forma konur; yayınlanana kadar vitrin değişmez.
    Object.assign(form, {
      title: varsayilan?.baslik ?? "",
      description: varsayilan?.aciklama ?? "",
      body: bolumleriMetneCevir(varsayilan?.bolumler),
      status: "draft",
      version: 0
    });
  } else {
    Object.assign(form, { title: page.title, description: page.description, body: page.body, status: page.status, version: page.version });
  }
  editing.value = { slug, ornek: Boolean(varsayilan?.ornekMetin), ozel: !varsayilan };
  sssHazirla();
  return true;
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
    if ([404, 409].includes(error.status)) {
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
    <PageHeader title="Sayfalar" description="Hakkımızda, KVKK, SSS gibi bilgilendirme sayfalarının metni.">
      <template #actions>
        <button v-if="!editing" type="button" class="btn-primary" @click="yeniAcik = !yeniAcik">Yeni sayfa</button>
      </template>
    </PageHeader>

    <form v-if="yeniAcik && !editing" class="card mt-4 flex flex-wrap items-end gap-3 p-5" @submit.prevent="yeniSayfa">
      <FormField
        id="sy-yeni"
        label="Sayfa adresi"
        hint="Sayfa /sayfa/<adres> altında yayınlanır; adres sonradan değişmez. Footer ya da üst menüden bu adrese bağlantı verebilirsiniz."
        :error="yeniHata"
        class="min-w-64 flex-1"
      >
        <div class="flex items-center gap-1">
          <span class="text-sm text-ink-500">/sayfa/</span>
          <input id="sy-yeni" v-model="yeniAdres" class="field" maxlength="40" placeholder="kargo-bilgisi" autocomplete="off" />
        </div>
      </FormField>
      <button type="submit" class="btn-primary">Oluştur</button>
      <button type="button" class="btn-secondary" @click="yeniAcik = false">Vazgeç</button>
    </form>

    <form v-if="editing" class="card form-izgara mt-4 p-5" @submit.prevent="kaydet">
      <h2 class="tam text-base font-semibold text-ink-900">{{ varsayilanBaslik(editing.slug) }}</h2>
      <p class="tam text-xs text-ink-500">Adres: {{ editing.ozel ? "/sayfa/" : "/" }}{{ editing.slug }} (değişmez)</p>
      <AlertBox v-if="editing.ornek" tone="warn" class="tam">
        Koddaki varsayılan metin örnektir. Hukuki sayfalarda (KVKK, gizlilik, çerez, mesafeli satış, iptal-iade) gerçek
        şirket bilgilerini ve hukuki metni sorumlu kişi girmelidir; yayınlamadan önce hukuk danışmanından geçirin.
      </AlertBox>
      <FormField id="sy-baslik" label="Başlık" required>
        <input id="sy-baslik" v-model="form.title" class="field" maxlength="120" required />
      </FormField>
      <FormField id="sy-acik" label="Kısa açıklama" hint="Arama sonuçlarında ve sekme açıklamasında görünür. En fazla 300 karakter.">
        <textarea id="sy-acik" v-model="form.description" class="field" rows="2" maxlength="300" />
      </FormField>
      <fieldset v-if="sssListe" class="tam space-y-3">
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
        class="tam"
        id="sy-metin"
        label="Sayfa metni"
        hint="Boş satır yeni paragraf açar. “## ” ile başlayan satır ara başlık, “- ” ile başlayan satırlar madde olur. HTML yazılamaz."
        required
      >
        <textarea id="sy-metin" v-model="form.body" class="field font-mono text-sm" rows="18" maxlength="30000" required />
      </FormField>
      <FormField
        id="sy-durum"
        label="Durum"
        :hint="editing.ozel ? 'Taslaktaki ek sayfa vitrinde, site haritasında ve sayfa listesinde görünmez.' : 'Taslakta vitrin koddaki varsayılan metni göstermeye devam eder.'"
      >
        <select id="sy-durum" v-model="form.status" class="field" :disabled="!auth.canPublish">
          <option value="draft">Taslak</option>
          <option value="published">Yayında</option>
        </select>
        <p v-if="!auth.canPublish" class="mt-1 text-xs text-ink-500">
          {{ kilitli ? "Yayındaki içeriği yalnızca sistem yöneticisi değiştirebilir." : "Taslak kaydedersiniz; yayına sistem yöneticisi alır." }}
        </p>
      </FormField>
      <div class="tam flex gap-2">
        <button type="submit" class="btn-primary" :disabled="saving || kilitli">{{ saving ? "Kaydediliyor…" : "Kaydet" }}</button>
        <button type="button" class="btn-secondary" @click="editing = null">Vazgeç</button>
      </div>

      <div v-if="gecmis.length" class="tam">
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

    <YuklemeHatasi v-else-if="yuklemeHatasi" :mesaj="yuklemeHatasi" @tekrar="load" />
    <div v-else class="table-wrap mt-4">
      <table class="table">
        <thead>
          <tr>
            <th>Sayfa</th>
            <th>Durum</th>
            <th class="hidden sm:table-cell">Son değişiklik</th>
            <th><span class="sr-only">İşlem</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="s in items" :key="s.slug">
            <td>
              <p class="font-medium text-ink-900">{{ varsayilanBaslik(s.slug) }}</p>
              <p class="text-xs text-ink-500">{{ s.path ?? "/" + s.slug }}<span v-if="s.custom"> · ek sayfa</span></p>
            </td>
            <td>{{ DURUM[s.status] ?? s.status }}</td>
            <td class="hidden text-ink-600 sm:table-cell">{{ s.updatedAt ? new Date(s.updatedAt).toLocaleString("tr-TR") : "—" }}</td>
            <td class="text-right">
              <button type="button" class="btn-secondary" @click="duzenle(s.slug)">Düzenle</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
