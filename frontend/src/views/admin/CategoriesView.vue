<script setup>
import { computed, onMounted, reactive, ref } from "vue";
import { api } from "../../lib/api";
import { useToastStore } from "../../stores/toast";
import PageHeader from "../../components/PageHeader.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import YuklemeHatasi from "../../components/YuklemeHatasi.vue";
import EmptyState from "../../components/EmptyState.vue";
import FormField from "../../components/FormField.vue";
import ConfirmDialog from "../../components/ConfirmDialog.vue";

/*
 * Kategori yönetimi (platform). Ad, üst kategori, açıklama, görsel, sıra,
 * görünürlük ve SEO alanları buradan yönetilir. Kısa ad (adres) açılışta
 * sabitlenir ve değişmez. Silme yalnızca kullanılmayan kategoride; ürünü ya da
 * alt kategorisi olan kategori gizlenir.
 */
const toast = useToastStore();
const items = ref([]);
const loading = ref(true);
const yuklemeHatasi = ref("");
const saving = ref(false);
const uploading = ref(false);
const editing = ref(null); // null = liste; "yeni" ya da kategori kaydı
const silinecek = ref(null);
const form = reactive({
  name: "", parentId: "", description: "", imageUrl: "", position: 0, status: "active", seoTitle: "", seoDescription: "", version: 1
});

/** Üst-alt sırasıyla düz liste: her kategorinin altında alt kategorileri, girintiyle. */
const siraliListe = computed(() => {
  const cocuklar = new Map();
  for (const k of items.value) {
    const anahtar = k.parentId ?? "kok";
    if (!cocuklar.has(anahtar)) cocuklar.set(anahtar, []);
    cocuklar.get(anahtar).push(k);
  }
  const sonuc = [];
  const ekle = (anahtar, derinlik) => {
    for (const k of cocuklar.get(anahtar) ?? []) {
      sonuc.push({ ...k, derinlik });
      ekle(k.id, derinlik + 1);
    }
  };
  ekle("kok", 0);
  return sonuc;
});

/** Üst kategori seçenekleri: kendisi hariç (döngüyü sunucu da engeller). */
const ustSecenekleri = computed(() => siraliListe.value.filter((k) => editing.value === "yeni" || k.id !== editing.value?.id));

async function load() {
  loading.value = true;
  yuklemeHatasi.value = "";
  try {
    items.value = (await api.get("/admin/categories")).items;
  } catch (e) {
    yuklemeHatasi.value = e.message || "Kategoriler yüklenemedi.";
  } finally {
    loading.value = false;
  }
}

function yeni() {
  Object.assign(form, { name: "", parentId: "", description: "", imageUrl: "", position: 0, status: "active", seoTitle: "", seoDescription: "", version: 1 });
  editing.value = "yeni";
}

function duzenle(k) {
  Object.assign(form, {
    name: k.name,
    parentId: k.parentId ?? "",
    description: k.description ?? "",
    imageUrl: k.imageUrl ?? "",
    position: k.position,
    status: k.status,
    seoTitle: k.seoTitle ?? "",
    seoDescription: k.seoDescription ?? "",
    version: k.version
  });
  editing.value = k;
}

async function gorselSec(olay) {
  const dosya = olay.target.files?.[0];
  olay.target.value = "";
  if (!dosya) return;
  uploading.value = true;
  try {
    form.imageUrl = (await api.upload("/admin/gorseller", dosya)).imageUrl;
    toast.success("Görsel yüklendi; kaydedince yayına girer.");
  } catch (error) {
    toast.error(error.message);
  } finally {
    uploading.value = false;
  }
}

