<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { RouterLink, RouterView, useRoute, useRouter } from "vue-router";
import { useAuthStore } from "../stores/auth";
import { useCartStore } from "../stores/cart";
import ThemeToggle from "../components/ThemeToggle.vue";
import BrandLogo from "../components/BrandLogo.vue";
import AppIcon from "../components/AppIcon.vue";
import SiteSearch from "../components/SiteSearch.vue";
import GeriTusu from "../components/GeriTusu.vue";
import BildirimZili from "../components/BildirimZili.vue";
import FooterBolumu from "../components/FooterBolumu.vue";
import { PROJE } from "../content/sirketBilgisi";
import { api } from "../lib/api";
import { useFavoriStore } from "../stores/favori";
import { bakimMesaji, bakimYukle, footerAyari, footerYukle, menuAyari, menuYukle } from "../lib/footerAyari";
import { yilbasiAyari, yilbasiYukle } from "../lib/yilbasi";
import YilbasiSusu from "../components/YilbasiSusu.vue";

/*
 * Footer, güven şeridi, iletişim ve sosyal medya panelden yönetilir
 * (lib/footerAyari.js): yayında kayıt yoksa koddaki varsayılan görünür.
 */
const footer = footerAyari;
const dis = (href) => /^https:/i.test(href);

// Geniş ekranda başlığın ikinci satırı: ürünü olan kategoriler. Yüklenemezse satır yalnızca menüyü gösterir.
const kategoriler = ref([]);
async function kategorileriYukle() {
  const sonuc = await api.get("/categories").catch(() => ({ items: [] }));
  kategoriler.value = (sonuc.items ?? []).filter((k) => k.productCount > 0).slice(0, 8);
}

const auth = useAuthStore();
const cart = useCartStore();
const router = useRouter();
const route = useRoute();

/** "İçeriğe geç" bağlantısı: adres çubuğuna #icerik yazmadan odağı ana içeriğe taşır. */
function icerigeAtla() {
  document.getElementById("icerik")?.focus();
}

const menuOpen = ref(false);
const accountOpen = ref(false);
const hesapKutusu = ref(null);

/*
 * Arama her sayfada başlıkta durur.
 *
 * Önceden arama yalnızca ürün listesinin kenar çubuğundaydı: ana sayfadaki
 * bir kullanıcının arama yapması için önce "Ürünler"e gitmesi gerekiyordu.
 * Kutu, aramayı ürün listesine taşıyarak çalışır — filtreler adres çubuğunda
 * yaşadığı için sonuç sayfası paylaşılabilir ve geri tuşu çalışmayı sürdürür.
 */
const aramaMetni = ref(route.query.ara ?? "");

function aramayiGonder() {
  const terim = aramaMetni.value.trim();
  router.push({ name: "products", query: terim ? { ara: terim } : {} });
}

// Kullanıcı ürün listesinde filtreyi değiştirirse kutu da onu göstersin.
watch(
  () => route.query.ara,
  (yeni) => {
    aramaMetni.value = yeni ?? "";
  }
);

// "Destek" buradan kaldırıldı: hesap menüsüne ve alt bilgiye taşındı.
// Üst menü panelden yönetilir (lib/footerAyari.js); yayında kayıt yoksa koddaki varsayılan.
const nav = computed(() => menuAyari.value.links.map((l) => ({ to: l.href, label: l.label, icon: l.icon })));

/**
 * Telefondaki alt çubuk.
 *
 * Dört yol: en sık kullanılanlar. Hesap girişi oturuma göre değişiyor —
 * giriş yapılmamışsa doğrudan giriş sayfasına götürür, yoksa kullanıcı
 * hesabım'a basıp boş bir ekranla karşılaşırdı.
 */
const altGezinme = computed(() => [
  { to: { name: "home" }, label: "Ana sayfa", icon: "ev" },
  { to: { name: "products" }, label: "Ürünler", icon: "urunler" },
  { to: { name: "cart" }, label: "Sepetim", icon: "sepet", rozet: true },
  auth.isSignedIn
    ? { to: { name: "account-orders" }, label: "Hesabım", icon: "hesap" }
    : { to: { name: "sign-in" }, label: "Giriş", icon: "hesap" }
]);

/*
 * Açılır menüleri kapatma.
 *
 * Önceden yalnızca düğmeye ikinci kez basınca kapanıyordu; kullanıcı sayfanın
 * başka bir yerine tıkladığında menü açık kalıyordu. Üç kapanma yolu var:
 * dışarı tıklama, Esc ve sayfa değişimi.
 */
