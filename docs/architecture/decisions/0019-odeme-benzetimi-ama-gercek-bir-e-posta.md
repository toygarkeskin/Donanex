# ADR-0019: Ödeme benzetimi, ama gerçek bir e-posta sunucusu

Spec "her şey demo edilebilsin, e-posta gerçekten gönderiliyormuş gibi davransın" diyor.

- **Ödeme:** `PAYMENTS_MODE=simulated`. Kart alanı yok, ödeme kaydı gerçek (`payments` tablosu),
  sipariş gerçekten `paid` olur.
- **E-posta:** gerçek SMTP ile **Mailpit**'e gönderilir. Kod yolu üretimdekiyle aynıdır; yalnızca
  varış noktası yereldir. "Sahte mailer" kullanılmadı: o zaman SMTP yolu hiç sınanmamış olurdu.

Üretim ayarlarında config doğrulaması `simulated` ödemeyi **reddeder** — benzetim yanlışlıkla
canlıya çıkamaz.
