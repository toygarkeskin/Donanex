<script setup>
import { computed, onMounted, reactive, ref, watch } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";
import { api } from "../../lib/api";
import { useMagaza } from "../../lib/magaza";
import { toAmount } from "../../lib/format";
import { useToastStore } from "../../stores/toast";
import PageHeader from "../../components/PageHeader.vue";
import FormField from "../../components/FormField.vue";
import ProductImage from "../../components/ProductImage.vue";
import YuklemeHatasi from "../../components/YuklemeHatasi.vue";
import AlertBox from "../../components/AlertBox.vue";
import StokGecmisi from "../../components/StokGecmisi.vue";
import AlisFiyatiGecmisi from "../../components/AlisFiyatiGecmisi.vue";
import FiyatGecmisi from "../../components/FiyatGecmisi.vue";
import VaryantYonetimi from "../../components/VaryantYonetimi.vue";

const route = useRoute();
const { id: storeId, params: magazaParams } = useMagaza();
const router = useRouter();
const toast = useToastStore();

const isEdit = computed(() => Boolean(route.params.productId));

const form = reactive({
  name: "",
  description: "",
  price: "",
  stock: 0,
  imageUrl: "",
  // Kapağın YANINDAKİ görseller. Kapak ayrı tutuluyor çünkü ürün kartı,
  // sepet ve sipariş kaydı onu kullanıyor; galeri yalnızca ürün sayfasında.
  galleryUrls: [],
  sku: "",
  categoryId: "",
  brandId: "",
  // Yeni ürün varsayılan olarak YAYINDA: taslakta açıldığında mağaza ürünü
  // ekleyip vitrinde göremiyor ve "eklenmedi" sanıyordu. Taslak hâlâ seçilebilir.
  status: "active"
});

/*
 * Form açıldığındaki stok. Sunucu bununla karşılaştırır: form açıkken satış olduysa eski
 * adet geri yazılmaz. Uyuşmazlıkta güncel adet buraya alınır; ikinci kayıt bilinçli sayılır.
 */
const beklenenStok = ref(null);

const categories = ref([]);

/*
 * Listede olmayan kategori (ör. RAM) formdan eklenebiliyor.
 *
 * Seçim listesi DURUYOR — kullanıcı önce var olanlardan seçiyor; yalnızca
 * aradığı yoksa altındaki bağlantıyla yeni ad yazıyor. Sunucu "bul ya da
 * oluştur" çalışıyor: aynı adla kategori zaten varsa yenisi açılmıyor,
 * mevcut olan seçiliyor. Böylece "Ram", "RAM" ve "ram" tek kategori kalıyor.
 */
const kategoriEkleAcik = ref(false);
const yeniKategoriAdi = ref("");
const kategoriEkleniyor = ref(false);

async function kategoriEkle() {
  const ad = yeniKategoriAdi.value.trim();
  if (!ad) return;
  kategoriEkleniyor.value = true;
  try {
    const { category, created } = await api.post(`/stores/${storeId.value}/categories`, { name: ad });
    if (!categories.value.some((k) => k.id === category.id)) {
      categories.value = [...categories.value, category].sort((a, b) => a.name.localeCompare(b.name, "tr"));
    }
    form.categoryId = category.id;
    toast.success(created ? `"${category.name}" kategorisi eklendi ve seçildi.` : `"${category.name}" zaten vardı, o seçildi.`);
    yeniKategoriAdi.value = "";
    kategoriEkleAcik.value = false;
  } catch (error) {
    toast.error(error.message);
  } finally {
    kategoriEkleniyor.value = false;
  }
}
const brands = ref([]);

/*
 * Listede olmayan marka (ör. Kingston) da kategori gibi formdan ekleniyor;
 * sunucu "bul ya da oluştur" çalışıyor ("KINGSTON" ile "Kingston" tek marka).
 * Önceden marka listesi sabitti: listede olmayan markanın ürünü markasız
 * kalıyor, ürün sayfasında marka bağlantısı çıkmıyordu.
 */
const markaEkleAcik = ref(false);
const yeniMarkaAdi = ref("");
const markaEkleniyor = ref(false);

