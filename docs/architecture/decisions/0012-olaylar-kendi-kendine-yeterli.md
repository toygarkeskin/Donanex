# ADR-0012: Olaylar kendi kendine yeterli

E-posta tüketicisi alıcıyı yalnızca olay içeriğinden bulur, veritabanına geri dönmez.

Dönseydi: olay işlenirken kullanıcı silinmiş olabilir, worker'ın DB'ye erişimi şart olur ve tüketici
test etmesi zor bir bağımlılık zincirine girerdi. `STORE_APPROVED` olayında `email`/`fullName`
unutulmuştu; entegrasyon testi "alıcı yok" diye yakaladı.
