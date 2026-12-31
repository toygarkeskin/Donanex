<script setup>
import { computed, onBeforeUnmount, onMounted, provide, ref, watch } from "vue";
import { RouterLink, RouterView, useRoute, useRouter } from "vue-router";
import { useAuthStore } from "../stores/auth";
import { useMagaza } from "../lib/magaza";
import ThemeToggle from "../components/ThemeToggle.vue";
import BrandLogo from "../components/BrandLogo.vue";
import AppIcon from "../components/AppIcon.vue";
import GeriTusu from "../components/GeriTusu.vue";
import BildirimZili from "../components/BildirimZili.vue";
import PanelArama from "../components/PanelArama.vue";
import { api } from "../lib/api";

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();
const sidebarOpen = ref(false);
const hesapAcik = ref(false);
const hesapKutusu = ref(null);

const isAdminPanel = computed(() => route.path.startsWith("/yonetim"));

/* Geniş ekranda menü yalnızca simgelere daraltılabilir; tercih tarayıcıda kalır. */
function darOku() {
  try {
    return localStorage.getItem("panel.menu.dar") === "1";
  } catch {
    return false;
  }
}
const dar = ref(darOku());
watch(dar, (deger) => {
  try {
    localStorage.setItem("panel.menu.dar", deger ? "1" : "0");
  } catch {
    // Depolama kapalıysa tercih yalnızca bu oturumda geçerli.
  }
});

/* Yönetim menüsündeki sayılar: bekleyen mağaza başvurusu ve açık destek talebi. */
const sayilar = ref({});
async function sayilariYukle() {
  if (!isAdminPanel.value || !auth.isSystemAdmin) return;
  const ozet = await api.get("/admin/dashboard").catch(() => null);
  if (ozet) sayilar.value = { "admin-stores": ozet.pendingStores, "admin-tickets": ozet.openTickets };
}

/*
 * Adres çubuğunda mağazanın kısa adı duruyor; kimlik ondan çözülüyor.
 * Panelin kök adresinde ("/magaza") parametre hiç yok, o yüzden kişinin
 * ilk mağazasına düşülüyor — menü o aralıkta boş kalmasın diye.
 */
const { magaza: adresMagazasi, id: adresId, slug: adresSlug } = useMagaza();
const activeStore = computed(() => adresMagazasi.value ?? auth.stores[0] ?? null);
const storeId = computed(() => activeStore.value?.id ?? adresId.value);
const storeSlug = computed(() => activeStore.value?.slug ?? adresSlug.value);

/**
 * Menüde hangi bağlantının vurgulanacağı.
 *
 * Vue Router'ın active-class'ı ROTA KAYDI hiyerarşisine bakar, adres metnine
 * değil. Alt sayfalar burada kardeş rota olarak tanımlı (":storeId/urunler" ve
 * ":storeId/urunler/yeni" ayrı kayıtlar), bu yüzden yeni ürün sayfasındayken
 * "Ürünler" vurgulanmıyordu. Eşleştirmeyi adres yolu üzerinden yapıyoruz.
 *
 * tamEslesme olanlar (Genel bakış) yalnızca kendi adreslerinde vurgulanır:
 * panelin kök adresinde durdukları için ön ek eşleşmesinde her sayfada
 * yanıyor ve menüde iki satır birden seçili görünüyordu.
 */
function aktifMi(link) {
  const hedef = router.resolve({ name: link.name, params: link.params }).path;
  if (link.tamEslesme) return route.path === hedef;
  return route.path === hedef || route.path.startsWith(`${hedef}/`);
}

/*
 * Menü bağlantıları.
 *
 * Simgeler artık emoji DEĞİL, AppIcon çizimleri: emoji her işletim sisteminde
 * başka çiziliyor ve renk almıyordu — koyu kenar menüde gri yazının yanında
 * rengarenk duruyorlardı. Aynı gerekçeyle vitrin menüsü de daha önce
 * emojiden çıkarılmıştı.
 */
