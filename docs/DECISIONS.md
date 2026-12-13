# Kararlar

Her madde: ne yapıldı, neden, hangi seçenek **reddedildi** ve ne zaman gözden geçirilmesi gerekir.
Bir kuralı çiğnemek gerekiyorsa buraya yeni bir madde yazın.

---

## 1. Kendi yetkilendirme sunucumuz, sosyal giriş değil

Google/GitHub ile giriş eklemek daha az iş olurdu ama demo bir dış hesaba ve internet erişimine
bağımlı hale gelirdi; ayrıca rol/izin modelinin kalbi olan jeton üretimini kendimiz görmezdik.

OAuth 2.1 + OIDC'yi kendimiz uyguladık: authorization_code + PKCE, refresh rotation,
client_credentials, JWKS, keşif belgesi.

**Reddedilen:** Auth0/Keycloak. Keycloak çalışır ama demo için iki kat kaynak ister ve projenin
göstermek istediği şeyi (yetkilendirmenin nasıl kurulduğunu) kutunun içine saklar.

**Gözden geçir:** gerçek kurumsal SSO gerekirse harici bir IdP'yi **üst** kimlik sağlayıcı olarak
bağlamak, kendi sunucumuzu atmaktan kolaydır.

## 2. `jose` yerine `node:crypto`

RS256 imzalama, doğrulama ve JWK ihracı için `node:crypto` yetiyor. `jose` ESM'dir; CommonJS
projesinde dinamik `import()` ve test tarafında ek karmaşıklık getiriyordu.

**Sonuç:** üretim bağımlılığı sayısı düştü, JWT doğrulaması (algoritma sabitleme, `alg: none`
reddi) açıkça okunabilir bir dosyada durur ve doğrudan test edilir.

## 3. Erişim jetonu bellekte, yenileme jetonu HttpOnly çerezde

`localStorage` XSS'te okunabilir; çereze konan **erişim** jetonu ise her isteğe kendiliğinden
eklenip CSRF yüzeyini büyütür.

Bu yüzden: erişim jetonu yalnızca Pinia'da (bellekte), yenileme jetonu HttpOnly + SameSite=Strict
çerezde. Sayfa yenilenince sessiz yenileme oturumu geri getirir.

**Bedeli:** uygulama her açılışta bir yenileme isteği yapar. Kabul edildi.

## 4. İzinler jetona gömülmez

Gömülü izinler jeton süresi boyunca donar: yetkisi alınan bir kullanıcı 15 dakika yetkili kalır.

İzinler her istekte sunucuda çözülür, Redis'te 5 dk önbelleklenir; rol değişimi, parola değişimi ve
askıya alma önbelleği **siler** — değişiklik anında geçerli olur.

**Bedeli:** her istekte bir önbellek okuması. Yetki değişiminin anında geçmesi buna değer.

## 5. Siparişin iki seviyesi: `orders` → `order_packages`

Çok satıcılı bir sistemde bir sepet birden çok mağazaya düşer. Tek seviyeli bir sipariş modelinde
"sipariş kargoya verildi" ifadesi anlamsızdır: mağazalardan biri vermiş, öbürü vermemiş olabilir.

Ödeme ve tutar `orders`'ta, **kargo ve hazırlık durumu paket üzerindedir**. Siparişin genel durumu
paketlerden türetilir.

**Reddedilen:** her mağaza için ayrı sipariş. Müşteri tek ödeme yapıyor; ayrı siparişler ödemeyi,
iadeyi ve sipariş numarasını parçalardı.

## 6. Sepet sunucuda, tarayıcıda yalnızca sepet çerezi

Misafir sepetini `localStorage`'da tutmak kolaydı. Ama spec'in açık maddesi şu: *kullanıcı sepeti
doldurduktan sonra "kayıt olarak devam et" derse sepet kaybolmamalı*.

Sepet veritabanındadır (`carts.user_id IS NULL` → misafir), tarayıcı yalnızca HttpOnly bir sepet
kimliği taşır. Kayıt/giriş anında misafir sepeti kullanıcının sepetiyle birleştirilir.

**Kazanç:** sepet stok ve fiyat denetiminden geçer; istemci fiyat belirleyemez; sepet cihaz
değiştirse de (giriş sonrası) durur.

## 7. `cart_items` fiyat tutmaz

Fiyat her görüntülemede güncel üründen okunur.

Sepete eklenirken kopyalansaydı: istemciden gelen fiyat güvenilmez olur, aylar önce eklenen satır
eski fiyatla donar ve "sepetteki fiyat ile ödenen fiyat farklı" hatası kapıda beklerdi.

**Sipariş satırında ise tam tersi:** `order_items` ürün adını, görselini ve birim fiyatını o anki
haliyle **kopyalar** — ürün sonradan değişse de geçmiş sipariş bozulmaz.

## 8. Para `BIGINT` kuruş

`NUMERIC` doğru ama JavaScript tarafında metin/`Number` dönüşümünde yuvarlama sürprizi üretir;
`float` zaten baştan yanlıştır.

Her yerde tam sayı kuruş. Aritmetik yalnızca `domain/shared/Money` içinde.

**Tuzak:** pg sürücüsü BIGINT'i **metin** döndürür. Tek bir yerde (`pool.js`) tip çözücüsü
tanımlandı; bu yapılmadan önce `Money.fromCents("6700000")` "Tutar geçersiz." hatası veriyordu.

## 9. Açık transaction `AsyncLocalStorage`'da

İlk uygulamada `PgUnitOfWork` açık transaction'ı `this.active` alanında tutuyordu. UnitOfWork örneği
tüm isteklerde paylaşıldığı için **eş zamanlı iki istek aynı bağlantıyı kullanıyordu**:
`SELECT … FOR UPDATE` kilidi anlamını yitiriyor, stok negatife düşüyordu.

Bu, entegrasyon testindeki "eş zamanlı siparişler stoğu aşamaz" senaryosunda aralıklı 500'ler olarak
ortaya çıktı; kök neden veritabanı günlüğündeki `products_stock_check` ihlaliydi.

Açık transaction artık `AsyncLocalStorage` içindedir: her istek kendi async bağlamında kendi
transaction'ını görür. **Bu alan bir sınıf alanına geri taşınırsa hata sessizce geri gelir.**

## 10. Güvenlik etkisi olan adım, hata fırlatacak transaction'ın içinde durmaz

Yetkilendirme kodu doğrulamadan **önce** ve kendi transaction'ında tüketilir; çalınan yenileme
jetonunun ailesini iptal etmek de kendi transaction'ında kalıcı yapılır, hata sonra fırlatılır.

Aynı işleme konsalardı geri alma bu etkiyi de silerdi: saldırgan aynı kodla sınırsız deneme
yapabilir, çalınmış jeton ailesi iptal edilmemiş kalırdı. İkisi de entegrasyon testinde yakalandı.

## 11. Transactional outbox

Olay doğrudan RabbitMQ'ya yazılsaydı iki uçlu bir tutarsızlık kapısı açılırdı: veri yazıldı ama olay
gitmedi (e-posta yok), ya da olay gitti ama transaction geri alındı (olmayan sipariş için e-posta).

Olaylar `outbox_messages` tablosuna veriyle **aynı transaction'da** yazılır; `worker` süreci
`FOR UPDATE SKIP LOCKED` ile okuyup kuyruğa aktarır.

**Bedeli:** olaylar milisaniyeler yerine saniye içinde gider. E-posta için fazlasıyla yeterli.

## 12. Olaylar kendi kendine yeterli

E-posta tüketicisi alıcıyı yalnızca olay içeriğinden bulur, veritabanına geri dönmez.

Dönseydi: olay işlenirken kullanıcı silinmiş olabilir, worker'ın DB'ye erişimi şart olur ve tüketici
test etmesi zor bir bağımlılık zincirine girerdi. `STORE_APPROVED` olayında `email`/`fullName`
unutulmuştu; entegrasyon testi "alıcı yok" diye yakaladı.

## 13. Mimari testler

Katman kuralları yoruma bırakılmadı; `tests/architecture/architecture.test.js` dosya bazında
`require` yönlerini, CQRS ayrımını ve SQL'in yerini denetler.

Bu testler geliştirme sırasında **iki gerçek ihlal** yakaladı: presentation katmanının bağlam
içindeki bir dosyayı doğrudan import etmesi ve bir **Query** handler'ının `unitOfWork` kullanması.
İkisi de düzeltildi — test gevşetilmedi.

## 14. CQRS, ama event sourcing yok

Komut/sorgu ayrımı yazma tarafını tek transaction ve domain kurallarıyla, okuma tarafını ekranın
istediği şekli tek sorguda üreten read model'lerle kurar.

**Reddedilen:** event sourcing ve ayrı okuma veritabanı. Bu ölçekte faydası yok, karmaşıklığı büyük:
projeksiyon gecikmesi, yeniden oynatma, şema evrimi. Bugün tek PostgreSQL yetiyor.

## 15. Rol kataloğu koddan gelir

Roller ve izinler `domain/identity` içinde tanımlıdır ve her açılışta veritabanına eşitlenir.
Tek doğru kaynak koddadır.

**Sonucu:** arayüzden yeni izin tanımlanamaz, değişiklik dağıtım gerektirir. Bunun karşılığında izin
kodları kodda aranabilir, yazım hatası testle yakalanır ve bir ortamda var olup diğerinde olmayan
izin durumu oluşmaz.

## 16. İzinlerin kapsamı (`global` / `store` / `both`)

Mağaza sahibinin kendine sistem yetkisi devşirmesini engelleyen şey budur: `global` kapsamlı bir
izin yalnızca sistem geneli bir atamayla kazanılır, mağazaya bağlı rol bu izni taşısa bile vermez.

Mantık `domain/identity/AccessPolicy.js` içinde, HTTP ve veritabanı bilmeyen saf bir nesnededir;
doğrudan birim testiyle sınanır.

## 17. Yetki iki kat denetlenir

Rotada `requirePermission(...)`, handler'da `assertCan(...)`.

İkincisi gereksiz görünür. Amacı şu: bir rota yanlışlıkla korumasız bırakılırsa iş mantığı yine de
yetkisiz çalışmaz. Güvenlik tek bir satırın dikkatine bağlı kalmaz.

## 18. "Yok" ile "senin değil" aynı yanıtı döner

Başkasının siparişi de, olmayan sipariş de 404 döner. Sahiplik koşulu sorgunun **parçasıdır**, ayrı
bir kontrol değildir.

Ayrı olsaydı 403/404 farkı numara deneyerek kayıt varlığını öğrenmeye yarardı; ayrıca "kontrolü
yazmayı unutmak" mümkün olurdu — sorgunun parçası olduğu için unutulamaz.

## 19. Ödeme benzetimi, ama gerçek bir e-posta sunucusu

Spec "her şey demo edilebilsin, e-posta gerçekten gönderiliyormuş gibi davransın" diyor.

- **Ödeme:** `PAYMENTS_MODE=simulated`. Kart alanı yok, ödeme kaydı gerçek (`payments` tablosu),
  sipariş gerçekten `paid` olur.
- **E-posta:** gerçek SMTP ile **Mailpit**'e gönderilir. Kod yolu üretimdekiyle aynıdır; yalnızca
  varış noktası yereldir. "Sahte mailer" kullanılmadı: o zaman SMTP yolu hiç sınanmamış olurdu.

Üretim ayarlarında config doğrulaması `simulated` ödemeyi **reddeder** — benzetim yanlışlıkla
canlıya çıkamaz.

## 20. Demo `NODE_ENV=development` ile çalışır

`SEED_DEMO_DATA=true`, `PAYMENTS_MODE=simulated` ve `COOKIE_SECURE=false` üretimde reddedilir.
Demoyu üretim kılığına sokmak için bu doğrulamaları gevşetmek yerine demo açıkça geliştirme
ortamında bırakıldı: doğrulama sert kalsın, demo dürüst olsun.

## 21. Hız sınırlarının Redis öneki ayrı

Başta tüm limitler varsayılan öneki paylaşıyordu: tek sayaç, en dar limit (parola sıfırlama)
birkaç istekte bütün API'yi 429'a düşürüyordu.

Her limiterin kendi öneki var (`rl:<ad>:`). Yeni bir limiter eklerken önek vermeyi unutmayın.

## 22. Konteynerler root değil, dosya sistemi salt okunur

Tüm servisler root olmayan kullanıcıyla, `read_only: true`, `cap_drop: ALL` ve
`no-new-privileges` ile çalışır. Veritabanı, Redis ve kuyruk `internal: true` bir ağdadır;
dışarıya yalnızca web ve yönetim arayüzleri açılır.

**Tuzak:** `cap_drop: ALL` Redis imajının root'tan `redis` kullanıcısına düşmesini engeller
(`setpriv: setresuid failed`); bu yüzden `user: "redis"` açıkça verilir. Aynı şekilde yönetim
arayüzleri `internal` ağdan port yayınlayamaz — ayrı bir `admin` ağı eklendi.

## 23. Tailwind CSS v4, `@apply` zinciri yok

v4'te `@apply` başka bir **component** sınıfını (ör. `.btn`) uygulayamaz; yalnızca utility'leri
uygular. Bu yüzden buton türevleri ortak taban seçicisiyle birlikte tanımlanır.

Bu bir üslup tercihi değil, derleme hatasıdır: `Cannot apply unknown utility class 'btn'`.

## 24. Panel ekranları tembel yüklenir

Vitrine gelen ziyaretçi yönetim panelinin kodunu indirmez. Rotalar `() => import(...)` ile
tanımlıdır; ilk yük küçük kalır.

Rotalardaki rol korumaları **kullanım kolaylığı** içindir, güvenlik değildir: asıl denetim
sunucudadır.

## 25. Koyu tema belirteçle, bileşenle değil

Her bileşene `dark:` varyantı yazmak 39 dosyaya dokunmak ve her yeni ekranda unutulma riski
demekti. Bunun yerine renkler zaten tek yerdeydi: `@theme` belirteçleri.

Koyu tema `ink` rampasını ters çevirip `surface` belirtecini koyulaştırır — bileşenlerin hiçbiri
değişmez. Tek şart: bileşen ham renk yazmaz. Bu yüzden şablonlardaki 11 `bg-white` kullanımı
`bg-surface` ile değiştirildi.

**Tercih tarayıcıda durur**, sunucuda değil: hesaba bağlı bir ayar değil, cihaza ait bir görünüm
tercihidir. İlk ziyarette işletim sisteminin tercihi (`prefers-color-scheme`) kullanılır.

**Ekran titremesi** (`flash of wrong theme`) için tema, uygulama yüklenmeden önce uygulanmalıdır.
Katı CSP satır içi script'e izin vermediğinden bu iş ayrı bir dosyadadır (`public/tema.js`).
CSP'yi gevşetmek yerine dosyayı ayırmak tercih edildi.

## 26. CSV içe aktarma tarayıcıda ayrıştırılır

Sunucu uçtan **JSON satır dizisi** bekler, ham CSV değil. Dosyayı tarayıcı okur, ayrıştırır,
normalleştirir ve kullanıcıya önizleme gösterir.

Neden: kullanıcı neyi göndereceğini **göndermeden önce** görür; hatalı satır sunucuya hiç gitmez
ve "500 satırın 3'ü bozuk" durumunda kullanıcı hangi satırın neden bozuk olduğunu tek bakışta
anlar. Ayrıca sunucuya CSV ayrıştırıcı bağımlılığı girmez.

Ayraç otomatik bulunur (Türkçe Excel `;` yazar) ve fiyat `1.299,90` biçiminden `1299.90`'a
çevrilir — ama çevrilmiş hali önizlemede gösterilir, sessizce yapılmaz.

İçe aktarılan ürünler **taslak** olarak eklenir: yanlış bir dosya 500 ürünü birden vitrine
düşürmesin.

## 27. Görsel yükleme multipart değil, ham gövde

Tek dosya için multipart hem fazladan bir ayrıştırıcı bağımlılığı (`multer`) hem de fazladan bir
saldırı yüzeyi demekti. Tarayıcı `File` nesnesini doğrudan gövdeye koyar, türü `Content-Type` ile
bildirir; sunucu `express.raw` ile okur.

