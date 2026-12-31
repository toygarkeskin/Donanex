<script setup>
import { computed, onMounted, reactive, ref } from "vue";
import { api } from "../../lib/api";
import { useAuthStore } from "../../stores/auth";
import { useToastStore } from "../../stores/toast";
import { varsayilanFooter, footerYukle } from "../../lib/footerAyari";
import PageHeader from "../../components/PageHeader.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import YuklemeHatasi from "../../components/YuklemeHatasi.vue";
import FormField from "../../components/FormField.vue";
import AlertBox from "../../components/AlertBox.vue";

/*
 * Menü ve footer (platform). Footer bağlantı grupları, güven şeridi, iletişim
 * ve sosyal medya tek belge olarak yönetilir. Bağlantı: site içi yol (/urunler)
 * ya da izinli sitede https adresi; sunucu javascript:, data: ve izinsiz
 * adresleri reddeder. Yayında kayıt yoksa vitrin koddaki varsayılanı gösterir;
 * kayıt sürüm kilitlidir, geçmişe düşer, yayınlanınca vitrin hemen güncellenir.
 */
const toast = useToastStore();
const auth = useAuthStore();
const loading = ref(true);
const yuklemeHatasi = ref("");
const saving = ref(false);
const kayitVar = ref(false);
const gecmis = ref([]);
const form = reactive({ ...varsayilanFooter(), status: "draft", version: 0 });
/** Yayındaki kaydı değiştirmek yayın yetkisi ister; editör görür ama kaydedemez. */
const kilitli = computed(() => !auth.canPublish && form.status === "published");

const DURUM = { default: "Varsayılan", draft: "Taslak", published: "Yayında" };
const SIMGELER = [
  { v: "sepet", t: "Sepet" },
  { v: "onay", t: "Onay" },
  { v: "kargo", t: "Kargo" },
  { v: "magaza", t: "Mağaza" }
];

const kopya = (o) => JSON.parse(JSON.stringify(o));

function doldur(veri) {
  const v = kopya(veri);
  Object.assign(form, {
    tagline: v.tagline ?? "",
    contact: { phone: v.contact?.phone ?? "", email: v.contact?.email ?? "", hours: v.contact?.hours ?? "" },
    trust: v.trust ?? [],
    groups: v.groups ?? [],
    social: v.social ?? []
  });
}

async function load() {
  loading.value = true;
  yuklemeHatasi.value = "";
  try {
    const { setting, revisions } = await api.get("/admin/site-settings/footer");
    gecmis.value = revisions;
    kayitVar.value = setting.version > 0;
    if (kayitVar.value) {
      doldur(setting.data);
      Object.assign(form, { status: setting.status, version: setting.version });
    } else {
      // Kayıt yok: koddaki varsayılan başlangıç olarak forma konur; yayınlanana kadar vitrin değişmez.
      doldur(varsayilanFooter());
      Object.assign(form, { status: "draft", version: 0 });
    }
  } catch (e) {
    yuklemeHatasi.value = e.message || "Site ayarı yüklenemedi.";
  } finally {
    loading.value = false;
  }
}

function tasi(liste, i, yon) {
  const j = i + yon;
  if (j < 0 || j >= liste.length) return;
  [liste[i], liste[j]] = [liste[j], liste[i]];
}

const grupEkle = () => form.groups.push({ title: "", links: [{ label: "", href: "/" }] });
const baglantiEkle = (g) => g.links.push({ label: "", href: "/" });
const guvenEkle = () => form.trust.push({ icon: "onay", title: "", text: "" });
const sosyalEkle = () => form.social.push({ label: "", url: "https://" });
const varsayilanaDon = () => {
  doldur(varsayilanFooter());
  toast.success("Varsayılan değerler forma yüklendi; kaydedince yeni sürüm olur.");
};
const surumuYukle = (r) => {
  doldur(r.data);
  toast.success(`Sürüm ${r.version} forma yüklendi; kaydedince yeni sürüm olur.`);
};

