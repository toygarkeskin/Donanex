# ADR-0054: Kişisel veri dökümü var, hesap silme yok

**Sorun:** KVKK veri envanteri, export ve silme akışları isteniyordu; ancak yasal uyum garantisi
verilmemesi ve hukuki kararın kullanıcıda kalması da isteniyor.

**Karar:** kişinin kendi verisine erişimi için teknik araç eklendi: Ayarlar → Verilerim, makine
tarafından okunabilir JSON döküm. Şifreli alanlar çözülür; parola, belirteç ve anahtar özetleri
bilerek dışarıda kalır (kişiye bilgi vermez, yalnızca saldırgana yarar). İndirme sınırlı (15
dakikada 5) ve denetime yazılır, kişinin güvenlik geçmişinde görünür.

**Kapsam dışı:** hesap silme ve anonimleştirme. Siparişler mali kayıt; kaç yıl saklanacağı ve
hangi alanların anonimleştirileceği hukuki bir karar. Misafir siparişleri (hesaba bağlı değil)
dökümde yer almaz: e-posta eşleşmesi sahipliği kanıtlamaz.
