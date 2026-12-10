<script setup>
import { onMounted, reactive, ref } from "vue";
import { api } from "../../lib/api";
import { useToastStore } from "../../stores/toast";
import PageHeader from "../../components/PageHeader.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import YuklemeHatasi from "../../components/YuklemeHatasi.vue";
import EmptyState from "../../components/EmptyState.vue";
import FormField from "../../components/FormField.vue";
import BrandAvatar from "../../components/BrandAvatar.vue";

/*
 * Marka yönetimi (platform). Yeni marka, logo, açıklama, görünürlük ve onay
 * işareti buradan yönetilir; kod ya da dağıtım gerekmez. Logo yalnızca
 * panelden yüklenir (PNG/JPEG/WebP, 2 MB): sunucu dosyanın gerçek türünü
 * baytlardan doğrular. Başarısız yükleme mevcut logoyu değiştirmez.
 */
const toast = useToastStore();
const items = ref([]);
const loading = ref(true);
const yuklemeHatasi = ref("");
const saving = ref(false);
const uploading = ref(false);
const editing = ref(null); // null = liste; "yeni" ya da marka kaydı
const form = reactive({ name: "", description: "", logoUrl: "", verified: false, status: "active", version: 1 });

async function load() {
  loading.value = true;
  yuklemeHatasi.value = "";
  try {
    items.value = (await api.get("/admin/brands")).items;
  } catch (e) {
    yuklemeHatasi.value = e.message || "Markalar yüklenemedi.";
  } finally {
    loading.value = false;
  }
}

function yeni() {
  Object.assign(form, { name: "", description: "", logoUrl: "", verified: false, status: "active", version: 1 });
  editing.value = "yeni";
}

function duzenle(marka) {
  Object.assign(form, {
    name: marka.name,
    description: marka.description ?? "",
    logoUrl: marka.logoUrl ?? "",
    verified: Boolean(marka.verified),
    status: marka.status,
    version: marka.version
  });
  editing.value = marka;
}

async function logoSec(olay) {
  const dosya = olay.target.files?.[0];
  olay.target.value = "";
  if (!dosya) return;
  uploading.value = true;
  try {
    form.logoUrl = (await api.upload("/admin/gorseller", dosya)).imageUrl;
    toast.success("Logo yüklendi; kaydedince yayına girer.");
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
      description: form.description,
      logoUrl: form.logoUrl || null,
      verified: form.verified,
      status: form.status
    };
    if (editing.value === "yeni") await api.post("/admin/brands", govde);
    else await api.put(`/admin/brands/${editing.value.id}`, { ...govde, version: form.version });
    toast.success("Marka kaydedildi.");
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

onMounted(load);
</script>

<template>
  <div>
    <PageHeader title="Markalar" description="Marka ekleyin, logo yükleyin, vitrinde gösterin veya gizleyin.">
      <template #actions>
        <button v-if="!editing" type="button" class="btn-primary" @click="yeni">Yeni marka</button>
      </template>
    </PageHeader>

    <form v-if="editing" class="card mt-4 max-w-2xl space-y-4 p-5" @submit.prevent="kaydet">
      <h2 class="text-base font-semibold text-ink-900">
        {{ editing === "yeni" ? "Yeni marka" : `${editing.name} düzenle` }}
      </h2>
      <FormField id="marka-ad" label="Marka adı" required>
        <input id="marka-ad" v-model="form.name" class="field" maxlength="120" required />
      </FormField>
      <FormField id="marka-acik" label="Açıklama" hint="Üreticinin ne ürettiğini anlatın; fiyat ya da 'en iyi' gibi iddia yazmayın.">
        <textarea id="marka-acik" v-model="form.description" class="field" rows="3" maxlength="2000" />
      </FormField>
      <div>
        <span class="field-label">Logo</span>
        <div class="flex items-center gap-4">
          <BrandAvatar :brand="{ name: form.name || '?', logoUrl: form.logoUrl || null }" size="h-16 w-16" />
          <label class="btn-secondary cursor-pointer">
            {{ uploading ? "Yükleniyor…" : form.logoUrl ? "Logoyu değiştir" : "Logo yükle" }}
            <input type="file" accept="image/png,image/jpeg,image/webp" class="sr-only" :disabled="uploading" @change="logoSec" />
          </label>
          <button v-if="form.logoUrl" type="button" class="btn-ghost" @click="form.logoUrl = ''">Logoyu kaldır</button>
        </div>
        <p class="mt-1 text-xs text-ink-500">PNG, JPEG veya WebP, en fazla 2 MB. Logo kullanım hakkı sizde olmalı.</p>
      </div>
      <div class="grid gap-4 sm:grid-cols-2">
        <FormField id="marka-durum" label="Görünürlük">
          <select id="marka-durum" v-model="form.status" class="field">
            <option value="active">Vitrinde göster</option>
            <option value="hidden">Gizle</option>
          </select>
        </FormField>
        <label class="flex items-center gap-2 pt-7 text-sm text-ink-700">
          <input v-model="form.verified" type="checkbox" class="h-4 w-4 rounded border-ink-300" />
          Resmî marka sayfası olarak onaylandı
        </label>
      </div>
      <div class="flex gap-2">
        <button type="submit" class="btn-primary" :disabled="saving || uploading">{{ saving ? "Kaydediliyor…" : "Kaydet" }}</button>
        <button type="button" class="btn-secondary" @click="editing = null">Vazgeç</button>
      </div>
    </form>

    <LoadingBlock v-else-if="loading" :rows="4" />

    <YuklemeHatasi v-else-if="yuklemeHatasi" :mesaj="yuklemeHatasi" @tekrar="load" />
    <EmptyState v-else-if="!items.length" title="Henüz marka yok" />
    <div v-else class="table-wrap mt-4">
      <table class="table">
        <thead>
          <tr>
            <th>Marka</th>
            <th class="hidden sm:table-cell">Görünürlük</th>
            <th class="hidden text-right sm:table-cell">Ürün</th>
            <th><span class="sr-only">İşlem</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="marka in items" :key="marka.id">
            <td>
              <div class="flex items-center gap-3">
                <BrandAvatar :brand="marka" size="h-10 w-10" />
                <div class="min-w-0">
                  <p class="truncate font-medium text-ink-900">{{ marka.name }}</p>
                  <p class="hidden text-xs text-ink-500 sm:block">/markalar/{{ marka.slug }}{{ marka.verified ? " · onaylı" : "" }}</p>
                  <p v-if="marka.status === 'hidden'" class="text-xs text-ink-500 sm:hidden">Gizli</p>
                </div>
              </div>
            </td>
            <td class="hidden sm:table-cell">{{ marka.status === "hidden" ? "Gizli" : "Vitrinde" }}</td>
            <td class="hidden text-right tabular-nums sm:table-cell">{{ marka.productCount }}</td>
            <td class="text-right">
              <button type="button" class="btn-secondary" @click="duzenle(marka)">Düzenle</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
