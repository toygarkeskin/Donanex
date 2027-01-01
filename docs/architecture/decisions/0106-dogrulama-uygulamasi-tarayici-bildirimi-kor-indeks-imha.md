# ADR-0106: Doğrulama uygulaması, tarayıcı bildirimi, telefon kör indeksi ve süre sonunda imha

- **Bağlam:** Dört eksik giderildi: e-postaya bağlı olmayan ikinci adım, site kapalıyken bildirim, şifreli
  telefonda arama ve 10 yıllık saklama süresi dolan kayıtların imhası (ADR-0063, ADR-0079'da açık bırakılmıştı).
- **Karar, doğrulama uygulaması (TOTP, RFC 6238):** İsteğe bağlıdır. Açıkken girişte e-posta gitmez; e-posta kodu
  isteyince gönderilen yedektir. Aynı kod iki kez geçmez. Sır şifreli saklanır; parola sıfırlama uygulamayı da kaldırır.
- **Karar, tarayıcı bildirimi (Web Push, RFC 8291/8292):** Ek paket yok, `node:crypto` ile yazıldı (bkz. ADR-0002).
  Abonelik oturuma bağlıdır, çıkışta durur. Adres yalnızca bilinen tarayıcı servislerinden biri olabilir ve yönlendirme
  izlenmez; aksi halde sunucuya iç ağ adresi çağırtılabilirdi. Anahtar verilmezse özellik kapalıdır.
  Teslim en iyi çabadır: hata yeniden denenmez, bildirim site içinde zaten durur.
- **Karar, kör indeks:** Telefonun son 10 hanesinin HMAC-SHA256 özeti. Anahtar, etkin şifreleme anahtarından sütun başına
  ayrı türetilir. Yalnızca tam numara eşleşir. Bedeli: aynı numaralı satırlar veritabanında birbirine eş görünür.
- **Karar, imha:** Worker işi, süresi dolan hesabın siparişlerini (ödeme, iade, garanti zincirleme) ve boş hesap satırını siler.
  Tetikleyiciler **devre dışı bırakılmaz** (tablo kilidi ve başka oturumlara etkisi olurdu): göç 057, yalnızca
  `donanex.imha` ayarı açık transaction'da ve yalnızca sipariş üzerinden zincirleme silmeye izin verir. Her hesap için
  kişi bilgisi içermeyen `user.purged` denetim kaydı aynı transaction'da yazılır.
- **Sonuç:** İmha geri alınamaz. Yedekler kendi saklama süresi dolana kadar eski kayıtları taşır. Destek talepleri ve
  yorumlar imha kapsamında değildir; yazar adı hesap silinirken anonimleşir, yazılan metin kalır.
- **Yeniden bakma koşulu:** Hukuki inceleme farklı bir süre ya da kapsam isterse.
