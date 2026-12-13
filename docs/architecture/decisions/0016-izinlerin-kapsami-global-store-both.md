# ADR-0016: İzinlerin kapsamı (`global` / `store` / `both`)

Mağaza sahibinin kendine sistem yetkisi devşirmesini engelleyen şey budur: `global` kapsamlı bir
izin yalnızca sistem geneli bir atamayla kazanılır, mağazaya bağlı rol bu izni taşısa bile vermez.

Mantık `domain/identity/AccessPolicy.js` içinde, HTTP ve veritabanı bilmeyen saf bir nesnededir;
doğrudan birim testiyle sınanır.
