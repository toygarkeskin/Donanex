# ADR-0017: Yetki iki kat denetlenir

Rotada `requirePermission(...)`, handler'da `assertCan(...)`.

İkincisi gereksiz görünür. Amacı şu: bir rota yanlışlıkla korumasız bırakılırsa iş mantığı yine de
yetkisiz çalışmaz. Güvenlik tek bir satırın dikkatine bağlı kalmaz.
