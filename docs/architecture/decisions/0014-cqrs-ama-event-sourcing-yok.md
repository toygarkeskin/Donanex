# ADR-0014: CQRS, ama event sourcing yok

Komut/sorgu ayrımı yazma tarafını tek transaction ve domain kurallarıyla, okuma tarafını ekranın
istediği şekli tek sorguda üreten read model'lerle kurar.

**Reddedilen:** event sourcing ve ayrı okuma veritabanı. Bu ölçekte faydası yok, karmaşıklığı büyük:
projeksiyon gecikmesi, yeniden oynatma, şema evrimi. Bugün tek PostgreSQL yetiyor.
