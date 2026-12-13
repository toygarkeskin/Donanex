# ADR-0072: SEO, çerez ve erişilebilirlik: sitemap/robots sunucudan, onaysız ölçüm yok, soft 404 kapatıldı

**Karar:** `/robots.txt`, `/sitemap.xml`, `/llms.txt` statik dosya değil, backend'te (`seo.routes.ts`) üretilir; nginx yalnız yönlendirir.
Sitemap vitrin sorgularını (aktif mağaza + yayındaki ürün) yeniden kullanır, ayrı bir "yayında mı" mantığı yazılmadı:
harita ile vitrin ayrışamaz. Adresler `PUBLIC_URL`'den mutlak üretilir.
- **Sayfa kimliği:** `sayfaBilgisi.js` canonical, OG/Twitter, robots ve JSON-LD yazar. Canonical yalnız `?kategori=` korur;
  arama/sayfalama/sıralama `noindex`. Giriş gerektiren, kişisel ve oturum sayfaları ile bulunamayan kayıtlar `noindex`.
- **JSON-LD:** yalnız gerçek veri: Product (puan yalnız yorum varsa), FAQPage (ekrandaki metinle aynı kaynak),
  Organization/WebSite (yalnız ad, adres, logo). Telefon/adres/sosyal hesap uydurulmadı.
- **Çerez/ölçüm:** varsayılan "kabul edilmedi". Ölçüm kimliği derleme ortamından (`VITE_ANALITIK_ALAN`); tanımsızsa betik ve
  bant yok. Kabul olmadan yüklenmez, tercih `localStorage`'da, reddetmek kabul etmek kadar tek tık. CSP bilinçli olarak
  genişletilmedi: hizmet seçilince tek adresle açılır (docs/SEO.md).
- **404:** nginx üst düzey adres listesi dışına gerçek 404 döner (gövde yine uygulama). Yeni üst düzey rota listeye de eklenmeli.
  Veriye bağlı yanlış adres (olmayan ürün) 200 kalır; istemci `noindex` yazar. SSR kararı ayrı.
- **Yasal metinler / proje durumu:** Donanex okul/portföy projesi olarak kalır, gerçek satış yok. Şirket alanları (unvan, MERSİS,
  vergi no, adres, telefon, KVKK kanalı, ETBİS) `content/sirketBilgisi.js` içinde TEK kaynakta ve BOŞ; uydurma değer yok. Boşken yasal
  sayfalarda "gerçek satışa geçilirken doldurulacak" notu çıkar. Gerçek satışa geçişte bu alanları doldurmak başlangıç için yeter;
  kalan iş docs/YASAL-BILGILER.md kontrol listesinde.
- **Migration yok.**
- **Durum (2026-12-06):** kullanıcı onayladı, karar kabul edildi.
