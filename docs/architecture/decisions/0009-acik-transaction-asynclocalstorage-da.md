# ADR-0009: Açık transaction `AsyncLocalStorage`'da

İlk uygulamada `PgUnitOfWork` açık transaction'ı `this.active` alanında tutuyordu. UnitOfWork örneği
tüm isteklerde paylaşıldığı için **eş zamanlı iki istek aynı bağlantıyı kullanıyordu**:
`SELECT … FOR UPDATE` kilidi anlamını yitiriyor, stok negatife düşüyordu.

Bu, entegrasyon testindeki "eş zamanlı siparişler stoğu aşamaz" senaryosunda aralıklı 500'ler olarak
ortaya çıktı; kök neden veritabanı günlüğündeki `products_stock_check` ihlaliydi.

Açık transaction artık `AsyncLocalStorage` içindedir: her istek kendi async bağlamında kendi
transaction'ını görür. **Bu alan bir sınıf alanına geri taşınırsa hata sessizce geri gelir.**
