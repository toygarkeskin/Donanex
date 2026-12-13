# ADR-0037: Mağaza kategori ekleyebilir; aynı ad yeni kategori açmaz

Kategori listesi sabitti ve "RAM" satmak isteyen mağaza ürününü ekleyemiyordu. Ürün formundan
yeni kategori eklenebiliyor ama ekleme **bul-ya-da-oluştur**: kısa ada (`slug`) çevrilen ad
varsa mevcut kategori dönüyor (200), yoksa oluşuyor (201). İki mağaza "Ram" ve "RAM" yazınca iki
kategori olmuyor. Yetki ürün yazma yetkisiyle aynı (`catalog:product:write`); her ekleme denetim
kaydına düşüyor, gereksiz kategori yönetimden temizlenebilsin diye.
