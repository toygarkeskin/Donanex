# SEO, yasal sayfa, çerez ve erişilebilirlik denetimi

Yayın öncesi 20 kontrol. Durumlar: **Var** (çalışıyor), **Eklendi** (bu çalışmada kapatıldı),
**Eksik**, **Riskli** (var ama yayına çıkmadan karar/bilgi gerekiyor), **Test gerekli** (kodda hazır, canlıda
ölçülmeli).

| # | Kontrol | Durum | Açıklama |
|---|---------|-------|----------|
| 1 | Gizlilik politikası | **Var (demo)** | `/gizlilik` var; proje okul/portföy olduğu için metin örnektir ve sayfa bunu açıkça söyler. Şirket alanları tek kaynaktan (`sirketBilgisi.js`), boşken "gerçek satışa geçilirken doldurulacak" notu. Geçiş listesi: [legal-info.md](../operations/legal-info.md). |
| 2 | Kullanım şartları | **Eksik (demo'da kabul)** | Ayrı sayfa yok; `/mesafeli-satis` ve `/iptal-iade` örnek metin. Gerçek satışa geçilirken hukukçu metniyle eklenir (kontrol listesinde). |
| 3 | Çerez onayı ve yönetimi | **Eklendi** | `CerezBandi.vue` + `lib/cerezTercihi.js`. Zorunlu olmayan hiçbir şey kabul edilmeden yüklenmez; "Reddet" ve "Kabul et" eşit ağırlıkta; karardan sonra köşedeki "Çerez tercihleri" düğmesi. Ölçüm tanımlı değilse sorulacak bir şey olmadığından bant çıkmaz (şu an böyle). Tercih çerezde değil `localStorage`'da. |
| 4 | Net CTA | **Var** | Ana sayfa, ürün (Sepete ekle), sepet (Siparişi tamamla) ve boş durumlarda tek net birincil düğme var; tasarıma dokunulmadı. |
| 5 | Mobil uyum | **Var** | `viewport` etiketi, mobil menü, alt gezinme, telefonda tek kolon footer. Gerçek cihazda ayrıca denenmeli (`docs/development/mobile-testing.md`). |
| 6 | Formların çalışması / doğrulaması | **Var** | Sunucu doğrulaması her uçta; istemcide `FormField`. Entegrasyon testleri sipariş, destek, kayıt akışlarını kapsıyor. |
| 7 | Kırık bağlantılar | **Test gerekli** | Footer ve menü bağlantıları rota listesinden üretiliyor (elle yazılmıyor). Sitemap'teki her adres vitrin sorgusundan geldiği için çözülür. Canlıda bir tarayıcıyla tam tarama yapılmadı. |
| 8 | Performans | **Test gerekli** | Rotalar tembel yüklenir, görseller `loading="lazy"`, gzip, parmak izli varlıklar 1 yıl önbellekte. Lighthouse ölçümü alınmadı. |
| 9 | Erişilebilirlik | **Eklendi / Test gerekli** | Eklendi: "İçeriğe geç" bağlantısı (`ShopLayout`), `main#icerik` odak hedefi. Zaten vardı: `:focus-visible` halkası, `aria-label`'lı ikon düğmeleri, `sr-only` etiketler, `prefers-reduced-motion`. Ekran okuyucu ve renk kontrastı elle/araçla denetlenmeli. |
| 10 | Analytics kurulumu ve gizlilik uyumu | **Eklendi** | `lib/analitik.js`: çerezsiz (Plausible uyumlu) betik, YALNIZ `VITE_ANALITIK_ALAN` tanımlıysa ve ziyaretçi kabul ettiyse yüklenir. Kimlik koda yazılı değil; tanımsızsa hiçbir şey yüklenmez. Açma adımları aşağıda. |
| 11 | Meta title / description | **Var** | Her rota için `SAYFA_BASLIKLARI`/`SAYFA_ACIKLAMALARI`; ürün, mağaza, marka, kategori ve bilgi sayfaları veri gelince kendi başlığını yazar. Bu çalışmada bulunamayan kayıtlar `noindex` oldu. |
| 12 | sitemap.xml | **Eklendi** | Backend `GET /sitemap.xml` (`seo.routes.ts`). Yalnız vitrin sorgularından: aktif mağazanın yayındaki ürünleri, aktif mağaza/marka/kategori, 9 bilgi sayfası. Taslak/arşiv girmez (testli). 10 dk önbellek, en çok 50 000 adres. |
| 13 | robots.txt | **Eklendi** | Backend `GET /robots.txt`: herkese açık içerik serbest; `/api/ /oauth/ /yonetim /magaza/ /hesabim /sepet /odeme /giris /kayit ...` kapalı; `Sitemap:` mutlak adres (`PUBLIC_URL`). |
| 14 | Canonical URL | **Eklendi** | `sayfaKimliginiYaz`: mutlak canonical; yalnız `?kategori=` korunur, arama/sayfa/sıralama parametreleri atılır. Arama sonucu sayfaları `noindex`. Kök: `VITE_SITE_URL` (= `PUBLIC_URL`), yoksa sayfanın kökü. |
| 15 | Görsellerde alt metin | **Var** | Ürün, mağaza, banner görsellerinde anlamlı `alt`; süs görselleri ve etiketli düğme içindeki küçük resimler bilinçli boş `alt=""`. Taranınca eksik bulunmadı. Medya kütüphanesi `alt` alanı tutuyor (karar 69). |
| 16 | SSS ve yapılandırılmış veri | **Eklendi** | `Product` (fiyat, stok, marka, SKU; puan yalnız gerçek yorum varsa) ürün sayfasında; `FAQPage` `/sss` sayfasında (ekrandaki metinle aynı kaynak, panelden yayınlananı da izler); `Organization` + `WebSite`(arama) ana sayfada, yalnız bilinen alanlarla. |
| 17 | Özel 404 | **Eklendi** | `NotFoundView` zaten vardı. Eksik olan durum koduydu: nginx her bilinmeyen yola 200 dönüyordu (soft 404). Artık bilinen üst düzey adres listesi dışı **404** döner, gövde yine uygulamadır. Veriye bağlı yanlış adresler (olmayan ürün) 200 kalır ama istemcide `noindex`. |
| 18 | Open Graph / sosyal etiketler | **Var / Sınırlı** | `index.html`'de sabit OG + Twitter etiketleri, sayfa başına JS ile güncelleme (Google okur). JS çalıştırmayan paylaşım robotları sabit etiketi görür; sayfa başına önizleme için SSR gerekir (ayrı karar). Varsayılan `og:image`: `public/images/paylasim.png` (1200×630, kurumsal kimlik v1.0 logosu ve renkleri; karar 94). Adres derlemede `PUBLIC_URL` ile mutlak yazılır. |
| 19 | Favicon seti | **Eklendi** | `icon.svg` zaten vardı; eklendi: `favicon-32.png`, `apple-touch-icon.png` (180). Manifest ikonları SVG; 192/512 PNG üretilmedi (aşağıdaki not). |
| 20 | llms.txt | **Eklendi** | Backend `GET /llms.txt`: ne olduğu, herkese açık sayfalar, harita; hiçbir iddia uydurulmadı. |

## Nasıl çalışıyor

- `/robots.txt`, `/sitemap.xml`, `/llms.txt` nginx'ten `api` servisine yönlenir (`frontend/nginx/default.conf`);
  Caddy her şeyi nginx'e verdiği için ayrıca ayar gerekmez. Adresler `PUBLIC_URL`'den üretilir; üretimde doğru olmalı.
- Gizli alan listesi tek yerde: `ENGELLENEN_YOLLAR` (`seo.routes.ts`). İstemci tarafı `noindex` listesi
  (`router/index.js` `DIZINE_KAPALI` + `requiresAuth`) bununla aynı kapsamda tutulmalı.
- Yeni üst düzey rota eklenirse **nginx'teki bilinen adres listesine** de eklenmeli, yoksa 404 döner.

## Analitik açma (şu an KAPALI)

1. Bir ölçüm hizmeti seçin (çerezsiz, ör. Plausible) ve alan adını kaydedin. Bu depoda hesap/anahtar yoktur.
2. `.env`: `ANALITIK_ALAN=donanex.com` (ve gerekirse `ANALITIK_BETIK`), `web` imajını yeniden derleyin.
3. `frontend/nginx/default.conf` CSP'sine yalnız o hizmetin adresini ekleyin (`script-src`, `connect-src`);
   aksi hâlde tarayıcı betiği engeller (bilinçli güvenlik duruşu).
4. **Çerez Politikası** ve **Gizlilik** metnini güncelleyin: şu anki metin "analitik kullanılmaz" diyor.
   Bu metin kurumsal bilgi gerektirir (YASAL-BILGILER.md).

## Bilinen sınırlar

- Manifest 192/512 PNG ikonları üretilmedi (araç yoktu); SVG `any` ve `maskable` ikonlar çalışır.
- Sosyal önizleme sayfa başına değil (SSR gerekir).
- Sitemap varyant ürünleri ayrı adres olarak içerir; her varyantın kendi adresi var.
- Lighthouse, ekran okuyucu ve gerçek tarayıcı taraması yapılmadı.