Güvenlik kararları:

- **Dosya adı kullanıcıdan gelmez.** Ad sunucuda üretilir (16 rastgele bayt + allowlist'ten
  uzantı). Yol çıkışı, özel karakter ve üzerine yazma saldırılarını *temizleyerek* değil,
  girdiyi hiç kullanmayarak kapatır.
- **Tür baytlardan doğrulanır.** `Content-Type` istemcinin iddiasıdır; sihirli sayı gerçeği
  söyler. "image/png" diye gelen bir HTML dosyası reddedilir.
- **SVG kabul edilmez.** İçinde script çalışabilir; görsel ihtiyacı için gerekli değil.
- **Okurken ad yeniden denetlenir.** Yazarken kontrol etmek tek başına yetmez; depodan okuma
  ayrı bir kapıdır.
- Sunulan dosyaya `nosniff`, `Content-Disposition: inline` ve kendi `sandbox` CSP'si eklenir:
  bir şey sızsa bile tarayıcıda çalışmaz.

**Eksik kalan:** silinen ürünün görseli diskte kalır. Periyodik temizlik işi yazılmadı; disk
kullanımı zamanla artar. [SECURITY.md](SECURITY.md) içinde not edildi.

## 28. Geri dönüş yolu yedek, "down" göçü değil

Şema göçlerinin geri alınması için bir çatı (her göçün bir `down` eşi) kurulmadı. Yerine
veritabanı + görsel yedeği kuruldu: `scripts/yedek-al.js` ve `scripts/yedek-geri-yukle.js`
([YEDEKLEME.md](YEDEKLEME.md)).

Gerekçe: `down` göçleri çoğu zaman yazıldıkları gibi çalışmaz. Kolon silen bir göçün `down`'ı
kolonu geri getirir ama **içindeki veriyi getirmez**; birleştirilen iki tabloyu ayıran bir göç
geri alınırken hangi satırın nereye gittiği bilinmez. Yani `down` göçü şemayı geri alır, veriyi
değil — oysa geri dönülmesinin sebebi neredeyse her zaman veridir. Yedek ikisini birden getirir.

İkinci gerekçe: şu an **tek** göç dosyası var (`001_initial_schema.sql`), yani geri alınacak bir
şema değişikliği henüz yok. Kullanılmayan bir çatıyı şimdi yazmak, ilk gerçek göçte yanlış
çıkacak kod yazmak olurdu.

Kod tarafı rollback için ayrı araca gerek yok: üç dalın geçmişi düz, bir sürüm geri dönmek
önceki commit'i çıkarıp `docker compose up -d --build` demek.

**Bunun bedeli:** göç ileri yönde kırılırsa otomatik dönüş yok — yedekten geri yükleme elle
yapılır ve o aradaki veri gider. Kabul edildi, çünkü alternatifi çalıştığı denenmemiş bir
`down` zinciri.

## 29. Telefonda deneme HTTPS tüneliyle; yerel dönüş adresleri her zaman kayıtlı

Telefondan yerel ağ adresiyle (`http://192.168.x.x:8090`) girilemiyor ve bu bir hata değil:
PKCE `crypto.subtle` istiyor, tarayıcı onu yalnızca güvenli bağlamda veriyor. Düz HTTP'de
giriş ekranı "hazırlanıyor"da takılıyor; service worker ve "uygulamayı yükle" de aynı duvara
çarpıyor. Çözüm olarak Cloudflare hızlı tüneli seçildi ve `scripts/tunel.js` ile tek komuta
indirildi ([TELEFONDA-DENEME.md](TELEFONDA-DENEME.md)).

Kendi sertifikasını üretip (mkcert gibi) yerel HTTPS kurmak denenmedi: her telefona kök
sertifika yüklemek gerekirdi, iOS'ta bu birkaç ayar ekranı sürüyor ve kurulum bilgisayara
özel kalıyor. Tünel hiçbir şey yüklemiyor.

Tünelin bedeli adresin her açılışta değişmesi. Bu yüzden betik `PUBLIC_URL`'i kendisi yazıp
`api`'yi yeniden başlatıyor; adres elle takip edilmiyor.

**Bu kararın ortaya çıkardığı gerçek arıza** ve kalıcı düzeltmesi: `redirect_uris` listesinin
tek kaynağı `PUBLIC_URL`'di ve `upsertClient` listeyi üzerine yazıyor. `PUBLIC_URL` tünele
çevrildiği an bilgisayardan giriş "redirect_uri bu istemci için kayıtlı değil" diye kırıldı —
hata mesajı sebebi hiç söylemiyor. Artık `EXTRA_REDIRECT_URIS` var: geliştirmede
`localhost:8090` ve `localhost:5173` **her zaman** kayıtlı kalıyor, üretimde liste boş.
Boş dize "verilmedi" sayılıyor, çünkü compose tanımsız değişkeni boş geçiriyor ve `??`
buna düşmediği için ayarı compose'tan geçirmek varsayılanı sessizce silerdi.

**Bunun bedeli:** geliştirme ortamında `localhost`'a dönen iki redirect_uri kayıtlı duruyor.
Üretimde durmadığı ve açık istemcinin PKCE zorunluluğu kalktığı için kabul edildi.

## 30. Bildirimler e-postayla aynı olaydan beslenir; metin yazılırken üretilir

Site içi bildirim ve e-posta **aynı domain olayından** doğuyor: outbox'a yazılan olay
RabbitMQ'da iki ayrı kuyruğa düşüyor (`donanex.email`, `donanex.notifications`) ve her
kuyruğun kendi tüketicisi var. Tek kuyruğu iki tüketiciye paylaştırmak mesajları
BÖLERDİ — olayların yarısı e-postaya, yarısı zile giderdi. Ayrı kuyruk ayrıca kanalları
birbirinden yalıtıyor: SMTP çökmüşken zil çalışmayı sürdürüyor.

Kazancı şu: "e-posta gitti ama zilde yok" (ya da tersi) durumu yapısal olarak oluşmuyor.
Entegrasyon testi iki kanalı birlikte doğruluyor.

**Metin yazılırken üretiliyor, görüntülenirken değil.** Alternatifi olayı saklayıp her
açılışta metne çevirmekti; o zaman bir yıl önceki bildirimin metni bugünün koduna göre
değişirdi ve kullanıcı "bana bu yazmamıştı" derdi. Bedeli: metin düzeltmesi eski satırlara
yansımıyor.

**Alıcı tek eksende:** `scope` + `scope_id` (`user` / `store` / `admin`). Polimorfik olduğu
için yabancı anahtar konulamıyor — bedeli bu. Karşılığında tek indeks, tek sorgu biçimi ve
yeni alıcı türü için şema değişikliği gerekmemesi var. Bugün hiçbir akış kullanıcıyı ya da
mağazayı silmiyor (ikisi de durum alanıyla pasifleşiyor), bu yüzden eksik yabancı anahtar
şu an tutarsızlık üretmiyor.

**Tekilleştirme kuyruk yüzünden şart.** Teslim en-az-bir-kez: tüketici işledikten sonra onay
gönderemezse mesaj yeniden gelir. `(source_event_id, scope, scope_id)` üzerinde `UNIQUE …
NULLS NOT DISTINCT` kısmi indeksi var; `NULLS NOT DISTINCT` olmadan yönetim bildirimleri
(scope_id NULL) hiç tekilleşmezdi, çünkü PostgreSQL iki NULL'u varsayılan olarak farklı sayar.

**Gerçek zamanlı iletim: Redis yayınla/abone ol + SSE.** Bildirimi worker yazıyor, tarayıcıya
iten açık bağlantı API sürecinde duruyor; iki süreci Redis kanalı bağlıyor. API süreç başına
TEK abonelik kuruyor ve açık bağlantılara alıcı anahtarına göre dağıtıyor. Redis yoksa akış
ucu 503 dönüyor ve istemci dakikalık yoklamaya düşüyor — sessizce boş bir bağlantı açmak,
istemciyi "çalışıyor" sanıp hiç yoklamamaya iterdi.

İstemci tarafında `EventSource` değil `fetch` kullanılıyor: `EventSource` başlık eklemeye
izin vermiyor, erişim jetonu ise `Authorization` başlığında taşınıyor (bellekte durur,
çereze yazılmaz). Jetonu adrese koymak sunucu günlüklerine ve `Referer` başlığına jeton
düşürmek olurdu. Bedeli: yeniden bağlanmayı elle yazmak.

**Arayüzde yakalanan tuzak:** panel önce telefonda aşağıdan açılan bir tabaka olarak
yazıldı ve çalışmadı. Zil, `backdrop-blur` taşıyan yapışkan başlığın içinde duruyor; arka
plan süzgeci olan bir öğe içindeki `position: fixed` öğeler için yeni bir kapsayıcı blok
kuruyor, yani tabaka ekranın altına değil **başlığın** altına yapışıyordu. Panel her boyutta
açılır kutuya çevrildi; sarmalayıcı telefonda `static` (kapsayıcı başlık olsun, panel
sayfanın kenar boşluğuna hizalansın), `sm`'den sonra `relative` (zile hizalansın).

## 31. Panel: koyu kenar menü, elle çizilmiş grafik, uydurulmayan eğilim

Panelin görünüşü için örnek alınan şey Mosaic-lite: **koyu kenar menü, açık içerik
alanı**. Koyu menü içeriği çerçeveliyor ve gözün ilk gittiği yeri (asıl iş alanı) açık
bırakıyor. Menü `night` belirteçlerini kullanıyor; bunlar iki temada da aynı kalan
yüzeyler için tanımlı, yani koyu temada ters çevrilip beyaza dönmüyorlar.

**Grafik kütüphanesi eklenmedi.** Tek bir grafik türü için Chart.js ~200 KB paket, kendi
renk/yazı tipi sistemi ve koyu temada ayrıca ayarlanacak renkler demekti.
`CizgiGrafik.vue` elle çizilmiş SVG: renkleri tema değişkenlerinden okuyor, yani açık/koyu
geçişinde kendiliğinden doğru.

İki ayrıntı ölçümle çıktı:

- SVG yatayda esniyor (`preserveAspectRatio="none"`), bu da çizgi kalınlığını bozardı.
  `vector-effect="non-scaling-stroke"` kalınlığı her genişlikte sabit tutuyor.
- **Yazı SVG'nin içinde değil.** Esneme metni de bozardı; eksen etiketleri altta normal
  HTML. Etiketler iki kademeli: masaüstünde ikisinde biri, telefonda dörtte biri. Telefon
  kademesinde son etiketin komşusu eleniyor — onsuz 12. ve 13. gün üst üste biniyordu
  (sütun 22px, etiket 34px).

**Eğilim (trend) rozeti uydurulmuyor.** Son 7 gün / önceki 7 gün karşılaştırması AYRI BİR
SORGU DEĞİL, panonun zaten döndürdüğü on dört günlük serinin içinden hesaplanıyor. Önceki
hafta sıfırsa rozet HİÇ çizilmiyor: sıfırdan artışın yüzdesi tanımsızdır ve "%100 artış"
diye yazılsaydı yeni açılmış her mağazanın panelinde yanıltıcı biçimde parlardı.

**Seride boş günler var.** `generate_series` ile önce günler üretiliyor, veri sola
ekleniyor. Yalnızca var olan satırlar gruplansaydı sipariş alınmayan günler listeden düşer
ve grafik takvim boyunca değil "hareket olan günler" boyunca uzardı — iki sakin hafta,
yoğun bir hafta gibi görünürdü. Gün sınırı Europe/Istanbul'a göre: sunucu UTC çalışıyor ve
saat 02:00'de verilen sipariş UTC'de önceki güne düşerdi. Mağaza serisi PAKET üzerinden
sayılıyor, sipariş üzerinden değil: bir sipariş birden çok mağazaya bölünebiliyor.

**Gösterge kutuları tıklanabilir.** "4 onay bekleyen mağaza" yazan bir kutuya basmak o
listeye gitmenin en doğal yolu; önceden sayıyı görüp menüden ilgili sayfayı aramak
gerekiyordu. Süzgeç adres çubuğundan geçiyor (`?durum=pending_payment`), böylece bağlantı
paylaşılabilir kalıyor.

**Emoji kaldırıldı.** Panel menüsü, boş durum kutuları ve kenar menü emoji kullanıyordu
(📊 🏪 👥 📦 💬 ⚙️). Vitrin için daha önce yazılan gerekçe panel için de geçerliydi: emoji
her işletim sisteminde başka çiziliyor ve renk almıyor — koyu kenar menüde gri yazının
yanında rengarenk duruyorlardı. Hepsi `AppIcon` çizimlerine geçti.

## 32. Adreslerde UUID yok: mağaza kısa adı, sipariş numarası

Vitrin adresleri zaten okunurdu (`/urunler/teknoloji-deposu/msi-rtx-4060`). Kötü olan
PANEL ve HESAP adresleriydi; hepsinin ortak sebebi aynıydı: **UUID**.

```text
önce   /magaza/671907fe-7860-41a2-8915-f669f513bb38/siparisler/9b2c…
sonra  /magaza/teknoloji-deposu/siparisler/PZ-2026-001005
```

**Mağaza kısa adı istemcide çözülüyor, sunucuda değil.** API mağazayı hâlâ kimliğiyle
tanıyor; çeviriyi `lib/magaza.js` yapıyor ve bunun için ek istek atmıyor — kişinin
mağazaları kısa adlarıyla birlikte zaten `/api/me` yanıtında geliyor.

Alternatif, API'nin de kısa adı kabul etmesiydi: `/api/stores/:storeId` ucuna bir çözümleme
ara katmanı konur ve ön uç hiç değişmezdi. Seçilmedi, çünkü o ara katman **yetki
denetiminin önüne** girerdi: her panel isteği, izin sorulmadan önce fazladan bir sorgu
çalıştırırdı. Kozmetik bir kazanç için sistemin en hassas yoluna dokunmak doğru değil.

**Sipariş numarası sunucuda çözülüyor**, çünkü numara ile kimlik arasındaki bağ yalnızca
veritabanında var. Okuma uçları artık ikisini de kabul ediyor (`domain/ordering/
orderReference`): hangi sütunla eşleşileceği SQL'e açıkça iletiliyor. Tek alanda taşıyıp
"önce uuid'ye çevirmeyi dene" deseydik, numara biçimindeki metin uuid'ye çevrilirken
veritabanı hata fırlatır, kullanıcı 500 görürdü.

Numara deseni DAR: `PZ-<yıl>-<6 hane>`. Serbest metni numara sayıp veritabanına göndermek,
adres çubuğuna yazılan her şeyin sorguya dönmesi demekti; biçim denetimi sorgudan önce
çalışıp 400 dönüyor.

**Sahiplik denetimi değişmedi.** Sipariş numarası sıralı, yani tahmin edilebilir. Bu yüzden
numara yalnızca "hangi kayıt" sorusunu yanıtlıyor; "senin mi" sorusunu hâlâ kullanıcı
kimliği ya da mağaza kapsamı yanıtlıyor ve "yok" ile "senin değil" aynı yanıtı veriyor.

**Eski bağlantılar kırılmadı.** Gönderilmiş e-postalarda, bildirimlerde ve kayıtlı
sekmelerde UUID'li adresler var. Okuma uçları kimliği kabul etmeyi sürdürüyor; yönlendirici
ise panel adresindeki kimliği kısa ada çevirip adres çubuğunu `replace` ile düzeltiyor —
`push` olsaydı geri tuşu kullanıcıyı eski adrese atar, o da tekrar buraya yönlenir ve geri
tuşu çalışmaz hâle gelirdi.

**İptal gibi komutlar hâlâ yalnızca kimlik alıyor.** Okuma ucunun girdisi geniş olabilir;
geri alınamaz bir işlemin girdisi dar olmalı. Arayüz iptal isteğini adresteki değerle değil,
yüklediği siparişin kimliğiyle gönderiyor.

**Değişmeyen iki adres:** `/odeme/:orderId` (ödeme sayfasına yalnızca yönlendirmeyle
gelinir, elle yazılmaz ya da paylaşılmaz) ve ürün düzenleme `/urunler/:productId` (ürün adı
değişince kısa ad da değişir ve kayıtlı bağlantı kırılırdı).

