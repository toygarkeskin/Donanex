# ADR-0055: Ödenmiş paket iptalinde iade kaydı; geçmiş kayıtlar raporla görünür

**Sorun:** mutabakat raporu için kayıtlar incelenirken bir hata çıktı: ödemesi alınmış siparişin
paketi (mağaza ya da müşteri tarafından) iptal edildiğinde para iadesi kaydı yazılmıyordu. Para
alınmış, paket iptal olmuş, ama defterde iade yok.

**Karar:** paket durumunu değiştiren tek servis (`changePackageStatus`) ödenmiş siparişte iptal
edilen paket için ödenen tutarın (indirim düşülmüş) kalanını `cancellation` türünde, aynı
transaction'da yazar. Geçmiş kayıtlar **geriye dönük düzeltilmedi**: mevcut sipariş verisini
değiştiren onarım işletme onayı ister. Mutabakat raporu bunları `missing_refund` olarak listeler.

**Mutabakat:** mağaza (sahip) ve platform (yönetici) için günlük rapor ve tutarsızlık denetimleri.
Satış günü başarılı ödemenin günü. Komisyon ve hakediş tanımlı olmadığı için tutarlar komisyon
öncesidir; oranlar kararlaştırılınca rapora hakediş sütunu eklenir.
