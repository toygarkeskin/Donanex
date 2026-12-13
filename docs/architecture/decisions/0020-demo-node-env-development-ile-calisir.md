# ADR-0020: Demo `NODE_ENV=development` ile çalışır

`SEED_DEMO_DATA=true`, `PAYMENTS_MODE=simulated` ve `COOKIE_SECURE=false` üretimde reddedilir.
Demoyu üretim kılığına sokmak için bu doğrulamaları gevşetmek yerine demo açıkça geliştirme
ortamında bırakıldı: doğrulama sert kalsın, demo dürüst olsun.
