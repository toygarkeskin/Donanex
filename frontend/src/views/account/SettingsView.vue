<script setup>
import { onMounted, reactive, ref } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";
import { api } from "../../lib/api";
import { startLogin } from "../../lib/oauth";
import { useHesapRotalari } from "../../lib/hesapRotalari";
import { useAuthStore } from "../../stores/auth";
import { useToastStore } from "../../stores/toast";
import { ROLE_LABELS } from "../../lib/format";
import PageHeader from "../../components/PageHeader.vue";
import FormField from "../../components/FormField.vue";
import AlertBox from "../../components/AlertBox.vue";
import AppIcon from "../../components/AppIcon.vue";
import PasskeyYonetimi from "../../components/PasskeyYonetimi.vue";
import TotpYonetimi from "../../components/TotpYonetimi.vue";
import BildirimTercihleri from "../../components/BildirimTercihleri.vue";

/*
 * Kişisel ayarlar: yalnızca kullanıcının DEĞİŞTİREBİLDİĞİ şeyler.
 * Hesap bilgileri, e-posta doğrulama, parola, iki adımlı doğrulama
 * (e-posta kodu, hatırlanan cihazlar, passkey). Açık oturumlar ve güvenlik
 * geçmişi Güvenlik sayfasında. Müşteri, mağaza ve yönetim panelinde aynı sayfa.
 */
const auth = useAuthStore();
const toast = useToastStore();
const route = useRoute();
const router = useRouter();
const rotalar = useHesapRotalari();

const BOLUMLER = [
  { id: "hesap", ad: "Hesap bilgileri" },
  { id: "eposta", ad: "E-posta" },
  { id: "bildirim", ad: "Bildirimler" },
  { id: "parola", ad: "Parola" },
  { id: "iki-adim", ad: "İki adımlı doğrulama" },
  { id: "kurtarma", ad: "Kurtarma kodları" }
];

const profile = reactive({ fullName: "", phone: "" });
const password = reactive({ currentPassword: "", newPassword: "", confirm: "" });
const savingProfile = ref(false);
const savingPassword = ref(false);
const passwordError = ref("");
const dogrulamaGonderiliyor = ref(false);
const dogrulamaGonderildi = ref(false);
const hatirlananCihaz = ref(null);
const totpAcik = ref(null);
const kalanKurtarmaKodu = ref(null);
const kurtarmaParolasi = ref("");
const kurtarmaUretiliyor = ref(false);
const kurtarmaHatasi = ref("");
/** Yeni üretilen kodlar: YALNIZCA bu ekranda bir kez gösterilir, hiçbir yere kaydedilmez. */
const yeniKodlar = ref([]);

async function cihazSayisiniYukle() {
  try {
    const ozet = await api.get("/me/security");
    hatirlananCihaz.value = ozet.trustedDeviceCount;
    kalanKurtarmaKodu.value = ozet.recoveryCodesRemaining ?? 0;
    totpAcik.value = Boolean(ozet.totpEnabled);
  } catch {
    hatirlananCihaz.value = null;
  }
}

/** Uygulama ilk kez açılınca sunucu yedek kodları da üretir; aşağıdaki kutuda bir kez gösterilir. */
function kodlariGoster(kodlar) {
  yeniKodlar.value = kodlar;
  document.getElementById("kurtarma")?.scrollIntoView?.({ behavior: "smooth" });
}

async function kurtarmaKoduUret() {
  kurtarmaHatasi.value = "";
  kurtarmaUretiliyor.value = true;
  try {
    const r = await api.post("/me/recovery-codes", { currentPassword: kurtarmaParolasi.value });
    yeniKodlar.value = r.codes;
    kalanKurtarmaKodu.value = r.remaining;
    kurtarmaParolasi.value = "";
    toast.success(r.message);
  } catch (e) {
    kurtarmaHatasi.value = e.message;
  } finally {
    kurtarmaUretiliyor.value = false;
  }
}

