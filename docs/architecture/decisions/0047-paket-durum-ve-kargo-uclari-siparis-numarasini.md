# ADR-0047: Paket durum ve kargo uçları sipariş numarasını da kabul eder

Mağaza panelinde sipariş ayrıntısı okunur adresle açılıyor (`/magaza/:slug/siparisler/PZ-2026-001007`)
ve ayrıntı sorgusu hem paket kimliğini hem sipariş numarasını kabul ediyordu. Ama "Hazırlanıyor",
"İptal edildi" ve "Kargo bilgilerini kaydet" düğmeleri de adresteki numarayı gönderiyordu; durum ve
kargo komutları yalnızca UUID kabul ettiği için üçü de "Paket numarası geçersiz" ile düşüyordu.
Testler API'yi UUID ile çağırdığından yakalanmamıştı.

Düzeltme iki katmanda: komutlar ayrıntı sorgusuyla aynı `orderReference` kuralını kullanıyor
(bir siparişte her mağazanın tek paketi var, `UNIQUE(order_id, store_id)`, numara tek pakete
çözülüyor; mağaza kimliği sorgunun parçası, başka mağazanın paketi bulunamıyor) ve panel değişiklik
isteklerini asıl anahtar olan paket kimliğiyle gönderiyor. Regresyon testi numarayla hazırlama,
kargo, iptal, çift iptalde tek stok iadesi ve mağazalar arası erişimi kapsıyor.
