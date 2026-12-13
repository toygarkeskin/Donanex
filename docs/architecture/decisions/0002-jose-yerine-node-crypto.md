# ADR-0002: `jose` yerine `node:crypto`

RS256 imzalama, doğrulama ve JWK ihracı için `node:crypto` yetiyor. `jose` ESM'dir; CommonJS
projesinde dinamik `import()` ve test tarafında ek karmaşıklık getiriyordu.

**Sonuç:** üretim bağımlılığı sayısı düştü, JWT doğrulaması (algoritma sabitleme, `alg: none`
reddi) açıkça okunabilir bir dosyada durur ve doğrudan test edilir.
