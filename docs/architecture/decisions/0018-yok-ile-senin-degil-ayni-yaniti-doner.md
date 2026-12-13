# ADR-0018: "Yok" ile "senin değil" aynı yanıtı döner

Başkasının siparişi de, olmayan sipariş de 404 döner. Sahiplik koşulu sorgunun **parçasıdır**, ayrı
bir kontrol değildir.

Ayrı olsaydı 403/404 farkı numara deneyerek kayıt varlığını öğrenmeye yarardı; ayrıca "kontrolü
yazmayı unutmak" mümkün olurdu — sorgunun parçası olduğu için unutulamaz.
