# ADR-0069: Medya kütüphanesi: ortak, kapsamlı, arşivlenen görsel temeli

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
