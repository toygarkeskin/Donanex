<script setup>
import { computed, onMounted, reactive, ref } from "vue";
import { api } from "../../lib/api";
import { useToastStore } from "../../stores/toast";
import { useAuthStore } from "../../stores/auth";
import PageHeader from "../../components/PageHeader.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import YuklemeHatasi from "../../components/YuklemeHatasi.vue";
import EmptyState from "../../components/EmptyState.vue";
import FormField from "../../components/FormField.vue";

/*
 * Ana sayfa banner yönetimi (platform).
 *
 * Durumlar: taslak, yayında, duraklatıldı, arşiv. "Zamanlanmış" ve "süresi
 * doldu" ayrı durum değil: yayındaki banner başlangıç/bitiş zamanına göre
 * kendiliğinden başlar ve biter. Vitrinde hiç banner yayında değilse ana
 * sayfa eski, kategori tabanlı kaydırıcıyı gösterir.
 */
const toast = useToastStore();
const auth = useAuthStore();
// Yayına alma ayrı yetkidir (content:publish); şimdilik yalnız sistem yöneticisinde. Sunucu zaten denetler, burada yalnız düğme gizlenir.
const yayinlayabilir = computed(() => auth.roles.includes("SYSTEM_ADMIN"));
const adimlar = (durum) => ADIMLAR[durum].filter(([hedef]) => hedef !== "published" || yayinlayabilir.value);
const items = ref([]);
const loading = ref(true);
const yuklemeHatasi = ref("");
const saving = ref(false);
const uploading = ref("");
const editing = ref(null); // null = liste; "yeni" ya da banner kaydı
const gecmis = ref([]);

const PLACEMENTS = { home_hero: "Ana sayfa üst kaydırıcı", home_strip: "Ana sayfa şeridi (kategorilerin üstü)" };
const bos = () => ({
  placement: "home_hero",
  title: "",
  eyebrow: "",
  subtitle: "",
  ctaLabel: "",
  targetPath: "/urunler",
  imageUrl: "",
  imageMobileUrl: "",
  imageAlt: "",
  imageRights: "",
  priority: 0,
  sortOrder: 0,
  startsAt: "",
  endsAt: "",
  version: 1
});
const form = reactive(bos());

const DURUM = { draft: "Taslak", published: "Yayında", paused: "Duraklatıldı", archived: "Arşiv" };
const ADIMLAR = {
  draft: [["published", "Yayınla"], ["archived", "Arşivle"]],
  published: [["paused", "Duraklat"], ["archived", "Arşivle"]],
  paused: [["published", "Yayına al"], ["archived", "Arşivle"]],
  archived: [["draft", "Taslağa al"]]
};

/** Sunucudaki UTC zamanı <input type=datetime-local> değerine (yerel saat). */
const yerele = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const sunucuya = (yerel) => (yerel ? new Date(yerel).toISOString() : null);
const goster = (iso) => (iso ? new Date(iso).toLocaleString("tr-TR") : "");

async function load() {
  loading.value = true;
  yuklemeHatasi.value = "";
  try {
    items.value = (await api.get("/admin/banners")).items;
  } catch (e) {
    yuklemeHatasi.value = e.message || "Bannerlar yüklenemedi.";
  } finally {
    loading.value = false;
  }
}

function yeni() {
  Object.assign(form, bos());
  editing.value = "yeni";
}

function duzenle(b) {
  Object.assign(form, {
    ...bos(),
    ...b,
    eyebrow: b.eyebrow ?? "",
    subtitle: b.subtitle ?? "",
    ctaLabel: b.ctaLabel ?? "",
    imageMobileUrl: b.imageMobileUrl ?? "",
    startsAt: yerele(b.startsAt),
    endsAt: yerele(b.endsAt)
  });
  editing.value = b;
  gecmis.value = [];
  api.get(`/admin/banners/${b.id}/revisions`).then((r) => (gecmis.value = r.items)).catch(() => {});
}

