# ADR-0049: Passkey (WebAuthn) ile giriş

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
