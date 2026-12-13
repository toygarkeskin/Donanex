# ADR-0087: Sadakat puanı ödemede kullanılır; indirimi platform karşılar

- **Kural:** 1 puan = 0,50 TL. Bir siparişin (kupon sonrası) en çok %50'si puanla ödenir. `checkout.loyaltyPoints` (tam sayı, isteğe
  bağlı); bakiye kullanıcı satırı kilitli okunur, aşılırsa 400. Üyeliksiz (misafir) sipariş puan kullanamaz. Puan kuponun ÜSTÜNE
  uygulanır; ikisi birlikte kullanılabilir.
- **Kim karşılar (kullanıcı kararı):** Platform. Mağazanın hakedişi (alt toplam − kupon) ve komisyonu DEĞİŞMEZ; müşteri daha az öder.
  `orders.total_cents` ödenen tutardır, `loyalty_discount_cents` platformun payıdır; mutabakat kuralı artık
  `SUM(paket net) = total_cents + loyalty_discount_cents` (package_total_mismatch buna göre). Puan paketlere net tutarlarıyla
  orantılı dağıtılır (`order_packages.loyalty_points_used/_discount_cents`).
- **Defter:** Harcama (`spent`, negatif) ve geri verme (`restored`) deftere tetikleyiciyle yazılır; `sadakat_harca` kullanıcıyı kilitler
  ve bakiye yetmezse işlemi reddeder (bakiye uygulama koduna güvenmeden negatife inemez). `sadakat_esitle` genişletildi:
  kazanma artık ÖDENEN net tutardan (puanla ödenen kısım hariç, iade düşülmüş); paket iptal edilirse harcanan puanın tamamı, iadede
  iade oranında geri verilir.
- **Sınır (önemli):** `PAYMENTS_MODE=iyzico` iken puan kullanımı KAPALI (409 `loyalty_unavailable`). Pazaryeri bölünmüş ödemede
  sağlayıcıya platform indirimi nasıl gönderilir, sandbox'ta doğrulanmadı; doğrulanmadan açılmaz. Benzetilmiş (simulated) kipte çalışır.
  İade kayıtları mağaza muhasebesi tutarıdır; puanla ödenen kısım için müşteriye nakit değil puan geri verilir.
- **Test:** `tests/unit/domain.test.ts` (Order.applyLoyalty), `api.test.ts` "sadakat puanı ödemede kullanılır".
