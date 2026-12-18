<script setup>
import { onMounted, reactive, ref } from "vue";
import { api } from "../../lib/api";
import { useToastStore } from "../../stores/toast";
import { bakimYukle } from "../../lib/footerAyari";
import PageHeader from "../../components/PageHeader.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import YuklemeHatasi from "../../components/YuklemeHatasi.vue";
import FormField from "../../components/FormField.vue";
import AlertBox from "../../components/AlertBox.vue";
import ConfirmDialog from "../../components/ConfirmDialog.vue";

/*
 * Bakım modu (platform). "Yayında" = bakım AÇIK: ziyaretçiler siteyi gezebilir,
 * ama sepet, sipariş, hesap ve mağaza paneli gibi yazma işlemleri geçici olarak
 * kapanır. Yönetim paneli ve giriş açık kalır, bakımı buradan kapatırsınız.
 * Açma ve kapama sürüm geçmişine ve denetim kaydına düşer.
 */
const toast = useToastStore();
const loading = ref(true);
const yuklemeHatasi = ref("");
const saving = ref(false);
const kayitVar = ref(false);
const gecmis = ref([]);
const acikOnayi = ref(false);
// Sunucudaki durum: onay yalnızca bakımı AÇARKEN istenir (kapatmak güvenli yöndür).
const eskiAcik = ref(false);
const form = reactive({ message: "", acik: false, version: 0 });
const VARSAYILAN = "Kısa bir bakım çalışması yapıyoruz. Sepet ve sipariş işlemleri geçici olarak kapalı; birazdan tekrar deneyin.";

async function load() {
  loading.value = true;
  yuklemeHatasi.value = "";
  try {
    const { setting, revisions } = await api.get("/admin/site-settings/maintenance");
    gecmis.value = revisions;
    kayitVar.value = setting.version > 0;
    form.message = kayitVar.value ? setting.data.message : VARSAYILAN;
    form.acik = kayitVar.value && setting.status === "published";
    form.version = kayitVar.value ? setting.version : 0;
    eskiAcik.value = form.acik;
  } catch (e) {
    yuklemeHatasi.value = e.message || "Bakım ayarı yüklenemedi.";
  } finally {
    loading.value = false;
  }
}

// Bakım açılınca müşteriler sipariş veremez: etkisi geniş olduğu için onay ister.
function gonder() {
  if (form.acik && !eskiAcik.value) acikOnayi.value = true;
  else kaydet();
}

async function kaydet() {
  if (saving.value) return;
  acikOnayi.value = false;
  saving.value = true;
  try {
    await api.put("/admin/site-settings/maintenance", {
      version: form.version || undefined,
      status: form.acik ? "published" : "draft",
      data: { message: form.message }
    });
    toast.success(form.acik ? "Bakım modu AÇIK." : "Bakım modu kapalı.");
    await load();
    await bakimYukle();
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
    <PageHeader title="Bakım modu" description="Açıkken ziyaretçiler gezebilir ama sepet ve sipariş geçici olarak kapanır." />
    <LoadingBlock v-if="loading" :rows="3" />
    <YuklemeHatasi v-else-if="yuklemeHatasi" :mesaj="yuklemeHatasi" @tekrar="load" />
    <form v-else class="card form-izgara mt-4 p-5" @submit.prevent="gonder">
      <div class="space-y-5">
      <p class="text-sm text-ink-600">
        Durum: <strong>{{ form.acik ? "Bakım AÇIK" : "Kapalı" }}</strong>
        <span v-if="kayitVar"> · sürüm {{ form.version }}</span>
      </p>
      <AlertBox v-if="form.acik" tone="warn">Bakım açık: müşteriler şu anda sipariş veremiyor.</AlertBox>
      <FormField id="bk-mesaj" label="Ziyaretçiye gösterilen mesaj" hint="Sitenin en üstünde şerit olarak görünür. En fazla 200 karakter.">
        <textarea id="bk-mesaj" v-model="form.message" class="field" rows="3" maxlength="200" required></textarea>
      </FormField>
      <label class="flex items-center gap-2 text-sm font-medium text-ink-900">
        <input v-model="form.acik" type="checkbox" class="h-4 w-4" />
        Bakım modunu aç
      </label>
      <button type="submit" class="btn-primary" :disabled="saving">{{ saving ? "Kaydediliyor…" : "Kaydet" }}</button>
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

    <ConfirmDialog
      :open="acikOnayi"
      :busy="saving"
      title="Bakım modu açılsın mı?"
      message="Açılınca müşteriler sepet, sipariş ve hesap işlemlerini yapamaz. Yönetim paneli ve giriş açık kalır."
      confirm-label="Bakımı aç"
      @confirm="kaydet"
      @cancel="acikOnayi = false"
    />
  </div>
</template>
