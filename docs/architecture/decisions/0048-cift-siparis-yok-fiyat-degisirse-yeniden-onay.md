# ADR-0048: Çift sipariş yok; fiyat değişirse yeniden onay; satırda stok kodu

**Yarış durumu.** Sipariş verirken sepet satırları kilitsiz okunuyordu; ürün kilidi yalnızca sırayı
belirliyordu. Çift tıklamada ikinci istek, birincinin sepeti "dönüştürüldü" işaretlemesinden sonra
elindeki eski satırlarla İKİNCİ bir sipariş açabiliyordu. Sepet satırı artık işlemin başında
`FOR UPDATE` ile kilitleniyor; ikinci istek kilidi bekliyor, sepeti dönüştürülmüş bulup `409`
alıyor. Test: aynı sepetten eşzamanlı iki istek → tek sipariş, stok bir kez düşüyor.

**Idempotency-Key.** Ağ koptu, yanıt gelmedi, istemci tekrar denedi: aynı anahtarla ilk yanıt dönüyor
(önbellekte 15 dk, anahtarın özeti). Anahtar alıcıya bağlı; misafirde sepet çerezine bağlanamıyor
çünkü ilk yanıt çerezi siliyor, iletişim e-postası kullanılıyor. Web ve telefon her sipariş denemesi
için rastgele anahtar gönderiyor.

**Fiyat onayı.** İstemci ekrandaki toplamı gönderiyor; satıcı fiyatı arada değiştirdiyse sipariş
açılmıyor, yeni toplam dönüyor, kullanıcı görüp yeniden onaylıyor. Alan isteğe bağlı (eski
istemciler etkilenmiyor).

**Stok kodu.** Sipariş satırı ad, görsel ve fiyatın yanında stok kodunu da o anki haliyle saklıyor
(migration 010, yalnız sütun ekleme; eski satırlar boş kalıyor, uydurulmuyor).

**CI.** GitHub Actions: tip kontrolü, `npm audit` (üretim, yüksek ve üstü), bütün testler
(yereldeki docker-compose.test.yml), arayüz derlemesi; CodeQL güvenlik analizi; Dependabot haftalık
öneri (test dalına PR, kendisi birleştirmiyor). İş akışları yalnızca `contents: read` yetkisiyle
çalışıyor.