**Emoji tamamen kalktı.** Panel menüsünden sonra hesap menüsü, boş durum kutuları, kargo
rozetleri ve "bulunamadı" sayfası da `AppIcon` çizimlerine geçti — emoji her işletim
sisteminde başka çiziliyor ve renk almıyor.

## 33. Talep önceliği ve Türkçe tam metin arama

**Önceliği talebi açan seçemiyor.** Dört kademe var (acil, yüksek, normal, düşük) ve yeni
talep her zaman "normal" başlıyor; kademeyi talebe bakan ekip veriyor. Aciliyet müşteriye
sorulsaydı herkes "acil" derdi ve alan hiçbir şey söylemezdi.

Dörtten fazla kademe konmadı: "yüksek" ile "çok yüksek" arasındaki farkı kimse tutarlı
uygulamıyor ve sıralama anlamını yitiriyor.

**Öncelik gönderilmediğinde korunuyor.** Yanıt formu durumu her zaman, önceliği her zaman
göndermiyor; eksik gelen alan `COALESCE($2, priority)` ile olduğu gibi kalıyor. Varsayılan
"normal" olsaydı, yalnızca durum güncelleyen bir istek acil bir talebi sessizce normale
düşürürdü.

**Sıralama: önce durum, sonra öncelik, sonra tarih.** Yanıtlanmış bir talep, acil bile olsa
sırada bekleyenin önüne geçmiyor. Öncelik metin olduğu için alfabetik sırası yanlış
(high < low < normal < urgent); sıra `CASE` ile sayıya çevriliyor ve göçteki indeks AYNI
ifadeyi taşıyor, yoksa her sıralama tabloyu tarardı.

**Arama: PostgreSQL tam metin, `turkish` yapılandırmasıyla.** Konu (ağırlık A) ve mesaj
(B) üretilmiş bir `tsvector` sütununda duruyor, GIN ile indeksli. Üretilmiş sütun seçildi,
tetikleyici değil: tetikleyiciyi atlayan tek bir toplu güncelleme indeksi sessizce
eskitirdi.

Kazanç ölçüldü: "kargolar" araması "Kargom gecikti", "Kargo ne zaman çıkar?" ve mesajında
"Kargodan" geçen talebi birlikte buluyor. ILIKE ile üçü de kaçardı.

**Kök bulucunun sınırı kayıt altında.** Türkçe çözümleyici isimlerde iyi, fiil çekimlerinde
değil: "gecikti" ile "gecikiyor" ayrı kelime sayılıyor. Bu bir hata değil, kullanılan
sözlüğün kapsamı — entegrasyon testi bunu açıkça sınıyor ki ileride biri "arama bozuk"
diye uğraşmasın.

**`websearch_to_tsquery` seçildi, `to_tsquery` değil:** kullanıcının yazdığı serbest metni
olduğu gibi alıyor ve bozuk girdide HATA FIRLATMIYOR. `to_tsquery` "kargo &" gibi yarım bir
ifadede sorguyu düşürürdü — arama kutusuna yazarken bu durum her tuşta oluşur. Kelimeler
VE ile birleşiyor: yazdıkça sonuç daralıyor.

Talep numarası (DT-000123) yazıldığında tam metne hiç gidilmiyor, doğrudan eşleşiyor:
numara kelime olarak parçalanıp beklenmedik taleplerle eşleşebilirdi.

**Tanınmayan süzgeç sessizce yok sayılmıyor, 400 dönüyor.** Yok sayılsaydı yazım hatası
olan bir süzgeç "süzülmemiş liste" gibi görünür ve kullanıcı yanlış veriye bakardı.

**Yan panel artık xl'de yana geçiyor, lg'de değil.** Ölçüm: 1024px ekranda kenar menü ve
boşluklar düşünce liste sütununa 290px kalıyordu ve beş sütunlu tablo kendi içinde yatay
kayıyordu. Dar ekranda panel listenin altında açılıyor ve oraya kaydırılıyor — yoksa satıra
tıklayan kullanıcı hiçbir şey olmamış sanıyor.

## 34. Talep ekleri: herkese açık değil, tür baytlardan, sayı kilit altında

Destek talebine ekran görüntüsü, fatura ya da belge eklenebiliyor: PNG, JPEG, WebP ve PDF,
dosya başına en fazla 5 MB, talep başına en fazla 5 ek.

**Ekler ürün görselleri gibi herkese açık DEĞİL.** Görseller `/yuklenen/<ad>` adresinden
oturumsuz sunuluyor; ekler ise kişisel içerik taşıyor. Ayrı bir depoya
(`LocalAttachmentStorage`), yükleme klasörünün `ekler` alt klasörüne yazılıyorlar.
Görsel deposunun ad kalıbı `/` içeremediği için o uçtan alt klasöre ulaşmanın yolu yok;
her indirme, talebi görme yetkisi sorulan bir uçtan geçiyor. Entegrasyon testi bunu da
deniyor.

**Tür istemcinin beyanından değil, ilk baytlardan okunuyor.** "image/png" diye gelen bir
HTML dosyası imza tutmadığı için reddediliyor. SVG, HTML, Office belgeleri ve arşivler
bilinçli olarak dışarıda: ilk ikisi tarayıcıda betik çalıştırabilir, son ikisi içeriği
denetlenemeyen kaplar.

**Diskteki ad sunucuda üretiliyor ve istemciye hiç gönderilmiyor.** Kullanıcının verdiği
ad yalnızca ekranda ve indirme önerisinde görünüyor; yol parçaları ve kontrol karakterleri
temizleniyor — satır sonu sızsaydı indirme yanıtının başlıkları bölünebilirdi.

**İndirme `attachment` olarak veriliyor**, `nosniff`, `sandbox` ve `no-store` ile: dosya bu
sitenin bağlamında hiç açılmıyor, ara vekillerde kalmıyor. Ad RFC 5987 biçiminde taşınıyor,
"Görüntü_Şubat.png" bozulmadan iniyor.

**Erişim jetonu bellekte olduğu için `<a href>` ile indirilemiyor** — düz bağlantı jetonsuz
gider ve 401 alır. Dosya jetonla çekilip tarayıcıya geçici bir `blob:` adresiyle veriliyor.

**Ek sayısı talep KİLİTLENEREK sayılıyor** (`SELECT … FOR UPDATE`). Kilit olmasa aynı anda
gelen iki yükleme ikisi de "4 ek var" görüp sınırı aşabilirdi. Dosya transaction'dan önce
yazılmak zorunda (disk işlemi geri alınamıyor); kayıt yazılamazsa dosya açıkça siliniyor,
yoksa diskte hiçbir kayda bağlı olmayan dosyalar birikirdi.

**Misafir ek ekleyemiyor.** Ek, talep açıldıktan sonra ayrı bir istekle yükleniyor ve o uç
talebin sahibini soruyor. Misafirin talebi bir hesaba bağlı değil; misafire ek açmak, talep
numarasını bilen herkese dosya yükleme kapısı açmak olurdu. Kapatılmış talebe de müşteri ek
ekleyemiyor.

**nginx sınırı 3 MB'tan 6 MB'a çıktı.** Eskisi ürün görseli (2 MB) için ayarlıydı ve 4 MB'lık
bir PDF uygulamaya hiç ulaşamıyordu. Asıl sınır uygulamada; nginx'teki pay, kullanıcının kuru
bir 413 sayfası yerine Türkçe mesaj görmesi için.

## 35. "Son gelenler" yayın tarihine göre; tarih tetikleyiciyle

Ana sayfadaki liste `created_at`'e göre sıralanıyordu ve ürün formu varsayılan olarak **taslak**
açıyordu. Satıcı ürünü bugün taslak kaydedip yarın yayınlayınca ürün listenin ortasında
kalıyordu: kullanıcı "eklediğim ürün çıkmıyor" diye gördü.

Artık `products.published_at` var ve **ilk** etkinleşmede bir tetikleyici (`urun_yayin_tarihi`)
dolduruyor. Uygulamada değil veritabanında, çünkü durumu değiştiren yol tek değil (form, toplu
içe aktarma, yönetim): birinde unutulsa sessizce yanlış sıralanırdı. Yayından kaldırıp yeniden
yayınlamak tarihi **yenilemiyor** — yoksa satıcı ürünü aç-kapa yaparak listenin başına taşırdı.
Formun varsayılanı da "yayında" oldu.

## 36. Öneriler: tamamlayıcı kategori haritası, kategoriler dönüşümlü

"Bunları da alabilirsiniz" önerisi, sepetteki ürünle **aynı kategoriden** değil, onu tamamlayan
kategorilerden geliyor: mouse için mousepad, klavye, kulaklık, monitör — ikinci bir mouse değil.
Harita domain'de (`Complements.ts`) elle yazılmış bir tablo; satın alma verisinden öğrenmek bu
ölçekte (birkaç düzine ürün) gürültüden başka bir şey üretmezdi.

SQL'de `ROW_NUMBER() OVER (PARTITION BY kategori)` ile kategoriler **dönüşümlü** diziliyor:
önce her tamamlayıcı kategoriden bir ürün, sonra ikinciler. Böylece şeridin ilk ekranı tek bir
kategoriyle dolmuyor. Sepetteki ürünler, stokta olmayanlar ve kapalı mağazanın ürünleri
çıkarılıyor. Tamamlayıcı bulunamazsa (boş sepet, haritada olmayan kategori) genel bir karışık
liste dönüyor; yanıt hangisi olduğunu `basis` ile söylüyor. 60 saniye önbellekte.

## 37. Mağaza kategori ekleyebilir; aynı ad yeni kategori açmaz

Kategori listesi sabitti ve "RAM" satmak isteyen mağaza ürününü ekleyemiyordu. Ürün formundan
yeni kategori eklenebiliyor ama ekleme **bul-ya-da-oluştur**: kısa ada (`slug`) çevrilen ad
varsa mevcut kategori dönüyor (200), yoksa oluşuyor (201). İki mağaza "Ram" ve "RAM" yazınca iki
kategori olmuyor. Yetki ürün yazma yetkisiyle aynı (`catalog:product:write`); her ekleme denetim
kaydına düşüyor, gereksiz kategori yönetimden temizlenebilsin diye.

## 38. Yorum ve soru-cevap: bir kişi bir yorum, "Satın aldı" hesaplanır, kimlik gizli

- Bir kullanıcının bir ürüne **tek yorumu** var; yeniden yazınca güncelleniyor
  (`ON CONFLICT … DO UPDATE`, `xmax = 0` ile "yeni mi" ayırt ediliyor). Puan şişirilemiyor.
- **"Satın aldı" rozeti istemciden gelmiyor**; ödenmiş ve iptal edilmemiş bir siparişte ürün
  geçiyorsa sunucu koyuyor. Sıralamada önce bunlar, sonra fotoğraflılar geliyor.
- Mağaza kendi ürününe yorum yazamıyor (409).
- Ad "Ayşe Y." biçiminde kısaltılıyor; yanıtta kullanıcı kimliği yok.
- Fotoğraflar yorumdan **sonra** ayrı istekle yükleniyor (en fazla 3, kilit altında sayılıyor).
  Yorumu yazan dışında kimse fotoğraf ekleyemiyor. Dosya transaction'dan önce yazılıyor;
  kayıt başarısız olursa siliniyor.
- Soruyu giriş yapmış herkes soruyor; **yanıtı satıcı** (o mağazada `support:respond`) ya da
  yönetim veriyor ve yanıtın altında kişi değil mağaza adı görünüyor. Soru mağazaya, yanıt soru
  sahibine bildirim + e-posta olarak gidiyor — mevcut outbox zincirinden, yeni bir kanal açmadan.

## 39. Girişte e-posta kodu; "bu cihazı hatırla" isteğe bağlı

Parola doğruysa oturum **hemen açılmıyor**; e-postaya 6 haneli kod gidiyor, oturum kod girilince
açılıyor. Kararlar:

- **Kod yalnızca parola doğruysa gidiyor.** Aksi halde parolayı bilmeyen biri başkasının
  kutusunu kodla doldurabilirdi; yanlış parola yine aynı "e-posta veya parola hatalı" mesajını
  alıyor, hesap varlığı sızmıyor.
- 6 hane = 10^6 olasılık; bu yüzden **deneme sayılıyor**: 5 yanlışta kod ölüyor, süre 10 dakika.
  Yeniden gönderme 30 saniyede bir ve giriş başına en fazla 5 kez — yeniden göndererek deneme
  hakkını sonsuza kadar tazelemek mümkün değil (en çok 25 deneme).
- Sayaç işlemin **içinde** artıyor, hata işlemin **dışında** atılıyor. Hata içeride atılsaydı geri
  alma sayacı da geri alırdı ve kod sınırsız denenebilirdi (yetkilendirme kodunun tüketilme
  sırasındaki tuzağın aynısı).
- Kodun kendisi saklanmıyor; HMAC özeti, içine kodun kimliği karıştırılarak. Açık kod yalnızca
  outbox olayıyla e-posta tüketicisine gidiyor (parola sıfırlama bağlantısı da böyle).
  E-postanın **konusunda kod yok**: telefon kilit ekranı konuyu gösteriyor.
- **"Bu cihazı 30 gün hatırla"**: HttpOnly çerezde rastgele jeton, yolu yalnızca `/api/auth`.
  Parolanın yerini tutmuyor, yalnız kod adımını atlatıyor; **başka kullanıcı için geçmiyor**
  (paylaşılan bilgisayar). Parola değişince, sıfırlanınca ve hesap askıya alınınca o kişinin
  bütün güvenilen cihazları siliniyor.
- Kayıt akışında kod yok: e-posta zaten doğrulama bağlantısıyla ayrıca doğrulanıyor.

Demoda kodlar Mailpit'e düşüyor (`http://localhost:8093`); gerçek SMTP tanımlıysa gerçek
kutuya gidiyor.

## 40. Telefon uygulaması aynı API'yi kullanır; farklar istemci kimliğine bağlı

Donanex Mobil (Expo) ayrı bir arka uç istemiyor; web'le aynı uçları kullanıyor. Telefonun
tarayıcıdan farkı üç yerde, üçü de sunucuda dar tutuldu:

- **`donanex-mobil` OAuth istemcisi**: açık istemci, PKCE zorunlu, yalnız `shop` kapsamı
  (mağaza/yönetim web'de). Dönüş adresi `donanexmobil://giris` hiç açılmıyor; uygulama kodu
  yanıttaki adresten okuyor.
- **`/oauth/authorize` JSON**: React Native fetch 302'yi kendisi izliyor ve `Location`'ı
  okutmuyor. `Accept: application/json` gönderene aynı adres gövdede veriliyor — yeni bilgi
  açılmıyor, `Location`'daki ne ise o.
- **Yenileme jetonu gövdede, yalnız mobile**: telefonda çerez kavanozu güvenilir değil; jeton
  cihazın şifreli deposunda (Keychain/Keystore) tutuluyor. Karar `client_id`'ye bağlı ve kod
  ile jetonun o istemciye ait olduğu `ExchangeToken`'da zaten doğrulanıyor; web istemcisinin
  jetonu hiçbir koşulda gövdeye düşmüyor (test var).
- **Misafir sepeti `X-Sepet` başlığı**: çerez yoksa okunuyor, UUID biçimi şart; gizliliği
  çerezdekiyle aynı.

## 41. Giriş sayfasına göreli yönlendirme

`/oauth/authorize` giriş gerektiğinde `${PUBLIC_URL}/giris` yerine `/giris`'e gönderiyor.
`PUBLIC_URL` bir tünel adresiyken tünel ölünce bilgisayardan da giriş yapılamıyor, kullanıcı
"Bağlantı yok" görüyordu. Göreli adresle kullanıcı geldiği adreste kalıyor; PKCE doğrulayıcısı
da başladığı adresin deposunda olduğu için zaten orada kalması gerekiyordu. `PUBLIC_URL`
jetonların `iss` alanı ve e-posta bağlantıları için kullanılmaya devam ediyor.

## 42. `prompt=login`

OIDC'nin standart parametresi: açık tarayıcı oturumu olsa da kimlik yeniden soruluyor. Telefon
uygulaması her girişte gönderiyor. Sebep bir hataydı: oturum açıkken sunucu kodu doğrudan
veriyor, parola/kod adımı hiç çalışmıyordu — misafir sepeti yalnızca o adımda hesaba
taşındığından sepet sessizce kayboluyordu.

## 43. Hızlı tünel kendini yeniliyor

Cloudflare'in hızlı tüneli bağlantı bir an kopunca siliniyor ve cloudflared ölü tünele sonsuza
dek bağlanmaya çalışıyor. `scripts/tunel.js` artık bunu iki yoldan yakalıyor: günlükteki
"Tunnel not found" ve 30 sn'lik yoklama (Cloudflare'in 530'u ya da adın DNS'ten kalkması;
DNS hatası ancak adres bir kez yanıt verdikten sonra sayılıyor, yoksa yeni tünel kendi DNS
kaydı yayılmadan kendini öldürürdü). Yeni tünel açılıyor ve `PUBLIC_URL` güncelleniyor.
Kalıcı çözüm adlandırılmış bir tünel (sabit alan adı); hesap gerektirdiği için şimdilik yok.

