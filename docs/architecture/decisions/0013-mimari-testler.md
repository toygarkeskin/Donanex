# ADR-0013: Mimari testler

Katman kuralları yoruma bırakılmadı; `tests/architecture/architecture.test.js` dosya bazında
`require` yönlerini, CQRS ayrımını ve SQL'in yerini denetler.

Bu testler geliştirme sırasında **iki gerçek ihlal** yakaladı: presentation katmanının bağlam
içindeki bir dosyayı doğrudan import etmesi ve bir **Query** handler'ının `unitOfWork` kullanması.
İkisi de düzeltildi — test gevşetilmedi.
