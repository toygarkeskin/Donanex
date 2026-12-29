<script setup>
import { computed, onMounted, reactive, ref } from "vue";
import { RouterLink } from "vue-router";
import { api } from "../../lib/api";
import { useToastStore } from "../../stores/toast";
import { yilbasiYukle } from "../../lib/yilbasi";
import PageHeader from "../../components/PageHeader.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import YuklemeHatasi from "../../components/YuklemeHatasi.vue";
import FormField from "../../components/FormField.vue";
import AlertBox from "../../components/AlertBox.vue";

/*
 * Yılbaşı görünümü (platform). "Yayında" = AÇIK. Bitiş tarihi boşsa siz kapatana
 * kadar açık kalır; doluysa o günün sonunda sunucu kendiliğinden kapatır.
 * Yalnızca görünümü değiştirir: fiyat, sepet ve sipariş etkilenmez.
 */
const toast = useToastStore();
const loading = ref(true);
const yuklemeHatasi = ref("");
const saving = ref(false);
const kayit = ref(null);
const gecmis = ref([]);
const form = reactive({ acik: false, message: "", snow: true, endsOn: "" });
const VARSAYILAN = "Mutlu yıllar! Yeni yılınız kutlu olsun.";

// Gün sınırı sunucuyla aynı: Europe/Istanbul (UTC+3).
const bugun = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
const tarih = (g) => g.split("-").reverse().join(".");

/** Vitrinin ŞU ANKİ durumu: formdan değil, son kayıttan okunur. */
const durum = computed(() => {
  if (kayit.value?.status !== "published") return "Kapalı";
  const son = kayit.value.data.endsOn;
  if (!son) return "AÇIK (siz kapatana kadar)";
  return son < bugun() ? `Süresi doldu (${tarih(son)})` : `AÇIK (${tarih(son)} gününün sonuna kadar)`;
});

async function load() {
  loading.value = true;
  yuklemeHatasi.value = "";
  try {
    const { setting, revisions } = await api.get("/admin/site-settings/newyear");
    gecmis.value = revisions;
    kayit.value = setting.version > 0 ? setting : null;
    const d = kayit.value?.data;
    const doldu = Boolean(d?.endsOn && d.endsOn < bugun());
    Object.assign(form, {
      // Süresi dolmuş kayıt formda kapalı gelir: yeniden açmak bilinçli bir seçim olsun.
      acik: kayit.value?.status === "published" && !doldu,
      message: d?.message ?? VARSAYILAN,
      snow: d?.snow ?? true,
      endsOn: doldu ? "" : (d?.endsOn ?? "")
    });
  } catch (e) {
    yuklemeHatasi.value = e.message || "Yılbaşı ayarı yüklenemedi.";
  } finally {
    loading.value = false;
  }
}

async function kaydet() {
  if (saving.value) return;
  saving.value = true;
  try {
    await api.put("/admin/site-settings/newyear", {
      version: kayit.value?.version,
      status: form.acik ? "published" : "draft",
      data: { message: form.message, snow: form.snow, endsOn: form.endsOn || null }
    });
    toast.success(form.acik ? "Yılbaşı görünümü AÇIK." : "Yılbaşı görünümü kapalı.");
    await load();
    await yilbasiYukle();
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
    <PageHeader title="Yılbaşı görünümü" description="Vitrine kar, ışıklar ve kırmızı renkler ekler. Fiyatlar ve siparişler etkilenmez." />
    <LoadingBlock v-if="loading" :rows="4" />
    <YuklemeHatasi v-else-if="yuklemeHatasi" :mesaj="yuklemeHatasi" @tekrar="load" />
    <form v-else class="card form-izgara mt-4 p-5" @submit.prevent="kaydet">
      <div class="space-y-5">
        <p class="text-sm text-ink-600">
          Şu an: <strong>{{ durum }}</strong>
        </p>
        <label class="flex items-center gap-2 text-sm font-medium text-ink-900">
          <input id="yb-acik" v-model="form.acik" type="checkbox" class="h-4 w-4" />
          Yılbaşı görünümünü aç
        </label>
        <FormField id="yb-mesaj" label="Kutlama mesajı" hint="Sitenin en üstünde görünür. En fazla 120 karakter.">
          <input id="yb-mesaj" v-model="form.message" class="field" maxlength="120" required />
        </FormField>
        <label class="flex items-center gap-2 text-sm font-medium text-ink-900">
          <input id="yb-kar" v-model="form.snow" type="checkbox" class="h-4 w-4" />
          Kar yağsın
        </label>
        <FormField id="yb-bitis" label="Son gün (isteğe bağlı)" hint="Boş bırakırsanız siz kapatana kadar açık kalır. Seçerseniz o günün sonunda kendiliğinden kapanır.">
          <input id="yb-bitis" v-model="form.endsOn" type="date" class="field" :min="form.acik ? bugun() : undefined" />
        </FormField>
        <AlertBox tone="info">Açık olan sayfalar değişikliği en geç bir dakika içinde görür. Ziyaretçi isterse süslerin hareketini durdurabilir.</AlertBox>
        <div class="flex flex-wrap gap-2">
          <button type="submit" class="btn-primary" :disabled="saving">{{ saving ? "Kaydediliyor…" : "Kaydet" }}</button>
          <RouterLink :to="{ name: 'home' }" class="btn-secondary">Siteye git</RouterLink>
        </div>
      </div>
      <div v-if="gecmis.length">
        <h3 class="text-sm font-semibold text-ink-900">Geçmiş</h3>
        <ul class="mt-2 divide-y divide-ink-200 text-sm text-ink-600">
          <li v-for="r in gecmis" :key="r.version" class="py-2">
            Sürüm {{ r.version }} · {{ new Date(r.createdAt).toLocaleString("tr-TR") }} · {{ r.status === "published" ? "AÇIK" : "kapalı" }}
          </li>
        </ul>
      </div>
    </form>
  </div>
</template>
