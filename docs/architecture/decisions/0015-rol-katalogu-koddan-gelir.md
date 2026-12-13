# ADR-0015: Rol kataloğu koddan gelir

Roller ve izinler `domain/identity` içinde tanımlıdır ve her açılışta veritabanına eşitlenir.
Tek doğru kaynak koddadır.

**Sonucu:** arayüzden yeni izin tanımlanamaz, değişiklik dağıtım gerektirir. Bunun karşılığında izin
kodları kodda aranabilir, yazım hatası testle yakalanır ve bir ortamda var olup diğerinde olmayan
izin durumu oluşmaz.
