<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from "vue";
import { RouterLink, useRoute } from "vue-router";
import { api } from "../../lib/api";
import {
  startLogin,
  pendingAuthRequestId,
  renewAuthRequest,
  isAuthRequestExpired,
  reloadWhenRestoredFromCache,
  setPendingReturnTo,
  guvenliDonus
} from "../../lib/oauth";
import { useAuthStore } from "../../stores/auth";
import QrGiris from "../../components/QrGiris.vue";
import { useCartStore } from "../../stores/cart";
import FormField from "../../components/FormField.vue";
import AlertBox from "../../components/AlertBox.vue";
import AppIcon from "../../components/AppIcon.vue";
import { startAuthentication, browserSupportsWebAuthn } from "@simplewebauthn/browser";

/** Sunucudaki DEMO_STORE_ID ile aynı. */
const DEMO_MAGAZA = "d3300000-0000-4000-8000-000000000003";

const route = useRoute();
const auth = useAuthStore();
const cart = useCartStore();

const form = reactive({ email: "", password: "" });
const authRequestId = ref(null);
const error = ref("");
const info = ref("");
const submitting = ref(false);

/*
 * İkinci adım: e-postadaki 6 haneli kod. Parola doğruysa sunucu oturumu
 * hemen açmıyor, { verificationRequired, challengeId } dönüyor. "Bu cihazı
 * hatırla" işaretlenirse o tarayıcıda 30 gün kod sorulmuyor.
 */
const adim = ref("parola");
const challengeId = ref(null);
const maskedEmail = ref("");
/* "totp": kod e-postayla gitmedi, doğrulama uygulamasından okunacak. */
const uygulamaKodu = ref(false);
const kod = ref("");
const hatirla = ref(false);
const kodAlani = ref(null);
const bekleme = ref(0);
let sayac = null;

/*
 * E-postaya erişilemiyorsa: e-posta kodu yerine tek kullanımlık kurtarma kodu
 * ("ABCD-EFGH", Ayarlar'da üretilir). Parola yine şart; kod kullanılınca
 * sunucu diğer bütün oturumları kapatıyor ve hesap sahibine e-posta gidiyor.
 */
const kurtarmaModu = ref(false);
const kurtarmaKodu = ref("");
const kodTam = computed(() =>
  kurtarmaModu.value
    ? /^[A-Za-z2-9]{8}$/.test(kurtarmaKodu.value.replace(/[\s-]+/g, ""))
    : /^\d{6}$/.test(kod.value.replace(/\s+/g, ""))
);

function kurtarmayaGec(acik) {
  kurtarmaModu.value = acik;
  kurtarmaKodu.value = "";
  error.value = "";
  info.value = "";
}

/**
 * Giriş formu uygulamanın içindedir, ama akış standart OAuth yetkilendirme
 * kodu akışıdır: sunucu bekleyen isteği tamamlar ve dönülecek adresi verir.
 *
 * Doğrudan /giris adresine gelindiyse (bekleyen istek yoksa) önce
 * /oauth/authorize başlatılır — adres DEĞİŞTİRİLEREK (replace): `/giris`
 * geçmişte kalırsa geri tuşu buraya döner ve kullanıcı tekrar ileri atılır.
 *
 * Oturum zaten açıksa (girişten sonra geri tuşuyla dönüldü) form
 * gösterilmez; kullanıcı gideceği yere gönderilir.
 */
const kaldir = reloadWhenRestoredFromCache();

onMounted(async () => {
  if (auth.isSignedIn) {
    window.location.replace(guvenliDonus(route.query.donus));
    return;
  }
  authRequestId.value = pendingAuthRequestId();
  if (!authRequestId.value) {
    await startLogin({ returnTo: guvenliDonus(route.query.donus), replace: true });
  }
});

onBeforeUnmount(() => {
  clearInterval(sayac);
  kaldir();
});

/**
 * İsteği gönderir; bekleyen giriş isteğinin süresi dolmuşsa (sayfa 15
 * dakikadan uzun açık kaldı) yenisini açıp BİR KEZ tekrarlar. Sunucu süreyi
 * işlemden önce denetliyor: ilk deneme hiçbir şey değiştirmemiş oluyor.
 */