/** Eski sürümün alanlarını forma yükler; kaydedince yeni sürüm olur (durum ve sürüm numarası korunur). */
function surumuYukle(r) {
  const d = r.data;
  Object.assign(form, {
    placement: d.placement ?? "home_hero", title: d.title, eyebrow: d.eyebrow ?? "", subtitle: d.subtitle ?? "", ctaLabel: d.ctaLabel ?? "",
    targetPath: d.targetPath, imageUrl: d.imageUrl, imageMobileUrl: d.imageMobileUrl ?? "", imageAlt: d.imageAlt,
    imageRights: d.imageRights, priority: d.priority, sortOrder: d.sortOrder,
    startsAt: yerele(d.startsAt), endsAt: yerele(d.endsAt)
  });
  toast.success(`Sürüm ${r.version} forma yüklendi; kaydedince geçerli olur.`);
}

async function gorselSec(alan, olay) {
  const dosya = olay.target.files?.[0];
  olay.target.value = "";
  if (!dosya) return;
  uploading.value = alan;
  try {
    form[alan] = (await api.upload("/admin/gorseller", dosya)).imageUrl;
    toast.success("Görsel yüklendi; kaydedince yayındaki banner'a yansır.");
  } catch (error) {
    toast.error(error.message);
  } finally {
    uploading.value = "";
  }
}

async function kaydet() {
  saving.value = true;
  try {
    const govde = {
      placement: form.placement,
      title: form.title,
      eyebrow: form.eyebrow,
      subtitle: form.subtitle,
      ctaLabel: form.ctaLabel,
      targetPath: form.targetPath,
      imageUrl: form.imageUrl,
      imageMobileUrl: form.imageMobileUrl || null,
      imageAlt: form.imageAlt,
      imageRights: form.imageRights,
      priority: Number(form.priority) || 0,
      sortOrder: Number(form.sortOrder) || 0,
      startsAt: sunucuya(form.startsAt),
      endsAt: sunucuya(form.endsAt)
    };
    if (editing.value === "yeni") await api.post("/admin/banners", govde);
    else await api.put(`/admin/banners/${editing.value.id}`, { ...govde, version: form.version });
    toast.success("Banner kaydedildi.");
    editing.value = null;
    await load();
  } catch (error) {
    toast.error(error.message);
    if (/değiştirildi/.test(error.message)) {
      editing.value = null;
      await load();
    }
  } finally {
    saving.value = false;
  }
}

async function durumDegistir(b, status) {
  try {
    await api.post(`/admin/banners/${b.id}/status`, { version: b.version, status });
    toast.success(status === "published" ? "Yayınlandı; vitrinde görünür." : "Durum güncellendi.");
  } catch (error) {
    toast.error(error.message);
  }
  await load();
}

onMounted(load);
</script>