## 44. Oturum açıkken kalmış misafir sepeti taşınır

Misafir sepeti giriş adımında (parola, kod, kayıt) hesaba taşınıyordu. Giriş bu adımdan
geçmediğinde — tarayıcıda açık oturum varken yetkilendirme sessizce tamamlanınca — misafirken
eklenen ürünler kayboluyordu. Sepet uçları artık oturum açık bir istekte misafir sepeti
çerezini görünce sepeti kullanıcıya taşıyor (`AdoptGuestCart`) ve çerezi siliyor. Başka
bir kullanıcıya bağlanmış sepet taşınmıyor; aynı sepet iki kez taşınmıyor (test var).

## 45. Giriş sayfası geçmişe adım bırakmaz; süresi dolan istek işlemden önce yakalanır

"Giriş yap" önce `/giris`'i açıyor, sayfa da `/oauth/authorize`'a gidiyordu. `/giris` geçmişte
kalınca geri tuşu oraya dönüyor, sayfa akışı yeniden başlatıp kullanıcıyı tekrar ileri atıyordu;
tarayıcı sayfayı geri/ileri önbelleğinden açınca da "Giriş ekranı hazırlanıyor…"da takılıyordu.
Artık akış `location.replace` ile başlıyor (geri tuşu girişten önceki sayfaya gidiyor), önbellekten
açılan giriş sayfası kendini yeniliyor, oturum açıkken giriş sayfasına dönülürse form gösterilmiyor.

Bekleyen yetkilendirme isteği 15 dakika yaşıyor. Süre ancak oturum AÇILDIKTAN sonra fark ediliyordu:
kayıtta hesap oluşmuş ama kullanıcı hata görmüş, tekrar deneyince "bu e-posta kayıtlı" denmişti.
`/api/auth/sign-in`, `/sign-in/verify` ve `/register` artık isteği işlemden önce denetliyor;
süresi dolmuşsa hiçbir şey yapılmadan 404 ve `details.reason = "auth_request_expired"` dönüyor.
Web ve telefon bunu görünce yeni istek açıp aynı işlemi bir kez tekrarlıyor (web: `Accept:
application/json` ile `/oauth/authorize`, adres çubuğu sessizce güncelleniyor). Kullanıcı formu
baştan doldurmuyor.

## 46. Markalar mağaza tarafından eklenebilir (bul ya da oluştur)

Markalar yalnızca demo verisinden geliyordu. Listede olmayan markanın ürünü (ör. Kingston) markasız
kalıyor, ürün sayfasında marka bağlantısı çıkmıyordu; ürün formu da vitrin listesini kullandığı
için satışta ürünü olmayan marka seçilemiyordu. Kategorilerdeki çözüm (37) markalara da uygulandı:
ürün formunda "Yeni marka ekle", CSV'de `marka` sütunu. Kısa ad addan türetiliyor; aynı kısa adla
marka varsa yenisi açılmıyor. Kategoriden farkı: CSV'de bilinmeyen kategori içe aktarmayı
durdururken bilinmeyen marka AÇILIYOR — kategori vitrinin iskeleti, yanlış yazılırsa ürün
kaybolur; marka ise üreticinin adı. Mağazanın açtığı marka onaysız başlıyor; boş marka vitrine
çıkmıyor.

## 47. Paket durum ve kargo uçları sipariş numarasını da kabul eder

Mağaza panelinde sipariş ayrıntısı okunur adresle açılıyor (`/magaza/:slug/siparisler/PZ-2026-001007`)
ve ayrıntı sorgusu hem paket kimliğini hem sipariş numarasını kabul ediyordu. Ama "Hazırlanıyor",
"İptal edildi" ve "Kargo bilgilerini kaydet" düğmeleri de adresteki numarayı gönderiyordu; durum ve
kargo komutları yalnızca UUID kabul ettiği için üçü de "Paket numarası geçersiz" ile düşüyordu.
Testler API'yi UUID ile çağırdığından yakalanmamıştı.

Düzeltme iki katmanda: komutlar ayrıntı sorgusuyla aynı `orderReference` kuralını kullanıyor
(bir siparişte her mağazanın tek paketi var, `UNIQUE(order_id, store_id)`, numara tek pakete
çözülüyor; mağaza kimliği sorgunun parçası, başka mağazanın paketi bulunamıyor) ve panel değişiklik
isteklerini asıl anahtar olan paket kimliğiyle gönderiyor. Regresyon testi numarayla hazırlama,
kargo, iptal, çift iptalde tek stok iadesi ve mağazalar arası erişimi kapsıyor.

## 48. Çift sipariş yok; fiyat değişirse yeniden onay; satırda stok kodu

**Yarış durumu.** Sipariş verirken sepet satırları kilitsiz okunuyordu; ürün kilidi yalnızca sırayı
belirliyordu. Çift tıklamada ikinci istek, birincinin sepeti "dönüştürüldü" işaretlemesinden sonra
elindeki eski satırlarla İKİNCİ bir sipariş açabiliyordu. Sepet satırı artık işlemin başında
`FOR UPDATE` ile kilitleniyor; ikinci istek kilidi bekliyor, sepeti dönüştürülmüş bulup `409`
alıyor. Test: aynı sepetten eşzamanlı iki istek → tek sipariş, stok bir kez düşüyor.

**Idempotency-Key.** Ağ koptu, yanıt gelmedi, istemci tekrar denedi: aynı anahtarla ilk yanıt dönüyor
(önbellekte 15 dk, anahtarın özeti). Anahtar alıcıya bağlı; misafirde sepet çerezine bağlanamıyor
çünkü ilk yanıt çerezi siliyor, iletişim e-postası kullanılıyor. Web ve telefon her sipariş denemesi
için rastgele anahtar gönderiyor.

**Fiyat onayı.** İstemci ekrandaki toplamı gönderiyor; satıcı fiyatı arada değiştirdiyse sipariş
açılmıyor, yeni toplam dönüyor, kullanıcı görüp yeniden onaylıyor. Alan isteğe bağlı (eski
istemciler etkilenmiyor).

**Stok kodu.** Sipariş satırı ad, görsel ve fiyatın yanında stok kodunu da o anki haliyle saklıyor
(migration 010, yalnız sütun ekleme; eski satırlar boş kalıyor, uydurulmuyor).

**CI.** GitHub Actions: tip kontrolü, `npm audit` (üretim, yüksek ve üstü), bütün testler
(yereldeki docker-compose.test.yml), arayüz derlemesi; CodeQL güvenlik analizi; Dependabot haftalık
öneri (test dalına PR, kendisi birleştirmiyor). İş akışları yalnızca `contents: read` yetkisiyle
çalışıyor.

## 49. Passkey (WebAuthn) ile giriş

**Ne:** Parola ve e-posta kodu olmadan, cihazın kendi doğrulamasıyla (Touch ID, Face ID, Windows
Hello, Android parmak izi, cihaz PIN'i) giriş. Bir hesaba birden çok passkey (her cihaz ayrı;
en fazla 10). Profilde ekleme, adlandırma, silme. Parola + kod girişi değişmeden açık kalıyor;
passkey desteklemeyen tarayıcıda düğme hiç görünmüyor.

**Kütüphane:** `@simplewebauthn/server` ve `@simplewebauthn/browser` (13.x). Kriptografi (imza,
COSE anahtar, CBOR, attestation) kütüphanede, biz yazmadık. `infrastructure/security/WebAuthnCeremony`
ince bir sarmalayıcı; application katmanı yalnızca `PasskeyCeremony` portunu görüyor.

**Güvenlik kararları:**
- `userVerification: "required"`: yalnızca dokunma yetmez, cihaz biyometri/PIN istemek zorunda.
  Passkey böylece tek başına iki etkenli (sahip olunan cihaz + biyometri/PIN); bu yüzden passkey
  girişinde e-posta kodu sorulmuyor.
- `residentKey: "required"`: kullanıcı adı yazılmıyor; giriş seçenekleri uç hangi e-postanın
  kayıtlı olduğunu ele vermiyor (`allowCredentials` boş).
