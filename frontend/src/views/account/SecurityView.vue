<script setup>
import { computed, onMounted, ref } from "vue";
import { api } from "../../lib/api";
import { formatDate } from "../../lib/format";
import { useToastStore } from "../../stores/toast";
import PageHeader from "../../components/PageHeader.vue";
import LoadingBlock from "../../components/LoadingBlock.vue";
import AlertBox from "../../components/AlertBox.vue";
import ConfirmDialog from "../../components/ConfirmDialog.vue";
import { RouterLink } from "vue-router";
import { useHesapRotalari } from "../../lib/hesapRotalari";

/*
 * Güvenlik merkezi: puan ve öneriler, açık oturumlar (uzaktan kapatma) ve
 * son güvenlik olayları. Hepsi kullanıcının kendi verisi; puan sunucuda
 * gerçek kontrollere göre hesaplanıyor. Değiştirilebilen ayarlar (parola,
 * e-posta doğrulama, passkey, hatırlanan cihazlar) Ayarlar sayfasında.
 */
const toast = useToastStore();
const rotalar = useHesapRotalari();
const veri = ref(null);
const hata = ref("");
const kapatilacak = ref(null);
const digerleriSor = ref(false);
const isleniyor = ref(false);

async function yukle() {
  try {
    veri.value = await api.get("/me/security");
    hata.value = "";
  } catch (e) {
    hata.value = e.message;
  }
}

/** Tarayıcı bilgisinden okunur cihaz adı (yalnızca gösterim). */
function cihaz(ua, clients) {
  const s = ua || "";
  const sistem = /iPhone|iPad/.test(s)
    ? "iPhone/iPad"
    : /Android/.test(s)
      ? "Android"
      : /Mac OS X/.test(s)
        ? "Mac"
        : /Windows/.test(s)
          ? "Windows"
          : /Linux/.test(s)
            ? "Linux"
            : "";
  const tarayici = /Edg\//.test(s) ? "Edge" : /Chrome\//.test(s) ? "Chrome" : /Firefox\//.test(s) ? "Firefox" : /Safari\//.test(s) ? "Safari" : "";
  if ((clients || []).includes("donanex-mobil") && !tarayici) return "Donanex Mobil uygulaması";
  return [sistem, tarayici].filter(Boolean).join(" · ") || "Bilinmeyen cihaz";
}

const OLAY = {
  "user.signed_in": "Giriş yapıldı",
  "user.password_changed": "Parola değiştirildi",
  "user.password_reset": "Parola sıfırlandı",
  "user.login_code_locked": "Hatalı kod denemeleri: giriş kodu kilitlendi",
  "user.passkey_added": "Passkey eklendi",
  "user.passkey_removed": "Passkey silindi",
  "user.passkey_renamed": "Passkey yeniden adlandırıldı",
  "user.passkey_failed": "Başarısız passkey denemesi",
  "user.session_revoked": "Bir oturum uzaktan kapatıldı",
  "user.other_sessions_revoked": "Diğer bütün oturumlar kapatıldı",
  "user.trusted_devices_forgotten": "Hatırlanan cihazlar unutturuldu",
  "user.signin_failed": "Hatalı parolayla giriş denemesi",
  "user.signin_blocked": "Askıdaki hesaba giriş denemesi",
  "user.signin_throttled": "Çok fazla deneme: giriş bekletildi",
  "user.sessions_revoked_by_admin": "Yönetici bütün oturumları kapattı",
  "user.recovery_codes_generated": "Kurtarma kodları yenilendi",
  "user.totp_enabled": "Doğrulama uygulaması açıldı",
  "user.totp_disabled": "Doğrulama uygulaması kapatıldı",
  "user.data_exported": "Kişisel veriler indirildi",
  "user.recovery_code_used": "Kurtarma koduyla giriş yapıldı",
  "user.device_pairing_approved": "QR ile yeni cihaza giriş onaylandı",
  "user.device_pairing_denied": "QR giriş isteği reddedildi"
};
const YONTEM = { kod: "parola + e-posta kodu", guvenilen_cihaz: "hatırlanan cihaz", passkey: "passkey", totp: "parola + doğrulama uygulaması", kurtarma_kodu: "parola + kurtarma kodu", qr: "QR ile cihaz onayı" };
const UYARI = new Set(["user.login_code_locked", "user.passkey_failed", "user.signin_failed", "user.signin_blocked", "user.signin_throttled"]);