<template>
  <div>
    <PageHeader title="Ana sayfa banner'ları" description="Görsel, metin ve bağlantıyı panelden yönetin; yayın zamanını belirleyin.">
      <template #actions>
        <button v-if="!editing" type="button" class="btn-primary" @click="yeni">Yeni banner</button>
      </template>
    </PageHeader>

    <form v-if="editing" class="mt-4 grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]" @submit.prevent="kaydet">
      <div class="card space-y-4 p-5">
        <h2 class="text-base font-semibold text-ink-900">{{ editing === "yeni" ? "Yeni banner" : "Banner düzenle" }}</h2>
        <FormField id="b-alan" label="Gösterim alanı">
          <select id="b-alan" v-model="form.placement" class="field">
            <option v-for="(ad, kod) in PLACEMENTS" :key="kod" :value="kod">{{ ad }}</option>
          </select>
        </FormField>
        <FormField id="b-baslik" label="Başlık" required>
          <input id="b-baslik" v-model="form.title" class="field" maxlength="120" required />
        </FormField>
        <div class="grid gap-4 sm:grid-cols-2">
          <FormField id="b-ust" label="Üst başlık">
            <input id="b-ust" v-model="form.eyebrow" class="field" maxlength="60" />
          </FormField>
          <FormField id="b-cta" label="Buton etiketi">
            <input id="b-cta" v-model="form.ctaLabel" class="field" maxlength="40" placeholder="İncele" />
          </FormField>
        </div>
        <FormField id="b-alt" label="Açıklama">
          <input id="b-alt" v-model="form.subtitle" class="field" maxlength="240" />
        </FormField>
        <FormField id="b-yol" label="Bağlantı" hint="Yalnızca site içi yol: /urunler?kategori=mouse, /markalar/kingston, /magazalar/…" required>
          <input id="b-yol" v-model="form.targetPath" class="field" maxlength="300" required />
        </FormField>

        <div class="grid gap-4 sm:grid-cols-2">
          <div>
            <span class="field-label">Masaüstü görseli *</span>
            <img v-if="form.imageUrl" :src="form.imageUrl" alt="" class="mb-2 aspect-square w-32 rounded-lg border border-ink-200 object-cover" />
            <label class="btn-secondary cursor-pointer">
              {{ uploading === "imageUrl" ? "Yükleniyor…" : form.imageUrl ? "Değiştir" : "Görsel yükle" }}
              <input type="file" accept="image/png,image/jpeg,image/webp" class="sr-only" :disabled="Boolean(uploading)" @change="gorselSec('imageUrl', $event)" />
            </label>
          </div>
          <div>
            <span class="field-label">Mobil görsel (isteğe bağlı)</span>
            <img v-if="form.imageMobileUrl" :src="form.imageMobileUrl" alt="" class="mb-2 aspect-video w-40 rounded-lg border border-ink-200 object-cover" />
            <div class="flex gap-2">
              <label class="btn-secondary cursor-pointer">
                {{ uploading === "imageMobileUrl" ? "Yükleniyor…" : form.imageMobileUrl ? "Değiştir" : "Görsel yükle" }}
                <input type="file" accept="image/png,image/jpeg,image/webp" class="sr-only" :disabled="Boolean(uploading)" @change="gorselSec('imageMobileUrl', $event)" />
              </label>
              <button v-if="form.imageMobileUrl" type="button" class="btn-ghost" @click="form.imageMobileUrl = ''">Kaldır</button>
            </div>
          </div>
        </div>
        <FormField id="b-gorsel-alt" label="Görsel alternatif metni" hint="Ekran okuyucular için görselin kısa tarifi." required>
          <input id="b-gorsel-alt" v-model="form.imageAlt" class="field" maxlength="200" required />
        </FormField>
        <FormField id="b-hak" label="Görsel kullanım hakkı / kaynak" hint="Kaynağı veya kullanım izni bilinmeyen görsel yayına alınmamalı. Örn: 'Kendi tasarımımız', 'Üretici basın kiti, izin yazılı'." required>
          <input id="b-hak" v-model="form.imageRights" class="field" maxlength="300" required />
        </FormField>

        <div class="grid gap-4 sm:grid-cols-2">
          <FormField id="b-bas" label="Yayın başlangıcı" hint="Boşsa hemen (yayına alınınca).">
            <input id="b-bas" v-model="form.startsAt" type="datetime-local" class="field" />
          </FormField>
          <FormField id="b-bit" label="Yayın bitişi" hint="Boşsa süresiz.">
            <input id="b-bit" v-model="form.endsAt" type="datetime-local" class="field" />
          </FormField>
          <FormField id="b-oncelik" label="Öncelik (0–100)" hint="Yüksek olan önce gösterilir.">
            <input id="b-oncelik" v-model="form.priority" type="number" min="0" max="100" class="field" />
          </FormField>
          <FormField id="b-sira" label="Sıra" hint="Öncelik eşitse küçük olan önce.">
            <input id="b-sira" v-model="form.sortOrder" type="number" min="0" max="1000" class="field" />
          </FormField>
        </div>

        <div class="flex gap-2">
          <button type="submit" class="btn-primary" :disabled="saving || Boolean(uploading) || !form.imageUrl">{{ saving ? "Kaydediliyor…" : "Kaydet" }}</button>
          <button type="button" class="btn-secondary" @click="editing = null">Vazgeç</button>
        </div>
        <p v-if="editing === 'yeni'" class="text-xs text-ink-500">Yeni banner taslak olarak başlar; listeden yayına alırsınız.</p>
      </div>

      <!-- Önizleme: vitrindeki kartın yaklaşık görünümü (yayından önce). -->
      <aside class="card h-fit space-y-3 p-5" aria-label="Önizleme">
        <h3 class="text-sm font-semibold text-ink-900">Önizleme</h3>
        <div class="overflow-hidden rounded-xl border border-ink-200 bg-gradient-to-br from-surface via-ink-50 to-brand-50 p-4">
          <p class="text-xs font-semibold uppercase tracking-wider text-brand-700">{{ form.eyebrow }}</p>
          <p class="mt-1 text-lg font-bold text-ink-900">{{ form.title || "Başlık" }}</p>
          <p class="mt-1 text-sm text-ink-500">{{ form.subtitle }}</p>
          <span class="btn-primary mt-3 inline-flex">{{ form.ctaLabel || "İncele" }}</span>
          <img v-if="form.imageUrl" :src="form.imageUrl" :alt="form.imageAlt" class="mt-3 aspect-square w-32 rounded-lg object-cover" />
        </div>
        <p class="text-xs text-ink-500">Telefonda {{ form.imageMobileUrl ? "mobil görsel" : "masaüstü görseli" }} kullanılır.</p>
      </aside>
      <section v-if="gecmis.length" class="card p-5 lg:col-span-2" aria-labelledby="bn-gecmis">
        <h3 id="bn-gecmis" class="text-sm font-semibold text-ink-900">Sürüm geçmişi</h3>
        <ul class="mt-2 divide-y divide-ink-200 text-sm">
          <li v-for="r in gecmis" :key="`${r.version}-${r.createdAt}`" class="flex items-center justify-between gap-3 py-2">
            <span class="text-ink-600">Sürüm {{ r.version }} · {{ goster(r.createdAt) }} · {{ DURUM[r.status] }}<template v-if="r.actorName"> · {{ r.actorName }}</template> · {{ r.data.title }}</span>
            <button type="button" class="btn-ghost" @click="surumuYukle(r)">Forma yükle</button>
          </li>
        </ul>
      </section>
    </form>

    <LoadingBlock v-else-if="loading" :rows="3" />

    <YuklemeHatasi v-else-if="yuklemeHatasi" :mesaj="yuklemeHatasi" @tekrar="load" />
    <EmptyState v-else-if="!items.length" title="Henüz banner yok" description="Banner yayına alınana kadar ana sayfa kategori tabanlı kaydırıcıyı gösterir." />
    <ul v-else class="mt-4 space-y-3">
      <li v-for="b in items" :key="b.id" class="card flex flex-wrap items-center gap-4 p-4">
        <img :src="b.imageUrl" :alt="b.imageAlt" class="h-16 w-16 shrink-0 rounded-lg border border-ink-200 object-cover" />
        <div class="min-w-0 flex-1">
          <p class="truncate font-medium text-ink-900">{{ b.title }}</p>
          <p class="text-xs text-ink-500">
            {{ DURUM[b.status] }}<template v-if="b.status === 'published'"> · {{ b.live ? "şu an vitrinde" : "vitrinde değil (zaman penceresi dışında)" }}</template>
            · {{ PLACEMENTS[b.placement] ?? b.placement }} · öncelik {{ b.priority }} · {{ b.targetPath }}
          </p>
          <p v-if="b.startsAt || b.endsAt" class="text-xs text-ink-500">{{ goster(b.startsAt) || "hemen" }} – {{ goster(b.endsAt) || "süresiz" }}</p>
        </div>
        <div class="flex flex-wrap gap-2">
          <button v-for="[hedef, etiket] in adimlar(b.status)" :key="hedef" type="button" class="btn-secondary" @click="durumDegistir(b, hedef)">{{ etiket }}</button>
          <button v-if="b.status !== 'archived'" type="button" class="btn-ghost" @click="duzenle(b)">Düzenle</button>
        </div>
      </li>
    </ul>
  </div>
</template>