async function markaEkle() {
  const ad = yeniMarkaAdi.value.trim();
  if (!ad) return;
  markaEkleniyor.value = true;
  try {
    const { brand, created } = await api.post(`/stores/${storeId.value}/brands`, { name: ad });
    if (!brands.value.some((m) => m.id === brand.id)) {
      brands.value = [...brands.value, brand].sort((a, b) => a.name.localeCompare(b.name, "tr"));
    }
    form.brandId = brand.id;
    toast.success(created ? `"${brand.name}" markası eklendi ve seçildi.` : `"${brand.name}" zaten vardı, o seçildi.`);
    yeniMarkaAdi.value = "";
    markaEkleAcik.value = false;
  } catch (error) {
    toast.error(error.message);
  } finally {
    markaEkleniyor.value = false;
  }
}
const yukleniyor = ref(false);
const dosyaAlani = ref(null);
const galeriAlani = ref(null);
const galeriYukleniyor = ref(false);

const EN_BUYUK = 2 * 1024 * 1024;
/** Sunucudaki sınırla aynı: domain katmanı 5'ten fazlasını reddediyor. */
const EN_FAZLA_GALERI = 5;

/*
 * Görsel, ürün kaydedilmeden ÖNCE yüklenir ve dönen adres forma yazılır.
 * Böylece henüz var olmayan bir ürüne de görsel seçilebilir; sunucu tarafında
 * görsel bir ürüne bağlı değildir.
 */
async function gorselSecildi(olay) {
  const dosya = olay.target.files?.[0];
  if (!dosya) return;

  // Sunucu da aynı sınırı uygular; buradaki denetim yalnızca 2 MB'lık bir
  // dosyayı boşuna yüklememek için.
  if (dosya.size > EN_BUYUK) {
    toast.error("Görsel en fazla 2 MB olabilir.");
    if (dosyaAlani.value) dosyaAlani.value.value = "";
    return;
  }

  yukleniyor.value = true;
  try {
    const sonuc = await api.upload(`/stores/${storeId.value}/gorseller`, dosya);
    form.imageUrl = sonuc.imageUrl;
    toast.success("Görsel yüklendi.");
  } catch (hata) {
    toast.error(hata.message ?? "Görsel yüklenemedi.");
    if (dosyaAlani.value) dosyaAlani.value.value = "";
  } finally {
    yukleniyor.value = false;
  }
}

/**
 * Ek görseller: birden çok dosya seçilebilir, her biri tek tek yüklenir.
 *
 * Tek tek yükleniyor çünkü yükleme ucu tek dosya alıyor; üçü birden
 * seçildiğinde biri reddedilse bile diğerleri kaydedilmiş olur. Sınır
 * aşılırsa fazlası sessizce atılmaz, kullanıcıya söylenir.
 */
async function galeriSecildi(olay) {
  const dosyalar = [...(olay.target.files ?? [])];
  if (!dosyalar.length) return;

  const yer = EN_FAZLA_GALERI - form.galleryUrls.length;
  if (yer <= 0) {
    toast.error(`En fazla ${EN_FAZLA_GALERI} ek görsel eklenebilir.`);
    if (galeriAlani.value) galeriAlani.value.value = "";
    return;
  }
  if (dosyalar.length > yer) {
    toast.error(`Yalnızca ${yer} görsel daha eklenebilir; ilk ${yer} tanesi yüklendi.`);
  }

  galeriYukleniyor.value = true;
  try {
    for (const dosya of dosyalar.slice(0, yer)) {
      if (dosya.size > EN_BUYUK) {
        toast.error(`${dosya.name} 2 MB'tan büyük, atlandı.`);
        continue;
      }
      try {
        const sonuc = await api.upload(`/stores/${storeId.value}/gorseller`, dosya);
        if (!form.galleryUrls.includes(sonuc.imageUrl)) form.galleryUrls.push(sonuc.imageUrl);
      } catch (hata) {
        toast.error(`${dosya.name} yüklenemedi: ${hata.message ?? ""}`);
      }
    }
  } finally {
    galeriYukleniyor.value = false;
    // Aynı dosya ikinci kez seçilebilsin diye alan temizlenir.
    if (galeriAlani.value) galeriAlani.value.value = "";
  }
}

function galeridenCikar(adres) {
  form.galleryUrls = form.galleryUrls.filter((mevcut) => mevcut !== adres);
}

