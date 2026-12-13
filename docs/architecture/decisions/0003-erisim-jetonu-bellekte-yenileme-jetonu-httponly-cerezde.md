# ADR-0003: Erişim jetonu bellekte, yenileme jetonu HttpOnly çerezde

`localStorage` XSS'te okunabilir; çereze konan **erişim** jetonu ise her isteğe kendiliğinden
eklenip CSRF yüzeyini büyütür.

Bu yüzden: erişim jetonu yalnızca Pinia'da (bellekte), yenileme jetonu HttpOnly + SameSite=Strict
çerezde. Sayfa yenilenince sessiz yenileme oturumu geri getirir.

**Bedeli:** uygulama her açılışta bir yenileme isteği yapar. Kabul edildi.
