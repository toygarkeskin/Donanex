# ADR-0011: Transactional outbox

Olay doğrudan RabbitMQ'ya yazılsaydı iki uçlu bir tutarsızlık kapısı açılırdı: veri yazıldı ama olay
gitmedi (e-posta yok), ya da olay gitti ama transaction geri alındı (olmayan sipariş için e-posta).

Olaylar `outbox_messages` tablosuna veriyle **aynı transaction'da** yazılır; `worker` süreci
`FOR UPDATE SKIP LOCKED` ile okuyup kuyruğa aktarır.

**Bedeli:** olaylar milisaniyeler yerine saniye içinde gider. E-posta için fazlasıyla yeterli.