/** Ek görseli kapak yapar; eski kapak galeriye düşer, hiçbir görsel kaybolmaz. */
function kapakYap(adres) {
  const eskiKapak = form.imageUrl;
  form.galleryUrls = form.galleryUrls.filter((mevcut) => mevcut !== adres);
  if (eskiKapak && !form.galleryUrls.includes(eskiKapak)) form.galleryUrls.unshift(eskiKapak);
  form.imageUrl = adres;
}

const saving = ref(false);
const error = ref("");
const loading = ref(true);
const yuklemeHatasi = ref("");
const formAcik = computed(() => !loading.value && !yuklemeHatasi.value);

async function load() {
  yuklemeHatasi.value = "";
  try {
    categories.value = (await api.get("/categories")).items;
    // tumu=1: satışta ürünü olmayan markalar da seçilebilsin (vitrin listesi onları gizliyor).
    brands.value = (await api.get("/brands?tumu=1")).items ?? [];

    if (isEdit.value) {
      // Tek ürün ucu: liste en çok 100 kayıt döndürdüğü için 100'den fazla ürünü
      // olan mağazada eski ürünler listeden bulunamıyordu. Yalnızca "yok" (404)
      // ürün bulunamadı demektir; başka hata yükleme hatası olarak görünür.
      let product;
      try {
        product = await api.get(`/stores/${storeId.value}/products/${route.params.productId}`);
      } catch (e) {
        if (e.status !== 404) throw e;
      }
      if (!product) {
        error.value = "Ürün bulunamadı.";
        return;
      }
      Object.assign(form, {
        name: product.name,
        description: product.description,
        price: toAmount(product.price),
        stock: product.stock,
        imageUrl: product.imageUrl,
        galleryUrls: [...(product.galleryUrls ?? [])],
        sku: product.sku || "",
        categoryId: product.categoryId || "",
        brandId: product.brandId || "",
        status: product.status
      });
      beklenenStok.value = product.stock;
    }
  } catch (e) {
    yuklemeHatasi.value = e.message || "Ürün bilgileri yüklenemedi.";
  } finally {
    loading.value = false;
  }
}

async function submit() {
  error.value = "";
  saving.value = true;
  try {
    const payload = { ...form, categoryId: form.categoryId || null, brandId: form.brandId || null, sku: form.sku || null };
    const result = isEdit.value
      ? await api.put(`/stores/${storeId.value}/products/${route.params.productId}`, { ...payload, expectedStock: beklenenStok.value })
      : await api.post(`/stores/${storeId.value}/products`, payload);

    toast.success(result.message);
    router.push({ name: "store-products", params: magazaParams.value });
  } catch (requestError) {
    error.value = requestError.message;
    if (requestError.details?.reason === "stock_changed") beklenenStok.value = requestError.details.currentStock;
  } finally {
    saving.value = false;
  }
}

function tekrarYukle() {
  loading.value = true;
  load();
}

onMounted(load);
// Varyant listesinden kardeş ürüne geçince aynı sayfa yeni ürünle dolsun.
watch(
  () => route.params.productId,
  (yeni, eski) => {
    if (yeni && yeni !== eski) {
      loading.value = true;
      error.value = "";
      load();
    }
  }
);
</script>

