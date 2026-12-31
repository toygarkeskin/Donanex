import { createRouter, createWebHistory } from "vue-router";
import { useAuthStore } from "../stores/auth";
import {
  sayfayiTanimla,
  dizinDurumunuAyarla,
  aramaSonucuMu,
  yapilandirilmisVeri,
  yapilandirilmisVeriyiTemizle,
  kurumVerisi
} from "../lib/sayfaBilgisi";
import { BILGI_ROTALARI, BILGI_SAYFALARI } from "../content/bilgiSayfalari";

/**
 * Rotalar. Panel ekranları tembel yüklenir (lazy): vitrine gelen ziyaretçi
 * yönetim ekranlarının kodunu indirmez.
 *
 * Buradaki korumalar KULLANIM KOLAYLIĞI içindir, güvenlik değildir —
 * asıl yetki denetimi her istekte sunucuda yapılır.
 */
const routes = [
  {
    path: "/",
    component: () => import("../layouts/ShopLayout.vue"),
    children: [
      { path: "", name: "home", component: () => import("../views/shop/HomeView.vue") },
      { path: "urunler", name: "products", component: () => import("../views/shop/ProductsView.vue") },
      {
        path: "urunler/:storeSlug/:productSlug",
        name: "product",
        component: () => import("../views/shop/ProductView.vue")
      },
      { path: "magazalar", name: "stores", component: () => import("../views/shop/StoresView.vue") },
      { path: "magazalar/:slug", name: "store", component: () => import("../views/shop/StoreView.vue") },
      { path: "markalar/:slug", name: "brand", component: () => import("../views/shop/BrandView.vue") },
      { path: "sepet", name: "cart", component: () => import("../views/shop/CartView.vue") },
      { path: "odeme", name: "checkout", component: () => import("../views/shop/CheckoutView.vue") },
      { path: "odeme/:orderId", name: "payment", component: () => import("../views/shop/PaymentView.vue") },
      { path: "siparis-takip", name: "track", component: () => import("../views/shop/TrackOrderView.vue") },
      { path: "destek", name: "support", component: () => import("../views/shop/SupportView.vue") },

      /*
       * Bilgilendirme sayfaları (hakkımızda, KVKK, SSS ...).
       *
       * Dokuz rota tek tek YAZILMIYOR, içerik listesinden üretiliyor:
       * başlık, adres ve metin tek yerde durunca biri değişince
       * diğerleri geride kalmıyor. Hepsi aynı görünümü kullanıyor,
       * hangi sayfa olduğu "anahtar" prop'uyla gidiyor.
       */
      ...BILGI_ROTALARI.map(({ yol, ad, anahtar }) => ({
        path: yol,
        name: ad,
        component: () => import("../views/shop/BilgiView.vue"),
        props: { anahtar }
      })),

      // Panelden açılan ek bilgi sayfaları (karar 95). Uygulama rotalarıyla
      // çakışmasın diye /sayfa/ altında; yayında değilse "bulunamadı" görünür.
      {
        // vue-router kalıbında grup "(?:...)" yasak (uygulama hiç açılmıyordu);
        // kaba süzgeç burada, asıl kural sunucuda (geçersiz adres 400 → "bulunamadı").
        path: "sayfa/:anahtar([a-z0-9-]+)",
        name: "info-custom",
        component: () => import("../views/shop/BilgiView.vue"),
        props: (to) => ({ anahtar: to.params.anahtar, ozel: true })
      },

      // QR ile giriş onayı: QR okutulunca açılır; giriş gerekir (dönüşte "#t=" korunur).
      {
        path: "eslestir",
        name: "device-pair",
        meta: { requiresAuth: true },
        component: () => import("../views/account/PairDeviceView.vue")
      },

      {
        path: "hesabim",
        component: () => import("../views/account/AccountLayout.vue"),
        meta: { requiresAuth: true },
        children: [
          { path: "", redirect: { name: "account-orders" } },
          { path: "siparisler", name: "account-orders", component: () => import("../views/account/OrdersView.vue") },
          {
            path: "siparisler/:orderNo",
            name: "account-order",
            component: () => import("../views/account/OrderDetailView.vue")
          },
          { path: "puanlarim", name: "account-loyalty", component: () => import("../views/account/LoyaltyView.vue") },
          { path: "favoriler", name: "account-favorites", component: () => import("../views/account/FavoritesView.vue") },
          { path: "adresler", name: "account-addresses", component: () => import("../views/account/AddressesView.vue") },
          { path: "ayarlar", name: "account-settings", component: () => import("../views/account/SettingsView.vue") },
          // Eski adres: e-postalardaki ve bildirimlerdeki bağlantılar çalışmaya devam etsin.
          { path: "profil", name: "account-profile", redirect: { name: "account-settings" } },
          { path: "guvenlik", name: "account-security", component: () => import("../views/account/SecurityView.vue") },
          { path: "talepler", name: "account-tickets", component: () => import("../views/account/TicketsView.vue") },
          {
            path: "magaza-basvurusu",
            name: "account-store-application",
            component: () => import("../views/account/StoreApplicationView.vue")
          }
        ]
      }
    ]
  },

  {
    path: "/",
    component: () => import("../layouts/PlainLayout.vue"),
    children: [
      { path: "giris", name: "sign-in", component: () => import("../views/auth/SignInView.vue") },
      { path: "kayit", name: "register", component: () => import("../views/auth/RegisterView.vue") },
      { path: "auth/callback", name: "auth-callback", component: () => import("../views/auth/CallbackView.vue") },
      {
        path: "parola-unuttum",
        name: "forgot-password",
        component: () => import("../views/auth/ForgotPasswordView.vue")
      },
      {
        path: "parola-sifirla",
        name: "reset-password",
        component: () => import("../views/auth/ResetPasswordView.vue")
      },
      { path: "eposta-dogrula", name: "verify-email", component: () => import("../views/auth/VerifyEmailView.vue") }
    ]
  },

  {
    path: "/magaza",
    component: () => import("../layouts/PanelLayout.vue"),
    meta: { requiresAuth: true, panel: "store" },
    children: [
      { path: "", name: "store-panel", component: () => import("../views/store/StoreRedirect.vue") },
      { path: ":storeSlug", name: "store-dashboard", component: () => import("../views/store/DashboardView.vue") },
      { path: ":storeSlug/urunler", name: "store-products", component: () => import("../views/store/ProductsView.vue") },
      {
        path: ":storeSlug/urunler/yeni",
        name: "store-product-new",
        component: () => import("../views/store/ProductFormView.vue")
      },
      {
        // ":productId" kuralından ÖNCE gelmeli; yoksa "ice-aktar" bir ürün
        // numarası sanılır ve düzenleme ekranı açılmaya çalışılır.
        path: ":storeSlug/urunler/ice-aktar",
        name: "store-product-import",
        component: () => import("../views/store/ProductImportView.vue")
      },
      {
        path: ":storeSlug/urunler/:productId",
        name: "store-product-edit",
        component: () => import("../views/store/ProductFormView.vue")
      },
      { path: ":storeSlug/siparisler", name: "store-orders", component: () => import("../views/store/OrdersView.vue") },
      {
        path: ":storeSlug/siparisler/:orderNo",
        name: "store-order",
        component: () => import("../views/store/OrderDetailView.vue")
      },
      { path: ":storeSlug/iadeler", name: "store-returns", component: () => import("../views/store/ReturnsView.vue") },
      {
        path: ":storeSlug/iadeler/:returnRef",
        name: "store-return",
        component: () => import("../views/store/ReturnDetailView.vue")
      },
      { path: ":storeSlug/siparisler-tedarik", name: "store-purchase-orders", component: () => import("../views/store/PurchaseOrdersView.vue") },
      { path: ":storeSlug/satin-alma", name: "store-reorder", component: () => import("../views/store/ReorderView.vue") },
      { path: ":storeSlug/mal-kabul", name: "store-goods-receipts", component: () => import("../views/store/GoodsReceiptsView.vue") },
      {
        path: ":storeSlug/mal-kabul/:receiptRef",
        name: "store-goods-receipt",
        component: () => import("../views/store/GoodsReceiptDetailView.vue")
      },
      { path: ":storeSlug/analitik", name: "store-analytics", component: () => import("../views/store/AnalyticsView.vue") },
      { path: ":storeSlug/mutabakat", name: "store-reconciliation", component: () => import("../views/store/ReconciliationView.vue") },
      { path: ":storeSlug/kuponlar", name: "store-coupons", component: () => import("../views/store/CouponsView.vue") },
      { path: ":storeSlug/garanti", name: "store-warranty", component: () => import("../views/store/WarrantyView.vue") },
      {
        path: ":storeSlug/garanti/:claimRef",
        name: "store-warranty-claim",
        component: () => import("../views/store/WarrantyDetailView.vue")
      },
      { path: ":storeSlug/yorumlar", name: "store-reviews", component: () => import("../views/store/ReviewsView.vue") },
      { path: ":storeSlug/medya", name: "store-media", component: () => import("../views/store/MediaView.vue") },
      { path: ":storeSlug/calisanlar", name: "store-members", component: () => import("../views/store/MembersView.vue") },
      { path: ":storeSlug/talepler", name: "store-tickets", component: () => import("../views/store/TicketsView.vue") },
      { path: ":storeSlug/ayarlar", name: "store-settings", component: () => import("../views/store/SettingsView.vue") },
      // Kişisel ayarlar panelin içinde de açılıyor (mağaza ayarlarından ayrı).
      {
        path: ":storeSlug/hesap-ayarlari",
        name: "store-account-settings",
        component: () => import("../views/account/SettingsView.vue")
      },
      {
        path: ":storeSlug/hesap-guvenligi",
        name: "store-account-security",
        component: () => import("../views/account/SecurityView.vue")
      }
    ]
  },

  {
    path: "/yonetim",
    component: () => import("../layouts/PanelLayout.vue"),
    meta: { requiresAuth: true, panel: "admin", adminOnly: true },
    children: [
      { path: "", name: "admin-dashboard", component: () => import("../views/admin/DashboardView.vue") },
      { path: "magazalar", name: "admin-stores", component: () => import("../views/admin/StoresView.vue") },
      { path: "markalar", name: "admin-brands", meta: { icerik: true }, component: () => import("../views/admin/BrandsView.vue") },
      { path: "kategoriler", name: "admin-categories", component: () => import("../views/admin/CategoriesView.vue") },
      { path: "sayfalar", name: "admin-pages", meta: { icerik: true }, component: () => import("../views/admin/PagesView.vue") },
      { path: "menu", name: "admin-header-menu", meta: { icerik: true }, component: () => import("../views/admin/HeaderMenuView.vue") },
      { path: "footer", name: "admin-site-settings", meta: { icerik: true }, component: () => import("../views/admin/SiteSettingsView.vue") },
      { path: "bakim", name: "admin-maintenance", component: () => import("../views/admin/MaintenanceView.vue") },
      { path: "yilbasi", name: "admin-new-year", component: () => import("../views/admin/NewYearView.vue") },
      { path: "bannerlar", name: "admin-banners", meta: { icerik: true }, component: () => import("../views/admin/BannersView.vue") },
      { path: "kullanicilar", name: "admin-users", component: () => import("../views/admin/UsersView.vue") },
      { path: "siparisler", name: "admin-orders", component: () => import("../views/admin/OrdersView.vue") },
      {
        path: "siparisler/:orderNo",
        name: "admin-order",
        component: () => import("../views/admin/OrderDetailView.vue")
      },
      { path: "talepler", name: "admin-tickets", component: () => import("../views/admin/TicketsView.vue") },
      { path: "guvenlik", name: "admin-security", component: () => import("../views/admin/SecurityView.vue") },
      { path: "saglayici-iadeleri", name: "admin-provider-refunds", component: () => import("../views/admin/ProviderRefundsView.vue") },
      { path: "analitik", name: "admin-analytics", component: () => import("../views/admin/AnalyticsView.vue") },
      { path: "risk", name: "admin-risk", component: () => import("../views/admin/RiskView.vue") },
      { path: "mutabakat", name: "admin-reconciliation", component: () => import("../views/admin/ReconciliationView.vue") },
      { path: "sistem", name: "admin-system", component: () => import("../views/admin/SystemView.vue") },
      { path: "yorumlar", name: "admin-reviews", component: () => import("../views/admin/ReviewsView.vue") },
      { path: "medya", name: "admin-media", meta: { icerik: true }, component: () => import("../views/admin/MediaView.vue") },
      { path: "hesap-ayarlari", name: "admin-account-settings", meta: { icerik: true }, component: () => import("../views/account/SettingsView.vue") },
      { path: "hesap-guvenligi", name: "admin-account-security", meta: { icerik: true }, component: () => import("../views/account/SecurityView.vue") }
    ]
  },

  { path: "/:pathMatch(.*)*", name: "not-found", component: () => import("../views/NotFoundView.vue") }
];

