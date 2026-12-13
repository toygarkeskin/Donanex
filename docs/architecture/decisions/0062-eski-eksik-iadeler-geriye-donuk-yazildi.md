# ADR-0062: Eski eksik iadeler geriye dönük yazıldı

**Karar (kullanıcı, 2026-11-30):** 021'den önce iptal edilen ödenmiş paketler için eksik tutar
`cancellation` iadesi olarak yazılır (026 göçü). Yalnızca benzetimle ödenmiş siparişler: gerçek
sağlayıcıyla ödenmiş bir siparişe yazılan iade sağlayıcıya iade çağrısı başlatır, onlar elle ele alınır.
