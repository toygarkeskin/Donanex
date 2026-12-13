# ADR-0022: Konteynerler root değil, dosya sistemi salt okunur

Tüm servisler root olmayan kullanıcıyla, `read_only: true`, `cap_drop: ALL` ve
`no-new-privileges` ile çalışır. Veritabanı, Redis ve kuyruk `internal: true` bir ağdadır;
dışarıya yalnızca web ve yönetim arayüzleri açılır.

**Tuzak:** `cap_drop: ALL` Redis imajının root'tan `redis` kullanıcısına düşmesini engeller
(`setpriv: setresuid failed`); bu yüzden `user: "redis"` açıkça verilir. Aynı şekilde yönetim
arayüzleri `internal` ağdan port yayınlayamaz — ayrı bir `admin` ağı eklendi.