const kodMetni = () =>
  `Donanex kurtarma kodları (${auth.user?.email})\nHer kod bir kez kullanılır. Güvenli bir yerde saklayın.\n\n${yeniKodlar.value.join("\n")}\n`;

async function kodlariKopyala() {
  try {
    await navigator.clipboard.writeText(kodMetni());
    toast.success("Kodlar panoya kopyalandı.");
  } catch {
    toast.error("Kopyalanamadı; kodları elle not alın.");
  }
}

/*
 * Hesap silme (KVKK silme talebi). Kişisel veriler hemen silinir ya da
 * anonimleşir; mali kayıtlar 10 yıl saklanır. Parola ve yazılı onay ister.
 */
const silme = reactive({ acik: false, parola: "", onay: "", hata: "", gonderiliyor: false });
async function hesabiSil() {
  silme.hata = "";
  silme.gonderiliyor = true;
  try {
    await api.post("/me/delete-account", { currentPassword: silme.parola, confirm: silme.onay });
    toast.success("Hesabınız silindi.");
    auth.clear();
    window.location.assign("/");
  } catch (e) {
    silme.hata = e.message;
  } finally {
    silme.gonderiliyor = false;
  }
}

/* Kişisel veri dökümü (KVKK erişim talebi): hesaba bağlı veriler JSON dosyası olarak iner. */
const veriIniyor = ref(false);
async function verileriIndir() {
  veriIniyor.value = true;
  try {
    const gun = new Date().toISOString().slice(0, 10);
    await api.download("/me/data-export", `donanex-verilerim-${gun}.json`);
    toast.success("Verileriniz indirildi. Dosyayı güvenli bir yerde saklayın.");
  } catch (e) {
    toast.error(e.message);
  } finally {
    veriIniyor.value = false;
  }
}

