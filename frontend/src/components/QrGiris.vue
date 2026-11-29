<script setup>
import { onBeforeUnmount, onMounted, ref } from "vue";
import QRCode from "qrcode";
import { api } from "../lib/api";
import AlertBox from "./AlertBox.vue";

/*
 * QR ile giriş (yeni cihaz tarafı).
 *
 * Sunucu 2 dakikalık, tek kullanımlık bir eşleştirme isteği açar. Ekranda QR
 * ve 2 haneli bir sayı çıkar; girişli cihaz (telefondaki Donanex uygulaması ya
 * da oturum açık tarayıcı) QR'ı okutur ve bu sayıyı yazıp onaylar. Bu sayfa
 * 2 saniyede bir durumu sorar; onaylanınca oturum BU cihaza açılır.
 *
 * Sorgulama belirteci yalnızca bu bileşenin belleğinde durur: QR'ın içinde
 * değil, depolanmıyor.
 */
const props = defineProps({
  authRequestId: { type: String, default: null }
});
const emit = defineEmits(["tamam", "kapat", "sure-doldu"]);

const qr = ref("");
const kod = ref("");
const kalan = ref(0);
const durum = ref("hazirlaniyor");
const hata = ref("");
let istek = null;
let sorguZamani = null;
let sayac = null;

function durdur() {
  clearInterval(sorguZamani);
  clearInterval(sayac);
}

async function baslat() {
  durdur();
  hata.value = "";
  durum.value = "hazirlaniyor";
  try {
    istek = await api.post("/auth/qr/start", {});
    qr.value = await QRCode.toDataURL(istek.scanUrl, { margin: 1, width: 240, errorCorrectionLevel: "M" });
    kod.value = istek.code;
    durum.value = "bekliyor";
    kalan.value = Math.max(0, Math.round((new Date(istek.expiresAt).getTime() - Date.now()) / 1000));
    sayac = setInterval(() => {
      kalan.value = Math.max(0, kalan.value - 1);
      if (kalan.value === 0) {
        durdur();
        durum.value = "doldu";
      }
    }, 1000);
    sorguZamani = setInterval(sor, 2000);
  } catch (e) {
    durum.value = "hata";
    hata.value = e.message;
  }
}

async function sor() {
  if (!istek || durum.value !== "bekliyor") return;
  try {
    const r = await api.post("/auth/qr/poll", {
      pairingId: istek.pairingId,
      pollToken: istek.pollToken,
      authRequestId: props.authRequestId
    });
    if (r.status === "pending") return;
    durdur();
    if (r.status === "denied") {
      durum.value = "reddedildi";
    } else if (r.status === "expired") {
      durum.value = "doldu";
    } else {
      durum.value = "tamam";
      emit("tamam", r);
    }
  } catch (e) {
    durdur();
    // Giriş isteğinin süresi dolduysa giriş sayfası yenisini açar.
    if (e.details?.reason === "auth_request_expired") emit("sure-doldu");
    durum.value = "hata";
    hata.value = e.message;
  }
}

onMounted(baslat);
onBeforeUnmount(durdur);
</script>

<template>
  <div class="mt-5 space-y-4 text-center">
    <p class="text-sm text-ink-600">
      Oturumunuz açık olan telefonunuzda <strong>Donanex uygulamasında Hesabım › QR ile giriş onayla</strong>'yı açıp
      bu kodu okutun (ya da telefonun kamerasıyla okutup açılan sayfada onaylayın).
    </p>

    <div v-if="durum === 'bekliyor'" class="space-y-3">
      <img :src="qr" alt="Giriş için QR kod" width="240" height="240" class="mx-auto rounded-lg bg-white p-2" />
      <p class="text-sm text-ink-600">Telefonda bu sayıyı yazın:</p>
      <p class="font-mono text-4xl font-bold tracking-[0.3em] text-ink-900" aria-live="polite">{{ kod }}</p>
      <p class="text-xs text-ink-500">Kod {{ kalan }} saniye geçerli ve tek kullanımlık.</p>
    </div>
    <p v-else-if="durum === 'hazirlaniyor'" class="text-sm text-ink-500">QR hazırlanıyor…</p>
    <p v-else-if="durum === 'tamam'" class="text-sm font-medium text-emerald-700">Onaylandı, giriş yapılıyor…</p>

    <template v-else>
      <AlertBox v-if="durum === 'reddedildi'" tone="error">Giriş isteği telefondan reddedildi.</AlertBox>
      <AlertBox v-else-if="durum === 'doldu'" tone="warn">QR kodunun süresi doldu.</AlertBox>
      <AlertBox v-else tone="error">{{ hata }}</AlertBox>
      <button type="button" class="btn-secondary w-full" @click="baslat">Yeni QR oluştur</button>
    </template>

    <button type="button" class="text-sm font-medium text-ink-500 hover:text-ink-800" @click="emit('kapat')">
      ← Parolayla giriş
    </button>
  </div>
</template>
