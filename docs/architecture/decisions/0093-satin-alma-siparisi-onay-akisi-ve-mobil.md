# ADR-0093: Satın alma siparişi: onay akışı ve mobil görünüm (tarayıcı denemesi)

- Kalan üç ekran ayrı (atılacak) bir kopyada denendi: ikinci sahiple onay, verilmiş siparişi tedarikçiye e-postayla gönderme (PDF eki
  Mailpit'te görüldü), mobil genişlik (375 px).
- Bulunan ve düzeltilenler: siparişi oluşturan kişiye "Onayla" düğmesi gösteriliyordu (sunucu 403 veriyordu); artık düğme yerine
  "başka bir yetkili onaylamalı" açıklaması var ve onay bekleyen siparişte "Siparişi ver" pasif. Tedarikçi listesi boşken nereden
  ekleneceği yazmıyordu (Mal kabul → Tedarikçiler bağlantısı eklendi). Onay eşiği açıklaması, tek sahipli mağazada ikinci sahip
  gerektiğini söylüyor (mağaza çalışanı rolünde `store:write` yok, onaylayamaz). Dar ekranda detay ve taslak kalem tabloları
  sütunları birbirine yapıştırıyordu; yatay kaydırma ve sütun boşluğu eklendi.
