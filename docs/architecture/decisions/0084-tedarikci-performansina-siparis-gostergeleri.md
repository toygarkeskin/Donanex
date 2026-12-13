# ADR-0084: Tedarikçi performansına sipariş göstergeleri

- **Karar:** `supplier-performance` yanıtına tedarikçi başına `ordersPlaced` (verilen ve alınan siparişler), `ordersReceived`, `avgLeadDays`
  (verilme anından siparişin tamamen karşılandığı ana ortalama gün) ve `onTimePercent` eklendi.
- **Zamanında:** yalnız beklenen teslim tarihi girilmiş ve tamamen alınmış siparişler sayılır; sipariş, son kabulün
  (Europe/Istanbul günü) beklenen tarihe kadar gerçekleşmesiyle zamanında kabul edilir. Tarihi olmayan sipariş orana girmez, hiç
  örnek yoksa değer boştur (sıfır değil).
- **Sınır:** kısmi teslimat siparişin tamamı gelene kadar "teslim" sayılmaz; tedarikçi yalnız ilk partiyi zamanında verse de oran düşebilir.
- **Test:** `api.test.ts` "satın alma siparişi".
