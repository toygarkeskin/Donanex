# ADR-0051: Stok defteri veritabanı tetikleyicisiyle yazılır

**Sorun:** stok sipariş, iptal, iade, garanti değişimi, form ve CSV ile değişiyor; "bu ürünün
stoğu neden 7" sorusunun cevabı yoktu.

**Karar:** hareketi uygulama değil, `products.stock` üzerindeki tetikleyici yazar. Uygulama
yalnızca nedeni transaction'a özel bir ayarla bildirir. Böylece unutulan bir çağrı yeri hareketi
kaybetmez, en kötü ihtimalle `unspecified` nedenle yazılır; entegrasyon testi bu nedenin hiç
oluşmadığını ve her ürünün defter toplamının stoğa eşit olduğunu denetler. Defter yalnızca
eklenebilir; düzeltme ters yönde yeni bir hareketle yapılır.

**Bedel:** iş kuralı kısmen SQL'de; tetikleyici göç dosyasında belgelenmiş ve testle korunuyor.