function disaridaTiklandi(olay) {
  // Menünün kendi içindeki tıklamalar (düğme dahil) menüyü kapatmamalı.
  if (hesapKutusu.value && !hesapKutusu.value.contains(olay.target)) {
    accountOpen.value = false;
  }
}

function tusaBasildi(olay) {
  if (olay.key !== "Escape") return;
  accountOpen.value = false;
  menuOpen.value = false;
}

const favori = useFavoriStore();
watch(
  () => auth.user?.id,
  () => favori.load(),
  { immediate: true }
);

// Bakım şeridi ve yılbaşı görünümü panelden açılıp kapanınca açık sayfalar da bir dakika içinde uyar.
function durumYukle() {
  bakimYukle();
  yilbasiYukle();
}
let bakimSayaci = null;

onMounted(() => {
  footerYukle();
  menuYukle();
  durumYukle();
  kategorileriYukle();
  bakimSayaci = setInterval(durumYukle, 60000);
  // Sepet kayıtsız kullanıcı için de yüklenir.
  if (!cart.loaded) cart.load().catch(() => {});
  document.addEventListener("click", disaridaTiklandi);
  document.addEventListener("keydown", tusaBasildi);
});

onBeforeUnmount(() => {
  clearInterval(bakimSayaci);
  document.removeEventListener("click", disaridaTiklandi);
  document.removeEventListener("keydown", tusaBasildi);
});

// Başka bir sayfaya geçilince açık kalan menü kapanır.
watch(
  () => route.fullPath,
  () => {
    accountOpen.value = false;
    menuOpen.value = false;
  }
);

async function signOut() {
  accountOpen.value = false;
  await auth.signOut();
  cart.reset();
  await cart.load().catch(() => {});
  router.push({ name: "home" });
}
</script>