/**
 * Rota adı -> sekme başlığı.
 *
 * Tek bir haritada duruyor: kırk rota tanımına tek tek meta eklemek hem
 * dosyayı şişirir hem başlıkları görmek için her satıra bakmayı gerektirir.
 * Boş metin "yalnızca site adı" demektir (ana sayfa).
 *
 * Ürün ve mağaza sayfaları burada GENEL bir başlık alır; veri geldiğinde
 * kendi görünümleri başlığı ürünün/mağazanın adıyla değiştirir.
 */
const SAYFA_BASLIKLARI = {
  home: "",
  products: "Ürünler",
  product: "Ürün",
  stores: "Mağazalar",
  store: "Mağaza",
  brand: "Marka",
  cart: "Sepetim",
  checkout: "Siparişi tamamla",
  payment: "Ödeme",
  track: "Sipariş takibi",
  support: "Destek",
  "info-custom": "Bilgi",

  // Bilgilendirme sayfalarının başlık ve açıklamaları da içerikten geliyor.
  ...Object.fromEntries(BILGI_ROTALARI.map(({ ad, anahtar }) => [ad, BILGI_SAYFALARI[anahtar].baslik])),

  "account-orders": "Siparişlerim",
  "account-order": "Sipariş detayı",
  "account-addresses": "Adreslerim",
  "account-settings": "Ayarlar",
  "device-pair": "Yeni cihaza giriş onayı",
  "store-account-settings": "Hesap ayarları",
  "store-returns": "İadeler",
  "store-coupons": "Kuponlar",
  "store-purchase-orders": "Satın alma siparişleri",
  "store-reorder": "Satın alma önerisi",
  "store-goods-receipts": "Mal kabul",
  "store-goods-receipt": "Mal kabul",
  "store-return": "İade talebi",
  "store-warranty": "Garanti talepleri",
  "store-warranty-claim": "Garanti talebi",
  "store-account-security": "Güvenlik",
  "admin-account-settings": "Hesap ayarları",
  "admin-security": "Güvenlik",
  "admin-system": "Sistem",
  "admin-reviews": "Yorum moderasyonu",
  "store-reviews": "Ürün yorumları",
  "admin-media": "Medya kütüphanesi",
  "store-media": "Medya kütüphanesi",
  "admin-reconciliation": "Mutabakat",
  "admin-risk": "Risk incelemesi",
  "admin-analytics": "Analitik",
  "admin-provider-refunds": "Sağlayıcı iadeleri",
  "admin-brands": "Markalar",
  "admin-categories": "Kategoriler",
  "admin-pages": "Sayfalar",
  "admin-banners": "Banner'lar",
  "admin-site-settings": "Footer",
  "admin-header-menu": "Üst menü",
  "admin-maintenance": "Bakım modu",
  "admin-new-year": "Yılbaşı görünümü",
  "store-analytics": "Analitik",
  "store-reconciliation": "Mutabakat",
  "admin-account-security": "Güvenlik",
  "account-security": "Güvenlik",
  "account-tickets": "Destek taleplerim",
  "account-store-application": "Mağaza başvurusu",

  "sign-in": "Giriş yap",
  register: "Kayıt ol",
  "forgot-password": "Parolamı unuttum",
  "reset-password": "Parola sıfırlama",
  "verify-email": "E-posta doğrulama",
  "auth-callback": "Yönlendiriliyor",

  "store-panel": "Mağaza paneli",
  "store-dashboard": "Mağaza paneli",
  "store-products": "Ürünlerim",
  "store-product-new": "Yeni ürün",
  "store-product-edit": "Ürünü düzenle",
  "store-product-import": "CSV ile ürün aktar",
  "store-orders": "Mağaza siparişleri",
  "store-order": "Sipariş detayı",
  "store-members": "Çalışanlar",
  "store-tickets": "Destek talepleri",
  "store-settings": "Mağaza ayarları",

  "admin-dashboard": "Yönetim paneli",
  "admin-stores": "Mağazalar — yönetim",
  "admin-users": "Kullanıcılar",
  "admin-orders": "Siparişler — yönetim",
  "admin-order": "Sipariş detayı",
  "admin-tickets": "Destek talepleri",

  "not-found": "Sayfa bulunamadı"
};

