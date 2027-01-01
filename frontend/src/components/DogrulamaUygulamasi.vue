<script setup>
import { nextTick, ref } from "vue";
import QRCode from "qrcode";
import { api } from "../lib/api";
import { useToastStore } from "../stores/toast";
import AlertBox from "./AlertBox.vue";
import FormField from "./FormField.vue";

/*
 * Doğrulama uygulaması (Google Authenticator, Microsoft Authenticator, 1Password…).
 *
 * Kurulum iki adım: parola → QR ve ilk kod. Kod doğrulanmadan açılmaz; yanlış
 * okutulmuş bir QR kişiyi hesabının dışında bırakmaz. Gizli anahtar yalnızca
 * bu ekranda, bellekte durur.
 */
defineProps({ acik: { type: Boolean, default: false } });
const emit = defineEmits(["degisti"]);
const toast = useToastStore();
const parola = ref("");
const kod = ref("");
const kurulum = ref(null);
const calisiyor = ref(false);
const hata = ref("");
const kodAlani = ref(null);

async function calistir(is) {
  hata.value = "";
  calisiyor.value = true;
  try {
    await is();
  } catch (e) {
    hata.value = e.message;
  } finally {
    calisiyor.value = false;
  }
}

const baslat = () =>
  calistir(async () => {
    const { secret, uri } = await api.post("/me/totp/setup", { currentPassword: parola.value });
    parola.value = "";
    kurulum.value = { secret, gorsel: await QRCode.toDataURL(uri, { margin: 1, width: 200 }) };
    await nextTick();
    kodAlani.value?.focus();
  });

const ac = () =>
  calistir(async () => {
    try {
      const sonuc = await api.post("/me/totp/enable", { code: kod.value });
      kurulum.value = null;
      toast.success(sonuc.message);
      emit("degisti");
    } finally {
      kod.value = "";
    }
  });

const kapat = () =>
  calistir(async () => {
    const sonuc = await api.post("/me/totp/disable", { currentPassword: parola.value });
    parola.value = "";
    toast.success(sonuc.message);
    emit("degisti");
  });

function vazgec() {
  kurulum.value = null;
  kod.value = "";
  hata.value = "";
}
</script>

<template>
  <section id="uygulama" class="card scroll-mt-24 p-5" aria-labelledby="uygulama-baslik">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h2 id="uygulama-baslik" class="text-base font-semibold text-ink-900">Doğrulama uygulaması</h2>
      <span class="text-sm font-medium" :class="acik ? 'text-emerald-700' : 'text-ink-500'">{{ acik ? "Açık" : "Kapalı" }}</span>
    </div>
    <p class="mt-1 max-w-xl text-sm text-ink-500">
      Girişteki 6 haneli kodu e-posta yerine telefonunuzdaki uygulamadan alın (Google Authenticator, Microsoft
      Authenticator gibi). İnternet olmadan da çalışır.
    </p>
    <AlertBox v-if="hata" tone="error" class="mt-4">{{ hata }}</AlertBox>

    <form v-if="kurulum" class="mt-4 space-y-4" @submit.prevent="ac">
      <p class="text-sm text-ink-700">Uygulamada QR kodu okutun, sonra ekranda çıkan 6 haneli kodu yazın.</p>
      <img :src="kurulum.gorsel" alt="Doğrulama uygulaması için QR kod" width="200" height="200" class="rounded-lg border border-ink-200" />
      <p class="text-sm text-ink-500">
        Okutamıyorsanız bu anahtarı elle girin:
        <code class="block break-all font-mono text-ink-900">{{ kurulum.secret }}</code>
      </p>
      <FormField id="uygulama-kodu" label="Uygulamadaki kod" required>
        <input
          id="uygulama-kodu"
          ref="kodAlani"
          v-model="kod"
          type="text"
          inputmode="numeric"
          autocomplete="one-time-code"
          maxlength="7"
          required
          class="field max-w-48 font-mono"
        />
      </FormField>
      <div class="flex gap-2">
        <button type="submit" class="btn-primary" :disabled="calisiyor || !/^\d{6}$/.test(kod.replace(/\s/g, ''))">Aç</button>
        <button type="button" class="btn-ghost" @click="vazgec">Vazgeç</button>
      </div>
    </form>

    <form v-else class="mt-4 flex flex-wrap items-end gap-3" @submit.prevent="acik ? kapat() : baslat()">
      <FormField id="uygulama-parola" label="Mevcut parola" class="min-w-56 flex-1">
        <input id="uygulama-parola" v-model="parola" type="password" autocomplete="current-password" maxlength="200" required class="field" />
      </FormField>
      <button type="submit" :class="acik ? 'btn-ghost text-red-600' : 'btn-primary'" :disabled="calisiyor || !parola">
        {{ acik ? "Kapat" : "Kurulumu başlat" }}
      </button>
    </form>
  </section>
</template>
