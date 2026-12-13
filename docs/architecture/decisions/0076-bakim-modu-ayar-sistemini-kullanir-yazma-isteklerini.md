# ADR-0076: Bakım modu: ayar sistemini kullanır, yazma isteklerini 503 ile durdurur

- **Yeni tablo yok.** `site_settings` anahtarı `maintenance` (belge: yalnız ziyaretçi mesajı). Yayında = bakım AÇIK;
  taslak ya da kayıt yok = kapalı. Sürüm geçmişi ve denetim kaydı her açma/kapamayı tutar.
- **Açıkken:** gezinme (GET) sürer; `/api` altındaki yazma istekleri 503 + `Retry-After` döner. Açık kalanlar:
  yönetim paneli (bakımı kapatabilmek için), giriş, OAuth ve ödeme sağlayıcısı geri çağrıları (alınmış ödeme kaybolmasın).
- **Vitrin:** en üstte şerit (60 sn'de bir yenilenir). Yönetim: Yönetim → Bakım modu.
- **Henüz yok:** zamanlanmış açma/kapama, yönetici IP'sine göre muafiyet.