const adminLinks = [
  { name: "admin-dashboard", label: "Genel bakış", icon: "panel", tamEslesme: true, grup: "Genel" },
  { name: "admin-analytics", label: "Analitik", icon: "panel", grup: "Genel" },
  { name: "admin-orders", label: "Siparişler", icon: "kargo", grup: "Satış" },
  { name: "admin-stores", label: "Mağazalar", icon: "magaza", grup: "Satış" },
  { name: "admin-reconciliation", label: "Mutabakat", icon: "belge", grup: "Satış" },
  { name: "admin-provider-refunds", label: "Sağlayıcı iadeleri", icon: "iade", grup: "Satış" },
  { name: "admin-brands", label: "Markalar", icon: "etiket", grup: "Katalog" },
  { name: "admin-categories", label: "Kategoriler", icon: "etiket", grup: "Katalog" },
  { name: "admin-media", label: "Medya", icon: "urunler", grup: "Katalog" },
  { name: "admin-pages", label: "Sayfalar", icon: "belge", grup: "Site içeriği" },
  { name: "admin-banners", label: "Banner'lar", icon: "belge", grup: "Site içeriği" },
  { name: "admin-header-menu", label: "Üst menü", icon: "belge", grup: "Site içeriği" },
  { name: "admin-site-settings", label: "Footer", icon: "belge", grup: "Site içeriği" },
  { name: "admin-new-year", label: "Yılbaşı görünümü", icon: "belge", grup: "Site içeriği" },
  { name: "admin-maintenance", label: "Bakım modu", icon: "belge", grup: "Site içeriği" },
  { name: "admin-users", label: "Kullanıcılar", icon: "kullanicilar", grup: "Kullanıcı ve güven" },
  { name: "admin-tickets", label: "Destek", icon: "destek", grup: "Kullanıcı ve güven" },
  { name: "admin-reviews", label: "Yorumlar", icon: "destek", grup: "Kullanıcı ve güven" },
  { name: "admin-risk", label: "Risk", icon: "kalkan", grup: "Kullanıcı ve güven" },
  { name: "admin-security", label: "Güvenlik", icon: "kalkan", grup: "Kullanıcı ve güven" },
  { name: "admin-system", label: "Sistem", icon: "panel", grup: "Kullanıcı ve güven" }
];

const storeLinks = computed(() => {
  const params = { storeSlug: storeSlug.value };
  return [
    { name: "store-dashboard", label: "Genel bakış", icon: "panel", params, tamEslesme: true, grup: "Genel" },
    { name: "store-analytics", label: "Analitik", icon: "panel", params, grup: "Genel" },
    { name: "store-orders", label: "Siparişler", icon: "kargo", params, grup: "Satış" },
    { name: "store-returns", label: "İadeler", icon: "iade", params, grup: "Satış" },
    { name: "store-warranty", label: "Garanti", icon: "garanti", params, grup: "Satış" },
    { name: "store-coupons", label: "Kuponlar", icon: "kupon", params, grup: "Satış" },
    { name: "store-reconciliation", label: "Mutabakat", icon: "belge", params, grup: "Satış" },
    { name: "store-products", label: "Ürünler", icon: "etiket", params, grup: "Katalog ve stok" },
    { name: "store-media", label: "Medya", icon: "urunler", params, grup: "Katalog ve stok" },
    { name: "store-goods-receipts", label: "Mal kabul", icon: "belge", params, grup: "Katalog ve stok" },
    { name: "store-reorder", label: "Satın alma önerisi", icon: "belge", params, grup: "Katalog ve stok" },
    { name: "store-purchase-orders", label: "Satın alma siparişi", icon: "belge", params, grup: "Katalog ve stok" },
    { name: "store-tickets", label: "Destek", icon: "destek", params, grup: "Müşteri" },
    { name: "store-reviews", label: "Yorumlar", icon: "destek", params, grup: "Müşteri" },
    { name: "store-members", label: "Çalışanlar", icon: "kullanicilar", params, grup: "Mağaza" },
    { name: "store-settings", label: "Ayarlar", icon: "ayarlar", params, grup: "Mağaza" }
  ];
});

/* İçerik editörü yalnız açabildiği sayfaları görür; ölçüt rota kaydındaki "icerik" işaretidir. */
const yonetimLinks = computed(() =>
  auth.isContentEditor ? adminLinks.filter((l) => router.resolve({ name: l.name }).meta.icerik) : adminLinks
);
const links = computed(() => (isAdminPanel.value ? yonetimLinks.value : storeLinks.value));

