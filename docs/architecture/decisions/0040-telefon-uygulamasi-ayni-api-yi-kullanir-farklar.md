# ADR-0040: Telefon uygulaması aynı API'yi kullanır; farklar istemci kimliğine bağlı

Donanex Mobil (Expo) ayrı bir arka uç istemiyor; web'le aynı uçları kullanıyor. Telefonun
tarayıcıdan farkı üç yerde, üçü de sunucuda dar tutuldu:

- **`donanex-mobil` OAuth istemcisi**: açık istemci, PKCE zorunlu, yalnız `shop` kapsamı
  (mağaza/yönetim web'de). Dönüş adresi `donanexmobil://giris` hiç açılmıyor; uygulama kodu
  yanıttaki adresten okuyor.
- **`/oauth/authorize` JSON**: React Native fetch 302'yi kendisi izliyor ve `Location`'ı
  okutmuyor. `Accept: application/json` gönderene aynı adres gövdede veriliyor — yeni bilgi
  açılmıyor, `Location`'daki ne ise o.
- **Yenileme jetonu gövdede, yalnız mobile**: telefonda çerez kavanozu güvenilir değil; jeton
  cihazın şifreli deposunda (Keychain/Keystore) tutuluyor. Karar `client_id`'ye bağlı ve kod
  ile jetonun o istemciye ait olduğu `ExchangeToken`'da zaten doğrulanıyor; web istemcisinin
  jetonu hiçbir koşulda gövdeye düşmüyor (test var).
- **Misafir sepeti `X-Sepet` başlığı**: çerez yoksa okunuyor, UUID biçimi şart; gizliliği
  çerezdekiyle aynı.