async function kaydet() {
  saving.value = true;
  try {
    const { tagline, contact, trust, groups, social } = form;
    await api.put("/admin/site-settings/footer", {
      version: form.version || undefined,
      status: form.status,
      data: { tagline, contact, trust, groups, social }
    });
    toast.success(form.status === "published" ? "Footer yayında." : "Taslak kaydedildi.");
    await load();
    await footerYukle(true);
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
    <PageHeader title="Footer" description="Alt bilgi bağlantıları, güven şeridi, iletişim ve sosyal medya." />
    <LoadingBlock v-if="loading" :rows="6" />
    <YuklemeHatasi v-else-if="yuklemeHatasi" :mesaj="yuklemeHatasi" @tekrar="load" />
    <form v-else class="card form-izgara mt-4 p-5" @submit.prevent="kaydet">
      <p class="tam text-sm text-ink-600">
        Durum: <strong>{{ DURUM[kayitVar ? form.status : "default"] }}</strong>
        <span v-if="kayitVar"> · sürüm {{ form.version }}</span>
      </p>
      <AlertBox tone="info" class="tam">
        Bağlantı olarak site içi yol (<code>/urunler</code>) ya da {{ "instagram.com, facebook.com, x.com, youtube.com, linkedin.com, tiktok.com" }}
        gibi izinli sitelerde <code>https://</code> adresi yazılabilir. Taslakta ve kayıt yokken vitrin koddaki varsayılanı gösterir.
      </AlertBox>

      <fieldset class="space-y-3">
        <legend class="text-sm font-semibold text-ink-900">Marka ve iletişim</legend>
        <FormField id="ft-slogan" label="Tanıtım cümlesi" hint="Telefonda gizlenir. En fazla 160 karakter.">
          <input id="ft-slogan" v-model="form.tagline" class="field" maxlength="160" />
        </FormField>
        <div class="grid gap-3 sm:grid-cols-3">
          <FormField id="ft-tel" label="Telefon"><input id="ft-tel" v-model="form.contact.phone" class="field" maxlength="30" /></FormField>
          <FormField id="ft-eposta" label="E-posta"><input id="ft-eposta" v-model="form.contact.email" type="email" class="field" maxlength="254" /></FormField>
          <FormField id="ft-saat" label="Çalışma saatleri"><input id="ft-saat" v-model="form.contact.hours" class="field" maxlength="80" /></FormField>
        </div>
      </fieldset>

      <fieldset class="space-y-3">
        <legend class="text-sm font-semibold text-ink-900">Güven şeridi (en fazla 6)</legend>
        <div v-for="(m, i) in form.trust" :key="i" class="grid gap-2 rounded-lg border border-ink-200 p-3 sm:grid-cols-[7rem_1fr_1.5fr_auto]">
          <select v-model="m.icon" class="field" :aria-label="`Simge ${i + 1}`">
            <option v-for="s in SIMGELER" :key="s.v" :value="s.v">{{ s.t }}</option>
          </select>
          <input v-model="m.title" class="field" maxlength="60" placeholder="Başlık" :aria-label="`Başlık ${i + 1}`" required />
          <input v-model="m.text" class="field" maxlength="120" placeholder="Açıklama (isteğe bağlı)" :aria-label="`Açıklama ${i + 1}`" />
          <span class="flex gap-1">
            <button type="button" class="btn-ghost" aria-label="Yukarı" @click="tasi(form.trust, i, -1)">↑</button>
            <button type="button" class="btn-ghost" aria-label="Aşağı" @click="tasi(form.trust, i, 1)">↓</button>
            <button type="button" class="btn-ghost" aria-label="Sil" @click="form.trust.splice(i, 1)">Sil</button>
          </span>
        </div>
        <button v-if="form.trust.length < 6" type="button" class="btn-secondary" @click="guvenEkle">Madde ekle</button>
      </fieldset>

      <fieldset class="space-y-3">
        <legend class="text-sm font-semibold text-ink-900">Bağlantı grupları (en fazla 6 grup, grupta en fazla 10 bağlantı)</legend>
        <div v-for="(g, gi) in form.groups" :key="gi" class="space-y-2 rounded-lg border border-ink-200 p-3">
          <div class="flex gap-2">
            <input v-model="g.title" class="field" maxlength="40" placeholder="Grup başlığı" :aria-label="`Grup başlığı ${gi + 1}`" required />
            <button type="button" class="btn-ghost" aria-label="Grubu yukarı" @click="tasi(form.groups, gi, -1)">↑</button>
            <button type="button" class="btn-ghost" aria-label="Grubu aşağı" @click="tasi(form.groups, gi, 1)">↓</button>
            <button type="button" class="btn-ghost" @click="form.groups.splice(gi, 1)">Grubu sil</button>
          </div>
          <div v-for="(l, li) in g.links" :key="li" class="grid gap-2 sm:grid-cols-[1fr_1.5fr_auto]">
            <input v-model="l.label" class="field" maxlength="60" placeholder="Etiket" :aria-label="`Etiket ${gi + 1}.${li + 1}`" required />
            <input v-model="l.href" class="field font-mono text-sm" maxlength="300" placeholder="/urunler" :aria-label="`Adres ${gi + 1}.${li + 1}`" required />
            <span class="flex gap-1">
              <button type="button" class="btn-ghost" aria-label="Yukarı" @click="tasi(g.links, li, -1)">↑</button>
              <button type="button" class="btn-ghost" aria-label="Aşağı" @click="tasi(g.links, li, 1)">↓</button>
              <button type="button" class="btn-ghost" :disabled="g.links.length < 2" @click="g.links.splice(li, 1)">Sil</button>
            </span>
          </div>
          <button v-if="g.links.length < 10" type="button" class="btn-secondary" @click="baglantiEkle(g)">Bağlantı ekle</button>
        </div>
        <button v-if="form.groups.length < 6" type="button" class="btn-secondary" @click="grupEkle">Grup ekle</button>
      </fieldset>

      <fieldset class="space-y-3">
        <legend class="text-sm font-semibold text-ink-900">Sosyal medya (en fazla 8, yalnız https)</legend>
        <div v-for="(s, i) in form.social" :key="i" class="grid gap-2 sm:grid-cols-[1fr_2fr_auto]">
          <input v-model="s.label" class="field" maxlength="40" placeholder="Instagram" :aria-label="`Ad ${i + 1}`" required />
          <input v-model="s.url" class="field font-mono text-sm" maxlength="300" placeholder="https://www.instagram.com/…" :aria-label="`Adres ${i + 1}`" required />
          <span class="flex gap-1">
            <button type="button" class="btn-ghost" aria-label="Yukarı" @click="tasi(form.social, i, -1)">↑</button>
            <button type="button" class="btn-ghost" aria-label="Aşağı" @click="tasi(form.social, i, 1)">↓</button>
            <button type="button" class="btn-ghost" @click="form.social.splice(i, 1)">Sil</button>
          </span>
        </div>
        <button v-if="form.social.length < 8" type="button" class="btn-secondary" @click="sosyalEkle">Hesap ekle</button>
      </fieldset>

      <FormField id="ft-durum" label="Durum" hint="Taslakta vitrin koddaki varsayılan footer'ı göstermeye devam eder.">
        <select id="ft-durum" v-model="form.status" class="field" :disabled="!auth.canPublish">
          <option value="draft">Taslak</option>
          <option value="published">Yayında</option>
        </select>
        <p v-if="!auth.canPublish" class="mt-1 text-xs text-ink-500">
          {{ kilitli ? "Yayındaki içeriği yalnızca sistem yöneticisi değiştirebilir." : "Taslak kaydedersiniz; yayına sistem yöneticisi alır." }}
        </p>
      </FormField>
      <div class="tam flex flex-wrap gap-2">
        <button type="submit" class="btn-primary" :disabled="saving || kilitli">{{ saving ? "Kaydediliyor…" : "Kaydet" }}</button>
        <button type="button" class="btn-secondary" @click="varsayilanaDon">Varsayılan değerleri yükle</button>
      </div>

      <div v-if="gecmis.length" class="tam">
        <h3 class="text-sm font-semibold text-ink-900">Sürüm geçmişi</h3>
        <ul class="mt-2 divide-y divide-ink-200 text-sm">
          <li v-for="r in gecmis" :key="r.version" class="flex items-center justify-between gap-3 py-2">
            <span class="text-ink-600">Sürüm {{ r.version }} · {{ new Date(r.createdAt).toLocaleString("tr-TR") }} · {{ DURUM[r.status] }}</span>
            <button type="button" class="btn-ghost" @click="surumuYukle(r)">Forma yükle</button>
          </li>
        </ul>
      </div>
    </form>
  </div>
</template>