/*
 * Kişisel hesap bağlantıları: her panelde aynı, panelin İÇİNDE açılıyor.
 * Mağaza panelindeki "Ayarlar" mağazanın ayarı; bu ikisi kişinin kendi
 * hesabı (parola, e-posta doğrulama, iki adımlı doğrulama, oturumlar).
 */
const hesapLinks = computed(() => {
  if (isAdminPanel.value) {
    return [
      { name: "admin-account-settings", label: "Hesap ayarları", icon: "hesap" },
      { name: "admin-account-security", label: "Hesap güvenliği", icon: "kalkan" }
    ];
  }
  if (!storeSlug.value) return [];
  const params = { storeSlug: storeSlug.value };
  return [
    { name: "store-account-settings", label: "Hesap ayarları", icon: "hesap", params },
    { name: "store-account-security", label: "Güvenlik", icon: "kalkan", params }
  ];
});
const title = computed(() => (isAdminPanel.value ? "Yönetim Paneli" : activeStore.value?.name || "Mağaza Paneli"));

/*
 * Panelin bildirim kutusu.
 *
 * Kişisel kutudan AYRI: mağaza panelindeki zil mağazanın kutusunu gösterir,
 * vitrin başlığındaki zil kişinin kendi kutusunu. "Siparişiniz kargoya
 * verildi" ile "yeni sipariş geldi" aynı kutuda karışsaydı, mağaza sahibi
 * müşteri bildirimleri arasında kendi işini kaybederdi.
 *
 * Mağaza henüz belli değilken (panelin kök adresi, yönlendirme bekliyor)
 * kutu yok ve zil çizilmiyor.
 */
const bildirimKutusu = computed(() => {
  if (isAdminPanel.value) return auth.isSystemAdmin ? "admin" : null;
  return storeId.value ? `store:${storeId.value}` : null;
});

/** Avatardaki baş harfler: "Elif Kaya" -> "EK". */
const basHarfler = computed(() =>
  (auth.displayName || "?")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((parca) => parca[0].toLocaleUpperCase("tr-TR"))
    .join("")
);

function disaridaTiklandi(olay) {
  if (hesapKutusu.value && !hesapKutusu.value.contains(olay.target)) hesapAcik.value = false;
}

function tusaBasildi(olay) {
  if (olay.key !== "Escape") return;
  hesapAcik.value = false;
  sidebarOpen.value = false;
}

/* Ctrl K araması: menüdeki bütün sayfalar. */
const aramaOgeleri = computed(() => [
  ...links.value.map((l) => ({ label: l.label, grup: l.grup, icon: l.icon, to: { name: l.name, params: l.params } })),
  ...hesapLinks.value.map((l) => ({ label: l.label, grup: "Hesabım", icon: l.icon, to: { name: l.name, params: l.params } }))
]);

/* Menü bölümleri: gruplu panel bağlantıları ve altında kişisel hesap. */
const bolumler = computed(() => {
  const gruplar = [];
  for (const link of [...links.value, ...hesapLinks.value.map((l) => ({ ...l, grup: "Hesabım" }))]) {
    if (gruplar.at(-1)?.ad !== link.grup) gruplar.push({ ad: link.grup, baglantilar: [] });
    gruplar.at(-1).baglantilar.push(link);
  }
  return gruplar;
});

/* Bulunulan sayfa: üst çubuktaki konum ve sayfa başlığının üst etiketi. */
const konum = computed(() => bolumler.value.flatMap((b) => b.baglantilar).find(aktifMi) ?? null);
provide("panelBolumu", computed(() => konum.value?.grup ?? ""));

/* Telefonda başparmakla erişilen dört sayfa; gerisi menüde. */
const hizliAdlar = computed(() =>
  isAdminPanel.value
    ? auth.isContentEditor
      ? ["admin-banners", "admin-pages", "admin-brands", "admin-media"]
      : ["admin-dashboard", "admin-orders", "admin-stores", "admin-tickets"]
    : ["store-dashboard", "store-orders", "store-products", "store-tickets"]
);
const hizliBaglantilar = computed(() => hizliAdlar.value.map((ad) => links.value.find((l) => l.name === ad)).filter(Boolean));

onMounted(() => {
  sayilariYukle();
  document.addEventListener("click", disaridaTiklandi);
  document.addEventListener("keydown", tusaBasildi);
});

