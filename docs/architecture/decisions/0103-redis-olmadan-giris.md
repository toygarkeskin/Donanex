# ADR-0103: Redis olmadan giriş

Bekleyen giriş isteği ve passkey töreni yalnızca Redis'teydi; Redis kapalıyken kimse giriş yapamıyordu.
Bu kayıtlar artık PostgreSQL'de (`transient_entries`, migration 049) tutulur: tek kullanımlıkları
`DELETE … RETURNING` ile atomik alınır, süresi dolanlar zamanlanmış işle silinir.

Redis erişilemezken hız sınırı ve hesap başına bekleme **kapanmaz**, süreç içi sayaca düşer. Bedeli:
birden çok API kopyasında sınır kesinti boyunca kopya başına sayılır. Açılışta Redis yoksa sunucu 5 saniye
bekleyip devam eder.

**Reddedilen:** kesintide sınırlayıcıyı devre dışı bırakmak (parola denemesi sınırsız kalırdı).

Redis erişilemezken kapatılan oturum veritabanından denetlenir; siparişin tekrar kaydı da PostgreSQL'dedir
(takip kodu şifreli).

**Kalan sınır:** Redis yeniden başlatılır ya da iptal işaretini bellekten atarsa, kapatılan oturumun erişim
jetonu süresi dolana kadar geçerli kalabilir. Anlık bildirim akışı açılışta Redis yoksa kapalıdır.