/**
 * Arama sonuçlarında görünmesi anlamlı olan HERKESE AÇIK sayfaların
 * açıklamaları. Panel ve hesap sayfaları buraya girmez: onlar giriş
 * gerektirir, aramada çıkmazlar.
 */
const SAYFA_ACIKLAMALARI = {
  products: "Birden çok mağazanın teknoloji ürünleri tek listede. Kategori, mağaza ve fiyata göre süzün.",
  stores: "Donanex'teki satıcı mağazaları. Her mağazanın ürünlerini ve ilanlarını görün.",
  track: "Sipariş numaranız ve takip kodunuzla siparişinizin durumunu üye olmadan sorgulayın.",
  support: "Sorunuz mu var? Üye olmadan destek talebi oluşturun, yanıtı e-postayla alın.",
  cart: "Sepetinizdeki ürünler. Farklı mağazalardan aldıklarınız tek ödemeyle tamamlanır.",

  ...Object.fromEntries(BILGI_ROTALARI.map(({ ad, anahtar }) => [ad, BILGI_SAYFALARI[anahtar].aciklama]))
};

export const router = createRouter({
  history: createWebHistory(),
  routes,
  /*
   * Sayfa değişiminde kaydırma.
   *
   * "behavior: instant" ŞART. style.css'te `html { scroll-behavior: smooth }`
   * var (sayfa içi bağlantılar yumuşak kaysın diye) ve bu ayar buradaki
   * "başa dön"ü de animasyona çeviriyordu. Animasyon sürerken yeni sayfanın
   * verisi gelip yükseklik değişince tarayıcı animasyonu kesiyor ve sayfa
   * ortada kalıyordu: ürüne tıklayınca sayfanın bazen ortadan açılmasının
   * sebebi buydu. "Bazen", çünkü verinin animasyondan önce mi sonra mı
   * geldiğine bağlıydı.
   *
   * Geri/ileri tuşunda kayıtlı konuma dönülüyor, orada da animasyon yok:
   * kullanıcı bıraktığı yeri görmek istiyor, oraya kayışı izlemek değil.
   */
  scrollBehavior: (to, from, saved) => {
    // Yalnızca öğe kimliği gibi görünen "#…" kaydırır; "#t=…" (QR belirteci) gibi
    // değerler geçersiz seçicidir ve konsola hata düşürürdü.
    if (/^#[A-Za-z][\w-]*$/.test(to.hash)) return { el: to.hash, behavior: "smooth" };
    if (saved) return { ...saved, behavior: "instant" };
    return { top: 0, behavior: "instant" };
  }
});

router.beforeEach(async (to) => {
  const auth = useAuthStore();
  // İlk gezinmede sessiz giriş denenir; yenileme çerezi varsa oturum geri gelir.
  if (!auth.ready) await auth.restore();

  if (to.meta.requiresAuth && !auth.isSignedIn) {
    return { name: "sign-in", query: { donus: to.fullPath } };
  }
  // İçerik editörü panelin yalnız içerik sayfalarını açar; ötekiler ilk içerik sayfasına döner.
  if (to.meta.adminOnly && !auth.isSystemAdmin && !(auth.isContentEditor && to.meta.icerik)) {
    return { name: auth.adminHome ?? "home" };
  }
  if (to.meta.panel === "store" && !auth.isSystemAdmin && !auth.hasStorePanel) {
    return { name: "account-store-application" };
  }

  /*
   * Eski panel bağlantıları mağazayı UUID ile taşıyor
   * ("/magaza/671907fe-…/urunler"). Bunlar e-postalarda, bildirimlerde ve
   * kayıtlı sekmelerde duruyor; kırmak yerine okunur adrese çeviriyoruz.
   *
   * "replace" bilinçli: yönlendirme tarayıcı geçmişine ayrı bir adım olarak
   * girmemeli, yoksa geri tuşu kullanıcıyı eski adrese geri atar ve o da
   * tekrar buraya yönlenir — geri tuşu çalışmaz hâle gelirdi.
   */
  const anahtar = to.params.storeSlug;
  if (anahtar) {
    const magaza = auth.stores.find((store) => store.id === anahtar);
    if (magaza) {
      return { ...to, params: { ...to.params, storeSlug: magaza.slug }, replace: true };
    }
  }

  /*
   * Kişinin yetkili olmadığı bir mağazanın paneli (adres çubuğuna başka
   * mağazanın adı yazıldı, eski bir bağlantı). Sunucu zaten 403 veriyor ama
   * sayfa boş açılıyor, kenar menüde kişinin kendi mağazası görünüyordu.
   * Kendi paneline gönderiliyor. Sistem yöneticisi her mağazayı görebilir.
   */
  if (to.meta.panel === "store" && anahtar && !auth.isSystemAdmin && !auth.stores.some((store) => store.slug === anahtar)) {
    return { name: "store-panel", replace: true };
  }

  return true;
});

/*
 * Başlık ve açıklama gezinme TAMAMLANINCA yazılır.
 *
 * beforeEach'te yazılsaydı, koruma gezinmeyi iptal ettiğinde (giriş gerekiyor,
 * yetki yok) kullanıcı hâlâ eski sayfadayken başlık gitmediği sayfanınki
 * olurdu.
 *
 * Dinamik sayfalar bunun üzerine kendi başlığını yazar: ürün ve mağaza
 * görünümleri veri gelince ürünün/mağazanın adını koyar. Burada önce genel
 * başlık görünür, veri gelince adıyla değişir — boş bir sekme başlığından iyi.
 */
/*
 * Dizine GİRMEMESİ gereken sayfalar. Giriş gerektirenler (hesap, panel) rota
 * meta'sından anlaşılır; geri kalanı burada sayılır: kişiye özel (sepet,
 * ödeme, sipariş takibi), oturum akışları ve bulunamayan sayfa. Aynı liste
 * robots.txt'te de Disallow olarak durur (backend seo.routes.ts).
 */
const DIZINE_KAPALI = new Set([
  "cart", "checkout", "payment", "track", "device-pair", "not-found",
  "sign-in", "register", "auth-callback", "forgot-password", "reset-password", "verify-email"
]);

router.afterEach((to) => {
  const kapali =
    to.matched.some((kayit) => kayit.meta?.requiresAuth) ||
    DIZINE_KAPALI.has(to.name) ||
    aramaSonucuMu(to.fullPath.includes("?") ? "?" + to.fullPath.split("?")[1].split("#")[0] : "");
  dizinDurumunuAyarla(!kapali);
  // Önceki sayfanın yapılandırılmış verisi (ürün, SSS ...) bu sayfaya taşınmasın.
  yapilandirilmisVeriyiTemizle();
  sayfayiTanimla(SAYFA_BASLIKLARI[to.name], SAYFA_ACIKLAMALARI[to.name]);
  if (to.name === "home") kurumVerisi().forEach((veri, i) => yapilandirilmisVeri("kurum-" + i, veri));
});

export default router;
