# ADR-0094: Paylaşım önizlemesi görseli

- Bağlantı WhatsApp/LinkedIn/X'te paylaşıldığında görsel çıkmıyordu (`og:image` yoktu). `Donanex Kurumsal Kimlik v1.0`'daki logo ve
  renklerle (#1A1E25 zemin, #2456D8 ana renk) 1200×630 `public/images/paylasim.png` üretildi; metinler sitede zaten kullanılan
  cümleler ("Çok satıcılı teknoloji mağazası", "Onlarca mağaza, tek sepet, tek ödeme."), yeni iddia yok.
- Paylaşım robotları JS çalıştırmadığı ve göreli adresi çözmediği için adres `index.html`'e derlemede `VITE_SITE_URL` (= `PUBLIC_URL`)
  ile mutlak yazılıyor (`vite.config.js`, `__SITE_KOKU__`). Kök verilmezse göreli kalır (yerel geliştirme). `twitter:card` artık
  `summary_large_image`. Sayfanın kendi görseli yoksa JS tarafı da bu görseli kullanıyor (ürün sayfası kendi görselini koymaya devam eder).
- **Sınır:** Görsel "Inter" yerine sistemdeki Segoe UI ile çizildi (kurumsal kimlikte Inter dosyası paketlenmemiş).
