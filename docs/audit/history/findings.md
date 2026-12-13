# Donanex inceleme raporu (salt okunur)

Taban: `origin/main` @ 29feda8 (2026-12-10). Hiçbir uygulama dosyası değiştirilmedi, commit/PR/dal silme yapılmadı.

## Düzeltme durumu (2026-12-11)

Bu rapor ilk yazıldığında salt okunurdu; aşağıdaki maddeler sonradan ayrı PR'larla kapatıldı. Aşağıdaki bulgu metinleri **ilk inceleme anındaki** durumu anlatır.

| Bulgu | Durum | PR |
|---|---|---|
| Y1 `.env.production.example` | Kapandı | #71 |
| O1, O4 üretim doğrulaması (iyzico sandbox, sahte kimlik, `.test` yönetici e-postası) | Kapandı | #72, #75 (belge) |
| F1, F11, F12, F13 | Kapandı | #77 |
| F9 erişilebilirlik (ConfirmDialog, AlertBox, FormField) | Kapandı | #78 |
| F6 klavye ile açılan satırlar | Kapandı | #79 |
| F7, F10 ödeme sayfası | Kapandı | #73 |
| F3 yükleme hatası, F5 yönetici yetkisi onayı | Kapandı | #74, #80 |
| F4 çift tıklama koruması | Kapandı | #81 |
| F2 100+ ürünlü mağazada düzenleme | Kapandı | #82 |
| F8 talep ayrıntısı eski içerik | Kapandı (kodda `detail` sıfırlanıyor, `try/catch` var) | — |
| F15 (7 yönetim ekranı), F16 (bakım ve yorum reddi onayı) | Kapandı | #84 |
| F17, F18 (kısmen), F19 (kısmen) | Kapandı | #85 |
| L1 vitrin ayarı 404 gürültüsü | Kapandı (API sözleşmesi değişti; bakım ara katmanı da uyarlandı) | #86 |

**Bilerek yapılmayanlar (gerekçeyle):**
- **F14** (tarih/para biçimi birleştirme): görünen metni değiştirir ve test beklentilerini kırar; ayrı bir tasarım kararı.
- **F15 `account/PairDeviceView`** (hata ayrımı regex): sunucunun bu uçta ayırt edici bir hata kodu döndürdüğü doğrulanmadı.
- **F16 risk notu ve sağlayıcı iadesi notu zorunluluğu**: mevcut testler notun sunucuda doğrulanmasını bilinçli tasarım olarak belgeliyor.
- **F18** telefon/posta kodu biçim doğrulaması, adres düzenleme formuna odak ve destek formu başarı uyarısına kaydırma: davranış kararı gerektirir.
- **F19** "Hesabı sil" düğmesinin `btn-danger`'a çevrilmesi (çerçeveli stil, dolgulu kırmızıdan daha az vurgulu), renk adlandırma tutarsızlıkları, `aria-expanded` dışındaki küçük maddeler, analiz ekranlarında dönem değişince eski veri: düşük değer, davranış/görünüm kararı.
- **F20** (Idempotency-Key): sunucu davranışı doğrulanmadı, tasarım gereği doğru olabilir.
- **O2** (hesap bazlı giriş kilidi) ve **O3** (branch protection): backend davranışı / depo ayarı; aşağıdaki öneri.

### O2 için öneri (uygulanmadı, backend davranış değişikliği)

- E-posta (küçük harfe çevrilmiş) başına başarısız giriş sayacı: Redis'te kayan pencere, örn. 15 dakikada 10 başarısız. IP sınırı (10/15 dk) aynen kalsın; ikisi birlikte dağıtık parola denemesini kapatır.
- **Sert kilit yerine artan gecikme** (ör. 5. denemeden sonra katlanarak bekleme): sert kilit, saldırganın kurbanı kendi hesabından kilitlemesine izin verir (hizmet reddi).
- Yanıt hesap var/yok bilgisini sızdırmamalı: kilitliyken de aynı genel hata ve aynı süre.
- Sayaç başarılı girişte sıfırlansın; eşik aşılınca hesap sahibine e-posta ("şüpheli giriş denemeleri") gitsin; 2. adım (e-posta kodu) denemeleri de ayrı sayaçla sınırlansın.
- Test: sınır aşılınca gecikme, başarılı girişte sıfırlanma, farklı e-postaların birbirini etkilememesi, büyük/küçük harf farkı. Davranışı değiştirdiği için ürün onayı ister.

---

## Özet

