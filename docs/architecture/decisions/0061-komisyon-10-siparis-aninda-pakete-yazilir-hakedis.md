# ADR-0061: Komisyon %10, sipariş anında pakete yazılır; hakediş mutabakatta

**Karar (kullanıcı, 2026-11-30):** tek oran %10 (`PLATFORM_COMMISSION_BPS=1000`). Oran her pakete sipariş
anında yazılır (G.1): oran değişse de geçmiş siparişin hakedişi değişmez; bu karardan önceki paketler
komisyonsuz. İade edilen tutarın komisyonu mağazaya geri döner. Hakediş = net satış − iadeler − net
komisyon; mağaza ve platform mutabakatında gün gün, mağaza paket ayrıntısında paket başına.