function kodlariIndir() {
  const url = URL.createObjectURL(new Blob([kodMetni()], { type: "text/plain;charset=utf-8" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: "donanex-kurtarma-kodlari.txt" });
  a.click();
  URL.revokeObjectURL(url);
}

onMounted(async () => {
  profile.fullName = auth.user?.fullName || "";
  profile.phone = auth.user?.phone || "";
  // Parola değişikliğinden sonraki sessiz yeniden girişten dönüldü.
  if (route.query.parola === "degisti") {
    toast.success("Parolanız değiştirildi. Diğer cihazlardaki oturumlarınız kapatıldı.");
    router.replace({ query: {} });
  }
  // E-posta doğrulandıktan sonra geri gelindiyse rozet güncel olsun.
  if (!auth.user?.emailVerified) auth.loadUser().catch(() => {});
  await cihazSayisiniYukle();
});

async function saveProfile() {
  savingProfile.value = true;
  try {
    const result = await api.put("/me/profile", { ...profile });
    await auth.loadUser();
    toast.success(result.message);
  } catch (error) {
    toast.error(error.message);
  } finally {
    savingProfile.value = false;
  }
}

async function dogrulamaGonder() {
  dogrulamaGonderiliyor.value = true;
  try {
    const r = await api.post("/me/email/verification", {});
    if (r.alreadyVerified) await auth.loadUser();
    else dogrulamaGonderildi.value = true;
    toast.success(r.message);
  } catch (error) {
    toast.error(error.message);
  } finally {
    dogrulamaGonderiliyor.value = false;
  }
}

async function changePassword() {
  passwordError.value = "";
  if (password.newPassword !== password.confirm) {
    passwordError.value = "Yeni parolalar birbiriyle aynı değil.";
    return;
  }
  savingPassword.value = true;
  try {
    const result = await api.put("/me/password", {
      currentPassword: password.currentPassword,
      newPassword: password.newPassword
    });
    Object.assign(password, { currentPassword: "", newPassword: "", confirm: "" });
    /*
     * Sunucu parola değişince BÜTÜN yenileme jetonlarını iptal ediyor (bu
     * tarayıcınınki dahil) ve reauthenticate: true dönüyor. Yeni oturum
     * çereziyle giriş akışı sessizce yeniden yapılıyor (parola sorulmuyor),
     * kullanıcı bu sayfaya geri dönüyor ve başarı mesajını orada görüyor.
     */
    if (result.reauthenticate) {
      await startLogin({ returnTo: `${route.path}?parola=degisti`, replace: true });
      return;
    }
    toast.success(result.message);
  } catch (error) {
    passwordError.value = error.message;
  } finally {
    savingPassword.value = false;
  }
}

async function cihazlariUnut() {
  try {
    const r = await api.delete("/me/trusted-devices");
    toast.success(r.message);
    await cihazSayisiniYukle();
  } catch (e) {
    toast.error(e.message);
  }
}
</script>

<template>
  <div class="hesap-izgara space-y-6">
    <PageHeader title="Ayarlar" description="Hesap bilgileriniz, bildirim tercihleri, parola ve iki adımlı doğrulama." />

    <!-- Bölümlere atlama: telefonda uzun sayfada aranan ayarı bulmak için. -->
    <nav
      aria-label="Ayar bölümleri"
      class="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      <a
        v-for="b in BOLUMLER"
        :key="b.id"
        :href="`#${b.id}`"
        class="shrink-0 rounded-full border border-ink-200 bg-surface px-3 py-1.5 text-sm font-medium text-ink-700 hover:bg-ink-100"
      >
        {{ b.ad }}
      </a>
    </nav>

    <!-- Hesap bilgileri -->
    <section id="hesap" class="card scroll-mt-24 p-5" aria-labelledby="hesap-baslik">
      <h2 id="hesap-baslik" class="text-base font-semibold text-ink-900">Hesap bilgileri</h2>
      <p class="mt-1 text-sm text-ink-500">
        Rolleriniz: {{ auth.roles.map((role) => ROLE_LABELS[role] || role).join(", ") }}
      </p>

      <form class="mt-5 grid gap-4 sm:grid-cols-2" @submit.prevent="saveProfile">
        <FormField id="fullName" label="Ad Soyad" required>
          <input id="fullName" v-model="profile.fullName" type="text" class="field" required maxlength="150" autocomplete="name" />
        </FormField>
        <FormField id="phone" label="Telefon">
          <input id="phone" v-model="profile.phone" type="tel" class="field" maxlength="30" autocomplete="tel" />
        </FormField>
        <div class="sm:col-span-2">
          <button type="submit" class="btn-primary" :disabled="savingProfile">
            {{ savingProfile ? "Kaydediliyor…" : "Bilgilerimi kaydet" }}
          </button>
        </div>
      </form>
    </section>

    <!-- E-posta ve doğrulama -->
    <section id="eposta" class="card scroll-mt-24 p-5" aria-labelledby="eposta-baslik">
      <h2 id="eposta-baslik" class="text-base font-semibold text-ink-900">E-posta</h2>
      <div class="mt-3 flex flex-wrap items-center gap-2">
        <span class="break-all font-medium text-ink-900">{{ auth.user?.email }}</span>
        <span
          v-if="auth.user?.emailVerified"
          class="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700"
        >
          Doğrulandı
        </span>
        <span v-else class="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700">Doğrulanmadı</span>
      </div>

      <template v-if="!auth.user?.emailVerified">
        <p class="mt-3 text-sm text-ink-600">
          Kayıt olurken bu adrese bir doğrulama bağlantısı gönderdik. Bağlantıyı bulamıyorsanız ya da süresi
          (3 gün) dolduysa yenisini isteyin; eski bağlantılar çalışmaz olur.
        </p>
        <AlertBox v-if="dogrulamaGonderildi" tone="success" class="mt-3">
          Bağlantı gönderildi. E-postanızdaki "E-postamı doğrula" düğmesine basın, sonra bu sayfayı yenileyin.
        </AlertBox>
        <button type="button" class="btn-secondary mt-4" :disabled="dogrulamaGonderiliyor" @click="dogrulamaGonder">
          {{ dogrulamaGonderiliyor ? "Gönderiliyor…" : dogrulamaGonderildi ? "Yeniden gönder" : "Doğrulama bağlantısı gönder" }}
        </button>
      </template>
      <p v-else class="mt-3 text-sm text-ink-600">
        Giriş kodları, sipariş ve güvenlik bildirimleri bu adrese gelir. E-posta adresini değiştirmek için destek
        talebi açın.
      </p>
    </section>

    <BildirimTercihleri />

    <!-- Parola -->
    <section id="parola" class="card scroll-mt-24 p-5" aria-labelledby="parola-baslik">
      <h2 id="parola-baslik" class="text-base font-semibold text-ink-900">Parola</h2>
      <p class="mt-1 text-sm text-ink-500">Parolanızı değiştirdiğinizde diğer cihazlardaki oturumlarınız kapatılır.</p>

      <AlertBox v-if="passwordError" tone="error" class="mt-4">{{ passwordError }}</AlertBox>

      <form class="mt-5 grid gap-4 sm:grid-cols-3" @submit.prevent="changePassword">
        <FormField id="currentPassword" label="Mevcut parola" required>
          <input
            id="currentPassword"
            v-model="password.currentPassword"
            type="password"
            class="field"
            required
            autocomplete="current-password"
          />
        </FormField>
        <FormField id="newPassword" label="Yeni parola" required>
          <input
            id="newPassword"
            v-model="password.newPassword"
            type="password"
            class="field"
            required
            minlength="10"
            autocomplete="new-password"
          />
        </FormField>
        <FormField id="confirm" label="Yeni parola (tekrar)" required>
          <input
            id="confirm"
            v-model="password.confirm"
            type="password"
            class="field"
            required
            minlength="10"
            autocomplete="new-password"
          />
        </FormField>
        <div class="sm:col-span-3">
          <button type="submit" class="btn-primary" :disabled="savingPassword">
            {{ savingPassword ? "Değiştiriliyor…" : "Parolayı değiştir" }}
          </button>
        </div>
      </form>
    </section>

    <!-- İki adımlı doğrulama -->
    <section id="iki-adim" class="card scroll-mt-24 p-5" aria-labelledby="iki-adim-baslik">
      <div class="flex flex-wrap items-center gap-2">
        <h2 id="iki-adim-baslik" class="text-base font-semibold text-ink-900">İki adımlı doğrulama</h2>
        <span class="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">Her zaman açık</span>
      </div>
      <p class="mt-2 text-sm text-ink-600">
        <template v-if="totpAcik">
          Parolayla girişte ikinci adım olarak doğrulama uygulamanızdaki 6 haneli kod soruluyor.
        </template>
        <template v-else>
          Parolayla girişte ikinci adım olarak <strong>{{ auth.user?.email }}</strong> adresine 6 haneli bir kod
          gönderiyoruz; kod 10 dakika geçerli.
        </template>
        Kod olmadan giriş yapılamıyor; bu koruma kapatılamaz.
      </p>

      <TotpYonetimi v-if="totpAcik !== null" :acik="totpAcik" @degisti="cihazSayisiniYukle" @kodlar="kodlariGoster" />

      <div class="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-ink-200 p-4">
        <div class="min-w-0">
          <p class="font-medium text-ink-900">Hatırlanan cihazlar</p>
          <p class="mt-0.5 text-sm text-ink-500">
            <template v-if="hatirlananCihaz === null">Girişte "Bu cihazı 30 gün hatırla" seçilen cihazlarda kod sorulmaz.</template>
            <template v-else-if="hatirlananCihaz === 0">Hatırlanan cihaz yok: her girişte kod soruluyor.</template>
            <template v-else>{{ hatirlananCihaz }} cihazda 30 gün boyunca kod sorulmuyor.</template>
          </p>
        </div>
        <button v-if="hatirlananCihaz" type="button" class="btn-secondary" @click="cihazlariUnut">Hepsini unut</button>
      </div>
    </section>

    <!-- Kurtarma kodları -->
    <section id="kurtarma" class="card scroll-mt-24 p-5" aria-labelledby="kurtarma-baslik">
      <div class="flex flex-wrap items-center gap-2">
        <h2 id="kurtarma-baslik" class="text-base font-semibold text-ink-900">Kurtarma kodları</h2>
        <span
          v-if="kalanKurtarmaKodu !== null"
          class="rounded-full px-2 py-0.5 text-xs font-semibold"
          :class="kalanKurtarmaKodu > 2 ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'"
        >
          {{ kalanKurtarmaKodu ? `${kalanKurtarmaKodu} kod kaldı` : "Oluşturulmadı" }}
        </span>
      </div>
      <p class="mt-2 text-sm text-ink-600">
        E-postanıza ya da doğrulama uygulamanıza erişemezseniz girişte kod yerine bu tek kullanımlık kodlardan birini girersiniz
        (parolanız yine sorulur). Kodla girildiğinde diğer cihazlardaki oturumlarınız kapatılır ve size e-posta gider.
      </p>

      <div v-if="yeniKodlar.length" class="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-4">
        <p class="text-sm font-semibold text-amber-900">
          Bu kodlar bir daha gösterilmeyecek. Şimdi kaydedin; eski kodlar artık çalışmıyor.
        </p>
        <ul class="mt-3 grid grid-cols-2 gap-2 font-mono text-sm text-ink-900 sm:grid-cols-5" aria-label="Kurtarma kodları">
          <li v-for="k in yeniKodlar" :key="k" class="rounded bg-surface px-2 py-1 text-center">{{ k }}</li>
        </ul>
        <div class="mt-3 flex flex-wrap gap-2">
          <button type="button" class="btn-secondary text-sm" @click="kodlariKopyala">Kopyala</button>
          <button type="button" class="btn-secondary text-sm" @click="kodlariIndir">İndir (.txt)</button>
          <button type="button" class="btn-ghost text-sm text-amber-900 hover:bg-amber-100" @click="yeniKodlar = []">Kaydettim, gizle</button>
        </div>
      </div>

      <form class="mt-4 flex flex-wrap items-end gap-3" @submit.prevent="kurtarmaKoduUret">
        <FormField id="kurtarma-parola" label="Mevcut parola" class="min-w-56 flex-1">
          <input
            id="kurtarma-parola"
            v-model="kurtarmaParolasi"
            type="password"
            class="field"
            required
            autocomplete="current-password"
          />
        </FormField>
        <button type="submit" class="btn-primary" :disabled="kurtarmaUretiliyor || !kurtarmaParolasi">
          {{ kurtarmaUretiliyor ? "Oluşturuluyor…" : kalanKurtarmaKodu ? "Yeni kodlar oluştur" : "Kodları oluştur" }}
        </button>
      </form>
      <AlertBox v-if="kurtarmaHatasi" tone="error" class="mt-3">{{ kurtarmaHatasi }}</AlertBox>
    </section>

    <PasskeyYonetimi @degisti="cihazSayisiniYukle" />

    <!-- Kişisel veriler -->
    <section id="verilerim" class="card scroll-mt-24 p-5" aria-labelledby="verilerim-baslik">
      <h2 id="verilerim-baslik" class="text-base font-semibold text-ink-900">Verilerim</h2>
      <p class="mt-2 text-sm text-ink-600">
        Hesabınıza bağlı kişisel verilerinizin bir kopyasını indirin: hesap ve adres bilgileri, siparişler, iade ve
        garanti talepleri, yorumlar, destek talepleri, bildirimler ve güvenlik geçmişi. Dosya makine tarafından
        okunabilir (JSON). Parola ve oturum anahtarları güvenlik nedeniyle dosyada yer almaz.
      </p>
      <button type="button" class="btn-secondary mt-4" :disabled="veriIniyor" @click="verileriIndir">
        {{ veriIniyor ? "Hazırlanıyor…" : "Verilerimi indir (.json)" }}
      </button>
      <p class="mt-2 text-xs text-ink-500">İndirme işlemi güvenlik geçmişinize kaydedilir.</p>
    </section>

    <!-- Hesabı sil -->
    <section id="hesabi-sil" class="card scroll-mt-24 border-red-200 p-5" aria-labelledby="hesabi-sil-baslik">
      <h2 id="hesabi-sil-baslik" class="text-base font-semibold text-red-700">Hesabımı sil</h2>
      <p class="mt-2 text-sm text-ink-600">
        Adınız, e-postanız, telefonunuz, adresleriniz, oturumlarınız, passkey'leriniz ve bildirimleriniz silinir;
        siparişlerinizdeki ad, telefon ve açık adres anonimleşir. Yasal yükümlülük gereği sipariş ve ödeme tutarları
        10 yıl, kimliğinizle ilişkilendirilmeden saklanır. Yorumlarınız "Silinmiş kullanıcı" adıyla kalır.
        <strong>Bu işlem geri alınamaz.</strong> İsterseniz önce verilerinizi indirin.
      </p>
      <p class="mt-2 text-xs text-ink-500">
        Tamamlanmamış siparişiniz, açık iade ya da garanti talebiniz varsa ya da bir mağazanın sahibiyseniz önce
        bunların tamamlanması gerekir.
      </p>
      <button v-if="!silme.acik" type="button" class="btn-secondary mt-4 text-red-700" @click="silme.acik = true">
        Hesabımı silmek istiyorum
      </button>
      <form v-else class="mt-4 space-y-3" @submit.prevent="hesabiSil">
        <FormField id="silme-parola" label="Mevcut parola">
          <input id="silme-parola" v-model="silme.parola" type="password" class="field" required autocomplete="current-password" />
        </FormField>
        <FormField id="silme-onay" label='Onaylamak için "HESABIMI SİL" yazın'>
          <input id="silme-onay" v-model="silme.onay" type="text" class="field" required autocomplete="off" />
        </FormField>
        <AlertBox v-if="silme.hata" tone="error">{{ silme.hata }}</AlertBox>
        <div class="flex flex-wrap gap-2">
          <button
            type="submit"
            class="btn-primary bg-red-600 hover:bg-red-700"
            :disabled="silme.gonderiliyor || !silme.parola || silme.onay.trim().toLocaleUpperCase('tr-TR') !== 'HESABIMI SİL'"
          >
            {{ silme.gonderiliyor ? "Siliniyor…" : "Hesabımı kalıcı olarak sil" }}
          </button>
          <button type="button" class="btn-ghost" @click="Object.assign(silme, { acik: false, parola: '', onay: '', hata: '' })">Vazgeç</button>
        </div>
      </form>
    </section>

    <RouterLink
      :to="rotalar.guvenlik"
      class="card flex items-center gap-3 p-5 transition hover:border-brand-300"
    >
      <AppIcon name="kalkan" :size="22" class="shrink-0 text-brand-600" />
      <span class="min-w-0 flex-1">
        <span class="block font-semibold text-ink-900">Açık oturumlar ve güvenlik geçmişi</span>
        <span class="block text-sm text-ink-500">Güvenlik puanı, cihazlarınızdaki oturumlar ve son giriş kayıtları</span>
      </span>
      <AppIcon name="sag" :size="18" class="shrink-0 text-ink-400" />
    </RouterLink>
  </div>
</template>
