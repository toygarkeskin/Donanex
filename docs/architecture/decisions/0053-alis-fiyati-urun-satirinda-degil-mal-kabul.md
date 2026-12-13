# ADR-0053: Alış fiyatı ürün satırında değil, mal kabul kaleminde

**Sorun:** depo/tedarik isteniyordu: mal kabul, tedarikçi, alış fiyatı geçmişi.

**Karar:** ürüne "maliyet" sütunu eklenmedi. Alış fiyatı yalnızca değiştirilemez mal kabul
kalemlerinde durur; son ve ortalama alış oradan hesaplanır. Böylece maliyet vitrin sorgularına
yanlışlıkla sızamaz ve geçmiş hiçbir zaman üzerine yazılmaz. Kabul stoğu artırır; neden stok
defterine kabul numarasıyla düşer. Mal kabulü depo işi sayıldığı için ürün düzenleme yetkisi
(çalışan dahil) yeterli.

**Kapsam dışı:** depolar arası transfer (tek depo), tedarikçi faturasının muhasebeleşmesi,
satın alma siparişi. Tedarikçi iletişim bilgisi (kişisel veri olabilir) bilerek tutulmuyor.
