# ADR-0067: İçerik yönetimi 1. dilim: marka ve banner panelden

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
