# ADR-0024: Panel ekranları tembel yüklenir

Vitrine gelen ziyaretçi yönetim panelinin kodunu indirmez. Rotalar `() => import(...)` ile
tanımlıdır; ilk yük küçük kalır.

Rotalardaki rol korumaları **kullanım kolaylığı** içindir, güvenlik değildir: asıl denetim
sunucudadır.
