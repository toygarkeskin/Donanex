# ADR-0052: Kupon mağazanın; indirim satıra dağıtılır

**Sorun:** kampanya/kupon isteniyordu, ama komisyon ve hakediş oranları henüz kararlaştırılmadı.
Platformun karşıladığı bir indirim hakediş hesabını bilinmeyen bir orana bağlardı.

**Karar:** kupon mağaza kuponu: indirimi kuponu açan mağaza karşılar ve yalnızca o mağazanın
paketine uygulanır; siparişte tek kupon. Kurallar domain'de (`Coupon.ts`), denetim sipariş
transaction'ında kupon satırı kilitlenerek yapılır. İndirim paketin satırlarına orantılı
dağıtılır (en büyük kalan yöntemi; toplam tam tutar eder) ve sipariş anında saklanır. İade,
satırın ödenen birim fiyatından yapılır (birim payı yukarı yuvarlanarak düşülür: kısmi iadelerin
toplamı ödenen tutarı aşamaz). Mağaza cirosu net tutardan sayılır.

**Kapsam dışı:** platform kuponu, kupon üst üste kullanma, kategori/ürün bazlı kupon. Platform
kuponu komisyon kararından sonra ayrı bir defter kaydıyla eklenebilir.
