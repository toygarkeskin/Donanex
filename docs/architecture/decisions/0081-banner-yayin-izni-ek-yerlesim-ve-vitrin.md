# ADR-0081: Banner yayın izni, ek yerleşim ve vitrin görseli işleme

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