<template>
  <div class="flex min-h-screen flex-col" :class="{ yilbasi: yilbasiAyari }">
    <!-- Klavye kullanıcısı her sayfada başlıktaki bağlantıları geçip doğrudan içeriğe atlayabilsin. -->
    <a
      href="#icerik"
      class="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:rounded-md focus:bg-brand-600 focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      @click.prevent="icerigeAtla"
    >
      İçeriğe geç
    </a>
    <!--
      Yapışkan olan YALNIZCA üst satır (logo + düğmeler).
      Arama ve kategori şeridi onun dışında, normal akışta duruyor; telefonda
      sayfayla birlikte yukarı kayıp gidiyorlar. Üçü birden yapışkan olsaydı
      812px'lik bir ekranda görünür alanın dörtte biri kalıcı olarak başlığa
      giderdi.

      Bu üç parça AYRI kardeşler, iç içe değil: yapışkan bir eleman ancak
      ebeveyninin sınırları içinde yapışır. Üst satır başlık kutusunun içinde
      kalsaydı, başlık ekrandan çıktığı anda o da onunla birlikte giderdi.
    -->
    <!--
      Menü açıkken başlık mat zeminin ÜSTÜNE çıkıyor (z-50).
      Açılan panel başlığın içinde duruyor; başlık kendi yığın bağlamını
      kurduğu için paneldeki z-50 dışarıdaki zemini aşamıyordu — panel
      karartmanın altında kalıyordu. Başlığın kendisinin aydınlık kalması
      zaten istenen davranış: kullanıcı nereden açtığını görüyor.
    -->
    <div v-if="bakimMesaji" role="status" class="bg-amber-100 px-4 py-2 text-center text-sm font-medium text-amber-900">
      {{ bakimMesaji }}
    </div>
    <YilbasiSusu v-if="yilbasiAyari" :mesaj="yilbasiAyari.message" :kar="yilbasiAyari.snow" />
    <header
      class="sticky top-0 border-b border-ink-200/70 bg-surface/80 backdrop-blur-xl backdrop-saturate-150"
      :class="menuOpen ? 'z-50' : 'z-30'"
    >
      <!--
        gap-2 sm:gap-3 — 320px'lik (iPhone SE) ekranda logo, tema düğmesi,
        "Giriş yap" ve menü düğmesi toplamı satıra 1px sığmıyor ve bütün
        sayfa yatay kayıyordu. Yan boşluk (px-4) DEĞİŞMEDİ: altındaki arama
        ve içerikle hizası bozulmasın diye yalnızca öğe arası daraldı.
      -->
      <div class="kap flex h-14 items-center gap-2 sm:gap-3 lg:h-[4.5rem] lg:gap-8">
          <RouterLink :to="{ name: 'home' }" class="relative shrink-0" aria-label="Donanex ana sayfa">
            <BrandLogo />
            <!-- Yılbaşı görünümü açıkken logodaki çipin köşesinde duran şapka. -->
            <svg v-if="yilbasiAyari" class="yilbasi-sapka" viewBox="0 0 34 26" aria-hidden="true">
              <path d="M5 19C6 9 13 2 21 3c5 .6 8 4 9 9-3-2-5-2-6-1 1 3 1 5 1 8Z" fill="#d3202f" />
              <path d="M12 8c-2 3-3 6-3 11h5c-1-4-1-8-2-11Z" fill="#a51522" />
              <rect x="2" y="17" width="26" height="7" rx="3.5" fill="#fff" stroke="#d5dfec" stroke-width=".8" />
              <circle cx="30" cy="13" r="3.4" fill="#fff" stroke="#d5dfec" stroke-width=".8" />
            </svg>
          </RouterLink>

          <!-- Geniş ekranda arama logoyla aynı satırda; telefonda alttaki satırda. -->
          <div class="hidden min-w-0 flex-1 md:block">
            <SiteSearch id="site-arama" v-model="aramaMetni" @gonder="aramayiGonder" />
          </div>

          <div class="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
            <!--
              Sepet simgesi telefonda GİZLİ: alt çubukta rozetiyle birlikte
              zaten var. İki kopya 375px'te yer yiyordu.
            -->
            <!--
              Zil sepetin yanında ve TELEFONDA DA GÖRÜNÜR — sepet simgesinin
              aksine. Sepetin telefonda gizlenmesinin sebebi alt çubukta
              rozetiyle birlikte zaten durması; zilin alt çubukta karşılığı
              yok, oraya beşinci bir sekme koymak dört sekmeyi de daraltırdı.
              Giriş yapılmamışken hiç çizilmiyor: gösterilecek bir kutu yok.
            -->
            <BildirimZili v-if="auth.isSignedIn" kutu="mine" />

            <ThemeToggle />

            <div v-if="auth.isSignedIn" ref="hesapKutusu" class="relative">
              <button
                type="button"
                class="btn-secondary"
                :aria-expanded="accountOpen"
                @click="accountOpen = !accountOpen"
              >
                <AppIcon name="hesap" :size="18" />
                <span class="hidden sm:inline">{{ auth.displayName.split(" ")[0] }}</span>
              </button>

              <div
                v-if="accountOpen"
                class="absolute right-0 z-40 mt-2 w-56 overflow-hidden rounded-xl border border-ink-200 bg-surface py-1 shadow-lg"
                @click="accountOpen = false"
              >
                <RouterLink :to="{ name: 'account-orders' }" class="block px-4 py-2 text-sm hover:bg-ink-50">
                  Siparişlerim
                </RouterLink>
                <RouterLink :to="{ name: 'account-addresses' }" class="block px-4 py-2 text-sm hover:bg-ink-50">
                  Adreslerim
                </RouterLink>
                <RouterLink :to="{ name: 'account-tickets' }" class="block px-4 py-2 text-sm hover:bg-ink-50">
                  Destek Taleplerim
                </RouterLink>
                <RouterLink :to="{ name: 'account-settings' }" class="block px-4 py-2 text-sm hover:bg-ink-50">
                  Ayarlar
                </RouterLink>

                <hr class="my-1 border-ink-200" />
                <RouterLink :to="{ name: 'support' }" class="block px-4 py-2 text-sm hover:bg-ink-50">
                  Destek
                </RouterLink>

                <template v-if="auth.hasStorePanel">
                  <hr class="my-1 border-ink-200" />
                  <RouterLink
                    :to="{ name: 'store-panel' }"
                    class="flex items-center gap-2 px-4 py-2 text-sm font-medium hover:bg-ink-50"
                  >
                    <AppIcon name="magaza" :size="16" /> Mağaza Paneli
                  </RouterLink>
                </template>
                <template v-else>
                  <hr class="my-1 border-ink-200" />
                  <RouterLink
                    :to="{ name: 'account-store-application' }"
                    class="block px-4 py-2 text-sm hover:bg-ink-50"
                  >
                    Mağaza aç
                  </RouterLink>
                </template>

                <RouterLink
                  v-if="auth.isSystemAdmin"
                  :to="{ name: 'admin-dashboard' }"
                  class="block px-4 py-2 text-sm font-medium hover:bg-ink-50"
                >
                  <AppIcon name="ayarlar" :size="16" /> Yönetim Paneli
                </RouterLink>

                <hr class="my-1 border-ink-200" />
                <button
                  type="button"
                  class="block w-full px-4 py-2 text-left text-sm text-red-600 hover:bg-ink-100"
                  @click="signOut"
                >
                  Çıkış yap
                </button>
              </div>
            </div>

            <RouterLink v-else :to="{ name: 'sign-in' }" class="btn-secondary whitespace-nowrap">Giriş yap</RouterLink>

            <!-- Sepet geniş ekranda sağdaki ana düğme; telefonda alt çubukta. -->
            <RouterLink :to="{ name: 'cart' }" class="btn-primary hidden whitespace-nowrap pr-2.5 lg:inline-flex">
              <AppIcon name="sepet" :size="18" />
              Sepetim
              <span class="min-w-6 rounded-lg bg-white/20 px-1.5 text-center text-xs font-bold leading-6">
                {{ cart.itemCount > 99 ? "99+" : cart.itemCount }}
              </span>
            </RouterLink>

            <!--
              lg:hidden — md:hidden değil. Önceden tablet genişliğinde (768–1024)
              hem ana menü (hidden lg:flex) hem de bu düğme gizliydi: o aralıkta
              "Mağazalar" ve "Sipariş Takibi" sayfalarına hiçbir yoldan
              ulaşılamıyordu.
            -->
            <button
              type="button"
              class="btn-ghost lg:hidden"
              :aria-expanded="menuOpen"
              aria-label="Menü"
              @click="menuOpen = !menuOpen"
            >
              <AppIcon name="menu" :size="18" />
            </button>
        </div>
      </div>

      <div v-if="yilbasiAyari" class="yilbasi-isiklar" aria-hidden="true" />

      <!-- Geniş ekranın ikinci satırı: solda kategoriler, sağda panelden yönetilen menü. -->
      <div class="hidden border-t border-ink-100 lg:block">
        <div class="kap flex h-11 items-center gap-6">
          <nav class="flex min-w-0 flex-1 items-center gap-5 overflow-hidden" aria-label="Kategoriler">
            <RouterLink
              v-for="kategori in kategoriler"
              :key="kategori.id"
              :to="{ name: 'products', query: { kategori: kategori.slug } }"
              class="whitespace-nowrap border-b-2 py-2.5 text-sm font-medium transition"
              :class="route.name === 'products' && route.query.kategori === kategori.slug ? 'border-brand-600 text-ink-900' : 'border-transparent text-ink-600 hover:border-ink-300 hover:text-ink-900'"
              active-class=""
              exact-active-class=""
            >
              {{ kategori.name }}
            </RouterLink>
          </nav>
          <nav class="flex shrink-0 items-center gap-1 border-l border-ink-200 pl-5" aria-label="Ana menü">
            <RouterLink
              v-for="item in nav"
              :key="item.label"
              :to="item.to"
              class="whitespace-nowrap rounded-lg px-2.5 py-1.5 text-sm font-semibold text-ink-700 hover:bg-ink-100 hover:text-ink-900"
              active-class="bg-brand-50 text-brand-700"
            >
              {{ item.label }}
            </RouterLink>
          </nav>
        </div>
      </div>

      <!--
        Hamburger menüsü.

        Önceden başlığın altına açılan ve sayfayı aşağı iten bir listeydi:
        üç bağlantı için ekranın üst şeridini kaplıyordu. Artık düğmenin
        hizasında duran, kendi genişliği kadar yer kaplayan bir panel;
        arkasındaki sayfa soluklaşıyor ki panelin nerede bittiği belli olsun
        ve dışarı basınca kapansın.
      -->
      <Transition
        enter-from-class="opacity-0 -translate-y-1"
        leave-to-class="opacity-0 -translate-y-1"
        enter-active-class="transition duration-150"
        leave-active-class="transition duration-150"
      >
        <nav
          v-if="menuOpen"
          class="absolute right-3 top-[calc(100%-0.25rem)] z-50 w-56 overflow-hidden rounded-xl border border-ink-200 bg-surface py-1 shadow-lg lg:hidden"
          aria-label="Mobil menü"
        >
          <RouterLink
            v-for="item in nav"
            :key="item.label"
            :to="item.to"
            class="flex items-center gap-2.5 px-4 py-2.5 text-sm font-medium text-ink-700 hover:bg-ink-50"
            active-class="text-brand-700"
            @click="menuOpen = false"
          >
            <AppIcon :name="item.icon" :size="17" />
            {{ item.label }}
          </RouterLink>
        </nav>
      </Transition>
    </header>

    <Transition
      enter-from-class="opacity-0"
      leave-to-class="opacity-0"
      enter-active-class="transition-opacity"
      leave-active-class="transition-opacity"
    >
      <div v-if="menuOpen" class="mat-zemin lg:hidden" @click="menuOpen = false" />
    </Transition>

    <!-- Telefonda arama: kendi satırında ve yapışkan DEĞİL. -->
    <div class="border-b border-ink-200 bg-surface px-4 py-2 md:hidden">
      <SiteSearch id="site-arama-mobil" v-model="aramaMetni" @gonder="aramayiGonder" />
    </div>

    <!--
      KATEGORİ ŞERİDİ BURADA DEĞİL.

      Bir süre her sayfanın üstünde durdu. Sonuç: ana sayfa, ürün listesi,
      ürün detayı, sepet ve mağaza sayfaları aynı şeridi taşıdığı için
      hepsi birbirinin aynısı gibi görünüyordu — telefonda "sürekli aynı
      sayfadayım" hissi büyük ölçüde bundandı.

      Şerit artık yalnızca ürün listesinde (ProductsView): orada bir
      filtreleme aracı ve işe yarıyor. Diğer sayfalarda kategoriye geçmenin
      yolu başlıktaki "Ürünler" ve ana sayfadaki kategori kutuları.
    -->

    <!--
      pb-20: alt gezinme çubuğu sabit konumlu, yani akıştan çıkmış durumda.
      Alt boşluk olmasaydı sayfanın son satırı çubuğun ardında kalırdı.
      lg'de çubuk gizlendiği için boşluk da kalkıyor.
    -->
    <!--
      Geri tuşu main'in DIŞINDA: içine konsa sayfanın üst boşluğuna
      eklenir ve her görünümün kendi başlığıyla arası açılırdı. Burada
      başlığın hemen üstünde, sayfa akışının başında duruyor.
    -->
    <GeriTusu />

    <main id="icerik" tabindex="-1" class="kap flex-1 pb-20 pt-5 outline-none sm:py-9 lg:pb-8">
      <RouterView />
    </main>

    <!--
      Telefonda alt gezinme çubuğu.
      Başparmağın eriştiği yer ekranın altı; en sık kullanılan dört yol
      (ana sayfa, ürünler, sepet, hesap) başlıktaki küçük simgeler yerine
      buraya alındı. Geniş ekranda gizli — orada başlık zaten yetiyor.

      pb-[env(safe-area-inset-bottom)]: çentikli telefonlarda ana sayfa
      çizgisinin çubuğun üstüne binmemesi için.
    -->
    <nav
      class="fixed inset-x-0 bottom-0 z-30 border-t border-ink-200/70 bg-surface/80 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl backdrop-saturate-150 lg:hidden"
      aria-label="Alt gezinme"
    >
      <div class="grid grid-cols-4">
        <RouterLink
          v-for="item in altGezinme"
          :key="item.label"
          :to="item.to"
          class="alt-sekme relative flex min-h-14 flex-col items-center justify-center gap-0.5 py-2 text-xs font-medium text-ink-500 transition duration-200 active:scale-95"
          active-class="alt-sekme-aktif text-brand-600"
        >
          <AppIcon :name="item.icon" :size="21" />
          {{ item.label }}
          <span
            v-if="item.rozet && cart.itemCount > 0"
            class="absolute right-1/2 top-1 min-w-4 translate-x-3 rounded-full bg-brand-600 px-1 text-center text-[10px] font-bold leading-4 text-white"
          >
            {{ cart.itemCount > 9 ? "9+" : cart.itemCount }}
          </span>
        </RouterLink>
      </div>
    </nav>

    <!--
      Alt bilgi.
      Önceden dört blok alt alta diziliyordu: telefonda 400 pikselden uzun,
      neredeyse yarım ekran boyunda bir kuyruk oluyordu. Artık marka bloğu
      solda, üç bağlantı grubu YAN YANA — telefonda bile üç sütun, çünkü
      listeler kısa (üç, iki ve bir bağlantı).
    -->
    <!--
      pb-16: alt gezinme çubuğu sabit konumlu (fixed) ve akıştan çıkmış.
      main'e alt boşluk verilmişti ama footer'a verilmemişti; sayfanın en
      altına inildiğinde footer'ın son satırı ("demo ortamı" notu) çubuğun
      TAMAMEN ardında kalıyordu. lg'de çubuk gizlendiği için boşluk da
      kalkıyor.
    -->
    <footer class="gece mt-10 bg-surface pb-16 lg:pb-0">
      <!--
        Güven şeridi. Telefonda AÇIKLAMALAR ÇİZİLMİYOR, yalnızca simge ve
        kısa başlık: dört açıklama orada 150px yer kaplıyor ve kimse
        footer'da paragraf okumuyor. sm'den sonra yer bol, açıklama geliyor.
      -->
      <div class="border-b border-ink-200">
        <ul v-if="footer.trust.length" class="kap grid grid-cols-2 gap-x-4 gap-y-3 py-4 sm:grid-cols-4 sm:gap-6 sm:py-5">
          <li v-for="madde in footer.trust" :key="madde.title" class="flex items-start gap-2.5">
            <span class="mt-0.5 shrink-0 text-brand-600"><AppIcon :name="madde.icon" :size="18" /></span>
            <div class="min-w-0">
              <p class="text-xs font-semibold leading-snug text-ink-800 sm:text-sm">{{ madde.title }}</p>
              <p v-if="madde.text" class="mt-0.5 hidden text-xs leading-snug text-ink-500 sm:block">{{ madde.text }}</p>
            </div>
          </li>
        </ul>
      </div>

      <div class="kap py-7">
        <div class="flex flex-col gap-5 md:flex-row md:items-start md:justify-between md:gap-10">
          <div class="md:max-w-xs">
            <BrandLogo :size="26" />
            <!--
              Tanıtım cümlesi telefonda yok: hemen üstündeki şerit zaten
              aynı şeyi söylüyor ("Tek sepet, tek ödeme", "Birden çok mağaza").
            -->
            <p v-if="footer.tagline" class="mt-1.5 hidden text-sm text-ink-500 sm:block">{{ footer.tagline }}</p>


            <dl v-if="footer.contact.phone || footer.contact.email" class="mt-3 space-y-0.5 text-sm sm:mt-4 sm:space-y-1">
              <div v-if="footer.contact.phone" class="flex gap-2">
                <dt class="text-ink-400">Telefon</dt>
                <dd class="font-medium text-ink-700">{{ footer.contact.phone }}</dd>
              </div>
              <div v-if="footer.contact.email" class="flex flex-wrap gap-x-2">
                <dt class="text-ink-400">E-posta</dt>
                <dd class="font-medium break-all text-ink-700">{{ footer.contact.email }}</dd>
              </div>
            </dl>
            <p v-if="footer.contact.hours" class="mt-1 text-xs text-ink-400">{{ footer.contact.hours }}</p>
            <ul v-if="footer.social.length" class="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-sm text-ink-500">
              <li v-for="s in footer.social" :key="s.url">
                <a :href="s.url" target="_blank" rel="noopener noreferrer" class="hover:text-brand-600">{{ s.label }}</a>
              </li>
            </ul>
          </div>

          <!--
            Telefonda TEK kolon ve katlanmış başlıklar; sm'den sonra dört
            kolon ve hepsi açık. Dört grubu 375px'te açık göstermek footer'ı
            neredeyse tam ekran yapıyordu.
          -->
          <div class="grid flex-1 grid-cols-1 gap-x-8 sm:grid-cols-4 sm:gap-y-0 sm:text-sm">
            <FooterBolumu v-for="grup in footer.groups" :key="grup.title" :baslik="grup.title">
              <ul class="space-y-1.5 text-sm text-ink-500">
                <li v-for="bagi in grup.links" :key="bagi.href + bagi.label">
                  <a
                    v-if="dis(bagi.href)"
                    :href="bagi.href"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="hover:text-brand-600"
                    >{{ bagi.label }}</a
                  >
                  <RouterLink v-else :to="bagi.href" class="hover:text-brand-600">{{ bagi.label }}</RouterLink>
                </li>
              </ul>
            </FooterBolumu>
          </div>
        </div>
      </div>
      <p class="border-t border-ink-200 px-4 py-3 text-center text-xs text-ink-400">
        {{ PROJE.altBilgi }}
      </p>
    </footer>
  </div>
</template>
