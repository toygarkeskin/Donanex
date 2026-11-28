<script setup>
import { onMounted, ref } from "vue";
import { startRegistration, browserSupportsWebAuthn } from "@simplewebauthn/browser";
import { api } from "../lib/api";
import { formatDate } from "../lib/format";
import { useToastStore } from "../stores/toast";
import AppIcon from "./AppIcon.vue";
import AlertBox from "./AlertBox.vue";
import ConfirmDialog from "./ConfirmDialog.vue";

/*
 * Passkey yönetimi (Hesap bilgilerim). Ekle, adlandır, sil.
 *
 * Her cihaz ayrı bir passkey: telefon, iş bilgisayarı… Eşitlenen passkey'ler
 * (iCloud Anahtar Zinciri, Google Parola Yöneticisi) o hesabın bütün
 * cihazlarında geçer; bu bilgi listede gösteriliyor. Parolayla giriş her zaman
 * açık kaldığı için son passkey de silinebilir.
 */
const emit = defineEmits(["degisti"]);
const toast = useToastStore();
const destek = browserSupportsWebAuthn();
const liste = ref([]);
const yukleniyor = ref(true);
const ekleniyor = ref(false);
const hata = ref("");
const duzenlenen = ref(null);
const yeniAd = ref("");
const silinecek = ref(null);

async function yukle() {
  try {
    liste.value = (await api.get("/me/passkeys")).items;
  } catch (e) {
    hata.value = e.message;
  } finally {
    yukleniyor.value = false;
  }
}

async function ekle() {
  hata.value = "";
  ekleniyor.value = true;
  try {
    const options = await api.post("/me/passkeys/options", {});
    let response;
    try {
      response = await startRegistration({ optionsJSON: options });
    } catch (cihazHatasi) {
      hata.value =
        cihazHatasi?.name === "InvalidStateError"
          ? "Bu cihaz için zaten bir passkey kayıtlı."
          : "Passkey oluşturma iptal edildi ya da zaman aşımına uğradı.";
      return;
    }
    const sonuc = await api.post("/me/passkeys", { response });
    toast.success(`"${sonuc.name}" eklendi. Bu cihazla artık parolasız girebilirsiniz.`);
    await yukle();
    emit("degisti");
  } catch (e) {
    hata.value = e.message;
  } finally {
    ekleniyor.value = false;
  }
}

function duzenle(p) {
  duzenlenen.value = p.id;
  yeniAd.value = p.name;
}

async function kaydet(p) {
  try {
    await api.patch(`/me/passkeys/${p.id}`, { name: yeniAd.value });
    duzenlenen.value = null;
    await yukle();
  } catch (e) {
    toast.error(e.message);
  }
}

async function sil() {
  try {
    await api.delete(`/me/passkeys/${silinecek.value.id}`);
    toast.success("Passkey silindi.");
    await yukle();
    emit("degisti");
  } catch (e) {
    toast.error(e.message);
  } finally {
    silinecek.value = null;
  }
}

onMounted(yukle);
</script>

<template>
  <section class="card p-5" aria-labelledby="passkey-baslik">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 id="passkey-baslik" class="flex items-center gap-2 text-base font-semibold text-ink-900">
          <AppIcon name="parmak-izi" :size="20" class="text-brand-600" /> Passkey'ler
        </h2>
        <p class="mt-1 max-w-xl text-sm text-ink-500">
          Parola yazmadan, parmak izi, yüz tanıma ya da cihaz PIN'iyle giriş. Parmak iziniz ve yüzünüz cihazdan
          çıkmaz; Donanex yalnızca açık anahtarı saklar.
        </p>
      </div>
      <button v-if="destek" type="button" class="btn-primary" :disabled="ekleniyor" @click="ekle">
        {{ ekleniyor ? "Cihazınızda onaylayın…" : "+ Passkey ekle" }}
      </button>
    </div>

    <AlertBox v-if="!destek" tone="warn" class="mt-4">
      Bu tarayıcı passkey desteklemiyor. Parola ve e-posta koduyla girişe devam edebilirsiniz.
    </AlertBox>
    <AlertBox v-if="hata" tone="error" class="mt-4">{{ hata }}</AlertBox>

    <p v-if="yukleniyor" class="mt-4 text-sm text-ink-500">Yükleniyor…</p>
    <p v-else-if="!liste.length" class="mt-4 text-sm text-ink-500">Henüz passkey eklemediniz.</p>

    <ul v-else class="mt-4 divide-y divide-ink-100 rounded-lg border border-ink-200">
      <li v-for="p in liste" :key="p.id" class="flex flex-wrap items-center gap-3 p-3">
        <div class="min-w-0 flex-1">
          <form v-if="duzenlenen === p.id" class="flex gap-2" @submit.prevent="kaydet(p)">
            <input v-model="yeniAd" class="field" maxlength="60" aria-label="Passkey adı" required />
            <button type="submit" class="btn-primary shrink-0">Kaydet</button>
            <button type="button" class="btn-ghost shrink-0" @click="duzenlenen = null">Vazgeç</button>
          </form>
          <template v-else>
            <p class="truncate font-medium text-ink-900">{{ p.name }}</p>
            <p class="text-xs text-ink-500">
              Eklendi {{ formatDate(p.createdAt, false) }} ·
              {{ p.lastUsedAt ? `Son kullanım ${formatDate(p.lastUsedAt)}` : "Henüz kullanılmadı" }}
              <template v-if="p.backedUp"> · Cihazlar arasında eşitleniyor</template>
            </p>
          </template>
        </div>
        <div v-if="duzenlenen !== p.id" class="flex gap-1">
          <button type="button" class="btn-ghost text-sm" @click="duzenle(p)">Adlandır</button>
          <button type="button" class="btn-ghost text-sm text-red-600" @click="silinecek = p">Sil</button>
        </div>
      </li>
    </ul>

    <ConfirmDialog
      :open="Boolean(silinecek)"
      :title="silinecek ? `“${silinecek.name}” silinsin mi?` : ''"
      message="Bu cihazla artık parolasız giriş yapılamaz. Parolanızla giriş açık kalır."
      confirm-label="Sil"
      @confirm="sil"
      @cancel="silinecek = null"
    />
  </section>
</template>
