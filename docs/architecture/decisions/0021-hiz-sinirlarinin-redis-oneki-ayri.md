# ADR-0021: Hız sınırlarının Redis öneki ayrı

Başta tüm limitler varsayılan öneki paylaşıyordu: tek sayaç, en dar limit (parola sıfırlama)
birkaç istekte bütün API'yi 429'a düşürüyordu.

Her limiterin kendi öneki var (`rl:<ad>:`). Yeni bir limiter eklerken önek vermeyi unutmayın.
