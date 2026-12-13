# ADR-0036: Öneriler: tamamlayıcı kategori haritası, kategoriler dönüşümlü

"Bunları da alabilirsiniz" önerisi, sepetteki ürünle **aynı kategoriden** değil, onu tamamlayan
kategorilerden geliyor: mouse için mousepad, klavye, kulaklık, monitör — ikinci bir mouse değil.
Harita domain'de (`Complements.ts`) elle yazılmış bir tablo; satın alma verisinden öğrenmek bu
ölçekte (birkaç düzine ürün) gürültüden başka bir şey üretmezdi.

SQL'de `ROW_NUMBER() OVER (PARTITION BY kategori)` ile kategoriler **dönüşümlü** diziliyor:
önce her tamamlayıcı kategoriden bir ürün, sonra ikinciler. Böylece şeridin ilk ekranı tek bir
kategoriyle dolmuyor. Sepetteki ürünler, stokta olmayanlar ve kapalı mağazanın ürünleri
çıkarılıyor. Tamamlayıcı bulunamazsa (boş sepet, haritada olmayan kategori) genel bir karışık
liste dönüyor; yanıt hangisi olduğunu `basis` ile söylüyor. 60 saniye önbellekte.