- `attestation: "none"`: cihaz modeli/seri bilgisi istenmiyor (gereksiz kişisel veri).
- Challenge sunucuda üretiliyor, önbellekte 5 dk, **tek kullanımlık**: doğrulamada Redis
  `GETDEL` ile atomik alınıp siliniyor (iki eşzamanlı istek aynı challenge'ı kullanamaz).
- Origin ve RP ID: tören yalnızca sitenin kendi adreslerinden (PUBLIC_URL ve geliştirmedeki
  yerel adresler — giriş dönüşüyle aynı güven listesi) başlıyor; doğrulamada beklenen origin, RP ID
  ve challenge açıkça veriliyor; passkey kaydedildiği RP ID dışında kabul edilmiyor.
- İmza sayacı yalnızca ileri gidiyor; geri giderse (kopyalanmış anahtar) giriş reddediliyor.
- Veritabanında yalnızca kimlik, açık anahtar, sayaç ve cihaz türü; özel anahtar ve biyometrik
  veri sunucuya hiç gelmiyor. Açık anahtar API'den bile dışarı verilmiyor.
- Bütün başarısız girişler aynı mesajı veriyor (hangi adımın tuttuğu sızmıyor); başarısız
  doğrulama denetim kaydına yazılıyor. Askıya alınmış hesap passkey'le de giremiyor.
- Passkey eklenip silinince hesap sahibine e-posta ve bildirim gidiyor.

**Testler:** Gerçek bir cihaz yerine testte bir **sanal doğrulayıcı** (P-256 anahtar, CBOR/COSE,
ECDSA imza) kullanılıyor; doğrulamayı gerçek kütüphane yapıyor. Sınanan: kayıt, listeleme,
kodsuz giriş + bekleyen yetkilendirmenin tamamlanması, tekrar saldırısı, sahte site (oltalama),
sayaç geri gidişi, biyometri/PIN yapmayan cihaz, başkasının passkey'ini adlandırma/silme,
askıya alınmış hesap, silinen passkey.

**Kapsam dışı:** Telefon uygulaması (Expo Go) passkey'i desteklemiyor — yerel modül ve alan adı
ilişkilendirmesi (associated domains) ister; telefonda parola + kod girişi sürüyor. Üretimde
WebAuthn HTTPS ister (localhost hariç).

## 50. Güvenlik merkezi: oturumlar, uzaktan kapatma, yeni cihaz bildirimi, güvenlik puanı

**Uzaktan oturum kapatma gerçekten hemen etkili.** Erişim jetonu 15 dk yaşıyor ve oturum kimliğini
(`sid`) taşıyor. Önceden tek bir oturumu kapatmak yalnızca yenilemeyi engellerdi; elindeki jeton
15 dk daha geçerli kalırdı. Kapatılan oturum için önbelleğe jeton ömrü kadar bir "kapatıldı"
işareti yazılıyor; kimlik doğrulama ara katmanı bu işareti görünce isteği `401` ile reddediyor.
Üç adım birlikte: oturum kapanıyor (sessiz giriş olmaz), ona bağlı yenileme jetonları iptal
(yeni jeton alınamaz), elindeki jeton işaretle reddediliyor. "Diğerlerini kapat" mevcut cihazı
oturumda bırakıyor. Kullanıcı yalnızca kendi oturumunu kapatabiliyor (başkasınınki `404`).

**Yeni cihazdan giriş bildirimi.** Hesapta daha önce oturum açılmış ama bu tarayıcı/uygulamayla
hiç açılmamışsa sahibine e-posta ve bildirim gidiyor. İlk giriş muaf. Cihaz tanıma için yalnızca
tarayıcı bilgisi kullanılıyor; parmak izi çıkarılmıyor, ek kişisel veri toplanmıyor.

**Güvenlik puanı (0–100) yalnızca gerçek kontrollere dayanıyor** (`domain/identity/SecurityScore`):
passkey 40, e-posta doğrulandı 20, son 30 günde kilitlenme/başarısız passkey yok 15, açık oturum
≤ 5 15, hatırlanan cihaz ≤ 3 10. Yapay zekâ ya da tahmin yok; parolanın gücü ölçülmüyor (parola
saklanmıyor). Her geçmeyen kontrol arayüzde öneri olarak çıkıyor. Birim testleri ağırlıkları ve
sınırları sabitliyor.

**Son güvenlik olayları** denetim kaydından okunuyor (giriş ve yöntemi, parola, passkey,
kilitlenme, oturum kapatma, hatırlanan cihazlar); kayıtlarda parola, kod ya da jeton yok.

**Kapsam dışı (bilerek):** "Yapay zekâ ile tehdit algılama" ve yönetici güvenlik paneli ayrı bir
iş. Kural tabanlı sinyaller (başarısız denemeler, yeni cihaz) bu fazın verisiyle zaten var;
yapay zekâ kimlik doğrulamanın yerine geçmeyecek, yalnızca inceleme desteği olacak.

## 51. Stok defteri veritabanı tetikleyicisiyle yazılır

**Sorun:** stok sipariş, iptal, iade, garanti değişimi, form ve CSV ile değişiyor; "bu ürünün
stoğu neden 7" sorusunun cevabı yoktu.

**Karar:** hareketi uygulama değil, `products.stock` üzerindeki tetikleyici yazar. Uygulama
yalnızca nedeni transaction'a özel bir ayarla bildirir. Böylece unutulan bir çağrı yeri hareketi
kaybetmez, en kötü ihtimalle `unspecified` nedenle yazılır; entegrasyon testi bu nedenin hiç
oluşmadığını ve her ürünün defter toplamının stoğa eşit olduğunu denetler. Defter yalnızca
eklenebilir; düzeltme ters yönde yeni bir hareketle yapılır.

**Bedel:** iş kuralı kısmen SQL'de; tetikleyici göç dosyasında belgelenmiş ve testle korunuyor.

## 52. Kupon mağazanın; indirim satıra dağıtılır

**Sorun:** kampanya/kupon isteniyordu, ama komisyon ve hakediş oranları henüz kararlaştırılmadı.
Platformun karşıladığı bir indirim hakediş hesabını bilinmeyen bir orana bağlardı.

**Karar:** kupon mağaza kuponu: indirimi kuponu açan mağaza karşılar ve yalnızca o mağazanın
paketine uygulanır; siparişte tek kupon. Kurallar domain'de (`Coupon.ts`), denetim sipariş
transaction'ında kupon satırı kilitlenerek yapılır. İndirim paketin satırlarına orantılı
dağıtılır (en büyük kalan yöntemi; toplam tam tutar eder) ve sipariş anında saklanır. İade,
satırın ödenen birim fiyatından yapılır (birim payı yukarı yuvarlanarak düşülür: kısmi iadelerin
toplamı ödenen tutarı aşamaz). Mağaza cirosu net tutardan sayılır.

**Kapsam dışı:** platform kuponu, kupon üst üste kullanma, kategori/ürün bazlı kupon. Platform
kuponu komisyon kararından sonra ayrı bir defter kaydıyla eklenebilir.

## 53. Alış fiyatı ürün satırında değil, mal kabul kaleminde

**Sorun:** depo/tedarik isteniyordu: mal kabul, tedarikçi, alış fiyatı geçmişi.

**Karar:** ürüne "maliyet" sütunu eklenmedi. Alış fiyatı yalnızca değiştirilemez mal kabul
kalemlerinde durur; son ve ortalama alış oradan hesaplanır. Böylece maliyet vitrin sorgularına
yanlışlıkla sızamaz ve geçmiş hiçbir zaman üzerine yazılmaz. Kabul stoğu artırır; neden stok
defterine kabul numarasıyla düşer. Mal kabulü depo işi sayıldığı için ürün düzenleme yetkisi
(çalışan dahil) yeterli.

**Kapsam dışı:** depolar arası transfer (tek depo), tedarikçi faturasının muhasebeleşmesi,
satın alma siparişi. Tedarikçi iletişim bilgisi (kişisel veri olabilir) bilerek tutulmuyor.

## 54. Kişisel veri dökümü var, hesap silme yok

**Sorun:** KVKK veri envanteri, export ve silme akışları isteniyordu; ancak yasal uyum garantisi
verilmemesi ve hukuki kararın kullanıcıda kalması da isteniyor.

**Karar:** kişinin kendi verisine erişimi için teknik araç eklendi: Ayarlar → Verilerim, makine
tarafından okunabilir JSON döküm. Şifreli alanlar çözülür; parola, belirteç ve anahtar özetleri
bilerek dışarıda kalır (kişiye bilgi vermez, yalnızca saldırgana yarar). İndirme sınırlı (15
dakikada 5) ve denetime yazılır, kişinin güvenlik geçmişinde görünür.

**Kapsam dışı:** hesap silme ve anonimleştirme. Siparişler mali kayıt; kaç yıl saklanacağı ve
hangi alanların anonimleştirileceği hukuki bir karar. Misafir siparişleri (hesaba bağlı değil)
dökümde yer almaz: e-posta eşleşmesi sahipliği kanıtlamaz.

## 55. Ödenmiş paket iptalinde iade kaydı; geçmiş kayıtlar raporla görünür

**Sorun:** mutabakat raporu için kayıtlar incelenirken bir hata çıktı: ödemesi alınmış siparişin
paketi (mağaza ya da müşteri tarafından) iptal edildiğinde para iadesi kaydı yazılmıyordu. Para
alınmış, paket iptal olmuş, ama defterde iade yok.

**Karar:** paket durumunu değiştiren tek servis (`changePackageStatus`) ödenmiş siparişte iptal
edilen paket için ödenen tutarın (indirim düşülmüş) kalanını `cancellation` türünde, aynı
transaction'da yazar. Geçmiş kayıtlar **geriye dönük düzeltilmedi**: mevcut sipariş verisini
değiştiren onarım işletme onayı ister. Mutabakat raporu bunları `missing_refund` olarak listeler.

**Mutabakat:** mağaza (sahip) ve platform (yönetici) için günlük rapor ve tutarsızlık denetimleri.
Satış günü başarılı ödemenin günü. Komisyon ve hakediş tanımlı olmadığı için tutarlar komisyon
öncesidir; oranlar kararlaştırılınca rapora hakediş sütunu eklenir.

## 56. Risk puanı kural tabanlı, açıklanabilir ve otomatik işlem yapmaz

**Sorun:** dolandırıcılık/risk puanı isteniyordu, ama "yapay zekâ tek başına hesabı kapatmasın
veya ödemeyi kesin reddetmesin; açıklanabilir sinyal, yanlış pozitif incelemesi ve insan kararı
olsun" koşuluyla.

**Karar:** puan domain'de saf bir fonksiyon (`RiskScore.assessRisk`): her puan hangi sinyalden
geldiğini söyleyen satırların toplamı. Sinyaller siparişin verildiği ana göre sayılır, puan
saklanmaz; aynı sipariş her bakışta aynı açıklamayı verir. Yönetici "meşru" ya da gerekçeli
"şüpheli" işaretler; karar yalnızca eklenen bir kayıttır ve hiçbir işlemi tetiklemez.

**Gizlilik:** gerekçeler (başarısız giriş, parola sıfırlama) müşterinin hesap güvenliği bilgisi.
Mağaza yalnızca seviyeyi ve platform kararını görür, müşteri hiçbirini görmez.

**Kapsam dışı:** makine öğrenmesi modeli, cihaz parmak izi, ödeme sağlayıcısının risk verisi
(sağlayıcı seçilince eklenebilir).

## 57. Varyant = ayrı ürün satırı, grup onları bağlar

**Sorun:** her varyant için ayrı SKU ve stok bakiyesi isteniyordu (A.3). Ürün tablosu tek SKU ve
tek stok tutuyordu.

**Seçenekler:** (1) `product_variants` tablosu; stok, fiyat ve SKU varyanta taşınır, sepet ve
sipariş varyant kimliği tutar. (2) Her varyant ayrı ürün satırı; bir grup onları bağlar.

**Karar (2):** stok, stok defteri tetikleyicisi, sepet, sipariş, mal kabul, iade, garanti ve kupon
zaten ürün satırı başına doğru çalışıyor ve testli; (1) hepsini yeniden yazmayı ve mevcut veriyi
taşımayı gerektirirdi. (2)'de varyantın kendi adresi, görselleri, yorumları ve stok geçmişi de
olur. Grup tutarlılığı veritabanında korunur: bileşik dış anahtar (aynı mağaza), grupta tekil
seçenek ve SKU. Sipariş kalemine varyant açıklaması o anki hâliyle yazılır (G.1).

**Bedel:** yorumlar varyant başına ayrı. Vitrin grubu tek kartla gösterir; temsilci filtrelere uyan
varyantlardan stokta olan en ucuzu (arama yalnızca bir varyanta uysa da grup kaybolmaz). Var olan
SKU'lar mağaza içinde tekil değildi; göç mevcut veriyi bozmamak için tekilliği yalnızca
gruptaki ürünlere uygular.

## 58. Analitik sayar, kişiyi göstermez

**Karar:** mağaza ve platform analitiği ödemesi alınmış satışlardan hesaplanır (mutabakatla aynı
satış tanımı). Mağaza: en çok satanlar, kategoriler, iade oranı, stok tükenme tahmini ve
yeni/tekrar eden müşteri sayısı; platform: tahsilat, ortalama sepet, mağaza ve kategori dağılımı.
Müşteriler yalnızca sayılır: satıcıya müşteri listesi (CRM) açmak kişisel veri paylaşımı demek ve
bunun hukuki dayanağı işletmenin kararı. Stok tahmini basit bir hız hesabı (son 30 gün / 30),
mevsimselliği bilmez; uyarı amaçlıdır.

**Arayüz notu:** ızgara içindeki kartlarda `min-w-0` zorunlu; uzun ve tek satıra sığdırılan bir ürün
adı aksi halde kartı ve sayfayı telefonda yatay taşırır. Telefon kontrolü `innerWidth` ile
`visualViewport.width` karşılaştırılarak yapılmalı; yalnızca `scrollWidth` taşmayı göstermeyebilir.

## 59. Ödeme sağlayıcısı iyzico; sonuç her zaman sağlayıcıya sorulur

**Karar (kullanıcı, 2026-11-30):** iyzico Pazaryeri; test hesabını işletme açar, anahtarlar yalnızca `.env`'de.

**Tasarım:** ödeme formu (kart bilgisi Donanex'e gelmez). Uygulama katmanı sağlayıcıyı `PaymentGateway`
sözleşmesinden tanır; iyzico adaptörü altyapıda. Geri dönüş ve webhook isteğin içeriğine güvenmez: token bizim
denemesi olmalı, sonuç sunucudan sağlayıcıya sorulur, sepet/deneme/tutar eşleşmesi zorunlu. Webhook imzası,
zaman toleransı ve tekrar kaydı; aynı ödemenin iki kez yazılmasına veritabanı izin vermez. Kart reddinde
sipariş iptal edilmez (yeniden denenebilir); benzetim eski davranışını korur.

**Test:** gerçek iyzico'ya bağlanmadan, belgedeki imza formülünü ve sepet kuralını SIKI uygulayan sahte bir
iyzico sunucusuna karşı uçtan uca. Gerçek sandbox doğrulaması anahtarlar `.env`'e girilince yapılacak.

**Sonraki dilimler:** pazaryeri alt üye işyeri ve hakediş (komisyon kararı gerekli), iadenin iyzico'ya
iletilmesi, mobil ödeme.

## 60. İade sağlayıcıya worker'la iletilir; sonucu bilinmeyen çağrı tekrarlanmaz

**Karar:** para iadesi kaydı (`refunds`) değiştirilemez defter olarak kalır; sağlayıcıya iletim ayrı bir
durum tablosunda izlenir. İletilecek iade, veritabanı tetikleyicisiyle işaretlenir (gerçek sağlayıcıyla
ödenmiş siparişler). Worker tutarı kalem işlemlerine dağıtır ve her çağrıdan önce parçayı kaydeder;
çağrı sonucu kaydedilemezse otomatik tekrar yerine insan incelemesi: çift iade, eksik iadeden daha zor
geri alınır. Reddedilen iade yönetici tarafından yeniden denenir (yalnızca kalan tutar).

**Mobil:** ödeme sayfası uygulama içi tarayıcıda (expo-web-browser); dönüşte sonuç sunucudan sorulur.

## 61. Komisyon %10, sipariş anında pakete yazılır; hakediş mutabakatta

**Karar (kullanıcı, 2026-11-30):** tek oran %10 (`PLATFORM_COMMISSION_BPS=1000`). Oran her pakete sipariş
anında yazılır (G.1): oran değişse de geçmiş siparişin hakedişi değişmez; bu karardan önceki paketler
komisyonsuz. İade edilen tutarın komisyonu mağazaya geri döner. Hakediş = net satış − iadeler − net
komisyon; mağaza ve platform mutabakatında gün gün, mağaza paket ayrıntısında paket başına.

## 62. Eski eksik iadeler geriye dönük yazıldı

**Karar (kullanıcı, 2026-11-30):** 021'den önce iptal edilen ödenmiş paketler için eksik tutar
`cancellation` iadesi olarak yazılır (026 göçü). Yalnızca benzetimle ödenmiş siparişler: gerçek
sağlayıcıyla ödenmiş bir siparişe yazılan iade sağlayıcıya iade çağrısı başlatır, onlar elle ele alınır.

## 63. Hesap silme: kişisel veri hemen, mali kayıt 10 yıl

**Karar (kullanıcı, 2026-11-30):** Vergi Usul Kanunu saklama süresi 10 yıl. Hesap satırı silinmez,
anonimleşir; siparişlerde ad, telefon, açık adres ve not silinir (il kalır), tutarlar kalır. Yorumlar
"Silinmiş kullanıcı" adıyla kalır, güvenlik kayıtlarında IP ve tarayıcı bilgisi silinir. Mağaza sahipliği,
tamamlanmamış sipariş ya da açık iade/garanti varken silinmez (müşterinin hakkı ve satıcının yükümlülüğü
yarıda kalmasın). Parola + yazılı onay zorunlu; erişim politikası önbelleği temizlenir, eski jeton anında
geçersiz olur.

## 64. TCKN toplanmaz

**Karar (kullanıcı öneriyi onayladı, 2026-11-30):** iyzico'ya yer tutucu (`11111111111`). Ayrıntı: ODEME.md.

## 65. Yorum yalnızca teslim edilmiş sipariş kaleminden (38. kararı değiştirir)

**Karar (kullanıcı, 2026-12-05):** sipariş vermeden yorum yazılamaz. Kural tek yerde:
`domain/feedback/ReviewEligibility.ts`; yazma ucu, "yorum-hakki" sorgusu, web ve mobil aynı kuralı kullanır.

- Hak: kişinin kendi siparişi, ödemesi alınmış (`paid`/`completed`), paketi `delivered`; her kalem bir hak,
  hak yorumla tüketilir (`product_reviews.order_item_id` benzersiz). Süre sınırı yok.
- Ödeme bekleyen, başarısız, iptal, hazırlanan/kargodaki paket hak vermez. Paketin tamamı iade edilmişse
  (`refunded`) yeni hak doğmaz; kısmi iade hakkı korur. Yazılmış yorum iadeyle silinmez.
- Kimlikler (kullanıcı, sipariş kalemi, rozet) istemciden alınmaz. Rozet yalnızca bu kanıttan türer.
- Kişinin zaten yazdığı yorum hak koşulu aranmadan güncellenebilir (eski yorumların sahipleri dahil).
- **Eski yorumlar:** silinmedi, `order_item_id` NULL, `verified_purchase` olduğu gibi kaldı; otomatik
  "doğrulanmış" yapılmadı. Ortalama puan değişmedi. Geri alma: indeks ve sütun düşürülür (028 başlığı).
- Henüz yok: moderasyon durumları (bekliyor/reddedildi/gizli), düzenleme geçmişi, mağaza yanıtı, mağaza
  değerlendirmesi, ürün sorusunun ayrı etiketi. Sonraki dilimler.

## 67. İçerik yönetimi 1. dilim: marka ve banner panelden

**Karar:** Vitrin içeriği kodla değil panelden yönetilir. İlk dilim: markalar (ekle, logo, açıklama, gizle,
onay işareti) ve ana sayfa banner'ları (taslak, yayın, zamanlama, duraklatma, arşiv). İzin `content:manage`
global kapsamlı: yalnız platform yöneticisi; mağaza rolleri ve müşteri alamaz (rota ve handler'da ayrı ayrı doğrulanır).

- **Yayın zamanı hesaplanır, işlenmez:** "zamanlanmış" ve "süresi dolmuş" ayrı durum değil; yayındaki banner
  başlangıç/bitiş penceresine göre okuma anında süzülür (zamanlayıcı işi gerekmez, saat gelince kendiliğinden başlar/biter).
  Yazma işlemleri vitrin önbelleğini (`content:`) hemen siler: "yayınlandı" denince vitrinde görünür.
- **Çakışma sessizce ezilmez:** marka ve banner `version` ile iyimser kilit; eski sürümle gelen düzenleme `409`.
- **Görsel güvenliği:** yükleme mevcut depolamayı kullanır (rastgele ad, baytlardan tür, PNG/JPEG/WebP, 2 MB, SVG yok);
  kayıtlara yalnızca `/yuklenen/<hex>.<uzantı>` adresi yazılabilir (dış adres, `data:`, yol çıkışı reddedilir). Görsel
  değiştirilince eski dosya silinmez (geri alma). Banner'da kullanım hakkı notu zorunlu; hakkı bilinmeyen görsel kaydedilemez.
- **Bağlantılar yalnız site içi:** `//`, `https://`, `javascript:` reddedilir (açık yönlendirme ve aldatıcı bağlantı).
- **Marka adresi sabit:** ad değişse de `slug` değişmez; dış bağlantılar kırılmaz. Gizli marka: ürünler silinmez.
- **Yedek davranış:** yayında banner yoksa ana sayfa eski kategori tabanlı kaydırıcıyı gösterir; banner servisi
  hata verse de ana sayfa bozulmaz.
- **Henüz yok (sonraki dilimler):** merkezi medya kütüphanesi (kullanım yerleri, etiket, arşiv/geri alma, WebP/AVIF
  türevleri), banner için ayrı `publish`/`schedule` izinleri, sürüm geçmişi görüntüleme ve geri alma, kategori görseli ve
  SEO alanları, sayfa/menü/footer/SSS/yasal metin yönetimi, mağaza banner'ları. Ayrıntı: docs/ICERIK.md.
## 66. iyzico Pazaryeri: mağaza payı bölünür, hakediş iade süresinden sonra onaylanır

**Karar (kullanıcı, 2026-11-30):** iyzico Pazaryeri, komisyon %10. Mağaza alt üye işyeri olarak bir kez
kaydolur; IBAN, TCKN ve vergi numarası yalnızca iyzico'ya gider, Donanex anahtar, tür ve IBAN'ın son 4
hanesini tutar (veri en aza indirme; alıcı TCKN'si de toplanmıyor, madde 64). Ödeme hesabı olmayan
mağazanın ürünü kartla tahsil edilmez: para yanlış hesaba gidip sonradan elle dağıtılmasın. Mağaza payı
teslimden 14 gün sonra (iade süresi) ve açık iade/garanti yokken onaylanır: onaylanmış payın iadesi
mağazadan geri istenmek zorunda kalınmasın.

## 68. İçerik yönetimi 2. dilim: kategori yönetimi

**Karar:** Kategori ad, üst kategori, açıklama, görsel, sıra, görünürlük ve SEO alanlarıyla panelden yönetilir
(`catalog:category:manage`, global). Slug açılışta sabitlenir: adres kırılmaz, yönlendirme tablosu gerekmez.
Silme yalnız kullanılmayan kategoride; ürünü ya da alt kategorisi olan kategori silinmez, gizlenir (ürünler
kategorisiz kalmasın). Üst kategori döngüsü sunucuda engellenir. İyimser sürüm kilidi, denetim kaydı ve vitrin
önbelleği temizliği 66–67. kararlardaki gibi. Görsel verilmezse eski davranış (en yeni ürünün fotoğrafı) sürer.

## 69. Medya kütüphanesi: ortak, kapsamlı, arşivlenen görsel temeli

**Karar:** marka logosu, banner/slider, kategori ve bilgi sayfası görselleri koddan değil panelden yönetilecek;
bunların ortak temeli `media_assets` (migration 032). Sonraki paneller (marka/kategori, banner, bilgi sayfası)
görseli buradan seçer, kendi yükleme ucunu yazmaz.

- **Kapsam:** platform (`store_id` NULL) yalnız global rolle; mağaza yalnız kendi mağazasında. Yetki rota ve
  handler'da ayrı ayrı sorulur (actor + kapsam + işlem); başka kapsamın kaydı 404. Dört ayrı izin:
  `media:read/upload/update/archive` (sahip dördü, çalışan okur+yükler, SYSTEM_ADMIN hepsi — tohumdan, SQL'le değil).
- **Yükleme:** mevcut `LocalFileStorage` genişletildi (sınır parametresi, sha256), yeniden yazılmadı. Tür imzadan,
  ölçü başlıktan (`domain/media/Image.ts`); SVG yok; 5 MB / 16–6000 px / 24 Mpx. Ad sunucuda üretilir. Kayıt
  yazılamazsa dosya silinir; yeni ad kullanıldığından yayındaki görsele dokunulmaz.
- **Hak:** kaynağı/hakkı bilinmeyen görsel `publishable = false`; tüketen paneller yalnız yayınlanabilir olanı
  seçmeli (veritabanında üretilmiş sütun, uygulama unutsa da değişmez).
- **Silme yok, arşiv var:** kullanımda olan medya arşivlenemez (409). Kullanım sorgusu hem arşiv denetiminde hem
  kullanım ekranında aynı SQL'dir. Dosya diskte kalır.
- **Çift yükleme:** aynı kapsamda aynı içerik tek kayıt (200 + `duplicate`).
- **Kullanım kolları:** ürün, marka, mağaza, kategori görseli ve banner görselleri (kategori/banner 2. dilimle
  geldi). Panellerin görsel seçicisini medya kütüphanesine bağlamak sonraki iştir.
- **Henüz yok:** bilgi sayfası bağlantısı, görsel yeniden boyutlandırma/WebP dönüşümü,
  arşivden geri alma, nesne depolama (S3) — sonraki dilimler.
- **Numara çakışması:** 032 ve karar 69 oldu (test dalı 031 ve karar 68'e kadar kullanıyor, birleştirmede kaydırıldı); sıra gerekirse yeniden numaralanır.

## 70. İçerik yönetimi 3. dilim: bilgilendirme sayfaları

**Karar:** Dokuz bilgilendirme sayfası (sabit adres listesi) panelden düz yazı olarak yönetilir (`content:manage`).
Güncel hâl `site_pages`, değişmez geçmiş `site_page_revisions` tablosunda; her kayıt sürüm kilidi, denetim kaydı ve
vitrin önbelleği temizliğiyle yapılır. Kayıt yok ya da taslaksa vitrin koddaki varsayılan metne döner.
**Neden:** Metin değişikliği için kod ve dağıtım gerekmesin; ama HTML yazılamaması betik/etiket enjeksiyonunu kapatır,
sabit adres listesi yeni rota ve yönlendirme yükü getirmez. Geçmiş, hukuki metinde "hangi sürüm ne zaman yayındaydı"
sorusunu cevaplar. **Sınır:** Yeni sayfa adresi, menü/footer ve SSS soru-cevap yapısı sonraki dilimlerde.

## 71. Yayın öncesi güvenlik denetimi: gerçek istemci IP'si ve ikinci kat yetki

**Karar:** Denetimde (bulgular `docs/SECURITY.md` → "Güvenlik denetimi") iki açık kapatıldı. (1) nginx, istemci adresini
Caddy'nin yazdığı `X-Real-IP` başlığından alır (`real_ip_header`, yalnızca Docker özel ağlarından gelen istekte);
böylece üretimde istek sınırları ziyaretçi başına işler. (2) `ListUsers` sorgusu handler içinde de `user:read` ister
(diğer yönetim uçlarındaki ikinci kat deseniyle aynı). Her ikisi regresyon testiyle korunur (`tests/unit/denetim.test.ts`).
**Neden:** Caddy arkasında nginx `$remote_addr` olarak Caddy'nin konteyner adresini görüyordu; API'deki hız sınırları ve
nginx `limit_req` herkes için tek kova olurdu — tek kişi 10 hatalı girişle bütün siteyi girişe kilitleyebilirdi. İkinci
kat yetki, rota korumasının yanlışlıkla kalkması durumunda kullanıcı dökümünün açılmasını önler.
**Sınır:** Geliştirmede web portu doğrudan açık olduğundan `X-Real-IP` orada taklit edilebilir (üretimde port kapalı,
Caddy başlığı kendisi yazar). Hesap başına kilit ve 2FA yok; anahtar yenileme ve üretim ayarları manuel (SECURITY.md).

## 72. SEO, çerez ve erişilebilirlik: sitemap/robots sunucudan, onaysız ölçüm yok, soft 404 kapatıldı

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

## 73. Yorum moderasyonu ve mağaza yanıtı

**Karar:** `product_reviews.status` (`published`, `pending`, `rejected`, `hidden`, `reported`; migration 034). Yalnız
`published` herkese açık listede ve ortalamada sayılır. Geçiş tablosu ve gerekçeler tek yerde
(`domain/feedback/ReviewModeration.ts`); geçersiz geçiş 409. `rejected` sondur; `hidden` ve `reported` yayına dönebilir.
Yeni yorumlar şimdilik `published` doğar (davranış değişmedi); `pending` ileride ön onay için hazır.

- **Moderasyon:** `review:moderate` (global; SYSTEM_ADMIN tohumdan, SQL'le değil). Reddet/gizle için tanımlı gerekçe zorunlu:
  `spam`, `personal_data`, `abuse`, `illegal`, `policy`. **Düşük puan gerekçe değildir** (400). Karar `review.moderated`
  olarak denetime yazılır, yorum sahibine bildirim gider.
- **Rapor:** giriş yapmış müşteri, yorum başına bir kez (`review_reports` benzersiz; ikincisi 409), kendi yorumunu değil,
  destek hız sınırıyla. Rapor yorumu `reported` yapar ve listeden çıkarır. **Risk:** tek kişi bir yorumu geçici gizleyebilir;
  bilerek kabul edildi (kural: yayında olmayan sayılmaz). Hafifletme: yalnız giriş yapmış kişi, tek rapor, hız sınırı, öncelikli
  moderasyon kuyruğu. Toplu-rapor eşiği gerekirse sonra.
- **Mağaza yanıtı:** `review:reply` (mağaza kapsamı), ayrı tablo `review_replies`. Tenant denetimi komutta: yorumun ürünü o mağazanın
  değilse 404, başka mağaza yolu 403. Yanıt "Mağaza yanıtı" etiketiyle ayrı alanda gelir; puan, rozet, metin değişmez;
  mağazanın silme ya da durum değiştirme ucu yoktur. Yayında olmayan yoruma yanıt verilmez.
- **Soru-cevap** ayrı tablodur ve ayrı kalır: satın alma istemez, puana girmez; yanıt mağaza adıyla görünür (testle doğrulandı).
- **Eski yorumlar:** migration silmez, hepsi `published` kalır; ortalamalar değişmez. Salt okunur rapor için
  `backend/scripts/legacy-review-report.sql` (toplam, `order_item_id` NULL olanlar, teslim edilmiş siparişle eşleştirilebilenler,
  ortalama etkisi). Rakamlar çalıştırılan veritabanına aittir; üretimde bu betik çalıştırılıp çıktı buraya işlenmeli.
  **Yerel geliştirme veritabanı ölçümü (2026-12-06, salt okunur; üretim değil):** bu veritabanı 028'den önceki şemadaydı
  (`order_item_id` ve `status` yok), betik uyarlanarak çalıştırıldı. 2 yorum (iki ürün, ikisi 5 puan), rozetli 0, yazarı
  silinmiş 0; 0'ı teslim edilmiş siparişle eşleşiyor, 1'i yalnız teslim edilmemiş bir siparişle. İkisi de eski yorum sayılır;
  migration 034 hiçbirini gizlemediğinden ortalama (5,00) değişmez.
  Eski yorumlar otomatik "doğrulanmış" yapılmaz (karar 65).
- **Henüz yok:** yorum sahibine itiraz, toplu moderasyon, rapor eşiği, yeni yorumu `pending` başlatan ayar.

## 74. İçerik yönetimi 4. dilim: footer/iletişim/sosyal medya panelden, SSS soru-cevap düzenleyici

**Karar:** Footer bağlantı grupları, güven şeridi, iletişim, sosyal medya ve tanıtım cümlesi tek belge olarak `site_settings`
(`key = footer`, JSON) tablosunda tutulur; `site_setting_revisions` değişmez geçmiştir (migration 035). Kalıp sayfa
yönetimiyle aynı: taslak/yayın, sürüm kilidi (`409`), denetim kaydı, `content:` önbelleğinin hemen temizlenmesi,
yetki `content:manage` (yeni izin eklenmedi). Bağlantılar sunucuda doğrulanır: site içi yol ya da **izin listesindeki**
sitelerde `https`; `javascript:`, `data:`, `http:`, `//dis.adres` ve kullanıcı bilgili adresler reddedilir. Kayıt yok ya da
taslaksa vitrin koddaki varsayılan footer'a döner (`frontend/src/lib/footerAyari.js`); varsayılan iletişim bilgisi
`content/sirketBilgisi.js`'ten gelir (boşsa footer'da görünmez, uydurma değer yok).
**SSS:** ayrı tablo açılmadı. SSS zaten `sss` bilgi sayfasıydı ve FAQPage verisi sayfa metninden üretiliyor; panelde soru/cevap
listesi olarak düzenlenir, kayıtta mevcut `## soru` + cevap biçimine çevrilir. Böylece tek kaynak, tek sürüm kilidi ve
SEO verisiyle çakışma yok.
**Slider:** zaten banner'lardan besleniyordu (karar 66); yedek (kategori slaytları) bilinçli olarak kodda kaldı.
**Neden:** Footer içeriği iletişim/sosyal medya gibi sık değişen ve kurumsal bilgi taşıyan alandır; kodla değişmesi dağıtım
gerektiriyordu. İzin listesi, panelden girilecek dış bağlantıyla kimlik avı/betik enjeksiyonu riskini kapatır.
**Üst menü:** aynı tabloda `header` anahtarıyla (1–8 bağlantı, yalnız site içi yol; boş menü reddedilir). Yolun var olduğu sunucuda doğrulanamaz, panel uyarır.
**Sınır:** Telefon alt çubuğu, site logosu, banner alanı çeşitliliği ve yeni sayfa adresi kodda kaldı; yönetim ekranı tarayıcıda
denenmedi (yönetici girişi yok). Ayrıntı: `docs/ICERIK-ENVANTERI.md`.

## 75. P0 doğrulama: ödenmemiş siparişe mağaza dokunmaz, kilit sırası sipariş → paket

- **Ödenmemiş (`pending_payment`) siparişte mağaza paketi iptal edemez de.** Önceden iptale izin vardı; paket iptal olup stok
  dönüyor, sipariş "ödeme bekliyor" kalıyor, sonradan gelen ödeme siparişi "ödendi" yapıyordu (para alınmış, ürün yok, iade
  kaydı yok). Ödenmeyen sipariş süresi dolunca ya da müşteri iptal edince kapanır.
- **Bütün paketi iptal olan ödenmemiş sipariş de iptal olur** (`deriveOrderStatus`); ödeme artık "zaten işlenmiş" diye reddedilir.
- **Kilit sırası her yerde: sipariş, sonra paket.** Mağaza yolu paketi önce kilitliyordu; müşteri iptali ile eşzamanlı olunca
  `deadlock detected` ile 500 dönüyordu. `lockPackageForStore` artık önce siparişi kilitler.
- "Paket numarası geçersiz" hatası bu dalda yoktu: sipariş numarasıyla durum/kargo `5b5eb5e` ile düzeltilmişti; köşeleri
  `backend/tests/integration/p0.test.ts` ile sabitlendi. Ayrıntı ve kanıt: docs/P0-DOGRULAMA.md.
- **Migration yok.**
- **Durum (2026-12-06):** kullanıcı onayladı, karar kabul edildi.

## 76. Bakım modu: ayar sistemini kullanır, yazma isteklerini 503 ile durdurur

- **Yeni tablo yok.** `site_settings` anahtarı `maintenance` (belge: yalnız ziyaretçi mesajı). Yayında = bakım AÇIK;
  taslak ya da kayıt yok = kapalı. Sürüm geçmişi ve denetim kaydı her açma/kapamayı tutar.
- **Açıkken:** gezinme (GET) sürer; `/api` altındaki yazma istekleri 503 + `Retry-After` döner. Açık kalanlar:
  yönetim paneli (bakımı kapatabilmek için), giriş, OAuth ve ödeme sağlayıcısı geri çağrıları (alınmış ödeme kaybolmasın).
- **Vitrin:** en üstte şerit (60 sn'de bir yenilenir). Yönetim: Yönetim → Bakım modu.
- **Henüz yok:** zamanlanmış açma/kapama, yönetici IP'sine göre muafiyet.

## 77. Favoriler: hesaba bağlı, en fazla 200, kişisel veri

- **Migration 036** (`favorites`: kullanıcı + ürün, birleşik birincil anahtar). Geri alma: `DROP TABLE favorites`.
- **Yalnız girişli kullanıcı** (misafir favorisi yok; kalbe basınca girişe gider, dönüşte aynı sayfa). Kimlik oturumdan
  gelir: başkasının listesine yazılamaz. Ekleme yinelenebilir (hata değil), çıkarma da. Üst sınır 200, kullanıcı satırı
  kilitlenerek eşzamanlı eklemeyle aşılamaz.
- **Satıştan kalkan ürün** (arşiv/askı) listede görünmez ve eklenemez (404); geri dönerse favori geri gelir.
- **KVKK:** veri dökümünde `favorites` var, hesap silmede satırlar silinir (testle doğrulandı).
- **Uçlar:** `GET /api/me/favorites`, `PUT|DELETE /api/me/favorites/:productId`. Web: kartta ve ürün sayfasında kalp,
  Hesabım → Favorilerim.
- **Henüz yok:** mobil uygulamada kalp, "fiyatı düştü" bildirimi, paylaşılabilir liste.

## 78. Satış fiyatı geçmişi: veritabanı tetikleyicisi, anormal değişim uyarısı

- **Migration 037** (`product_price_history` + `trg_fiyat_gecmisi`). Fiyat her değiştiğinde (oluşturma, düzenleme, toplu
  aktarma, varyant) satır kendiliğinden yazılır: uygulama kodundaki bir yol atlanamaz. Aynı fiyatla kaydetmek satır açmaz.
  Geri alma: tetikleyici, işlev ve tablo düşürülür (başlıkta komutlar).
- **Eski geçmiş uydurulmaz:** mevcut ürünler için ilk satır bugünkü fiyattır; önceki değişiklikler bilinmiyor.
- **Anormal değişim:** tek seferde %50 ve üstü düşüş ya da %100 ve üstü artış "Kontrol edin" diye işaretlenir (yanlış fiyat
  girişinin ilk sinyali). Engellemez, uyarır; eşikler `PgInventoryReadModel.productPriceHistory` içinde.
- **Kim:** değiştiren kişi stok hareketiyle aynı oturum bağlamından okunur; bağlam yoksa boş kalır (denetim kaydı tamamlar).
- **Uç:** `GET /api/stores/:storeId/products/:productId/price-history` (`catalog:product:write`, mağaza yalıtımlı).
  Mağaza paneli ürün formunda "Satış fiyatı geçmişi".
- **Henüz yok:** vitrinde "son 30 günün en düşük fiyatı" göstergesi, kampanya çakışması ve kâr marjı uyarısı.

## 79. Mali kayıtlar veritabanı düzeyinde yalnızca eklenir

- **Migration 038:** `payments`, `refunds` ve `order_items` için `BEFORE UPDATE OR DELETE` tetikleyicisi (`mali_kayit_degismez`) hata verir.
  Sipariş anındaki ad, SKU, varyant, birim fiyat ve indirim ile tahsilat ve iade tutarları sonradan sessizce değiştirilemez;
  düzeltme yeni bir telafi kaydıdır. Uygulama kodu bu tablolara zaten yalnızca ekliyordu (tarandı); bu ikinci katmandır.
- **Sipariş silinemez:** zincirleme silme de bu korumaya takılır. Hesap silme siparişi silmez, anonimleştirir (karar 63), etkilenmez.
- **Önemli:** 10 yıl sonra imha için ileride yazılacak zamanlanmış iş (bkz. SECURITY.md, KVKK) bu tetikleyicileri
  bilinçli ve denetim kaydıyla geçici olarak devre dışı bırakmak zorunda; o iş yazılırken ayrıca karar verilmeli.
- **Test:** `backend/tests/integration/p0.test.ts` "mali kayıtlar değişmez".

## 80. Banner sürüm geçmişi (migration 039)

- **Karar:** `banners` tablosundaki her ekleme ve güncelleme (düzenleme, durum geçişi) `banner_revisions` tablosuna tetikleyiciyle
  anlık görüntü olarak yazılır; uygulama kodu unutsa bile kayıt düşer. Mevcut bannerlar migration'da başlangıç sürümü olarak eklenir.
- **Değiştirilemez:** geçmiş tablosunda UPDATE/DELETE reddedilir; yalnızca banner silinirken zincirleme silme geçer (banner silme
  yolu uygulamada yok).
- **Geri alma:** yönetim ekranı geçmişi listeler (`GET /api/admin/banners/:id/revisions`, `content:manage`); "Forma yükle" eski
  alanları forma koyar, kaydedince yeni sürüm olur. Sayfa ve ayar geçmişiyle aynı model.
- **Test:** `backend/tests/integration/api.test.ts` "banner sürüm geçmişi".

## 81. Banner yayın izni, ek yerleşim ve vitrin görseli işleme

- **Yayın izni ayrı:** `content:publish` yeni yetkidir. Banner'ı yayına almak ve **yayındaki** banner'ı değiştirmek bunu ister;
  taslak hazırlamak, duraklatmak ve arşivlemek yalnız `content:manage`. Yeni sistem rolü **İçerik Editörü** (`CONTENT_EDITOR`,
  genel) hazırlar ama yayınlayamaz; Sistem Yöneticisi ikisine de sahip. Yönetim ekranı yetkisizden "Yayınla" düğmesini gizler,
  asıl denetim sunucuda (işleyici içinde, yetkisizde 403).
- **Yerleşim:** `home_strip` (ana sayfada kategorilerin üstünde tek alçak şerit) eklendi; `home_hero` aynen sürer. Bilinmeyen alan 400.
- **Vitrin görseli:** panelden yüklenen görsel (`/api/admin/gorseller`) `sharp` ile WebP'ye çevrilir, en geniş kenarı 1920 px'e
  indirilir (büyütülmez), EXIF/konum gibi üst veri atılır, 40 megapiksel üstü reddedilir. Tür önce sihirli sayıdan doğrulanır;
  SVG, GIF, TIFF libvips'e hiç verilmez. Ham dosya diske yazılmaz.
- **Ürün görselleri de aynı yoldan geçer** (`/api/stores/:id/gorseller`): WebP, en çok 1920 px, üst veri temizliği.
- **Bilinçli sınır:** medya kütüphanesi özgün dosyayı ve sha256'sını saklar (hak/kaynak kaydı ve çift yükleme tespiti özgün
  dosyaya bağlı), bu yüzden dönüştürülmez. Boyut türevleri (küçük/orta) üretilmiyor; tek hafifletilmiş dosya var.
- **Test:** `tests/unit/bannerYayinIzni.test.ts`, `api.test.ts` "banner yerleşimi".

## 82. Satın alma önerisi ve tedarikçi performansı (salt okunur)

- **Karar:** Yeni tablo yok; mevcut mal kabul, tedarikçi ve sipariş verisinden iki rapor türetilir. Sipariş vermez, yalnız öneri sunar.
- **Öneri:** `GET /api/stores/:id/reorder-suggestions?esik=5` (0–1000 tam sayı, aksi 400): stoğu eşik ya da altında olan **aktif** ürünler,
  en az stoklu önce. Önerilen adet = en büyüğü (eşik×2 − stok, son 30 gün satışı − stok, 1). Satış sayarken iptal ve iade
  edilen paketler dışarıda. Son tedarikçi ve son alış fiyatı son mal kabul kaleminden gelir.
- **Performans:** `GET /api/stores/:id/supplier-performance`: tedarikçi başına kabul sayısı, adet, ürün çeşidi, toplam alış, son kabul
  ve ortalama kabul aralığı (gün; tek kabulde boş). Teslim süresi ölçülmez: sipariş verme akışı olmadığı için "söz verilen tarih" yok.
- **Yetki:** alış fiyatı içerdiği için `catalog:product:write` (mal kabulle aynı); müşteri 403, oturumsuz 401, her sorgu mağazaya bağlı.
- **Ekran:** mağaza panelinde "Satın alma önerisi".
- **Yapılmayan:** satın alma siparişi (taslak, onay, kısmi kabul) ayrı bir akış; ihtiyaç doğarsa ayrı karar.
- **Test:** `api.test.ts` "satın alma önerisi ve tedarikçi performansı".

## 83. Satın alma siparişi (migration 040)

- **Akış:** taslak → verildi → alındı; taslak ya da hiç kabul görmemiş verildi → iptal. Numara `SA-YYYY-######`.
  Taslak serbestçe düzenlenir (`PUT`), "verildi" olunca kalemler kilitlenir; **veritabanı tetikleyicisi** de verilmiş siparişin
  kalemlerine dokunmayı reddeder. Sipariş stoğa dokunmaz: stok yalnız mal kabulle girer (karar 82 ve mal kabul kuralları aynen).
- **Mal kabul bağı:** kabul isteğe bağlı `purchaseOrderId` alır (`goods_receipts.purchase_order_id`; kabul tablosu değiştirilemez
  kalır, yalnız yeni sütun eklendi). Kurallar: sipariş "verildi" olmalı, tedarikçi aynı olmalı, ürün sipariş kaleminde olmalı,
  adet kalan adedi aşamaz (aksi 409/400). Alınan adet ayrı sayaçta tutulmaz, kabullerden hesaplanır; hepsi karşılanınca
  sipariş kendiliğinden "alındı" olur, aksi halde "verildi" kalır (kısmi teslimat).
- **Yetki:** `catalog:product:write` (mal kabulle aynı; alış fiyatı içerir). Her sorgu mağazaya bağlı; müşteri 403, oturumsuz 401.
- **Ekran:** panelde "Satın alma siparişi": liste, taslak formu, detay, "Siparişi ver", "Kalanı mal kabul et", iptal.
- **Yapılmayan:** tedarikçiye e-posta/PDF gönderimi, onay (iki imza) akışı, siparişte KDV/iskonto, teslim süresi raporu
  yoktu; karar 84 ile eklendi.
- **Test:** \`api.test.ts\` "satın alma siparişi".

## 84. Tedarikçi performansına sipariş göstergeleri

- **Karar:** `supplier-performance` yanıtına tedarikçi başına `ordersPlaced` (verilen ve alınan siparişler), `ordersReceived`, `avgLeadDays`
  (verilme anından siparişin tamamen karşılandığı ana ortalama gün) ve `onTimePercent` eklendi.
- **Zamanında:** yalnız beklenen teslim tarihi girilmiş ve tamamen alınmış siparişler sayılır; sipariş, son kabulün
  (Europe/Istanbul günü) beklenen tarihe kadar gerçekleşmesiyle zamanında kabul edilir. Tarihi olmayan sipariş orana girmez, hiç
  örnek yoksa değer boştur (sıfır değil).
- **Sınır:** kısmi teslimat siparişin tamamı gelene kadar "teslim" sayılmaz; tedarikçi yalnız ilk partiyi zamanında verse de oran düşebilir.
- **Test:** `api.test.ts` "satın alma siparişi".

## 85. Sadakat puanı (migration 041)

- **Kural:** teslim edilen paketin **ödenen net tutarının** (ara toplam − kupon indirimi − iadeler) her 10 TL'si 1 puan, kuruş artığı sayılmaz.
  Misafir siparişi puan biriktirmez.
- **Kazanma ve geri alma tek yerde:** `sadakat_esitle(paket)` paketin puanını "olması gereken" değere eşitler. Paket durumu değişince
  ya da `refunds` tablosuna kayıt eklenince **veritabanı tetikleyicisi** çağırır; hangi yoldan (elle iade, iade talebi, garanti
  değişimi, iptal, sağlayıcı iadesi) olursa olsun geri alınır, uygulama koduna dokunulmaz. Kısmi iade orantılı puan düşer.
  Aynı fonksiyon idempotenttir: tekrar çağrılınca fark yoksa satır yazmaz.
- **Defter:** `loyalty_ledger` yalnız eklenir (UPDATE ve elle DELETE reddedilir; kullanıcı/paket zincirleme silmesi geçer).
  Bakiye satırların toplamıdır, ayrı sayaç yok. Mevcut teslim edilmiş paketlere migration'da geriye dönük puan verildi.
- **Kapsam dışı (bilinçli):** puanı ödemede kullanma. Bu, sipariş toplamı, kupon ve iade tutarlarını (karar 79) etkiler; ayrı
  tasarım ister (puan→indirim oranı, iadede puanın geri verilmesi, mağaza payı kimin hesabına yazılır). Puan şimdilik yalnız
  biriktirilir, ekranda da böyle yazılıdır.
- **Görünürlük:** `GET /api/me/loyalty` yalnız oturumdaki kişinin bakiyesi ve son 50 hareketi; kişisel veri dökümüne eklendi.
  Hesap silinince kullanıcı anonimleşir, defter kimliksiz kalır.
- **Test:** `api.test.ts` "sadakat puanı".

## 86. Kargo takip bağlantısı otomatik üretilir

- **Karar:** Mağaza takip bağlantısını boş bırakırsa, kargo firması (Yurtiçi, Aras, MNG, PTT, Sürat, UPS) ve takip numarasından firmanın
  herkese açık takip sayfası üretilir. Elle girilen bağlantı her zaman önceliklidir. Numara yalnız harf, rakam ve tire (4–40
  karakter) ise üretilir; aksi halde bağlantı boş kalır ve kayıt hata vermez. Numara URL'ye `encodeURIComponent` ile girer.
- **Sınır (önemli):** Bu bir **entegrasyon değildir**. Kargo firmalarının API'leriyle konuşmuyoruz (hesap, anahtar ve sözleşme gerekir):
  durum çekme, etiket basma ve teslim bildirimi yok. Bağlantı kalıpları firmaların kamuya açık sitelerinden alındı ve
  değişebilir; canlıya çıkmadan önce her firma için bir gerçek numarayla elle denenmeli. Doğrulanmadı.
- **Test:** `tests/unit/domain.test.ts` (createShipping), `api.test.ts` kargo bilgisi testi.

## 87. Sadakat puanı ödemede kullanılır; indirimi platform karşılar

- **Kural:** 1 puan = 0,50 TL. Bir siparişin (kupon sonrası) en çok %50'si puanla ödenir. `checkout.loyaltyPoints` (tam sayı, isteğe
  bağlı); bakiye kullanıcı satırı kilitli okunur, aşılırsa 400. Üyeliksiz (misafir) sipariş puan kullanamaz. Puan kuponun ÜSTÜNE
  uygulanır; ikisi birlikte kullanılabilir.
- **Kim karşılar (kullanıcı kararı):** Platform. Mağazanın hakedişi (alt toplam − kupon) ve komisyonu DEĞİŞMEZ; müşteri daha az öder.
  `orders.total_cents` ödenen tutardır, `loyalty_discount_cents` platformun payıdır; mutabakat kuralı artık
  `SUM(paket net) = total_cents + loyalty_discount_cents` (package_total_mismatch buna göre). Puan paketlere net tutarlarıyla
  orantılı dağıtılır (`order_packages.loyalty_points_used/_discount_cents`).
- **Defter:** Harcama (`spent`, negatif) ve geri verme (`restored`) deftere tetikleyiciyle yazılır; `sadakat_harca` kullanıcıyı kilitler
  ve bakiye yetmezse işlemi reddeder (bakiye uygulama koduna güvenmeden negatife inemez). `sadakat_esitle` genişletildi:
  kazanma artık ÖDENEN net tutardan (puanla ödenen kısım hariç, iade düşülmüş); paket iptal edilirse harcanan puanın tamamı, iadede
  iade oranında geri verilir.
- **Sınır (önemli):** `PAYMENTS_MODE=iyzico` iken puan kullanımı KAPALI (409 `loyalty_unavailable`). Pazaryeri bölünmüş ödemede
  sağlayıcıya platform indirimi nasıl gönderilir, sandbox'ta doğrulanmadı; doğrulanmadan açılmaz. Benzetilmiş (simulated) kipte çalışır.
  İade kayıtları mağaza muhasebesi tutarıdır; puanla ödenen kısım için müşteriye nakit değil puan geri verilir.
- **Test:** `tests/unit/domain.test.ts` (Order.applyLoyalty), `api.test.ts` "sadakat puanı ödemede kullanılır".

## 88. Satın alma siparişinde iskonto ve KDV

- **Karar:** Siparişe tek bir iskonto yüzdesi (0–50, tam sayı) ve KDV oranı (0, 1, 10, 20) eklenir. Toplam = ara toplam − iskonto + KDV
  (KDV iskontolu tutar üzerinden); her adım kuruşa yuvarlanır. Tutarlar kalemlerden hesaplanır, ayrıca saklanmaz. Varsayılan 0:
  mevcut siparişlerin toplamı değişmez. Yalnız taslakta değişir (verilmiş siparişin kalemleri zaten kilitli).
- **Kapsam dışı:** Satır bazlı iskonto/KDV (farklı oranlı ürünler tek siparişte), tedarikçiye PDF/e-posta gönderimi ve çift onay yapılmadı.
  Mal kabul maliyeti (ağırlıklı ortalama) KDV'siz alış fiyatından hesaplanmaya devam eder.
- **Test:** `tests/unit/domain.test.ts` (purchaseOrderTotals), `api.test.ts` "iskonto ve KDV".

## 89. Satın alma siparişi: satır KDV'si, onay eşiği, tedarikçiye e-posta

- **Satır KDV'si:** Her satırın KDV oranı (0, 1, 10, 20) olabilir; boşsa siparişin oranı geçerli (karar 88 bozulmaz). KDV oran grubuna göre,
  iskontolu tutar üzerinden hesaplanır; formül domain (`purchaseOrderTotalsByLines`) ve SQL (`PURCHASE_ORDER_TOTAL_SQL`) için tek ve aynı.
- **Çift onay:** Mağaza bir onay eşiği (TL) tanımlarsa (`PUT /api/stores/:id/purchase-order-approval-threshold`, `store:write`; boş = kapalı),
  o tutar ve üstündeki sipariş verilmeden önce siparişi OLUŞTURANDAN FARKLI, `store:write` yetkili biri onaylar. Farklı kişi kuralı
  uygulamada (403) ve veritabanında (CHECK) vardır. Taslak değişirse onay düşer. Onay zorunluluğu uygulama katmanında denetlenir
  (toplam kalemlerden hesaplandığı için tetikleyiciye taşınmadı). Tek kişilik mağaza eşiği açarsa kendi siparişini veremez: eşiği
  kapatmak gerekir; bilinçli sınır.
- **E-posta:** `POST .../purchase-orders/:id/send` verilmiş siparişi düz metin olarak tedarikçiye gönderir (kalemler, iskonto, KDV, toplam,
  tarih, not). Adres istekte ya da tedarikçi kaydında (`suppliers.email`, isteğe bağlı) olmalı. Gönderim başarısızsa 409; "gönderildi"
  işareti yalnız başarıda yazılır. **PDF yok** (kütüphane/sunucu yazı tipi bağımlılığı eklenmedi); Test ortamındaki (mailpit) SMTP ile doğrulandı; canlı SMTP ayrıca denenmeli.
  ortamında NullMailer olduğu için başarılı gönderim yalnız metin düzeyinde (birim testi) doğrulandı.
- **Test:** `domain.test.ts` (satır KDV'si, e-posta metni), `api.test.ts` "satır KDV'si, onay eşiği, e-posta kuralları".

## 90. Satın alma siparişi PDF'i

- **Karar:** Verilmiş sipariş PDF olarak indirilir (`GET /api/stores/:id/purchase-orders/:orderId/pdf`) ve tedarikçiye giden e-postaya
  ek olarak eklenir. PDF `pdfkit` ile üretilir; Türkçe karakterler için DejaVu Sans (`dejavu-fonts-ttf` paketi) gömülür. Toplam hesabı
  e-posta ve ekranla aynı domain fonksiyonundan (`purchaseOrderTotalsByLines`) gelir. Çok satırlı sipariş sayfaya bölünür.
- **Sınır:** Tek şablon (logo, imza, kaşe yok). Görsel düzen insan gözüyle bir gerçek siparişte denenmeli; testler geçerli PDF üretildiğini
  ve Türkçe karakterli/çok satırlı siparişin çökmediğini doğrular, sayfanın görünümünü doğrulamaz.
- **Test:** `domain.test.ts` (PDF üretimi), `api.test.ts` (indirme, yetki, 404).

## 91. Tarayıcı denemesinde bulunan arayüz hataları

- Ayrı (atılacak) bir kopyada mağaza ve müşteri akışları elle denendi; sunucu testlerinin yakalayamadığı eksikler bulundu ve düzeltildi:
  "PDF indir" düz bağlantıydı ve 401 alıyordu (jeton bellekte; artık `api.download`); onay eşiğini ayarlayacak ekran yoktu (eklendi,
  eşik sipariş listesinden okunur); ürün aramasında "sonuç yok" mesajı yoktu; satır KDV kutusu yazıyı kesiyordu; müşteri sipariş
  detayında puan indirimi görünmüyordu; iptalde geri verilen puan "İade edildi" yazıyordu.
- **Denenen:** tedarikçi ekleme, sipariş oluşturma (iskonto/KDV hesabı), sipariş verme, PDF indirme (200), eşik kaydetme, puanla ödeme,
  iptalde puanın geri dönmesi. **Denenmeyen:** onay düğmesi (ikinci yetkili gerekir; sunucu testinde var), e-posta düğmesi, mobil genişlik.

## 92. Sitede kayıtlı olmayan passkey için açık mesaj

- Gerçek kullanımda görüldü: tarayıcı aynı alan adına (`localhost`) ait bütün passkey'leri öneriyor; silinmiş deneme ortamlarında
  oluşturulanlar da listede kalıyor. Bunlardan biri seçilince sunucu genel "giriş yapılamadı" mesajı veriyordu ve kullanıcı nedenini
  anlayamıyordu.
- Artık passkey sunucuda bulunamazsa (ya da başka alan adına kayıtlıysa) "bu sitede kayıtlı değil, başka passkey seçin ya da parolayla
  girip yenisini ekleyin" deniyor. Kimlik bilgisi rastgele ve hiçbir hesaba bağlı olmadığı için bu ayrım kullanıcı/e-posta sızdırmaz.
  İmza, sayaç ve tören hataları genel mesajda kaldı.
- **Test:** `api.test.ts` (silinmiş passkey ve hiç kaydedilmemiş cihaz).

## 93. Satın alma siparişi: onay akışı ve mobil görünüm (tarayıcı denemesi)

- Kalan üç ekran ayrı (atılacak) bir kopyada denendi: ikinci sahiple onay, verilmiş siparişi tedarikçiye e-postayla gönderme (PDF eki
  Mailpit'te görüldü), mobil genişlik (375 px).
- Bulunan ve düzeltilenler: siparişi oluşturan kişiye "Onayla" düğmesi gösteriliyordu (sunucu 403 veriyordu); artık düğme yerine
  "başka bir yetkili onaylamalı" açıklaması var ve onay bekleyen siparişte "Siparişi ver" pasif. Tedarikçi listesi boşken nereden
  ekleneceği yazmıyordu (Mal kabul → Tedarikçiler bağlantısı eklendi). Onay eşiği açıklaması, tek sahipli mağazada ikinci sahip
  gerektiğini söylüyor (mağaza çalışanı rolünde `store:write` yok, onaylayamaz). Dar ekranda detay ve taslak kalem tabloları
  sütunları birbirine yapıştırıyordu; yatay kaydırma ve sütun boşluğu eklendi.

## 94. Paylaşım önizlemesi görseli

- Bağlantı WhatsApp/LinkedIn/X'te paylaşıldığında görsel çıkmıyordu (`og:image` yoktu). `Donanex Kurumsal Kimlik v1.0`'daki logo ve
  renklerle (#1A1E25 zemin, #2456D8 ana renk) 1200×630 `public/images/paylasim.png` üretildi; metinler sitede zaten kullanılan
  cümleler ("Çok satıcılı teknoloji mağazası", "Onlarca mağaza, tek sepet, tek ödeme."), yeni iddia yok.
- Paylaşım robotları JS çalıştırmadığı ve göreli adresi çözmediği için adres `index.html`'e derlemede `VITE_SITE_URL` (= `PUBLIC_URL`)
  ile mutlak yazılıyor (`vite.config.js`, `__SITE_KOKU__`). Kök verilmezse göreli kalır (yerel geliştirme). `twitter:card` artık
  `summary_large_image`. Sayfanın kendi görseli yoksa JS tarafı da bu görseli kullanıyor (ürün sayfası kendi görselini koymaya devam eder).
- **Sınır:** Görsel "Inter" yerine sistemdeki Segoe UI ile çizildi (kurumsal kimlikte Inter dosyası paketlenmemiş).

## 95. Panelden ek bilgi sayfası

- Yeni bir bilgi sayfası (örneğin "Kargo bilgisi") açmak kod değişikliği istiyordu (`SITE_PAGE_SLUGS` sabit listesi). Artık
  Yönetim → Sayfalar → **Yeni sayfa** ile adres verilip aynı düzenleyiciyle (sürüm kilidi, değişmez geçmiş, denetim kaydı) yazılıyor.
- **Adres:** vitrinde `/sayfa/<adres>`; uygulama rotalarıyla (sepet, giriş, yönetim...) çakışamaz. 3–40 karakter, küçük harf/rakam/tire;
  Türkçe karakter yok (paylaşılan bağlantı bozulmasın). Sabit dokuz adres ek sayfa olarak açılamaz. Adres sonradan değişmez.
- **Sınır ve silme:** en çok 50 ek sayfa (kayıt anında, aynı işlem içinde sayılır). Silme yok: hukuki/kurumsal metinde "hangi sürüm ne
  zaman yayındaydı" geçmişi kaybolmasın. Taslağa almak sayfayı vitrinden, site haritasından ve kenar listesinden hemen kaldırır.
- **Vitrin:** yalnız yayındaki ek sayfalar `GET /api/pages` ile listelenir (yönetim alanları dışarı çıkmaz); site haritasına eklenir;
  bilgi sayfalarının "Diğer sayfalar" listesinde görünür. Yayında olmayan adres "Sayfa bulunamadı" gösterir ve dizine kapalıdır.
- **Tarayıcı denemesi (atılacak kopya, sayfa veritabanına elle eklendi):** ilk sürümde rota kalıbı `(?:...)` grubu içeriyordu;
  vue-router bunu reddediyor ve **bütün uygulama boş sayfa** açılıyordu (derleme ve sunucu testleri yakalamadı). Ayrıca nginx'in bilinen
  adres listesinde `sayfa` yoktu (her ek sayfa 404 durum koduyla gidiyordu). İkisi düzeltildi; tekrarlanmasın diye CI'a
  `npm run rota-denetimi` eklendi: her rota vue-router eşleyicisiyle derlenir, vitrinin üst düzey adresleri nginx listesiyle
  karşılaştırılır. Düzeltme sonrası denendi: sayfa çiziliyor, kenar listesinde ve site haritasında var, olmayan adres "bulunamadı" + noindex.
- **Yönetim ekranı denemesi (sonradan, atılacak kopyada test yöneticisiyle):** geçersiz adres reddi, yeni sayfa yayınlama, footer ve üst
  menüden `/sayfa/...` bağlantısı, SSS'ye soru ekleyip vitrinde ve FAQ verisinde görme çalıştı. Tek kusur: telefonda sayfa listesinin
  "Düzenle" düğmesi ekran dışında kalıyordu; "Son değişiklik" sütunu dar ekranda gizlendi.

## 96. Görsel yenileme: vitrin, hesap ve paneller

- **Neden:** kullanıcı tasarımı zayıf buldu; paen.com, trendyol, itopya ve aracservisi.com yalnız fikir için incelendi. Hiçbirinin rengi,
  görseli ya da düzeni kopyalanmadı; kimlik kurumsal kimlikten gelir (#2456D8, gece #1A1E25, açık yüzey #F6F7F9, Inter).
- **İmza:** logodaki çip pinleri başlıkların solunda (`.pinli`), koyu bantlarda ince devre ızgarası (`.devre`).
- **Vitrin:** ince güven şeridi + geniş arama + kategori satırı; gece zeminli kahraman ve iki karo; yenilenen ürün kartı; dört adımlık
  "Nasıl çalışır" (yalnız sistemin yaptığı şeyler); gece alt bilgi; telefonda ürün sayfasında alta sabit "Sepete ekle".
- **Hesap ve panel:** hesapta telefonda yatay sekmeler; panel menüsü gruplandı; gösterge kartı, tablo, alan ve düğmeler ortak stilden.
- **`.gece` sınıfı:** koyu bölgelerdeki bileşenler ayrıca düzenlenmeden uysun diye koyu tema jetonlarını yerel olarak tanımlar.
- **Yönetim ve mağaza paneli (kullanıcının StajDesk projesi örnek alınarak):** temaya uyan, simgelere daraltılabilen kenar menü; bekleyen
  başvuru/destek sayıları; Ctrl K ile sayfa arama; üst çubukta kullanıcı adı ve rolü; ana sayfada karşılama kartı ve kısayollar.
  Marka rengi Donanex mavisi kaldı.

## 97. Marka logoları kurulumla gelir

- **Sorun:** logo dosyaları depodaydı ama `brands.logo_url` yalnız elle doldurulmuştu; yeni kurulumda markalar harf karosuyla çıkıyordu.
- **Çözüm:** `045_brand_logos.sql` logosu boş olan bilinen markalara paketteki dosyayı bağlar; panelden yüklenmiş logoya dokunmaz.
- **Doğrulama kuralı:** marka kaydı, yüklenen görsellerin yanında yalnız `/images/markalar/<ad>.svg` biçimindeki paket yolunu kabul eder.
- **Excalibur ve Kingston:** dosyaları resmî logo değil, adın düz yazımıdır; resmîsi panelden yüklenebilir.
- **Mobil:** marka sayfası ve ana sayfadaki "Markalar" şeridi logoyu gösterir.

## 98. Baştan sona denetim

- **Tarama:** vitrin, hesap, mağaza ve yönetim sayfaları test hesaplarıyla masaüstü ve telefon genişliğinde gezildi.
- **Tablo taşması:** ekran okuyucu için gizli başlık, kaydırılabilir tablo kutusunun dışına taşıp sayfayı yana kaydırıyordu;
  `.table-wrap` konumlandırıldı. Marka listesinde telefonda ikincil sütunlar gizlendi.
- **Metin:** "onlarca mağaza" ve "binlerce ürün" veriyle uyuşmuyordu; "birden çok mağaza" yazıldı.
- **Ekran görüntüleri:** `docs/screenshots` ve `docs/ekranlar` yeni tasarımla, yalnız test verisiyle yeniden çekildi.

## 99. Arama önerileri

- Üst arama kutusu iki harften sonra en çok 3 marka ve 5 ürün önerir; yeni uç ya da tablo yok (var olan ürün araması ve marka listesi).
- Ok tuşları, Enter ve Esc çalışır; seçim yokken Enter eskisi gibi ürün listesine gider. Öneri alınamazsa kutu sessizce eski davranır.
- Ana istek metninin madde madde durumu: [ISTEK-KARSILIK.md](ISTEK-KARSILIK.md).

## 100. Bildirim tercihleri

- Hesap ayarlarından üç konu e-posta ve site içi için ayrı ayrı kapatılabilir: kargo adımları, destek yanıtları, soru ve yorum yanıtları.
- Güvenlik, giriş kodu, sipariş ve ödeme, iptal, iade ve garanti bildirimleri kapatılamaz: kişi parasını ya da hesabını ilgilendiren gelişmeyi kaçırmamalı.
- Yalnızca kapatılanlar saklanır (`notification_mutes`, migration 046); kayıt yoksa her şey açıktır, mevcut kullanıcılar etkilenmez.
- Tercihler KVKK veri dökümünde yer alır, hesap silinince silinir. Mağaza ve yönetim kutuları bu tercihlerden etkilenmez.

## 101. Puan kullanılan siparişte iade

- Müşteriye ödediği tutar döner, harcadığı puanlar geri verilir; ikisi birden tam tutar olarak verilmez.
- `refunds.amount_cents` nakit, `refunds.points_cents` puanla (platformca) karşılanmış kısımdır (migration 048).
- Satışın geri alınan tutarı ikisinin toplamıdır: mağaza hakedişi, komisyon iadesi, puan hesabı ve iade tavanı bunu kullanır.
- Eski kayıtlar değiştirilmez (defter yalnızca eklenebilir).

## 102. Kuyruk teslimi: onaylı yayın, sınırlı yeniden deneme, sınırsız outbox

- **Bağlam:** Kuyruk kesintisinde outbox on denemeden sonra olayı bir daha seçmiyordu; bağlantı
  yeniden kurulduğunda tüketiciler abone olmuyordu; tek bir SMTP hatası mesajı doğrudan ölü mektuba
  atıyordu.
- **Seçenekler:** (a) deneme sınırını büyütmek, (b) sınırı kaldırıp başarısız kaydı sıranın sonuna
  almak; tüketici tarafında (c) anında requeue, (d) TTL'li bekleme kuyruğu, (e) gecikmeli mesaj eklentisi.
- **Karar:** (b) ve (d). Ek eklenti gerektirmez, mevcut kuyruk tanımları değişmez.
- **Sonuç:** Olay kesinti süresine bağlı olmadan korunur. Kalıcı olarak yayınlanamayan bir kayıt
  sürekli denenir ve yönetim "Sistem" sayfasında bekleyen olay olarak görünür.
- **Yeniden bakma koşulu:** E-postanın tam bir kez gitmesi gerekirse tüketiciye gelen-olay tablosu
  eklenmeli.
