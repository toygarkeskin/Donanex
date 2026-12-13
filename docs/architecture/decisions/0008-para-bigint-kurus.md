# ADR-0008: Para `BIGINT` kuruş

`NUMERIC` doğru ama JavaScript tarafında metin/`Number` dönüşümünde yuvarlama sürprizi üretir;
`float` zaten baştan yanlıştır.

Her yerde tam sayı kuruş. Aritmetik yalnızca `domain/shared/Money` içinde.

**Tuzak:** pg sürücüsü BIGINT'i **metin** döndürür. Tek bir yerde (`pool.js`) tip çözücüsü
tanımlandı; bu yapılmadan önce `Money.fromCents("6700000")` "Tutar geçersiz." hatası veriyordu.
