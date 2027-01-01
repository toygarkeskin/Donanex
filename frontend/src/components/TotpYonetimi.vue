<script setup>
import { nextTick, ref } from "vue";
import QRCode from "qrcode";
import { api } from "../lib/api";
import { useToastStore } from "../stores/toast";
import FormField from "./FormField.vue";
import AlertBox from "./AlertBox.vue";

/*
 * Doğrulama uygulaması (Google Authenticator, Microsoft Authenticator, 1Password…).
 *
 * Kurulum iki adım: parola → QR, ardından uygulamadaki kod. Kod onaylanana
 * kadar giriş değişmez. Gizli anahtar yalnızca bu ekranda, bellekte durur;
 * QR tarayıcıda çizilir, hiçbir yere gönderilmez.
 */
defineProps({ acik: { type: Boolean, required: true } });
const emit = defineEmits(["degisti", "kodlar"]);
const toast = useToastStore();

const adim = ref("bos");
const parola = ref("");
const kod = ref("");
const anahtar = ref("");
const qr = ref("");
const hata = ref("");
const calisiyor = ref(false);
const kodAlani = ref(null);

function sifirla() {
  adim.value = "bos";
  parola.value = kod.value = anahtar.value = qr.value = hata.value = "";
}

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

const basla = () =>
  calistir(async () => {
    const r = await api.post("/me/totp/setup", { currentPassword: parola.value });
    anahtar.value = r.secret;
    qr.value = await QRCode.toDataURL(r.uri, { margin: 1, width: 200, errorCorrectionLevel: "M" });
    parola.value = "";
    adim.value = "onay";
    await nextTick();
    kodAlani.value?.focus();
  });

const onayla = () =>
  calistir(async () => {
    const r = await api.post("/me/totp/confirm", { code: kod.value });
    sifirla();
    toast.success(r.message);
    if (r.recoveryCodes?.length) emit("kodlar", r.recoveryCodes);
    emit("degisti");
  });

/* Aynı alana uygulamadaki 6 hane ya da 8 karakterli kurtarma kodu yazılabilir. */
const kapat = () =>
  calistir(async () => {
    const temiz = kod.value.replace(/[\s-]+/g, "");
    const r = await api.post("/me/totp/disable", {
      currentPassword: parola.value,
      ...(/^\d{6}$/.test(temiz) ? { code: temiz } : { recoveryCode: kod.value })
    });
    sifirla();
    toast.success(r.message);
    emit("degisti");
  });
</script>

<template>
  <div class="mt-4 rounded-lg border border-ink-200 p-4">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="min-w-0 flex-1">
        <p class="font-medium text-ink-900">Doğrulama uygulaması</p>
        <p class="mt-0.5 text-sm text-ink-500">
          <template v-if="acik">Açık: girişte e-posta kodu yerine uygulamanızdaki kod soruluyor.</template>
          <template v-else>
            Kodu e-posta yerine telefonunuzdaki bir uygulamadan alın (Google Authenticator, Microsoft Authenticator vb.).
          </template>
        </p>
      </div>
      <button v-if="adim === 'bos'" type="button" class="btn-secondary" @click="adim = acik ? 'kapat' : 'parola'">
        {{ acik ? "Uygulamayı kapat" : "Uygulama ekle" }}
      </button>
    </div>

    <form v-if="adim === 'parola'" class="mt-4 space-y-3" @submit.prevent="basla">
      <FormField id="totp-parola" label="Mevcut parola" required>
        <input id="totp-parola" v-model="parola" type="password" class="field" required autocomplete="current-password" maxlength="200" />
      </FormField>
      <div class="flex flex-wrap gap-2">
        <button type="submit" class="btn-primary" :disabled="calisiyor || !parola">{{ calisiyor ? "Hazırlanıyor…" : "Devam et" }}</button>
        <button type="button" class="btn-ghost" @click="sifirla">Vazgeç</button>
      </div>
    </form>

    <form v-else-if="adim === 'onay'" class="mt-4 space-y-3" @submit.prevent="onayla">
      <p class="text-sm text-ink-600">1. Uygulamanızda "hesap ekle"yi seçip bu kodu okutun.</p>
      <img :src="qr" alt="Doğrulama uygulaması için QR kod" width="200" height="200" class="rounded-lg border border-ink-200 bg-white" />
      <p class="text-sm text-ink-600">
        Okutamıyorsanız bu anahtarı elle yazın:
        <code class="break-all font-mono font-semibold text-ink-900">{{ anahtar.match(/.{1,4}/g).join(" ") }}</code>
      </p>
      <FormField id="totp-kod" label="2. Uygulamadaki 6 haneli kod" required>
        <input
          id="totp-kod"
          ref="kodAlani"
          v-model="kod"
          type="text"
          inputmode="numeric"
          autocomplete="one-time-code"
          maxlength="7"
          required
          placeholder="000000"
          class="field font-mono text-xl tracking-[0.3em]"
        />
      </FormField>
      <div class="flex flex-wrap gap-2">
        <button type="submit" class="btn-primary" :disabled="calisiyor || !/^\d{6}$/.test(kod.replace(/\s+/g, ''))">
          {{ calisiyor ? "Doğrulanıyor…" : "Onayla ve aç" }}
        </button>
        <button type="button" class="btn-ghost" @click="sifirla">Vazgeç</button>
      </div>
    </form>

    <form v-else-if="adim === 'kapat'" class="mt-4 space-y-3" @submit.prevent="kapat">
      <FormField id="totp-kapat-parola" label="Mevcut parola" required>
        <input id="totp-kapat-parola" v-model="parola" type="password" class="field" required autocomplete="current-password" maxlength="200" />
      </FormField>
      <FormField id="totp-kapat-kod" label="Uygulamadaki kod" required hint="Telefonunuz yanınızda değilse bir kurtarma kodu yazın.">
        <input id="totp-kapat-kod" v-model="kod" type="text" class="field font-mono" required autocomplete="one-time-code" maxlength="11" />
      </FormField>
      <div class="flex flex-wrap gap-2">
        <button type="submit" class="btn-primary" :disabled="calisiyor || !parola || !kod">{{ calisiyor ? "Kapatılıyor…" : "Kapat" }}</button>
        <button type="button" class="btn-ghost" @click="sifirla">Vazgeç</button>
      </div>
    </form>

    <AlertBox v-if="hata" tone="error" class="mt-3">{{ hata }}</AlertBox>
  </div>
</template>
