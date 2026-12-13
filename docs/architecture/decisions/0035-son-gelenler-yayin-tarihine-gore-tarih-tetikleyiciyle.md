# ADR-0035: "Son gelenler" yayın tarihine göre; tarih tetikleyiciyle

Ana sayfadaki liste `created_at`'e göre sıralanıyordu ve ürün formu varsayılan olarak **taslak**
açıyordu. Satıcı ürünü bugün taslak kaydedip yarın yayınlayınca ürün listenin ortasında
kalıyordu: kullanıcı "eklediğim ürün çıkmıyor" diye gördü.

Artık `products.published_at` var ve **ilk** etkinleşmede bir tetikleyici (`urun_yayin_tarihi`)
dolduruyor. Uygulamada değil veritabanında, çünkü durumu değiştiren yol tek değil (form, toplu
içe aktarma, yönetim): birinde unutulsa sessizce yanlış sıralanırdı. Yayından kaldırıp yeniden
yayınlamak tarihi **yenilemiyor** — yoksa satıcı ürünü aç-kapa yaparak listenin başına taşırdı.
Formun varsayılanı da "yayında" oldu.
