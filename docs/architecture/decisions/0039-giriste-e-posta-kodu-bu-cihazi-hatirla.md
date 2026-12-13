# ADR-0039: Girişte e-posta kodu; "bu cihazı hatırla" isteğe bağlı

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
