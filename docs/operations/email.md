# E-posta

Donanex e-postayı standart SMTP ile gönderir. Kendi e-posta sunucusu yoktur ve gerekmez:
herhangi bir işlemsel e-posta sağlayıcısının (Brevo, Postmark, Resend, Amazon SES, Mailgun,
SendGrid…) SMTP bilgileri yeter. Kod değişikliği gerekmez, yalnızca `.env`.

## Hangi e-posta kime gider

Alıcı her zaman olayın kendi verisindeki adrestir; sabit ya da ortak bir alıcı yoktur.

| E-posta | Alıcı |
|---|---|
| Kayıt ve e-posta doğrulama, giriş kodu, parola sıfırlama, güvenlik uyarıları | Hesabın adresi |
| Sipariş, ödeme, kargo, iade, garanti | Siparişte verilen iletişim adresi (misafirde de) |
| Destek talebi, ürün sorusu yanıtı | Talebi / soruyu yazan |
| Mağaza onayı | Mağaza sahibi |
| Satın alma siparişi | Mağazanın girdiği tedarikçi adresi |

Kapatılabilir bildirimlerde alıcının tercihi uygulanır; güvenlik e-postaları kapatılamaz.

## Geliştirme

`SMTP_HOST=mail` (varsayılan): posta compose içindeki Mailpit'e gider, `http://localhost:8093`
adresinde görünür ve internete çıkmaz. `docker compose` kullanmadan çalıştırırken `SMTP_HOST`
boşsa hiçbir şey gönderilmez, yalnızca günlüğe yazılır.

## Üretim

```ini
SMTP_HOST=<sağlayıcının SMTP sunucusu>
SMTP_PORT=587            # ya da 465 ile SMTP_SECURE=true
SMTP_SECURE=false
SMTP_USER=<SMTP kullanıcı adı>
SMTP_PASS=<SMTP parolası ya da API anahtarı>
SMTP_FROM=Donanex <noreply@donanex.com>
```

`NODE_ENV=production` iken:

- `SMTP_HOST` boş, `mail`, `mailpit` ya da localhost ise sunucu **başlamaz**.
- `SMTP_FROM` `.test`/`.local` uzantılıysa sunucu başlamaz.
- 587 portunda STARTTLS zorunludur; kimlik bilgisi düz metin gönderilmez.
- `docker-compose.prod.yml` Mailpit'i hiç başlatmaz.

## Alan adı kayıtları (zorunlu)

Gönderen alan adı (`donanex.com`) sizin olmalı ve sağlayıcının panelinde doğrulanmalıdır.
Kayıtların gerçek değerlerini sağlayıcı verir; DNS'e siz eklersiniz.

| Kayıt | Ne işe yarar | Örnek |
|---|---|---|
| Alan adı doğrulaması | Alan adının sizin olduğunu kanıtlar | Sağlayıcının verdiği TXT |
| SPF | Hangi sunucular bu alan adıyla gönderebilir | `TXT @ "v=spf1 include:<sağlayıcı> -all"` (alan adında **tek** SPF kaydı olur) |
| DKIM | Postanın imzası | Sağlayıcının verdiği `<seçici>._domainkey` CNAME/TXT |
| DMARC | SPF/DKIM tutmazsa ne yapılacağı ve rapor | `TXT _dmarc "v=DMARC1; p=none; rua=mailto:dmarc@donanex.com"` — raporlar temizse `p=quarantine`, sonra `p=reject` |

## Hata ve yeniden deneme

- Olaylar önce veritabanındaki outbox'a, oradan RabbitMQ'ya yazılır; SMTP arızası müşteri
  isteğini bekletmez ve olayı kaybettirmez.
- Gönderilemeyen posta 30 saniye arayla 5 kez yeniden denenir, sonra `donanex.email.failed`
  kuyruğunda bekler. Uzun bir sağlayıcı kesintisinden sonra bu kuyruğa bakın
  (RabbitMQ arayüzü → Queues). Kuyruk kendiliğinden boşalmaz.
- Gönderilen olay 7 gün boyunca işaretlenir; yeniden teslimde ikinci posta gitmez.
- Günlükte (Seq) alıcı adresi maskelenir: `a***@ornek.com`.
- Sağlayıcının kabul ettiği ama sonradan geri dönen (bounce) postayı uygulama görmez;
  sağlayıcının panelinden izlenir.

## Gerçek satışa geçerken

Sitedeki "demo ortamı" metinleri (giriş/kayıt ekranının alt satırı, alt bilgi ve bilgi sayfaları,
`frontend/src/content/bilgiSayfalari.js`) e-postanın gerçek adreslere gitmediğini söyler; güncelleyin.

## İlk denemede

Yalnızca **kendi** adresinizle kayıt olup doğrulama ve parola sıfırlama postalarını deneyin.
Demo verisi açıkken (`SEED_DEMO_DATA=true`) gerçek SMTP bağlamayın: uydurma adreslere gönderim
denenir ve sağlayıcıdaki itibarınız düşer.
