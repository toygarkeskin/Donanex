# Kod kuralları

Katman kuralları ve yeni kullanım senaryosu ekleme adımları [CONTRIBUTING.md](../../CONTRIBUTING.md)
dosyasındadır; `backend/tests/architecture` bunları zorlar. Ek olarak:

- Para tam sayı kuruş olarak tutulur.
- Stok satır kilidiyle düşülür; para ve stok defterlerine yalnızca ekleme yapılır.
- Mağazaya ait her sorgu mağaza kimliğiyle süzülür.
- Olaylar veriyle aynı işlemde outbox'a yazılır.
- Panelden girilen HTML basılmaz; bağlantılar sunucuda denetlenir.
- Testler geçsin diye doğrulama gevşetilmez, test silinmez.
- Kalıcı bir karar alındığında [karar kaydı](../architecture/decisions/README.md) eklenir.
