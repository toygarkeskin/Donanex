# ADR-0101: Puan kullanılan siparişte iade

- Müşteriye ödediği tutar döner, harcadığı puanlar geri verilir; ikisi birden tam tutar olarak verilmez.
- `refunds.amount_cents` nakit, `refunds.points_cents` puanla (platformca) karşılanmış kısımdır (migration 048).
- Satışın geri alınan tutarı ikisinin toplamıdır: mağaza hakedişi, komisyon iadesi, puan hesabı ve iade tavanı bunu kullanır.
- Eski kayıtlar değiştirilmez (defter yalnızca eklenebilir).