async function gonder(yol, govde) {
  try {
    return await api.post(yol, { ...govde, authRequestId: authRequestId.value });
  } catch (hata) {
    if (!isAuthRequestExpired(hata)) throw hata;
    const yeni = await renewAuthRequest();
    if (!yeni) return null; // açık oturum bulundu, sayfa yönlendiriliyor
    authRequestId.value = yeni;
    return api.post(yol, { ...govde, authRequestId: yeni });
  }
}

function beklemeBaslat(saniye) {
  clearInterval(sayac);
  bekleme.value = saniye;
  sayac = setInterval(() => {
    bekleme.value -= 1;
    if (bekleme.value <= 0) clearInterval(sayac);
  }, 1000);
}

/** Oturum açıldı: sunucu yetkilendirme kodunu üretti, istemci jetonu callback'te alır. */
function bitir(result) {
  if (result.mergedCartItems) cart.reset();
  window.location.assign(result.redirectTo);
}

async function submit() {
  error.value = "";
  info.value = "";
  submitting.value = true;
  try {
    const result = await gonder("/auth/sign-in", { email: form.email, password: form.password });
    if (!result) return;
    if (result.verificationRequired) {
      challengeId.value = result.challengeId;
      maskedEmail.value = result.maskedEmail;
      uygulamaKodu.value = result.method === "totp";
      kod.value = "";
      adim.value = "kod";
      submitting.value = false;
      if (!uygulamaKodu.value) beklemeBaslat(30);
      await nextTick();
      kodAlani.value?.focus();
      return;
    }
    bitir(result);
  } catch (requestError) {
    error.value = requestError.message;
    submitting.value = false;
  }
}

/*
 * Parolasız tanıtım girişi. Yalnızca sunucuda DEMO_LOGIN açıksa görünür; iki
 * hesap da salt okunurdur (kural sunucuda). Mağaza demosu doğrudan panele iner.
 */
const demoAcik = ref(false);
const demoCalisiyor = ref("");

onMounted(async () => {
  try {
    demoAcik.value = (await api.get("/auth/demo"))?.enabled === true;
  } catch {
    /* öğrenilemezse düğmeler görünmez, normal giriş etkilenmez */
  }
});

async function demoIleGir(hesap) {
  error.value = "";
  info.value = "";
  demoCalisiyor.value = hesap;
  try {
    const result = await gonder("/auth/demo", { account: hesap });
    if (!result) return;
    setPendingReturnTo(hesap === "store" ? `/magaza/${DEMO_MAGAZA}` : "/hesabim/siparisler");
    window.location.assign(result.redirectTo);
  } catch (requestError) {
    error.value = requestError.message || "Demo açılamadı.";
    demoCalisiyor.value = "";
  }
}

async function dogrula() {
  if (!kodTam.value || submitting.value) return;
  error.value = "";
  info.value = "";
  submitting.value = true;
  try {
    const result = await gonder(
      "/auth/sign-in/verify",
      kurtarmaModu.value
        ? { challengeId: challengeId.value, recoveryCode: kurtarmaKodu.value }
        : { challengeId: challengeId.value, code: kod.value, rememberDevice: hatirla.value }
    );
    if (result) bitir(result);
  } catch (requestError) {
    submitting.value = false;
    // Kod öldüyse (süre, deneme sınırı) parola adımına dönülüyor; mesaj kalıyor.
    if (/yeniden giriş/i.test(requestError.message)) geriDon();
    error.value = requestError.message;
    kod.value = "";
    kurtarmaKodu.value = "";
    await nextTick();
    kodAlani.value?.focus();
  }
}

async function yenidenGonder() {
  error.value = "";
  info.value = "";
  try {
    const result = await api.post("/auth/sign-in/resend", { challengeId: challengeId.value });
    kod.value = "";
    info.value = uygulamaKodu.value ? "Kod e-postanıza gönderildi." : "Yeni kod gönderildi. Önceki kod artık geçersiz.";
    uygulamaKodu.value = false;
    beklemeBaslat(result.retryAfterSeconds ?? 30);
  } catch (requestError) {
    if (/yeniden giriş/i.test(requestError.message)) geriDon();
    error.value = requestError.message;
  }
}

