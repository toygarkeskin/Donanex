# ADR-0026: CSV içe aktarma tarayıcıda ayrıştırılır

Sunucu uçtan **JSON satır dizisi** bekler, ham CSV değil. Dosyayı tarayıcı okur, ayrıştırır,
normalleştirir ve kullanıcıya önizleme gösterir.

Neden: kullanıcı neyi göndereceğini **göndermeden önce** görür; hatalı satır sunucuya hiç gitmez
ve "500 satırın 3'ü bozuk" durumunda kullanıcı hangi satırın neden bozuk olduğunu tek bakışta
anlar. Ayrıca sunucuya CSV ayrıştırıcı bağımlılığı girmez.

Ayraç otomatik bulunur (Türkçe Excel `;` yazar) ve fiyat `1.299,90` biçiminden `1299.90`'a
çevrilir — ama çevrilmiş hali önizlemede gösterilir, sessizce yapılmaz.

İçe aktarılan ürünler **taslak** olarak eklenir: yanlış bir dosya 500 ürünü birden vitrine
düşürmesin.