async function kaydet() {
  saving.value = true;
  try {
    const govde = {
      name: form.name,
      parentId: form.parentId || null,
      description: form.description,
      imageUrl: form.imageUrl || null,
      position: Number(form.position) || 0,
      status: form.status,
      seoTitle: form.seoTitle,
      seoDescription: form.seoDescription
    };
    if (editing.value === "yeni") await api.post("/admin/categories", govde);
    else await api.put(`/admin/categories/${editing.value.id}`, { ...govde, version: form.version });
    toast.success("Kategori kaydedildi.");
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

async function sil() {
  const k = silinecek.value;
  silinecek.value = null;
  try {
    await api.delete(`/admin/categories/${k.id}`);
    toast.success("Kategori silindi.");
  } catch (error) {
    toast.error(error.message);
  }
  await load();
}

onMounted(load);
</script>

<template>
  <div>
    <PageHeader title="Kategoriler" description="Kategori ekleyin, düzenleyin, vitrinde gösterin veya gizleyin.">
      <template #actions>
        <button v-if="!editing" type="button" class="btn-primary" @click="yeni">Yeni kategori</button>
      </template>
    </PageHeader>

    <form v-if="editing" class="card mt-4 max-w-2xl space-y-4 p-5" @submit.prevent="kaydet">
      <h2 class="text-base font-semibold text-ink-900">{{ editing === "yeni" ? "Yeni kategori" : `${editing.name} düzenle` }}</h2>
      <p v-if="editing !== 'yeni'" class="text-xs text-ink-500">Adres: /urunler?kategori={{ editing.slug }} (değişmez)</p>
      <FormField id="kat-ad" label="Kategori adı" required>
        <input id="kat-ad" v-model="form.name" class="field" maxlength="120" required />
      </FormField>
      <div class="grid gap-4 sm:grid-cols-2">
        <FormField id="kat-ust" label="Üst kategori">
          <select id="kat-ust" v-model="form.parentId" class="field">
            <option value="">Yok (ana kategori)</option>
            <option v-for="k in ustSecenekleri" :key="k.id" :value="k.id">{{ "— ".repeat(k.derinlik) }}{{ k.name }}</option>
          </select>
        </FormField>
        <FormField id="kat-sira" label="Sıra" hint="Küçük olan önce.">
          <input id="kat-sira" v-model="form.position" type="number" min="0" max="10000" class="field" />
        </FormField>
      </div>
      <FormField id="kat-acik" label="Açıklama">
        <textarea id="kat-acik" v-model="form.description" class="field" rows="2" maxlength="500" />
      </FormField>
      <div>
        <span class="field-label">Görsel</span>
        <div class="flex items-center gap-4">
          <img v-if="form.imageUrl" :src="form.imageUrl" alt="" class="h-16 w-16 rounded-lg border border-ink-200 object-cover" />
          <label class="btn-secondary cursor-pointer">
            {{ uploading ? "Yükleniyor…" : form.imageUrl ? "Görseli değiştir" : "Görsel yükle" }}
            <input type="file" accept="image/png,image/jpeg,image/webp" class="sr-only" :disabled="uploading" @change="gorselSec" />
          </label>
          <button v-if="form.imageUrl" type="button" class="btn-ghost" @click="form.imageUrl = ''">Kaldır</button>
        </div>
        <p class="mt-1 text-xs text-ink-500">Görsel yoksa vitrin kategorideki en yeni ürünün fotoğrafını gösterir. PNG, JPEG veya WebP, en fazla 2 MB.</p>
      </div>
      <FormField id="kat-durum" label="Görünürlük" hint="Gizli kategori vitrinde, filtrede ve ürün formunda görünmez; ürünler silinmez.">
        <select id="kat-durum" v-model="form.status" class="field">
          <option value="active">Vitrinde göster</option>
          <option value="hidden">Gizle</option>
        </select>
      </FormField>
      <FormField id="kat-seo-b" label="SEO başlığı" hint="En fazla 70 karakter. Boşsa kategori adı kullanılır.">
        <input id="kat-seo-b" v-model="form.seoTitle" class="field" maxlength="70" />
      </FormField>
      <FormField id="kat-seo-a" label="SEO açıklaması" hint="En fazla 160 karakter. Boşsa kategori açıklaması kullanılır.">
        <textarea id="kat-seo-a" v-model="form.seoDescription" class="field" rows="2" maxlength="160" />
      </FormField>
      <div class="flex gap-2">
        <button type="submit" class="btn-primary" :disabled="saving || uploading">{{ saving ? "Kaydediliyor…" : "Kaydet" }}</button>
        <button type="button" class="btn-secondary" @click="editing = null">Vazgeç</button>
      </div>
    </form>

    <LoadingBlock v-else-if="loading" :rows="4" />

    <YuklemeHatasi v-else-if="yuklemeHatasi" :mesaj="yuklemeHatasi" @tekrar="load" />
    <EmptyState v-else-if="!items.length" title="Henüz kategori yok" />
    <div v-else class="table-wrap mt-4">
      <table class="table">
        <thead>
          <tr>
            <th>Kategori</th>
            <th>Görünürlük</th>
            <th class="text-right">Ürün</th>
            <th><span class="sr-only">İşlem</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="k in siraliListe" :key="k.id">
            <td>
              <div class="flex items-center gap-3" :style="{ paddingLeft: `${k.derinlik * 20}px` }">
                <img v-if="k.imageUrl" :src="k.imageUrl" alt="" class="h-9 w-9 rounded-md border border-ink-200 object-cover" />
                <div class="min-w-0">
                  <p class="truncate font-medium text-ink-900">{{ k.name }}</p>
                  <p class="text-xs text-ink-500">?kategori={{ k.slug }}</p>
                </div>
              </div>
            </td>
            <td>{{ k.status === "hidden" ? "Gizli" : "Vitrinde" }}</td>
            <td class="text-right tabular-nums">{{ k.productCount }}</td>
            <td class="space-x-2 text-right">
              <button type="button" class="btn-secondary" @click="duzenle(k)">Düzenle</button>
              <button
                type="button"
                class="btn-ghost"
                :disabled="k.productCount > 0 || k.childCount > 0"
                :title="k.productCount > 0 || k.childCount > 0 ? 'Ürünü ya da alt kategorisi olan kategori silinemez; gizleyin.' : ''"
                @click="silinecek = k"
              >
                Sil
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <ConfirmDialog
      :open="Boolean(silinecek)"
      :title="`${silinecek?.name ?? ''} silinsin mi?`"
      message="Kategori kalıcı olarak silinir. Bu işlem geri alınamaz."
      confirm-label="Sil"
      @confirm="sil"
      @cancel="silinecek = null"
    />
  </div>
</template>