/*
 * Passkey ile giriş (WebAuthn). Parola ve e-posta kodu yok: tarayıcı bu siteye
 * ait passkey'leri gösteriyor, cihaz kendi doğrulama ekranını (parmak izi,
 * yüz tanıma, Windows Hello, cihaz PIN'i) açıyor. Sahte animasyon yok; ekranı
 * işletim sistemi çiziyor. Desteklemeyen tarayıcıda düğme hiç görünmüyor,
 * parola + kod girişi her zaman açık.
 */
const passkeyDestek = browserSupportsWebAuthn();
const passkeyCalisiyor = ref(false);

async function passkeyIleGir() {
  error.value = "";
  info.value = "";
  passkeyCalisiyor.value = true;
  try {
    const { ceremonyId, options } = await api.post("/auth/passkey/options", {});
    let response;
    try {
      response = await startAuthentication({ optionsJSON: options });
    } catch (cihazHatasi) {
      // Kullanıcı vazgeçti, süre doldu ya da bu cihazda bu siteye ait passkey yok.
      error.value =
        cihazHatasi?.name === "NotAllowedError" || cihazHatasi?.name === "AbortError"
          ? "Passkey doğrulaması iptal edildi ya da zaman aşımına uğradı. Yeniden deneyebilir ya da parolanızla girebilirsiniz."
          : "Bu cihazda Donanex'e ait bir passkey bulunamadı. Parolanızla girip Hesap bilgilerim'den passkey ekleyebilirsiniz.";
      return;
    }
    const result = await gonder("/auth/passkey/verify", { ceremonyId, response });
    if (result) bitir(result);
  } catch (requestError) {
    error.value = requestError.message || "Passkey ile giriş yapılamadı.";
  } finally {
    passkeyCalisiyor.value = false;
  }
}

function geriDon() {
  adim.value = "parola";
  challengeId.value = null;
  kod.value = "";
  kurtarmaModu.value = false;
  kurtarmaKodu.value = "";
  form.password = "";
  clearInterval(sayac);
  bekleme.value = 0;
}

/* Rakam dışını at; 6 hane dolunca kendiliğinden gönder (yapıştırma dahil). */
function kodGirildi(olay) {
  kod.value = olay.target.value.replace(/\D/g, "").slice(0, 6);
  if (kodTam.value) dogrula();
}
</script>

