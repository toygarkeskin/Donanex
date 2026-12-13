# ADR-0100: Bildirim tercihleri

- Hesap ayarlarından üç konu e-posta ve site içi için ayrı ayrı kapatılabilir: kargo adımları, destek yanıtları, soru ve yorum yanıtları.
- Güvenlik, giriş kodu, sipariş ve ödeme, iptal, iade ve garanti bildirimleri kapatılamaz: kişi parasını ya da hesabını ilgilendiren gelişmeyi kaçırmamalı.
- Yalnızca kapatılanlar saklanır (`notification_mutes`, migration 046); kayıt yoksa her şey açıktır, mevcut kullanıcılar etkilenmez.
- Tercihler KVKK veri dökümünde yer alır, hesap silinince silinir. Mağaza ve yönetim kutuları bu tercihlerden etkilenmez.
