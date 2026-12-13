# ADR-0095: Panelden ek bilgi sayfası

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
