# ADR-0057: Varyant = ayrı ürün satırı, grup onları bağlar

**Sorun:** her varyant için ayrı SKU ve stok bakiyesi isteniyordu (A.3). Ürün tablosu tek SKU ve
tek stok tutuyordu.

**Seçenekler:** (1) `product_variants` tablosu; stok, fiyat ve SKU varyanta taşınır, sepet ve
sipariş varyant kimliği tutar. (2) Her varyant ayrı ürün satırı; bir grup onları bağlar.

**Karar (2):** stok, stok defteri tetikleyicisi, sepet, sipariş, mal kabul, iade, garanti ve kupon
zaten ürün satırı başına doğru çalışıyor ve testli; (1) hepsini yeniden yazmayı ve mevcut veriyi
taşımayı gerektirirdi. (2)'de varyantın kendi adresi, görselleri, yorumları ve stok geçmişi de
olur. Grup tutarlılığı veritabanında korunur: bileşik dış anahtar (aynı mağaza), grupta tekil
seçenek ve SKU. Sipariş kalemine varyant açıklaması o anki hâliyle yazılır (G.1).

**Bedel:** yorumlar varyant başına ayrı. Vitrin grubu tek kartla gösterir; temsilci filtrelere uyan
varyantlardan stokta olan en ucuzu (arama yalnızca bir varyanta uysa da grup kaybolmaz). Var olan
SKU'lar mağaza içinde tekil değildi; göç mevcut veriyi bozmamak için tekilliği yalnızca
gruptaki ürünlere uygular.
