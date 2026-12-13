# ADR-0004: İzinler jetona gömülmez

Gömülü izinler jeton süresi boyunca donar: yetkisi alınan bir kullanıcı 15 dakika yetkili kalır.

İzinler her istekte sunucuda çözülür, Redis'te 5 dk önbelleklenir; rol değişimi, parola değişimi ve
askıya alma önbelleği **siler** — değişiklik anında geçerli olur.

**Bedeli:** her istekte bir önbellek okuması. Yetki değişiminin anında geçmesi buna değer.
