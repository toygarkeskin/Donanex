# ADR-0088: Satın alma siparişinde iskonto ve KDV

- **Karar:** Siparişe tek bir iskonto yüzdesi (0–50, tam sayı) ve KDV oranı (0, 1, 10, 20) eklenir. Toplam = ara toplam − iskonto + KDV
  (KDV iskontolu tutar üzerinden); her adım kuruşa yuvarlanır. Tutarlar kalemlerden hesaplanır, ayrıca saklanmaz. Varsayılan 0:
  mevcut siparişlerin toplamı değişmez. Yalnız taslakta değişir (verilmiş siparişin kalemleri zaten kilitli).
- **Kapsam dışı:** Satır bazlı iskonto/KDV (farklı oranlı ürünler tek siparişte), tedarikçiye PDF/e-posta gönderimi ve çift onay yapılmadı.
  Mal kabul maliyeti (ağırlıklı ortalama) KDV'siz alış fiyatından hesaplanmaya devam eder.
- **Test:** `tests/unit/domain.test.ts` (purchaseOrderTotals), `api.test.ts` "iskonto ve KDV".
