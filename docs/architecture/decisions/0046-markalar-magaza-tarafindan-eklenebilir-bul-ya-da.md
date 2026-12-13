# ADR-0046: Markalar mağaza tarafından eklenebilir (bul ya da oluştur)

Markalar yalnızca demo verisinden geliyordu. Listede olmayan markanın ürünü (ör. Kingston) markasız
kalıyor, ürün sayfasında marka bağlantısı çıkmıyordu; ürün formu da vitrin listesini kullandığı
için satışta ürünü olmayan marka seçilemiyordu. Kategorilerdeki çözüm (37) markalara da uygulandı:
ürün formunda "Yeni marka ekle", CSV'de `marka` sütunu. Kısa ad addan türetiliyor; aynı kısa adla
marka varsa yenisi açılmıyor. Kategoriden farkı: CSV'de bilinmeyen kategori içe aktarmayı
durdururken bilinmeyen marka AÇILIYOR — kategori vitrinin iskeleti, yanlış yazılırsa ürün
kaybolur; marka ise üreticinin adı. Mağazanın açtığı marka onaysız başlıyor; boş marka vitrine
çıkmıyor.
