# ADR-0027: Görsel yükleme multipart değil, ham gövde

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
kullanımı zamanla artar. [SECURITY.md](../../security/hardening.md) içinde not edildi.