onBeforeUnmount(() => {
  document.removeEventListener("click", disaridaTiklandi);
  document.removeEventListener("keydown", tusaBasildi);
});

// Sayfa değişince açık kalan menüler kapanır.
watch(
  () => route.fullPath,
  () => {
    hesapAcik.value = false;
    sidebarOpen.value = false;
    sayilariYukle();
  }
);

async function signOut() {
  hesapAcik.value = false;
  await auth.signOut();
  router.push({ name: "home" });
}
</script>

<template>
  <div class="panel flex min-h-screen bg-ink-50">
    <!--
      Kenar menü temayı izler (açıkta beyaz, koyuda koyu); seçili satır soluk marka
      zemini ve soldaki şeritle belli olur. Geniş ekranda simgelere daraltılabilir.
    -->
    <aside
      class="fixed inset-y-0 left-0 z-40 w-64 -translate-x-full transition-[transform,width] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 lg:py-2 lg:pl-2"
      :class="[sidebarOpen ? 'translate-x-0 shadow-2xl' : '', dar ? 'lg:w-[5.25rem]' : '']"
    >
      <div class="panel-dock gece flex h-full flex-col overflow-hidden bg-surface lg:rounded-3xl">
      <RouterLink
        :to="{ name: 'home' }"
        class="flex h-[72px] shrink-0 items-center gap-3 px-5"
        :class="dar ? 'lg:justify-center lg:px-0' : ''"
        aria-label="Donanex ana sayfa"
      >
        <BrandLogo :size="30" :with-text="false" />
        <span class="min-w-0" :class="dar ? 'lg:hidden' : ''">
          <span class="block text-base font-semibold leading-tight tracking-[-0.02em] text-ink-900">Donanex</span>
          <span class="block truncate text-[10px] font-bold uppercase tracking-widest text-ink-400">{{ title }}</span>
        </span>
      </RouterLink>

      <nav class="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 py-3" aria-label="Panel menüsü">
        <div v-for="(bolum, i) in bolumler" :key="bolum.ad" :class="i ? 'mt-4' : ''">
          <p class="flex items-center gap-2 px-3 pb-1.5 text-[10px] font-bold uppercase tracking-widest text-ink-400 after:h-px after:flex-1 after:bg-ink-200" :class="dar ? 'lg:hidden' : ''">
            {{ bolum.ad }}
          </p>
          <hr v-if="dar && i" class="mb-3 hidden border-ink-200 lg:block" />
          <RouterLink
            v-for="link in bolum.baglantilar"
            :key="link.name"
            :to="{ name: link.name, params: link.params }"
            class="relative flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition duration-200 active:scale-[0.98]"
            :class="[
              aktifMi(link) ? 'bg-brand-50 font-bold text-brand-700' : 'font-medium text-ink-600 hover:bg-ink-100 hover:text-ink-900',
              dar ? 'lg:justify-center lg:px-0' : ''
            ]"
            :title="dar ? link.label : undefined"
            active-class=""
            exact-active-class=""
            @click="sidebarOpen = false"
          >
            <AppIcon :name="link.icon" :size="18" />
            <span class="flex-1 truncate" :class="dar ? 'lg:sr-only' : ''">{{ link.label }}</span>
            <span v-if="aktifMi(link) && !sayilar[link.name]" class="size-1.5 shrink-0 rounded-full bg-amber-400" :class="dar ? 'lg:hidden' : ''" aria-hidden="true" />
            <span
              v-if="sayilar[link.name]"
              class="min-w-5 rounded-full bg-brand-600 px-1.5 text-center text-[11px] font-bold leading-5 text-white"
              :class="dar ? 'lg:absolute lg:right-1 lg:top-0' : ''"
            >
              {{ sayilar[link.name] > 99 ? "99+" : sayilar[link.name] }}
            </span>
          </RouterLink>
        </div>

        <div v-if="!isAdminPanel && auth.stores.length > 1" class="mt-4" :class="dar ? 'lg:hidden' : ''">
          <p class="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-widest text-ink-400">Diğer mağazalarım</p>
          <RouterLink
            v-for="store in auth.stores.filter((s) => s.id !== storeId)"
            :key="store.id"
            :to="{ name: 'store-dashboard', params: { storeSlug: store.slug } }"
            class="block truncate rounded-xl px-3 py-2 text-sm text-ink-600 hover:bg-ink-100 hover:text-ink-900"
            @click="sidebarOpen = false"
          >
            {{ store.name }}
          </RouterLink>
        </div>
      </nav>

      <div class="shrink-0 space-y-1 border-t border-ink-200 p-3">
        <RouterLink
          v-if="auth.adminHome && !isAdminPanel"
          :to="{ name: auth.adminHome }"
          class="flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-ink-600 hover:bg-ink-100"
          :class="dar ? 'lg:justify-center lg:px-0' : ''"
          title="Yönetim paneline geç"
        >
          <AppIcon name="ayarlar" :size="17" /> <span :class="dar ? 'lg:sr-only' : ''">Yönetim paneline geç</span>
        </RouterLink>
        <RouterLink
          v-if="isAdminPanel && auth.hasStorePanel"
          :to="{ name: 'store-panel' }"
          class="flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-ink-600 hover:bg-ink-100"
          :class="dar ? 'lg:justify-center lg:px-0' : ''"
          title="Mağaza paneline geç"
        >
          <AppIcon name="magaza" :size="17" /> <span :class="dar ? 'lg:sr-only' : ''">Mağaza paneline geç</span>
        </RouterLink>
        <button
          type="button"
          class="hidden w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-ink-500 hover:bg-ink-100 lg:flex"
          :class="dar ? 'justify-center px-0' : ''"
          :aria-pressed="dar"
          :title="dar ? 'Menüyü genişlet' : 'Menüyü daralt'"
          @click="dar = !dar"
        >
          <AppIcon :name="dar ? 'sag' : 'sol'" :size="17" /> <span :class="dar ? 'sr-only' : ''">Menüyü daralt</span>
        </button>
      </div>
      </div>
    </aside>

    <div v-if="sidebarOpen" class="perde-giris fixed inset-0 z-30 bg-night/50 backdrop-blur-sm lg:hidden" @click="sidebarOpen = false" />

    <div class="flex min-w-0 flex-1 flex-col">
      <!--
        Başlık YAPIŞKAN: uzun listelerde sayfayı aşağı kaydırınca menü düğmesi,
        bildirim zili ve hesap menüsü ekrandan çıkıyordu; telefonda kenar menüyü
        açmak için her seferinde en yukarı dönmek gerekiyordu.

        "relative" değil "sticky" yazıyor ama ikisi de konumlandırılmış sayılır;
        bildirim paneli telefonda BU başlığa göre konumlanıyor.
      -->
      <header
        class="sticky top-0 z-20 flex h-[72px] shrink-0 items-center gap-3 bg-ink-50/85 px-4 backdrop-blur-xl sm:px-6 lg:px-8 2xl:px-10"
      >
        <button
          type="button"
          class="rounded-lg p-2 text-ink-600 hover:bg-ink-100 lg:hidden"
          aria-label="Menü"
          @click.stop="sidebarOpen = true"
        >
          <AppIcon name="menu" />
        </button>

        <p v-if="konum" class="hidden w-56 min-w-0 shrink-0 xl:block">
          <span class="block text-[10px] font-bold uppercase tracking-widest text-ink-400">{{ konum.grup }}</span>
          <span class="block truncate text-[15px] font-semibold text-ink-900">{{ konum.label }}</span>
        </p>

        <PanelArama :ogeler="aramaOgeleri" />

        <div class="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
          <RouterLink
            v-if="!isAdminPanel && storeSlug && !['store-dashboard', 'store-products', 'store-product-new'].includes(route.name)"
            :to="{ name: 'store-product-new', params: { storeSlug } }"
            class="btn-primary hidden whitespace-nowrap md:inline-flex"
          >
            + Yeni ürün
          </RouterLink>
          <RouterLink :to="{ name: 'home' }" class="btn-secondary hidden whitespace-nowrap md:inline-flex">Siteyi gör</RouterLink>
          <BildirimZili v-if="bildirimKutusu" :kutu="bildirimKutusu" />
          <ThemeToggle />

          <!--
            Hesap menüsü: çıkış düğmesi doğrudan başlıkta durmuyor artık.
            Kaza riski vardı — telefonda "Çıkış" menü düğmesinin hemen
            yanındaydı ve yanlışlıkla basılması oturumu kapatıyordu.
          -->
          <div ref="hesapKutusu" class="relative">
            <button
              type="button"
              class="flex items-center gap-2 rounded-full border border-ink-200 bg-surface p-1 pr-2 hover:border-brand-600/50"
              :aria-expanded="hesapAcik"
              aria-label="Hesap menüsü"
              @click="hesapAcik = !hesapAcik"
            >
              <span
                class="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white"
                aria-hidden="true"
              >
                {{ basHarfler }}
              </span>
              <span class="hidden min-w-0 max-w-40 text-left xl:block">
                <span class="block truncate text-sm font-bold leading-tight text-ink-900">{{ auth.displayName }}</span>
                <span class="block truncate text-xs text-ink-500">{{ isAdminPanel ? (auth.isContentEditor ? "İçerik editörü" : "Sistem yöneticisi") : title }}</span>
              </span>
              <AppIcon name="asagi" :size="16" class="text-ink-500" />
            </button>

            <div
              v-if="hesapAcik"
              class="absolute right-0 z-40 mt-2 w-56 overflow-hidden rounded-xl border border-ink-200 bg-surface py-1 shadow-lg"
            >
              <div class="border-b border-ink-200 px-4 py-2">
                <p class="truncate text-sm font-medium text-ink-900">{{ auth.displayName }}</p>
                <p class="truncate text-xs text-ink-500">{{ title }}</p>
              </div>
              <RouterLink
                :to="hesapLinks[0] ? { name: hesapLinks[0].name, params: hesapLinks[0].params } : { name: 'account-settings' }"
                class="block px-4 py-2 text-sm hover:bg-ink-50"
              >
                Hesap ayarları
              </RouterLink>
              <RouterLink :to="{ name: 'home' }" class="block px-4 py-2 text-sm hover:bg-ink-50">
                Siteye dön
              </RouterLink>
              <hr class="my-1 border-ink-200" />
              <button
                type="button"
                class="flex w-full items-center gap-2 px-4 py-2 text-left text-sm text-red-600 hover:bg-red-50"
                @click="signOut"
              >
                <AppIcon name="cikis" :size="16" /> Çıkış yap
              </button>
            </div>
          </div>
        </div>
      </header>

      <!-- Panelde de geri tuşu: telefonda kenar menü kapalı duruyor,
           sipariş veya ürün ayrıntısından listeye dönmenin tek yolu
           tarayıcının geri tuşu kalıyordu. -->
      <GeriTusu />

      <main class="mx-auto w-full min-w-0 max-w-[2400px] flex-1 px-4 pb-8 pt-3 sm:px-6 lg:px-8 2xl:px-10">
        <RouterView />
      </main>

      <footer class="flex flex-wrap items-center justify-between gap-2 border-t border-ink-200 px-4 pb-24 pt-4 text-xs text-ink-500 sm:px-6 lg:px-8 lg:pb-4 2xl:px-10">
        <span class="flex items-center gap-2 font-semibold text-ink-900"><BrandLogo :size="20" :with-text="false" /> Donanex</span>
        <span>{{ title }}</span>
      </footer>
    </div>

    <nav
      aria-label="Hızlı gezinme"
      class="panel-dock gece fixed inset-x-3 bottom-3 z-20 flex items-stretch rounded-3xl bg-surface p-1.5 shadow-2xl lg:hidden"
    >
      <RouterLink
        v-for="link in hizliBaglantilar"
        :key="link.name"
        :to="{ name: link.name, params: link.params }"
        class="flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-2xl py-1.5 text-[10px] font-semibold"
        :class="aktifMi(link) ? 'bg-brand-50 text-brand-700' : 'text-ink-500'"
        active-class=""
        exact-active-class=""
      >
        <AppIcon :name="link.icon" :size="18" />
        <span class="max-w-full truncate px-1">{{ link.label }}</span>
      </RouterLink>
      <button
        type="button"
        class="flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-2xl py-1.5 text-[10px] font-semibold text-ink-500"
        @click.stop="sidebarOpen = true"
      >
        <AppIcon name="menu" :size="18" />
        <span>Daha</span>
      </button>
    </nav>
  </div>
</template>