const seviye = computed(() =>
  veri.value?.level === "iyi"
    ? { yazi: "İyi", renk: "text-emerald-600", halka: "stroke-emerald-500" }
    : veri.value?.level === "orta"
      ? { yazi: "Orta", renk: "text-amber-600", halka: "stroke-amber-500" }
      : { yazi: "Zayıf", renk: "text-red-600", halka: "stroke-red-500" }
);

async function oturumuKapat() {
  isleniyor.value = true;
  try {
    await api.delete(`/me/sessions/${kapatilacak.value.id}`);
    toast.success("Oturum kapatıldı. O cihaz bir sonraki işleminde çıkış yapmış olacak.");
    await yukle();
  } catch (e) {
    toast.error(e.message);
  } finally {
    isleniyor.value = false;
    kapatilacak.value = null;
  }
}

async function digerleriniKapat() {
  isleniyor.value = true;
  try {
    const r = await api.post("/me/sessions/revoke-others", {});
    toast.success(r.revoked ? `${r.revoked} oturum kapatıldı.` : "Kapatılacak başka oturum yok.");
    await yukle();
  } catch (e) {
    toast.error(e.message);
  } finally {
    isleniyor.value = false;
    digerleriSor.value = false;
  }
}

onMounted(yukle);
</script>

<template>
  <div class="hesap-izgara space-y-6">
    <PageHeader title="Güvenlik" description="Hesabınızın güvenlik durumu, açık oturumlarınız ve giriş yöntemleriniz." />

    <AlertBox v-if="hata" tone="error">{{ hata }}</AlertBox>
    <LoadingBlock v-if="!veri && !hata" :rows="4" />

    <template v-if="veri">
      <!-- Puan -->
      <section class="card flex flex-col gap-5 p-5 sm:flex-row sm:items-center" aria-labelledby="puan-baslik">
        <div class="relative mx-auto size-28 shrink-0 sm:mx-0" role="img" :aria-label="`Güvenlik puanı ${veri.score} / 100, ${seviye.yazi}`">
          <svg viewBox="0 0 36 36" class="size-28 -rotate-90">
            <circle cx="18" cy="18" r="15.9" fill="none" class="stroke-ink-200" stroke-width="3" />
            <circle
              cx="18"
              cy="18"
              r="15.9"
              fill="none"
              :class="seviye.halka"
              stroke-width="3"
              stroke-linecap="round"
              :stroke-dasharray="`${veri.score} 100`"
            />
          </svg>
          <div class="absolute inset-0 flex flex-col items-center justify-center">
            <span class="text-2xl font-bold text-ink-900">{{ veri.score }}</span>
            <span class="text-xs font-semibold" :class="seviye.renk">{{ seviye.yazi }}</span>
          </div>
        </div>
        <div class="min-w-0 flex-1">
          <h2 id="puan-baslik" class="text-base font-semibold text-ink-900">Güvenlik puanı</h2>
          <ul class="mt-2 space-y-1.5 text-sm">
            <li v-for="c in veri.checks" :key="c.key" class="flex gap-2">
              <span :class="c.passed ? 'text-emerald-600' : 'text-amber-600'" aria-hidden="true">{{ c.passed ? "✓" : "!" }}</span>
              <span :class="c.passed ? 'text-ink-700' : 'text-ink-900'">
                {{ c.passed ? c.label : c.advice }}
                <span class="sr-only">{{ c.passed ? "(tamam)" : "(öneri)" }}</span>
              </span>
            </li>
          </ul>
        </div>
      </section>

      <!-- Oturumlar -->
      <section class="card p-5" aria-labelledby="oturum-baslik">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="oturum-baslik" class="text-base font-semibold text-ink-900">Açık oturumlar</h2>
            <p class="mt-1 text-sm text-ink-500">Tanımadığınız bir cihaz varsa kapatın ve parolanızı değiştirin.</p>
          </div>
          <button
            v-if="veri.sessions.length > 1"
            type="button"
            class="btn-secondary"
            :disabled="isleniyor"
            @click="digerleriSor = true"
          >
            Diğerlerinin hepsini kapat
          </button>
        </div>
        <ul class="mt-4 divide-y divide-ink-100 rounded-lg border border-ink-200">
          <li v-for="o in veri.sessions" :key="o.id" class="flex flex-wrap items-center gap-3 p-3">
            <div class="min-w-0 flex-1">
              <p class="font-medium text-ink-900">
                {{ cihaz(o.userAgent, o.clients) }}
                <span v-if="o.current" class="ml-1 rounded-full bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700">Bu cihaz</span>
              </p>
              <p class="text-xs text-ink-500">
                {{ o.ip || "IP bilinmiyor" }} · Açıldı {{ formatDate(o.createdAt) }} · Son etkinlik {{ formatDate(o.lastActiveAt) }}
              </p>
            </div>
            <button v-if="!o.current" type="button" class="btn-ghost text-sm text-red-600" @click="kapatilacak = o">Kapat</button>
          </li>
        </ul>
      </section>

      <AlertBox tone="info">
        {{ veri.passkeyCount }} passkey, {{ veri.trustedDeviceCount }} hatırlanan cihaz. Passkey eklemek, parolayı
        değiştirmek, e-postayı doğrulamak ve iki adımlı doğrulama için
        <RouterLink :to="{ ...rotalar.ayarlar, hash: '#iki-adim' }" class="font-semibold underline">Ayarlar</RouterLink>.
      </AlertBox>

      <!-- Olaylar -->
      <section class="card p-5" aria-labelledby="olay-baslik">
        <h2 id="olay-baslik" class="text-base font-semibold text-ink-900">Son güvenlik olayları</h2>
        <p v-if="!veri.events.length" class="mt-3 text-sm text-ink-500">Henüz kayıt yok.</p>
        <ol v-else class="mt-3 space-y-2">
          <li v-for="e in veri.events" :key="e.id" class="flex gap-3 text-sm">
            <span
              class="mt-1.5 size-2 shrink-0 rounded-full"
              :class="UYARI.has(e.action) ? 'bg-amber-500' : 'bg-brand-500'"
              aria-hidden="true"
            />
            <div class="min-w-0">
              <p class="text-ink-800">
                {{ OLAY[e.action] || e.action }}
                <template v-if="e.method"> ({{ YONTEM[e.method] || e.method }})</template>
                <template v-if="e.passkeyName">: {{ e.passkeyName }}</template>
              </p>
              <p class="text-xs text-ink-500">{{ formatDate(e.createdAt) }} · {{ cihaz(e.userAgent) }} · {{ e.ip || "IP yok" }}</p>
            </div>
          </li>
        </ol>
      </section>
    </template>

    <ConfirmDialog
      :open="Boolean(kapatilacak)"
      title="Bu oturum kapatılsın mı?"
      :message="kapatilacak ? `${cihaz(kapatilacak.userAgent, kapatilacak.clients)} bir sonraki işleminde çıkış yapmış olacak.` : ''"
      confirm-label="Kapat"
      :busy="isleniyor"
      @confirm="oturumuKapat"
      @cancel="kapatilacak = null"
    />
    <ConfirmDialog
      :open="digerleriSor"
      title="Diğer bütün oturumlar kapatılsın mı?"
      message="Bu cihaz dışındaki bütün tarayıcı ve uygulama oturumları kapanır."
      confirm-label="Hepsini kapat"
      :busy="isleniyor"
      @confirm="digerleriniKapat"
      @cancel="digerleriSor = false"
    />
  </div>
</template>