- Kod tabanı genel olarak sağlam: yetkilendirme iki katmanlı (rota `may(...)` + komutta `assertCan` + SQL'de mağaza kapsamı), v-html/eval yok, erişim jetonu bellekte, yenileme jetonu HttpOnly+SameSite=Strict, OAuth redirect_uri tam eşleşme, webhook imzası `timingSafeEqual`, üretimde sıkı `validateConfig`.
- Doğrulanmış gerçek sorun: **`.env.production.example` ile kod uyumsuz** (üretimde sunucu başlamaz / SMTP parolası okunmaz).
- Ödeme tarafında üretim için doğrulanmayan varsayılanlar var (sahte TCKN, sandbox URL).
- Süreç: branch protection yok, 66 PR'ın hiçbirinde review yok, 36 eski dal duruyor, belgeler eskimiş.
- **CI ve birleştirme zamanı (ilk sürümdeki satır YANLIŞTI, düzeltildi; `gh api` ile birleştirme anı ↔ her kontrolün bitiş anı karşılaştırıldı):**
  - **#65 CI bitmeden birleşmiş.** `mergedAt` 10:54:15Z; baş commit'in *Backend* kontrolü 10:55:59Z'de bitti (birleştirmeden ~1 dk 44 sn SONRA), *Analiz* 10:54:24Z (+9 sn), *CodeQL* 10:54:16Z (+1 sn); yalnız *Frontend* (10:53:41Z) önce bitmiş. Dördü de sonradan SUCCESS oldu, yani bu sefer zarar yok; ama `main`'e CI'ı beklemeden girdi (branch protection olmadığı için engel de yoktu → O3).
  - **#66 CI'ı beklemiş.** `mergedAt` 11:10:48Z; dört kontrol de daha önce SUCCESS: Frontend 11:05:17Z, CodeQL 11:06:02Z, Analiz 11:06:09Z, Backend 11:07:42Z.
  - Sonuç: ilk sürümde "ikisi de beklemiş" demek hataydı; doğrusu #65 beklememiş, #66 beklemiş.
- Bağımlılık: backend üretim `npm audit` 0 açık; frontend 5 orta (yalnızca geliştirme zinciri, minimatch).

**Neye bakıldı / bakılmadı (dürüst kapsam):** router tamamen, `app.ts`, `authenticate`, `originGuard`, çerezler, hız sınırlayıcılar, `env.ts`, `FieldCipher`, ödeme/sipariş rotaları, store/admin rota tablosu, mağaza satın-alma komutlarındaki sahiplik denetimi, yükleme/ek sunumu, nginx/Caddy/compose/CI, tüm PR/dal/commit geçmişi, belgeler. **İkinci tur (aşağıdaki "Ön yüz sayfa sayfa" bölümü) ile kapatılanlar:** `frontend/src/views/**` 74 dosyanın hepsi baştan sona okundu, canlı sitede 375 px ve 1024 px gezildi, yerel lint/build/test koşuldu. **Hâlâ bakılmayanlar:** backend Docker/entegrasyon testlerinin yerel koşusu, SQL'in tamamı ve migration'ların satır satır okunması, yönetim/mağaza/hesap panellerinin canlıda gezilmesi (veri değiştirmeme kuralı nedeniyle açılmadı), giriş/kayıt/ödeme akışlarının canlıda denenmesi. Bu alanlarda "bulgu yok" demek **kanıt değildir**.

## Yüksek

### Y1. `.env.production.example` kodla uyumsuz — üretim dağıtımı kırılır
- `.env.production.example:47` `PAYMENTS_MODE=provider`; `backend/src/config/env.ts` (`validateConfig`) yalnızca `simulated|iyzico` kabul eder → "PAYMENTS_MODE ... olmalıdır" hatasıyla sunucu **açılmaz**. Üstündeki yorum (satır 38–46) "henüz gerçek sağlayıcıya bağlı değil" diyor; iyzico bağlı.
- `.env.production.example:57` `SMTP_PASSWORD=`; kod ve compose `SMTP_PASS` okur (`docker-compose.yml:43`, `env.ts`) → şablona yazılan SMTP parolası sessizce yok sayılır, e-posta (giriş kodu dahil) gitmez.
- Şablonda `DATA_ENCRYPTION_KEYS` (üretimde zorunlu) ve `IYZICO_*` yok.
- Düzeltme: şablonu `PAYMENTS_MODE=iyzico`, `SMTP_PASS`, `DATA_ENCRYPTION_KEYS`, `IYZICO_*` ile güncelle. Emin: doğrulandı (kod okundu; çalıştırılmadı).

## Orta

### O1. iyzico üretim varsayılanları doğrulanmıyor
- `env.ts`: `IYZICO_BUYER_IDENTITY_NUMBER || "11111111111"` (sahte TCKN gerçek iyzico'ya gider), `IYZICO_BASE_URL` varsayılanı sandbox. `validateConfig` üretimde `paymentsMode=iyzico` iken ikisini de denetlemiyor; sandbox URL'siyle "üretim" açılırsa ödemeler sessizce sandbox'a gider.
- Düzeltme: üretimde `IYZICO_BASE_URL` sandbox ise ve kimlik numarası boş/sahte ise başlatmayı reddet. Emin: doğrulandı (kod). Gerçek iyzico davranışı sandbox doğrulaması beklediği için **olası**.

### O2. Hesap bazlı kilit yok, yalnız IP bazlı sınır
- `rateLimiters.ts`: `signIn` 10 başarısız/15 dk **IP başına**; `grep` ile hesap başına kilit/sayaç bulunamadı (kilit yalnızca cihaz eşleştirmede). Dağıtık parola denemesi sınırı aşar; e-posta kodu (2. adım) bunu hafifletir. Emin: olası.
- Düzeltme: e-posta başına başarısız deneme sayacı (Redis).

### O3. Branch protection yok, review yok
- `gh api .../protection` → 404. 66 PR'ın tamamında `reviewDecision` boş. `delete_branch_on_merge=false`. main'e 235 commit, 44 birleşmiş PR (çoğu geçmiş commit PR dışı).
- Düzeltme: en az "CI yeşil olmadan birleşmez" kuralı; `delete_branch_on_merge` aç. Emin: doğrulandı.

### O4. Üretimde varsayılan yönetici e-postası
- `env.ts`: `BOOTSTRAP_ADMIN_EMAIL` boşsa `admin@donanex.test`; üretimde doğrulanmıyor (`validateConfig` yalnız parola uzunluğuna bakıyor). `.test` adresine "parolamı unuttum" e-postası ulaşmaz; yönetici hesabı erişilemez ya da kötü adreste kalır. Parola `var/bootstrap-admin.txt` (0600) dosyasına yazılıyor (konsola değil — iyi). Emin: olası.
- **Düzeltme (Y1 çalışması sırasında görüldü):** `.env.production.example` zaten `BOOTSTRAP_ADMIN_EMAIL=admin@donanex.com` içeriyor; `admin@donanex.test` yalnızca şablon kullanılmayıp değişken hiç verilmezse devreye girer. Önem derecesi bu yüzden **Orta'dan Düşük'e** iner; `validateConfig`'in bunu reddetmemesi yine de savunma açısından eksik.

## Düşük

- **D1. Alan şifrelemede AAD satır kimliği içermiyor** (`FieldCipher.ts`: AAD = `tablo.sütun`). Veritabanı yazma erişimi olan biri bir satırın şifreli telefonunu başka satıra kopyalayıp çözdürebilir. Etki: yalnız DB yazma yetkisi varsa. Olası/düşük.
- **D2. Eski dallar** (36 birleşmiş PR'lı + 1 PR'sız dependabot): aşağıda liste. Hiçbiri silinmedi.
- **D3. Dependabot** PR'larının 22'si de kapatılmış, hedef dal `test`; `test` ve `uat` main'in 37 commit gerisinde ve 0 ileride (artık kullanılmıyor, ama CI ve `docs/ILERLEME.md` hâlâ "test → uat → main" akışını anlatıyor). Dependabot yapılandırması `test` dalını hedefliyorsa güncellemeler sessizce boşa gidiyor (olası).
- **D4. Frontend `npm audit`**: 5 orta (minimatch DoS; `@vue/test-utils`/editorconfig zinciri, yalnız geliştirme; CI yalnız üretim bağımlılıklarını yüksek seviyede tarıyor).
- **D5. Eski geçmişte 0,6–1,6 MB görseller** (`DOCUMENTS/*.png`, `OKUL/ürünlerresim/*`) depo geçmişini şişiriyor; sır/anahtar bulunmadı (`git ls-files` yalnız `.env.example`, `.env.production.example`; push-protection ve secret scanning açık).
- **D6. Belge/kod uyumsuzlukları:** `README.md:284` "330 test" (gerçek: arka uç 392 + ön yüz 1225; ön yüz sayısı yerelde koşuyla doğrulandı); `CHANGELOG.md` `[Yayınlanmamış]` boş (v0.1.0'dan beri #65, #66 ve test PR'ları yok); `docs/ILERLEME.md` dal akışı eski; `CHANGELOG`/`ODEME.md` iyzico durumunu "benzetim" diye anlatıyor mu kontrol edilmeli.
- **D7. Hızlı yükleme ucu** `/yuklenen/:file` ve sağlık uçları sınırlayıcıdan önce (bilinçli; nginx `limit_req` 30 r/s koruyor). Bilgi düzeyine yakın.

## Bilgi

- `originGuard` Origin/Sec-Fetch-Site hiç gelmezse isteği geçirir; durum değiştirme uçları Bearer jeton istediği için CSRF etkisi yok. Yenileme çerezi SameSite=Strict. Sorun değil.
- CSP `style-src 'unsafe-inline'` (Vue stil bağları için); `script-src 'self'` sıkı. İyi.
- Konteynerler `read_only`, `cap_drop: ALL`, `USER node`; Seq/Mailpit/RabbitMQ yalnız 127.0.0.1. İyi.
- Mağaza/admin rotalarının hepsi `requireAuth` + izin ile; mağaza satın alma komutlarında `lockPurchaseOrder(storeId, orderId)` ile sahiplik denetlenmiş (IDOR yok). Bazı depo yöntemleri (`UPDATE purchase_orders ... WHERE id = $1`) store_id içermiyor; yukarıdaki komut kilitleri koruyor, ama savunma derinliği için SQL'e de `store_id` eklenebilir (Düşük, olası).
- Ön yüz: `v-html` yok, jeton storage'da yok, `target=_blank` linkleri `noopener`'lı, `<img>` hepsi `alt`'lı (örneklendi).
- İyzico gerçek sandbox doğrulaması hâlâ bekliyor (kullanıcı kararı).

## Dal temizliği (silinmedi, yalnız liste)

Güvenle silinebilir — PR'ı birleşmiş (squash), ileride 1–2 commit var ama içeriği main'de: `claude/arka-uc-eksik-uclar`, `arka-uc-guvenlik-testleri`, `bilesen-arama-soru-testleri`, `bilesen-testleri`, `ekran-kural-testleri` (ve `-2` … `-12`), `ekran-testleri`, `hesap-bilesen-testleri`, `izleme-tema-testleri`, `kalan-ekran-testleri`, `magaza-ana-ekran-testleri`, `magaza-liste-testleri`, `magaza-panel-ana-ekranlar`, `oneri-mutabakat-liste`, `panel-hesap-yerlesim`, `panel-stok-paket-testleri`, `proje-inceleme-test-d8b054`, `router-testleri`, `seo-gosterge-testleri`, `slider-serit-testleri`, `tasarim-sadelestirme`, `varyant-qr-testleri`, `yerlesim-bilesen-testleri`, `yerlesim-testleri`, `yorum-bildirim-testleri`, `tasarim/hareket-sistemi`.
Kararınıza bağlı: `test`, `uat` (0 ileride, 37 geride; önce dependabot/CI/belge referanslarını kaldırın), `dependabot/.../vue-router-5.6.1` (PR #28 kapalı).

## İlk düzeltilmesi gereken 5 şey

1. `.env.production.example`: `PAYMENTS_MODE=iyzico`, `SMTP_PASS`, `DATA_ENCRYPTION_KEYS`, `IYZICO_*` (Y1).
2. Üretim `validateConfig`: iyzico için sandbox URL ve sahte TCKN'yi, varsayılan yönetici e-postasını reddet (O1, O4).
3. main için branch protection (CI zorunlu) ve `delete_branch_on_merge`; sonra eski dalları temizle (O3, D2).
4. E-posta başına başarısız giriş sayacı (O2).
5. README/CHANGELOG/ILERLEME güncelle; test/uat/dependabot akışını netleştir (D3, D6).

*(Not: 1. madde yerel commit `809602f` ile yapıldı, itilmedi/PR açılmadı. Ön yüzden çıkan ek öncelikler aşağıdaki bölümün sonunda.)*

---

# Ön yüz sayfa sayfa (ikinci tur, salt okunur)

## Kapsam ve yöntem (neye gerçekten bakıldı)

| Alan | Ne yapıldı | Sonuç |
|---|---|---|
| `frontend/src/views/**` | **74/74 dosya `Read` ile baştan sona okundu.** Dağılım: shop 13, account 11, auth 6, admin 21, store 23. (Mağaza paneli 29 değil 23 dosya; sayım dosya sisteminden.) | Bulgular aşağıda; okunan her grup listelendi. |
| Rota ↔ görünüm | `router/index.js` içinde 80 `../views/…` içe aktarması (bazı görünümler birden çok rotada kullanılıyor). 74 görünümün **her biri tam yolla** bir içe aktarmaya eşlendi; eksik dosya yok. `npm run rota-denetimi`: *"85 rota geçerli, nginx listesi tam."* | **Yönlendirilmemiş (ölü) görünüm yok; kırık rota yok.** |
| Yerel doğrulama | `npm ci` (266 paket, 23 sn; **`package-lock.json` değişmedi**, `git status` yalnız `BULGULAR.md`), `npm run lint`, `npm run build`, `npm test`. Yeni paket eklenmedi. | `lint`: hata/uyarı **yok**. `build`: başarılı (2,89 sn). `test`: **56 dosya, 1225 test geçti** (129 sn). `rota-denetimi`: geçti. |
| Canlı site | `http://localhost:8090`, yalnız GET/okuma. **Tarayıcıda "Ayşe" adlı bir hesap zaten oturum açıktı**; çıkış yapmadım, hiçbir şey değiştirmedim (sepete ekleme, ödeme, kayıt yok). Gezilen: `/`, `/urunler`, ürün sayfası (Kingston FURY Beast…), `/sepet` (boş), `/siparis-takip`, `/magazalar`, `/magazalar/teknoloji-deposu`, `/hakkimizda`, `/sss`, `/kvkk`, 404 sayfası. Genişlik: **1024 px** (panel genişliği) ve **375 px** (mobil). Her sayfada: yatay taşma, kırık görsel, 4xx/5xx, başlık yapısı, etiketsiz alan, `alt`. | Aşağıda "Canlı bulgular". |

**Canlıda GEZİLEMEYENLER (açıkça):** `/giris` (oturum açık olduğundan ana sayfaya yönlendi; çıkış yapmak istenmedi → **giriş/kayıt/şifre formları canlıda hiç görülmedi**, yalnız kodları okundu), ödeme, hesabım, mağaza paneli, yönetim paneli ve destek formu (veri değiştirme riski/yetki). 1280 px üstü masaüstü genişliği denenmedi (pane 1024 px). Bu sayfalar için bulgular **yalnız koddan**; "doğrulandı (kod)" = satır okundu, canlı çalıştırılmadı.

## Canlı bulgular (tarayıcıda ölçüldü)

- **L1. Her sayfa yüklemesinde 3 adet 404 → konsolda 3 kırmızı hata (Düşük, doğrulandı).** `GET /api/site-settings/footer`, `/header`, `/maintenance` yayında kayıt yokken `404 {"error":"not_found","message":"Ayar bulunamadı."}` döner (`backend/src/presentation/http/routes/catalog.routes.ts:80`; bu bilinçli: `backend/tests/integration/api.test.ts:5969` 404'ü doğruluyor, ön yüz koddaki varsayılana düşüyor). Sonuç: her ziyaretçinin her sayfa açılışında 3 gereksiz istek ve konsolda 3 hata; gerçek bir 404 bu gürültüde kaybolur. **Öneri:** "kayıt yok" için `200` + `{ data: null }` (ya da `204`) dön, ön yüz `null`'ı varsayılana çevirsin; ya da üç ayarı tek uçta birleştir.
- **L2. 404 sayfasında yer işareti ve menü yok (Düşük, doğrulandı).** HTTP 404 ve `robots: noindex, nofollow` doğru; ama sayfada `<main>/<header>/<nav>/<footer>` hiç yok, ziyaretçiye tek çıkış "Ana sayfaya dön" bağlantısı (arama, kategori, sepet yok). `frontend/src/views/NotFoundView.vue` (mağaza yerleşimi dışında render ediliyor). **Öneri:** `ShopLayout` içine al ya da en azından `<main>` ve başlık/arama ekle.
- **L3. Mobilde küçük dokunma hedefleri (Düşük, doğrulandı, ölçüldü).** 375 px'te ürün kartındaki mağaza adı bağlantısı 136×16 px, marka bağlantıları 33–60×17 px, ürün sayfasında breadcrumb "Ürünler/RAM" 48×20 ve 31×20 px, "Favorilere ekle" düğmesi **22×36 px** (WCAG 2.5.8 alt sınırı 24 px). Dokunması zor, yanlış dokunuş riski. **Öneri:** bağlantılara `py-1.5`/`min-h-6` ver, favori düğmesini en az 24×24 yap.
- **L4. Konsolda aralıklı "An unknown error occurred when fetching the script" (Bilgi, olası).** Sayfalar arası hızlı gezinti sırasında göründü; kaynağı belirlenemedi. En olası neden: yarıda kesilen lazy-yükleme (`import()`) isteği. Doğrulanmadı; kullanıcı etkisi gözlenmedi.
- **Bulgu yok (bakıldı):** 375 ve 1024 px'te **yatay taşma yok** (`scrollWidth` = viewport; yalnız bilinçli yatay kaydırmalı "göz atabilirsiniz" şeridi kartları taşıyor), **kırık görsel 0**, ürün sayfasındaki 28 görselin hepsi `alt`'lı, `/urunler` ve ürün sayfasında etiketsiz form alanı ve adsız düğme/bağlantı yok (diğer sayfalarda bu otomatik tarama yapılmadı), "İçeriğe geç" kaçış bağlantısı var, `/urunler` ve ürün sayfaları ve mağaza sayfaları 200 ve içerik tam, `/sss` JSON-LD'li, `/kvkk` ve `/hakkimizda` "okul/portföy projesidir" uyarısını gösteriyor (örnek metin olduğu açık; yayın öncesi gerçek hukuki metin gerek).

## Bulgular — Orta

- **F1. Ürün sayfasında "yorumlara git" bağlantısı sayfayı baştan yükler (Orta, DOĞRULANDI canlıda).** `frontend/src/views/shop/ProductView.vue:167` `watch(() => route.fullPath, load)` hash değişimini de yakalar; `:316` `<a href="#yorumlar">` düz bağlantı. Canlıda `location.hash = "#yorumlar"` verdim: **2 yeni API çağrısı** (`/api/products/<mağaza>/<slug>` ve `/api/products?category=ram&pageSize=8`), ürün başlığı DOM'dan yeniden oluşturuldu, sayfa kaymadı (scrollY 0→0). Yani puan özetine tıklayan müşteri iskelet ekran görür, kaydırma kaybolur, yorumlara inmez. (Bağlantının kendisi puanı olan üründe çıkıyor; deneme ortamındaki üründe yoktu, mekanizma hash değişimiyle birebir sınandı.) Aynı kök neden: varyant seçimi `router.replace` ile aynı watch'ı tetikler → her varyant geçişinde iskelet yanıp söner (Düşük). **Öneri:** `watch(() => [route.params.store, route.params.slug], load)`; `#yorumlar` için `scrollIntoView`.
- **F2. Mağaza paneli ürün düzenleme 100'den fazla ürün olunca bozulur (Orta, doğrulandı — kod).** `frontend/src/views/store/ProductFormView.vue:210-213`: düzenlenecek ürün, `GET /stores/:id/products?pageSize=100` listesinden `find` ile bulunuyor; `backend/src/presentation/http/routes/store.routes.ts` içinde tek ürünü okuyan `GET /:storeId/products/:productId` ucu **yok** (157, 166, 244… satırları). Mağazada 100'den çok ürün varsa (ya da sunucu `pageSize`'ı kırparsa) ilk sayfanın dışındaki ürün "Ürün bulunamadı" der, düzenlenemez. Ayrıca `:229` `load()` `catch`'siz (F3) ve hata sonrası form boş alanlarla "Değişiklikleri kaydet" düğmesiyle görünmeye devam eder (`:276-278`). **Öneri:** `GET /stores/:id/products/:productId` ekle.
- **F3. Yükleme hatası sessizce yutuluyor — 33 sayfa (Orta, doğrulandı — kod).** Kalıp: `try { veri = await api.get(…) } finally { loading = false }` — `catch` yok. İstek hata verirse yükleme biter, ama kullanıcı **hiçbir hata/yeniden dene görmez**, sayfa boş ya da yanıltıcı "boş" durumda kalır, reddedilen söz işlenmemiş kalır (`frontend/src/lib/hataBildirimi.js:40` bunu "tarayıcı hatası" olarak izlemeye gönderiyor — yani **izleme var, kullanıcıya geri bildirim yok**). Satırlar (`finally`): shop: `StoresView.vue:18`, `ProductsView.vue:146`, `HomeView.vue:68`; account: `OrdersView.vue:22`, `FavoritesView.vue:20`, `LoyaltyView.vue:21`, `AddressesView.vue:26`, `TicketsView.vue:23`, `OrderDetailView.vue:47`; auth: `ForgotPasswordView.vue:21`; admin (13): `BannersView.vue:73`, `BrandsView.vue:29`, `CategoriesView.vue:54`, `DashboardView.vue:32`, `HeaderMenuView.vue:41`, `MaintenanceView.vue:34`, `OrderDetailView.vue:18`, `OrdersView.vue:29`, `PagesView.vue:73`, `SiteSettingsView.vue:60`, `StoresView.vue:27`, `TicketsView.vue:28`, `UsersView.vue:28`; store (10): `DashboardView.vue:34`, `MembersView.vue:26`, `OrderDetailView.vue:74`, `OrdersView.vue:24`, `ProductFormView.vue:229`, `ProductsView.vue:30`, `ReturnsView.vue:36`, `SettingsView.vue:33`, `TicketsView.vue:32`, `WarrantyView.vue:32`. Etkisi sayfaya göre: `account/LoyaltyView` hata durumunda "0 puan, henüz hareket yok" gösterir (yanlış bilgi); `account/OrderDetailView` ve `admin/OrderDetailView`, `store/OrderDetailView` boş sayfa; `shop/ProductsView.vue:290-296` `onMounted` içindeki `Promise.all` (3 çağrı) `catch`'siz → biri düşerse `load()` hiç çağrılmaz, **yükleme göstergesi sonsuza kadar kalır**. Ayrıca satıra tıklayınca açılan `open()`/`show()`/`duzenle()` işlevlerinde `try` yok: `admin/TicketsView.vue:39`, `store/TicketsView.vue:43`, `admin/PagesView.vue:78`, `account/TicketsView.vue:28`. Doğru örnekler zaten var: `admin/AnalyticsView`, `admin/ReviewsView`, `store/ReviewsView`, `store/ReturnDetailView` (hata mesajı gösteriyor; `ReviewsView`'lerde ayrıca "Yeniden dene" düğmesi var). **Öneri:** tek bir `useYukle()` (hata + yeniden dene + boş durum) bileşeni/yardımcısı; ya da `api` katmanında genel hata toast'ı.
- **F4. Çift tıklama koruması olmayan, para/stok/e-posta etkili işlemler (Orta, doğrulandı — kod; etki olası).** Meşgul bayrağı olmayan işlevler: `store/PurchaseOrdersView.vue:209` `kaydet` (çift tık → iki taslak sipariş), `:106` `tedarikciyeGonder` (çift e-posta), `:116` `kalaniKabulEt` (çift mal kabul/stok girişi; sunucunun fazla teslimi reddedip reddetmediği doğrulanmadı), `:55` `durumVer`, `:73` `onayla`; `admin/ProviderRefundsView.vue:43` `yenidenDene` ve `:52` `tamamla` (sağlayıcıya iade; çift tık iki istek, sunucu idempotent mi doğrulanmadı); `admin/UsersView.vue:49` `toggleAdmin`; `store/CouponsView.vue:83` `durumDegistir` (çift tık eski duruma döndürür); `store/MembersView.vue:45` `remove` ve `ConfirmDialog`'a `busy` verilmemiş (`:134`); `store/GoodsReceiptsView.vue:129` `tedarikciEkle`; `store/ProductsView.vue:35` `setStatus`. Korumalı örnekler: `GoodsReceiptsView.kaydet` (`kaydediliyor`), `admin/StoresView`, `store/ReturnDetailView` (`isleniyor`), `CheckoutView` (`submitting` + Idempotency-Key). **Öneri:** ortak `busy` + `disabled`; özellikle iade/mal kabul/e-posta için.
- **F5. "Yönetici yap" onay sormuyor (Orta, doğrulandı — kod).** `frontend/src/views/admin/UsersView.vue:151` tek tıkla `SYSTEM_ADMIN` rolü verir (`toggleAdmin`, `:49-60`); askıya alma onaylı (`ConfirmDialog`) ama tam yetki verme/alma değil. Yanlış satırdaki tıklama bir kullanıcıyı sistem yöneticisi yapar. (Sunucu `role.assigned` olayı yazıyor, `admin/SecurityView.vue:44`; yani iz kalıyor, ama önleyici değil.) **Öneri:** `ConfirmDialog` ("X sistem yöneticisi olacak, tüm verilere erişir").
- **F6. Tıklanabilir satırlar klavyeyle ve ekran okuyucuyla erişilemez (Orta, doğrulandı — kod).** `<tr @click>` / `<li @click>` kullanan, `tabindex`/`role="link"`/Enter olmayan listeler: `admin/OrdersView.vue:89-94`, `admin/TicketsView.vue:145-151`, `store/OrdersView.vue:86-91`, `store/TicketsView.vue:149-155`, `store/PurchaseOrdersView.vue:326`, `admin/ReviewsView.vue:100-105`. Klavye kullanıcısı bu satırlara hiç ulaşamaz. **Öneri:** satırdaki sipariş/talep numarasını `RouterLink` yap (`admin/DashboardView` ve `store/ReturnsView` zaten böyle yapıyor).
- **F7. Ödeme sayfası, ödeme yöntemi okunamayınca "benzetim" gösteriyor (Orta, doğrulandı — kod).** `frontend/src/views/shop/PaymentView.vue:61-63`: `GET /payments/methods` hata verirse `mod.value = "simulated"`; sonra `:109` "Bu bir ödeme benzetimidir… Kart bilgisi girmeyin" uyarısı ve `:151` benzetim düğmeleri çıkar. **Gerçek (iyzico) üretimde** geçici bir ağ hatası müşteriye yanlış "benzetim" mesajı gösterir ve ödeme akışını bozuk gösterir. **Öneri:** bilinmeyen modda "Ödeme yöntemleri yüklenemedi, yeniden dene" göster; varsayılanı `simulated` yapma. İlgili: sayfa sipariş durumunu hiç çekmiyor (`PaymentView.vue` genelinde), ödenmiş siparişin `/odeme/:id` adresi yeniden açılırsa ödeme düğmeleri tekrar çıkar (Düşük, olası; sunucu çift ödemeyi reddediyor mu doğrulanmadı).
- **F8. Hesabım → Talepler: başka talebe geçince eski içerik kalır (Orta, doğrulandı — kod).** `frontend/src/views/account/TicketsView.vue:28` `show()` `try`'sız ve `detail` sıfırlanmıyor: B talebine tıklayınca B'nin yanıtı gelene dek (ya da istek düşerse hep) A'nın mesajları B başlığı altında görünür. Müşteri yanlış talebin cevabını okuyabilir. Ayrıca müşteri tarafında talebe yanıt yazma formu yok (yalnız personel yanıtlıyor; ürün kararı olabilir). **Öneri:** `detail.value = null` + `try/catch`.
- **F9. `ConfirmDialog` erişilebilirlik eksikleri (Orta, doğrulandı — kod).** `frontend/src/components/ConfirmDialog.vue:18-19` `role="dialog"` + `aria-modal="true"` var; ama `aria-labelledby`/`aria-describedby`, açılışta odak, odak tuzağı ve **Escape ile kapatma yok**. Silme/iade/askıya alma onayları (kategori, kullanıcı, mağaza, ürün, çalışan, güvenlik panosu vb.) bununla yapılıyor. Aynı ailede: `AlertBox.vue:16` her tonda `role="status"` (hata için `role="alert"` olmalı → ekran okuyucu hatayı anında okumaz), `FormField.vue` `aria-describedby`/`aria-invalid` bağlamıyor (ipucu/hata metni alana bağlı değil).
- **F10. Müşteri ödenmemiş siparişte ödemeye geri dönemez (Orta-Düşük, doğrulandı — kod).** `frontend/src/views/account/OrderDetailView.vue:100` `pending_payment` için "Ödeme bekleniyor" uyarısı gösterir ama `/odeme/:id`'ye **bağlantı/düğme vermez**. Sepeti terk edip siparişi tamamlamak isteyen müşteri yolu bulamaz → kayıp satış. **Öneri:** uyarıya "Ödemeye devam et" düğmesi.

## Bulgular — Düşük / Bilgi

- **F11. Ağ hatası İngilizce görünür (Düşük, doğrulandı — kod).** `frontend/src/lib/api.js:95` `fetch` ağ hatasını (çevrimdışı, sunucu kapalı) `ApiError`'a sarmıyor (`:111` yalnız HTTP yanıtını sarıyor); toast/`e.message` olarak tarayıcının "Failed to fetch" metni çıkar. **Öneri:** `catch` ile "Bağlantı kurulamadı, internetinizi kontrol edin." sar.
- **F12. `JSON.parse` korumasız (Düşük, doğrulandı).** `shop/PaymentView.vue:47` ve `shop/TrackOrderView.vue:40` `sessionStorage` içeriğini `try` olmadan ayrıştırır; bozuk/elle değiştirilmiş değer sayfayı çökertir.
- **F13. Yazım/dil (Düşük, doğrulandı).** `shop/ProductView.vue:435` "Siparişinizi kargoya verildikten sonra takip edebilirsiniz." — dilbilgisi hatası; doğrusu "Siparişiniz kargoya verildikten sonra takip edebilirsiniz." `store/ReconciliationView.vue:16` açıklamada komisyon "%10" sabit yazılı oysa oran sipariş anına göre değişir (`pkg.commissionBps`). `shop/ProductView.vue:432` "Kargo ücretsiz" sabit metin (ürün sayfası ile sepetin aynı kuralı iki yerde kodlaması; kural değişirse ikisi güncellenmeli → Bilgi).
- **F14. Tarih/para biçimi tutarsız (Düşük, doğrulandı).** Çoğu sayfa `formatDate()`/`money()` kullanıyor; şunlar doğrudan `new Date(...).toLocaleString("tr-TR")`: `admin/BannersView.vue:67`, `HeaderMenuView.vue:116`, `MaintenanceView.vue:83`, `PagesView.vue:221,247`, `SiteSettingsView.vue:202`. `store/CouponsView.vue:95` `money()`'ye elle nesne kuruyor (`{ cents, amount, currency }`). `store/CouponsView.vue:66` bitiş günü `T23:59:59` yerel saatle ISO'ya çevriliyor (saat dilimine bağlı).
- **F15. Mesaj metnine bağlı mantık (Düşük, doğrulandı).** Sürüm çakışmasını `/değiştirildi/.test(error.message)` ile yakalayan akışlar: `admin/BannersView.vue:152`, `BrandsView.vue:83`, `CategoriesView.vue:114`, `PagesView.vue:125`, `HeaderMenuView.vue:65`, `MaintenanceView.vue:52`, `SiteSettingsView.vue:98`. Sunucu mesajı değişirse çakışma akışı sessizce bozulur. Benzer: `account/PairDeviceView.vue` hata ayrımı `/iptal|süresi doldu|kullanıldı/i` regex'iyle. **Öneri:** `error.code`/`status === 409` kullan.
- **F16. Yıkıcı/geniş etkili işlemlerde onay yok (Düşük, doğrulandı — kod).** `admin/MaintenanceView.vue:39-56` bakım modunu (müşteriler sipariş veremez) onaysız yayına alır; `admin/ReviewsView.vue:55-74` "Reddet" (geri alınamaz, metinde yazıyor) onaysız; `admin/RiskView.vue:119-120` "Şüpheli" notu "zorunlu" yazıyor ama istemci denetlemiyor; `admin/ProviderRefundsView.vue:96-105` "Sağlayıcı panelinde ne görüldü (zorunlu)" yazıyor ama boş notla da gönderilebiliyor (sunucu reddeder, kullanıcı toast görür).
- **F17. Arama/filtre yarışı (Düşük, olası).** `shop/StoresView`, `shop/ProductsView`, admin/store listeleri: hızlı filtre/arama değişiminde eski yanıt yenisinin üzerine yazabilir (istek iptali/sıra numarası yok).
- **F18. Form eksikleri (Düşük, doğrulandı — kod).** `CheckoutView` ve adres formlarında `autocomplete` (şehir, ilçe, adres, posta kodu) yok; telefon ve posta kodu biçimi doğrulanmıyor. `account/AddressesView`: başlık zorunlu değil → ödemede `address.title` düğme etiketi boş olabilir (olası); düzenleme formu listenin altında açılıyor ve odaklanmıyor; düzenlerken "+ Yeni adres" formu sessizce sıfırlar. `shop/SupportView`: başarı uyarısı sayfa üstünde, gönder düğmesi altta; uyarıya kaydırma/odak yok. `store/ProductImportView.vue:103-107` `temizle()` dosya girdisini sıfırlamıyor → aynı dosya yeniden seçilince `change` tetiklenmez.
- **F19. Küçük tutarsızlıklar (Düşük/Bilgi).** `account/SettingsView.vue:454` "Hesabı sil" düğmesi `btn-primary bg-red-600` (varsa `btn-danger` kullanılmalı; `store/ReturnDetailView` ve `WarrantyDetailView` `btn-danger` kullanıyor); `account/LoyaltyView` `green-700/red-700` (uygulamanın geri kalanı `emerald`); `store/ProductImportView` `text-green-600`; `account/StoreApplicationView` mevcut başvurunun durumunu çekmiyor (bekleyen başvurusu olan kullanıcı boş form görür; sunucunun 409 döndüğü varsayıldı, doğrulanmadı); `shop/BrandView.vue:29`, `shop/StoreView.vue:26` her hatayı "bulunamadı" sayar; `shop/HomeView` "Mağazanı aç" CTA'sı 640 px altında gizli (tasarım kararı olabilir); `account/TicketsView` aç/kapa düğmelerinde `aria-expanded` yok; `shop/CheckoutView.vue:40` `crypto.randomUUID()` kurulum sırasında çağrılıyor → düz HTTP (localhost dışı) ortamda sayfa hiç açılmaz (üretim HTTPS, Düşük); `store/StoreRedirect.vue` `auth.stores[0]`'a bakıyor — oturum yüklemesi bitmeden çalışırsa mağazası olan kullanıcıyı başvuru sayfasına atabilir (router guard'ın oturumu beklediği doğrulanmadı, olası). `admin/AnalyticsView.vue:24` ve `store/AnalyticsView.vue:32` dönem değişince eski veri yükleme göstergesi olmadan görünür kalır.
- **F20. Checkout Idempotency-Key (Bilgi, olası).** `CheckoutView.vue:40,121` anahtar sayfa başına bir kez üretilir; sunucu anahtarı alıcı+anahtar'dan türetiyor (`PlaceOrder.ts:119`), istek gövdesini karşılaştırmıyor. İlk deneme başarılı olup yanıt kaybolursa, kullanıcı adresi değiştirip yeniden denese bile aynı sipariş döner (bu, tasarım gereği doğru davranış olabilir). Hata durumunda (`price_changed`) sipariş oluşmadığından sorun görülmedi. Davranış sunucuda test edilmedi.

## Okunan her grup ve "bulgu yok" listesi

**Mağaza vitrini (shop, 13/13 okundu):** `HomeView` (F3, F19), `ProductsView` (F3, F17), `ProductView` (F1, F13, quantity alanı `:385` kısıtsız → Düşük), `BrandView` (F19), `StoresView` (F3, F17), `StoreView` (F19), `CartView` (`:64` `cart.load().catch(() => {})` hatayı yutar; sepet yüklenemediğinde ne gösterildiği doğrulanmadı, olası), `CheckoutView` (F18, F19, F20), `PaymentView` (F7, F12), `TrackOrderView` (F12), `SupportView` (F18), `BilgiView` (**bakıldı, bulgu yok**), `NotFoundView` (L2).
**Hesabım (account, 11/11):** `AccountLayout` (**bakıldı, bulgu yok**), `OrdersView` (F3), `OrderDetailView` (F3, F10), `AddressesView` (F3, F18), `FavoritesView` (F3), `LoyaltyView` (F3, F19), `SecurityView` (hata durumu var; **bulgu yok**), `SettingsView` (F19), `PairDeviceView` (F15), `StoreApplicationView` (F19), `TicketsView` (F3, F8, F19).
**Giriş/kayıt (auth, 6/6):** `SignInView` (2FA, kurtarma kodu, QR, passkey akışı eksiksiz; **bakıldı, bulgu yok**), `RegisterView` (çift gönderim `submitting` ile korumalı; parola "harf ve rakam içermeli" ipucu istemcide denetlenmiyor, hata sunucudan gelir → Düşük), `CallbackView` (**bulgu yok**), `ForgotPasswordView` (F3), `ResetPasswordView` (**bulgu yok**; süresi dolan jetonda "Yeni bağlantı iste" var), `VerifyEmailView` (**bulgu yok**).
**Yönetim (admin, 21/21):** `AnalyticsView` (**bulgu yok**, hata durumu var; F19), `BannersView` (F3, F14, F15), `BrandsView` (F3, F15), `CategoriesView` (F3, F15), `DashboardView` (F3), `HeaderMenuView` (F3, F14, F15), `MaintenanceView` (F3, F14, F15, F16), `MediaView` (**ince sarmalayıcı, bulgu yok**), `OrderDetailView` (F3), `OrdersView` (F3, F6), `PagesView` (F3, F14, F15), `ProviderRefundsView` (F4, F16), `ReconciliationView` (**ince sarmalayıcı, bulgu yok**), `ReviewsView` (F6, F16), `RiskView` (F16), `SecurityView` (**bulgu yok**; `ConfirmDialog` + `busy` doğru kullanılmış), `SiteSettingsView` (F3, F14, F15), `StoresView` (F3), `SystemView` (**bulgu yok**; 30 sn yenileme `onBeforeUnmount` ile temizleniyor), `TicketsView` (F3, F6), `UsersView` (F3, F4, F5).
**Mağaza paneli (store, 23/23):** `AnalyticsView` (**bulgu yok**; F19), `CouponsView` (F4, F14), `DashboardView` (F3), `GoodsReceiptDetailView` (**bulgu yok**), `GoodsReceiptsView` (F4), `MediaView` (**bulgu yok**), `MembersView` (F3, F4; çalışan listesinde boş durum yok), `OrderDetailView` (F3), `OrdersView` (F3, F6), `ProductFormView` (F2, F3), `ProductImportView` (F18), `ProductsView` (F3, F4), `PurchaseOrdersView` (F4, F6), `ReconciliationView` (F13), `ReorderView` (**bulgu yok**), `ReturnDetailView` (**bulgu yok**; hata, `isleniyor`, gerekçe zorunluluğu doğru), `ReturnsView` (F3), `ReviewsView` (**bulgu yok**), `SettingsView` (F3; ödeme hesabı formu `pattern`/`autocomplete="off"` ile hassas alanları temizliyor — iyi), `StoreRedirect` (F19), `TicketsView` (F3, F6), `WarrantyDetailView` (**bulgu yok**), `WarrantyView` (F3).

## Ön yüz için ek öncelik sırası

1. **F3** (sessiz yükleme hatası; 33 sayfa) — ortak yükleme/hata bileşeni, en yüksek getiri.
2. **F7** (ödeme yöntemi okunamayınca "benzetim"), **F10** (ödenmemiş siparişte ödemeye dön) — doğrudan satışı etkiler.
3. **F4, F5** (çift tıklama, "yönetici yap" onayı) — para/yetki işlemleri.
4. **F2** (100+ ürün olunca düzenleme) ve **F1** (yorum bağlantısı).
5. **F6, F9** (klavye/ekran okuyucu erişimi), **L1** (404 gürültüsü).

**Dürüst sınır:** F1 ve L1–L4 canlıda ölçüldü; diğerleri **kod okuması**dır. Giriş/kayıt/ödeme/panel akışlarının hiçbiri canlıda çalıştırılmadı. Ön yüz test paketi (1225 test) yeşil; yani bu bulgular mevcut testlerce yakalanmıyor görünüyor (testler tek tek incelenmedi, bu yüzden "görünüyor").
