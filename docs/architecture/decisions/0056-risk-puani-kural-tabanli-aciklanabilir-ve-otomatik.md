# ADR-0056: Risk puanı kural tabanlı, açıklanabilir ve otomatik işlem yapmaz

**Sorun:** dolandırıcılık/risk puanı isteniyordu, ama "yapay zekâ tek başına hesabı kapatmasın
veya ödemeyi kesin reddetmesin; açıklanabilir sinyal, yanlış pozitif incelemesi ve insan kararı
olsun" koşuluyla.

**Karar:** puan domain'de saf bir fonksiyon (`RiskScore.assessRisk`): her puan hangi sinyalden
geldiğini söyleyen satırların toplamı. Sinyaller siparişin verildiği ana göre sayılır, puan
saklanmaz; aynı sipariş her bakışta aynı açıklamayı verir. Yönetici "meşru" ya da gerekçeli
"şüpheli" işaretler; karar yalnızca eklenen bir kayıttır ve hiçbir işlemi tetiklemez.

**Gizlilik:** gerekçeler (başarısız giriş, parola sıfırlama) müşterinin hesap güvenliği bilgisi.
Mağaza yalnızca seviyeyi ve platform kararını görür, müşteri hiçbirini görmez.

**Kapsam dışı:** makine öğrenmesi modeli, cihaz parmak izi, ödeme sağlayıcısının risk verisi
(sağlayıcı seçilince eklenebilir).