<template>
  <div class="card p-6">
    <template v-if="adim === 'parola'">
      <h1 class="text-xl font-bold text-ink-900">Giriş yap</h1>
      <p class="mt-1 text-sm text-ink-500">Hesabınıza girerek siparişlerinizi takip edin.</p>
    </template>
    <template v-else-if="adim === 'qr'">
      <h1 class="text-xl font-bold text-ink-900">QR ile giriş</h1>
      <p class="mt-1 text-sm text-ink-500">Parola yazmadan, oturumu açık telefonunuzdan onaylayarak girin.</p>
    </template>
    <template v-else>
      <h1 class="text-xl font-bold text-ink-900">{{ kurtarmaModu ? "Kurtarma kodu" : "Doğrulama kodu" }}</h1>
      <p v-if="kurtarmaModu" class="mt-1 text-sm text-ink-500">
        Ayarlar'da oluşturduğunuz kurtarma kodlarından birini girin. Her kod bir kez kullanılır; girişten sonra
        diğer cihazlardaki oturumlarınız güvenlik için kapatılır.
      </p>
      <p v-else-if="uygulamaKodu" class="mt-1 text-sm text-ink-500">
        Telefonunuzdaki doğrulama uygulamasında Donanex için görünen 6 haneli kodu girin.
      </p>
      <p v-else class="mt-1 text-sm text-ink-500">
        <strong class="text-ink-700">{{ maskedEmail }}</strong> adresine 6 haneli bir kod gönderdik. Kod 10 dakika geçerli.
      </p>
    </template>

    <AlertBox v-if="error" tone="error" class="mt-4">{{ error }}</AlertBox>
    <AlertBox v-if="info" tone="success" class="mt-4">{{ info }}</AlertBox>

    <section
      v-if="demoAcik && authRequestId && adim === 'parola'"
      aria-labelledby="demo-baslik"
      class="mt-5 rounded-lg border border-brand-200 bg-brand-50 p-4"
    >
      <h2 id="demo-baslik" class="text-sm font-semibold text-ink-900">Üye olmadan gez</h2>
      <p class="mt-1 text-sm text-ink-600">Örnek kayıtlarla açılır, parola istemez. Hiçbir şey değiştirilemez.</p>
      <div class="mt-3 grid gap-2 sm:grid-cols-2">
        <button type="button" class="btn-secondary w-full" :disabled="Boolean(demoCalisiyor)" @click="demoIleGir('customer')">
          {{ demoCalisiyor === "customer" ? "Açılıyor…" : "Müşteri olarak gez" }}
        </button>
        <button type="button" class="btn-secondary w-full" :disabled="Boolean(demoCalisiyor)" @click="demoIleGir('store')">
          {{ demoCalisiyor === "store" ? "Açılıyor…" : "Mağaza olarak gez" }}
        </button>
      </div>
    </section>

    <form v-if="authRequestId && adim === 'parola'" class="mt-5 space-y-4" @submit.prevent="submit">
      <FormField id="email" label="E-posta" required>
        <input id="email" v-model="form.email" type="email" class="field" required autocomplete="email" maxlength="254" />
      </FormField>

      <FormField id="password" label="Parola" required>
        <input
          id="password"
          v-model="form.password"
          type="password"
          class="field"
          required
          autocomplete="current-password"
          maxlength="200"
        />
      </FormField>

      <div class="flex justify-end">
        <RouterLink :to="{ name: 'forgot-password' }" class="text-sm font-medium text-brand-600 hover:text-brand-700">
          Parolamı unuttum
        </RouterLink>
      </div>

      <button type="submit" class="btn-primary w-full" :disabled="submitting">
        {{ submitting ? "Kontrol ediliyor…" : "Devam et" }}
      </button>
    </form>

    <QrGiris
      v-if="adim === 'qr'"
      :auth-request-id="authRequestId"
      @tamam="bitir"
      @kapat="adim = 'parola'"
      @sure-doldu="
        adim = 'parola';
        error = 'Giriş isteğinin süresi doldu. Sayfayı yenileyip tekrar deneyin.';
      "
    />

    <button
      v-if="authRequestId && adim === 'parola'"
      type="button"
      class="mt-3 w-full text-center text-sm font-medium text-brand-600 hover:text-brand-700"
      @click="
        error = '';
        adim = 'qr';
      "
    >
      Telefonla QR okutarak giriş yap
    </button>

    <div v-if="authRequestId && adim === 'parola' && passkeyDestek" class="mt-4">
      <div class="mb-4 flex items-center gap-3 text-xs text-ink-400" aria-hidden="true">
        <span class="h-px flex-1 bg-ink-200" />veya<span class="h-px flex-1 bg-ink-200" />
      </div>
      <button
        type="button"
        class="btn-secondary inline-flex w-full items-center justify-center gap-2"
        :disabled="passkeyCalisiyor || submitting"
        :aria-busy="passkeyCalisiyor"
        @click="passkeyIleGir"
      >
        <span
          v-if="passkeyCalisiyor"
          class="size-4 animate-spin rounded-full border-2 border-ink-300 border-t-brand-600"
          aria-hidden="true"
        />
        <AppIcon v-else name="parmak-izi" :size="20" class="text-brand-600" />
        {{ passkeyCalisiyor ? "Cihazınızda doğrulayın…" : "Passkey ile giriş yap" }}
      </button>
      <p class="mt-2 text-center text-xs text-ink-500">Parmak izi, yüz tanıma ya da cihaz PIN'iyle; parola gerekmez.</p>
    </div>

    <form v-else-if="adim === 'kod' && kurtarmaModu" class="mt-5 space-y-4" @submit.prevent="dogrula">
      <FormField id="kurtarma-kodu" label="Kurtarma kodu" required hint="Büyük-küçük harf ve tire fark etmez.">
        <input
          id="kurtarma-kodu"
          ref="kodAlani"
          v-model="kurtarmaKodu"
          type="text"
          autocomplete="off"
          autocapitalize="characters"
          spellcheck="false"
          maxlength="11"
          required
          placeholder="ABCD-EFGH"
          class="field text-center font-mono text-xl uppercase tracking-[0.3em]"
        />
      </FormField>
      <button type="submit" class="btn-primary w-full" :disabled="submitting || !kodTam">
        {{ submitting ? "Doğrulanıyor…" : "Kurtarma koduyla giriş yap" }}
      </button>
      <div class="flex flex-wrap items-center justify-between gap-2 text-sm">
        <button type="button" class="font-medium text-ink-500 hover:text-ink-800" @click="geriDon">← Farklı hesap</button>
        <button type="button" class="font-medium text-brand-600 hover:text-brand-700" @click="kurtarmayaGec(false)">
          E-posta koduna dön
        </button>
      </div>
    </form>

    <form v-else-if="adim === 'kod'" class="mt-5 space-y-4" @submit.prevent="dogrula">
      <FormField id="giris-kodu" label="Doğrulama kodu" required>
        <input
          id="giris-kodu"
          ref="kodAlani"
          :value="kod"
          type="text"
          inputmode="numeric"
          autocomplete="one-time-code"
          maxlength="6"
          pattern="\d{6}"
          required
          placeholder="000000"
          class="field text-center font-mono text-2xl tracking-[0.5em]"
          aria-describedby="giris-kodu-ipucu"
          @input="kodGirildi"
        />
      </FormField>
      <p id="giris-kodu-ipucu" class="-mt-2 text-xs text-ink-500">
        {{ uygulamaKodu ? "Kod 30 saniyede bir değişir." : "E-postayı göremiyorsanız gereksiz klasörüne bakın." }}
      </p>

      <label class="flex items-center gap-2 text-sm text-ink-700">
        <input v-model="hatirla" type="checkbox" class="size-4 rounded border-ink-300 text-brand-600" />
        Bu cihazı 30 gün hatırla (yönetici hesabında geçmez)
      </label>

      <button type="submit" class="btn-primary w-full" :disabled="submitting || !kodTam">
        {{ submitting ? "Doğrulanıyor…" : "Giriş yap" }}
      </button>

      <div class="flex flex-wrap items-center justify-between gap-2 text-sm">
        <button type="button" class="font-medium text-ink-500 hover:text-ink-800" @click="geriDon">← Farklı hesap</button>
        <button
          type="button"
          class="font-medium text-brand-600 hover:text-brand-700 disabled:cursor-not-allowed disabled:text-ink-400"
          :disabled="bekleme > 0"
          @click="yenidenGonder"
        >
          {{ uygulamaKodu ? "Kodu e-postayla gönder" : bekleme > 0 ? `Yeni kod (${bekleme} sn)` : "Kodu yeniden gönder" }}
        </button>
      </div>
      <p class="border-t border-ink-100 pt-3 text-center text-sm text-ink-500">
        {{ uygulamaKodu ? "Uygulamaya ve e-postanıza erişemiyor musunuz?" : "E-postanıza erişemiyor musunuz?" }}
        <button type="button" class="font-semibold text-brand-600 hover:text-brand-700" @click="kurtarmayaGec(true)">
          Kurtarma kodu kullanın
        </button>
      </p>
    </form>

    <p v-else-if="adim !== 'qr'" class="mt-5 text-sm text-ink-500">Giriş ekranı hazırlanıyor…</p>

    <p v-if="adim === 'parola'" class="mt-6 text-center text-sm text-ink-500">
      Hesabınız yok mu?
      <RouterLink :to="{ name: 'register', query: route.query }" class="font-semibold text-brand-600">
        Kayıt olun
      </RouterLink>
    </p>
  </div>
</template>