<template>
  <div>
    <PageHeader :title="isEdit ? 'Ürünü düzenle' : 'Yeni ürün'">
      <template #actions>
        <RouterLink :to="{ name: 'store-products', params: magazaParams }" class="btn-secondary">
          ← Ürünler
        </RouterLink>
      </template>
    </PageHeader>

    <AlertBox v-if="error" tone="error" class="mb-6">{{ error }}</AlertBox>

    <YuklemeHatasi v-if="yuklemeHatasi" :mesaj="yuklemeHatasi" class="mb-6" @tekrar="tekrarYukle" />

    <form v-if="formAcik" class="card form-izgara p-5" @submit.prevent="submit">
      <div class="space-y-4">
      <FormField id="name" label="Ürün adı" required>
        <input id="name" v-model="form.name" type="text" class="field" required maxlength="250" />
      </FormField>

      <FormField id="description" label="Açıklama" required>
        <textarea id="description" v-model="form.description" rows="5" class="field" required maxlength="5000" />
      </FormField>

      <div class="grid gap-4 sm:grid-cols-3">
        <FormField id="price" label="Fiyat (TL)" required hint="Örnek: 199.90">
          <input id="price" v-model="form.price" type="text" inputmode="decimal" class="field" required />
        </FormField>
        <FormField id="stock" label="Stok adedi" required>
          <input id="stock" v-model.number="form.stock" type="number" min="0" class="field" required />
        </FormField>
        <FormField id="sku" label="Stok kodu">
          <input id="sku" v-model="form.sku" type="text" class="field" maxlength="60" />
        </FormField>
      </div>

      </div>
      <div class="space-y-4">
      <FormField id="gorselDosya" label="Kapak görseli" hint="PNG, JPEG ya da WebP — en fazla 2 MB.">
        <div class="flex flex-wrap items-center gap-3">
          <input
            id="gorselDosya"
            ref="dosyaAlani"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            class="field"
            :disabled="yukleniyor"
            @change="gorselSecildi"
          />
          <span v-if="yukleniyor" class="text-xs text-ink-500">Yükleniyor…</span>
        </div>
      </FormField>

      <FormField
        id="imageUrl"
        label="Görsel adresi"
        required
        hint="Dosya seçerseniz burası kendiliğinden dolar. Dilerseniz /images/… ya da https:// ile başlayan bir adres de yazabilirsiniz."
      >
        <input id="imageUrl" v-model="form.imageUrl" type="text" class="field" required maxlength="500" />
      </FormField>

      <div v-if="form.imageUrl" class="flex items-center gap-3">
        <div class="h-24 w-24 overflow-hidden rounded-lg border border-ink-200">
          <ProductImage :src="form.imageUrl" alt="Önizleme" padding="p-2" :lazy="false" />
        </div>
        <span class="text-xs text-ink-500">Kapak önizlemesi — vitrinde böyle görünür</span>
      </div>

      <!--
        Ek görseller. Kapak ayrı duruyor: ürün kartı, sepet ve sipariş kaydı
        hep kapağı kullanıyor, galeri yalnızca ürün sayfasında görünüyor.
        Bu yüzden galeriden bir görseli kapak yapmak ayrı bir düğme — sıradan
        bir sürükleme değil, bilinçli bir seçim.
      -->
      <FormField
        id="galeriDosya"
        :label="`Ek görseller (${form.galleryUrls.length}/${EN_FAZLA_GALERI})`"
        hint="Birden çok dosya seçebilirsiniz. Ürün sayfasında kapakla birlikte küçük resimler hâlinde görünür."
      >
        <div class="flex flex-wrap items-center gap-3">
          <input
            id="galeriDosya"
            ref="galeriAlani"
            type="file"
            multiple
            accept="image/png,image/jpeg,image/webp"
            class="field"
            :disabled="galeriYukleniyor || form.galleryUrls.length >= EN_FAZLA_GALERI"
            @change="galeriSecildi"
          />
          <span v-if="galeriYukleniyor" class="text-xs text-ink-500">Yükleniyor…</span>
        </div>
      </FormField>

      <ul v-if="form.galleryUrls.length" class="flex flex-wrap gap-3">
        <li v-for="adres in form.galleryUrls" :key="adres" class="w-28">
          <div class="h-24 w-28 overflow-hidden rounded-lg border border-ink-200">
            <ProductImage :src="adres" padding="p-2" />
          </div>
          <div class="mt-1 flex justify-between gap-1 text-xs">
            <button type="button" class="text-brand-600 hover:underline" @click="kapakYap(adres)">Kapak yap</button>
            <button type="button" class="text-red-600 hover:underline" @click="galeridenCikar(adres)">Kaldır</button>
          </div>
        </li>
      </ul>

      </div>
      <div class="tam grid gap-4 sm:grid-cols-3">
        <FormField id="categoryId" label="Kategori">
          <select id="categoryId" v-model="form.categoryId" class="field">
            <option value="">Seçilmedi</option>
            <option v-for="category in categories" :key="category.id" :value="category.id">
              {{ category.name }}
            </option>
          </select>

          <button
            v-if="!kategoriEkleAcik"
            type="button"
            class="mt-1.5 text-xs font-medium text-brand-600 hover:underline"
            @click="kategoriEkleAcik = true"
          >
            + Listede yok mu? Yeni kategori ekle
          </button>
          <!-- Form içinde ayrı <form> olamaz; Enter yalnızca bu alanda kategori ekliyor. -->
          <div v-else class="mt-2 flex gap-2">
            <input
              v-model="yeniKategoriAdi"
              type="text"
              class="field"
              maxlength="120"
              placeholder="Ör. RAM"
              aria-label="Yeni kategori adı"
              @keydown.enter.prevent="kategoriEkle"
            />
            <button
              type="button"
              class="btn-primary shrink-0"
              :disabled="kategoriEkleniyor || !yeniKategoriAdi.trim()"
              @click="kategoriEkle"
            >
              {{ kategoriEkleniyor ? "Ekleniyor…" : "Ekle" }}
            </button>
            <button type="button" class="btn-ghost shrink-0" @click="kategoriEkleAcik = false; yeniKategoriAdi = ''">
              Vazgeç
            </button>
          </div>
        </FormField>
        <!--
          Marka kategoriden ayrı: kategori ürünün NE olduğunu ("Mouse"),
          marka KİMİN ürettiğini ("Logitech") söyler. İkisi de isteğe bağlı,
          çünkü markasız jenerik ürünler de satılabiliyor.
        -->
        <FormField id="brandId" label="Marka" hint="Ürün markalar sayfasında bu markanın altında listelenir.">
          <select id="brandId" v-model="form.brandId" class="field">
            <option value="">Seçilmedi</option>
            <option v-for="marka in brands" :key="marka.id" :value="marka.id">{{ marka.name }}</option>
          </select>

          <button
            v-if="!markaEkleAcik"
            type="button"
            class="mt-1.5 text-xs font-medium text-brand-600 hover:underline"
            @click="markaEkleAcik = true"
          >
            + Listede yok mu? Yeni marka ekle
          </button>
          <div v-else class="mt-2 flex gap-2">
            <input
              v-model="yeniMarkaAdi"
              type="text"
              class="field"
              maxlength="120"
              placeholder="Ör. Kingston"
              aria-label="Yeni marka adı"
              @keydown.enter.prevent="markaEkle"
            />
            <button
              type="button"
              class="btn-primary shrink-0"
              :disabled="markaEkleniyor || !yeniMarkaAdi.trim()"
              @click="markaEkle"
            >
              {{ markaEkleniyor ? "Ekleniyor…" : "Ekle" }}
            </button>
            <button type="button" class="btn-ghost shrink-0" @click="markaEkleAcik = false; yeniMarkaAdi = ''">
              Vazgeç
            </button>
          </div>
        </FormField>
        <FormField id="status" label="Durum" hint="Taslak ürünler vitrinde görünmez.">
          <select id="status" v-model="form.status" class="field">
            <option value="draft">Taslak</option>
            <option value="active">Yayında</option>
            <option value="archived">Arşivde</option>
          </select>
        </FormField>
      </div>

      <div class="tam flex gap-2 pt-2">
        <button type="submit" class="btn-primary" :disabled="saving">
          {{ saving ? "Kaydediliyor…" : isEdit ? "Değişiklikleri kaydet" : "Ürünü oluştur" }}
        </button>
        <RouterLink :to="{ name: 'store-products', params: magazaParams }" class="btn-secondary">
          Vazgeç
        </RouterLink>
      </div>
    </form>

    <div class="mt-6 grid items-start gap-6 xl:grid-cols-2">
    <VaryantYonetimi
      v-if="isEdit && formAcik && storeId"
      :key="`v-${route.params.productId}`"
      :store-id="storeId"
      :store-slug="magazaParams.storeSlug"
      :product-id="String(route.params.productId)"
      :product-name="form.name"
    />
    <StokGecmisi v-if="isEdit && formAcik && storeId" :key="`s-${route.params.productId}`" :store-id="storeId" :product-id="String(route.params.productId)" />
    <FiyatGecmisi v-if="isEdit && formAcik && storeId" :key="`f-${route.params.productId}`" :store-id="storeId" :product-id="String(route.params.productId)" />
    <AlisFiyatiGecmisi v-if="isEdit && formAcik && storeId" :key="`a-${route.params.productId}`" :store-id="storeId" :product-id="String(route.params.productId)" />
    </div>
  </div>
</template>
