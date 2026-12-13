# ADR-0045: Giriş sayfası geçmişe adım bırakmaz; süresi dolan istek işlemden önce yakalanır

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
