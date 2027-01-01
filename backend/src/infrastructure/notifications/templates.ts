"use strict";

import type { NotificationScope } from "../../application/shared/contracts";
import { liraBicimi } from "../paraBicimi";

/**
 * Olaydan bildirim üretimi.
 *
 * E-posta şablonlarının (mail/templates.ts) kardeşidir ve AYNI olaylardan
 * beslenir: bir olay hem e-postaya hem zile dönüşür, ikisi birbirinden
 * habersiz üretilmez. Sebebi şu: kullanıcıya "siparişiniz kargoya verildi"
 * diyen e-posta gidip zilde hiçbir şey görünmezse (ya da tersi) iki kanal
 * birbirini yalanlar.
 *
 * Fark şurada: e-posta BİR alıcıya gider, bildirim birden fazla kutuya
 * düşebilir — bir sipariş ödendiğinde müşteri "ödemeniz alındı", her mağaza
 * da "paketiniz hazırlanabilir" bildirimi alır. Bu yüzden şablon tek nesne
 * değil LİSTE döndürüyor.
 *
 * Metinler burada kısa: zil panelinde iki satır yer var. Ayrıntı e-postada.
 */

/** Üretilen bildirim; numarası yazma tarafında verilir. */
export interface NotificationDraft {
  readonly scope: NotificationScope;
  readonly scopeId: string | null;
  readonly kind: string;
  readonly title: string;
  readonly body?: string;
  /** Site içi yol; tam adres değil (bkz. 004_notifications.sql). */
  readonly url?: string | null;
}

/** Şablona giren olay: zarf (aggregateId) ve içerik birlikte. */
export interface NotificationEvent {
  readonly aggregateId: string | null;
  readonly payload: any;
}

type Template = (event: NotificationEvent) => NotificationDraft[];

/** Paket durumlarının kullanıcıya görünen hâli. */
const PAKET_DURUMU: Record<string, { baslik: string; metin: string }> = {
  preparing: { baslik: "Siparişiniz hazırlanıyor", metin: "Mağaza paketinizi hazırlamaya başladı." },
  shipped: { baslik: "Siparişiniz kargoya verildi", metin: "Paketiniz yola çıktı." },
  delivered: { baslik: "Siparişiniz teslim edildi", metin: "Paketiniz teslim edildi. İyi günlerde kullanın." },
  cancelled: { baslik: "Paketiniz iptal edildi", metin: "Siparişinizin bir paketi iptal edildi." },
  refunded: { baslik: "İadeniz işlendi", metin: "Siparişinizin bir paketi iade edildi." }
};

/*
 * Bildirim bağlantıları SİPARİŞ NUMARASINI taşıyor, iç kimliği değil.
 *
 * Bildirime tıklayan kullanıcı adres çubuğunda "PZ-2026-001005" görüyor;
 * bağlantıyı kopyalayıp birine gönderdiğinde ya da telefonda okuduğunda
 * anlamlı. Kimlik yine de kabul ediliyor (eski bildirimler için), ama yeni
 * yazılanlar okunur biçimi kullanıyor.
 */
const siparisYolu = (orderNumber: unknown) =>
  orderNumber ? `/hesabim/siparisler/${encodeURIComponent(String(orderNumber))}` : "/hesabim/siparisler";

/**
 * Mağaza paketinin yolu.
 *
 * Mağaza panelinde sipariş detayı sipariş numarasıyla açılıyor: bir siparişin
 * bir mağazada yalnızca BİR paketi olabildiği için numara mağaza ile birlikte
 * tek bir paketi gösteriyor.
 *
 * Mağaza hâlâ KİMLİKLE yazılıyor, kısa adıyla değil: olay yükü mağazanın
 * kısa adını taşımıyor ve yalnızca bu bağlantı için oraya yeni bir alan
 * eklemek olayı şişirirdi. Arayüz adresi açıldığında kimliği kısa ada
 * çevirip adres çubuğunu düzeltiyor (bkz. router/index.js).
 */
const paketYolu = (storeId: string, orderNumber?: unknown) =>
  orderNumber
    ? `/magaza/${storeId}/siparisler/${encodeURIComponent(String(orderNumber))}`
    : `/magaza/${storeId}/siparisler`;

/** Olaydaki paket listesi; alan hiç yoksa boş dizi. */
const paketler = (payload: any): { storeId: string; packageId?: string | null }[] =>
  Array.isArray(payload?.packages) ? payload.packages.filter((paket: any) => paket?.storeId) : [];

const templates: Record<string, Template> = {
  "user.registered": ({ aggregateId }) => [
    {
      scope: "user",
      scopeId: aggregateId,
      kind: "user.registered",
      title: "Donanex'a hoş geldiniz",
      body: "Hesabınız oluşturuldu. E-posta adresinizi doğrulayarak tüm özellikleri kullanabilirsiniz.",
      url: "/hesabim/ayarlar"
    }
  ],

  /*
   * Parola sıfırlama İSTEĞİ için bildirim üretilmiyor.
   *
   * O isteği hesabın sahibi olmayan biri de başlatabilir (e-posta adresini
   * bilmek yeter). Bildirim, isteği başlatan kişiye değil hesap sahibine
   * görünürdü ve "parolan sıfırlanıyor" gibi okunurdu — oysa henüz hiçbir şey
   * değişmedi. Değişiklik gerçekleştiğinde aşağıdaki bildirim düşüyor.
   */

  "user.password_changed": ({ aggregateId }) => [
    {
      scope: "user",
      scopeId: aggregateId,
      kind: "user.password_changed",
      title: "Parolanız değiştirildi",
      body: "Diğer cihazlardaki oturumlarınız kapatıldı. Bu işlemi siz yapmadıysanız destek ekibine yazın.",
      url: "/hesabim/ayarlar"
    }
  ],

  "user.passkey_added": ({ aggregateId, payload }) => [
    {
      scope: "user",
      scopeId: aggregateId,
      kind: "user.passkey_added",
      title: "Yeni passkey eklendi",
      body: `"${String(payload.passkeyName ?? "")}" ile artık parolasız giriş yapabilirsiniz. Siz eklemediyseniz hemen silin.`,
      url: "/hesabim/ayarlar"
    }
  ],

  "user.new_device_signin": ({ aggregateId, payload }) => [
    {
      scope: "user",
      scopeId: aggregateId,
      kind: "user.new_device_signin",
      title: "Yeni cihazdan giriş",
      body: `${String(payload.device ?? "Yeni bir cihaz")} ile hesabınıza giriş yapıldı. Siz değilseniz oturumu kapatın.`,
      url: "/hesabim/guvenlik"
    }
  ],

  "user.recovery_codes_generated": ({ aggregateId }) => [
    {
      scope: "user",
      scopeId: aggregateId,
      kind: "user.recovery_codes_generated",
      title: "Kurtarma kodları yenilendi",
      body: "Eski kodlar artık çalışmaz. Siz yapmadıysanız parolanızı değiştirin.",
      url: "/hesabim/ayarlar"
    }
  ],

  "user.totp_enabled": ({ aggregateId }) => [
    {
      scope: "user",
      scopeId: aggregateId,
      kind: "user.totp_enabled",
      title: "Doğrulama uygulaması açıldı",
      body: "Girişte uygulamadaki kod istenecek. Siz yapmadıysanız parolanızı değiştirin.",
      url: "/hesabim/ayarlar"
    }
  ],

  "user.totp_disabled": ({ aggregateId }) => [
    {
      scope: "user",
      scopeId: aggregateId,
      kind: "user.totp_disabled",
      title: "Doğrulama uygulaması kapatıldı",
      body: "Girişte e-posta kodu istenecek. Siz yapmadıysanız parolanızı değiştirin.",
      url: "/hesabim/ayarlar"
    }
  ],

  "user.recovery_code_used": ({ aggregateId, payload }) => [
    {
      scope: "user",
      scopeId: aggregateId,
      kind: "user.recovery_code_used",
      title: "Kurtarma koduyla giriş yapıldı",
      body: `Diğer oturumlar kapatıldı. Kalan kod: ${String(payload.remaining ?? "?")}. Siz değilseniz parolanızı değiştirin.`,
      url: "/hesabim/guvenlik"
    }
  ],

  "user.passkey_removed": ({ aggregateId, payload }) => [
    {
      scope: "user",
      scopeId: aggregateId,
      kind: "user.passkey_removed",
      title: "Passkey silindi",
      body: `"${String(payload.passkeyName ?? "")}" artık giriş için kullanılamaz. Siz silmediyseniz parolanızı değiştirin.`,
      url: "/hesabim/ayarlar"
    }
  ],

  "store.applied": ({ aggregateId, payload }) => {
    const drafts: NotificationDraft[] = [
      {
        scope: "admin",
        scopeId: null,
        kind: "store.applied",
        title: "Yeni mağaza başvurusu",
        body: `${payload.name} başvurdu. İnceleyip onaylayabilirsiniz.`,
        url: "/yonetim/magazalar"
      }
    ];
    if (payload.ownerUserId) {
      drafts.push({
        scope: "user",
        scopeId: payload.ownerUserId,
        kind: "store.applied",
        title: "Mağaza başvurunuz alındı",
        body: `${payload.name} başvurunuz incelemeye alındı.`,
        url: "/hesabim/magaza-basvurusu"
      });
    }
    // aggregateId mağaza numarası; başvuru aşamasında panel henüz açılmadığı
    // için mağaza kutusuna bildirim yazılmıyor.
    void aggregateId;
    return drafts;
  },

  "store.approved": ({ aggregateId, payload }) =>
    payload.ownerUserId
      ? [
          {
            scope: "user",
            scopeId: payload.ownerUserId,
            kind: "store.approved",
            title: "Mağazanız onaylandı",
            body: `${payload.name} artık satışa açık. Ürün ekleyip satmaya başlayabilirsiniz.`,
            url: `/magaza/${aggregateId}`
          }
        ]
      : [],

  // Onay bekleyen başvuru da askıya alınabiliyor: o zaman vitrinden kalkan ürün yok, metin ayrılıyor.
  "store.suspended": ({ payload }) => {
    if (!payload.ownerUserId) return [];
    const basvuru = payload.previousStatus === "pending";
    return [
      {
        scope: "user",
        scopeId: payload.ownerUserId,
        kind: "store.suspended",
        title: basvuru ? "Mağaza başvurunuz askıya alındı" : "Mağazanız askıya alındı",
        body: `${payload.name} ${basvuru ? "satışa açılmadı." : "ürünleri vitrinde görünmüyor, yeni sipariş alınmıyor."} Ayrıntı için destek ekibine yazın.`,
        url: "/destek"
      }
    ];
  },

  /*
   * Sipariş verildi: yalnızca MÜŞTERİYE.
   *
   * Mağazalar bu noktada haber almıyor, çünkü ödeme henüz alınmadı ve ödemesi
   * gelmeyen sipariş kendiliğinden iptal oluyor. Mağazaya "yeni sipariş" demek,
   * ortalama olarak hazırlanmayacak paketler için bildirim üretmek olurdu.
   * Mağaza bildirimi aşağıda, order.paid ile düşüyor.
   *
   * Misafir siparişinde (userId yok) bildirim de yok: gösterilecek bir hesap
   * kutusu yok, e-posta ve takip kodu zaten gidiyor.
   */
  "order.placed": ({ aggregateId, payload }) =>
    payload.userId
      ? [
          {
            scope: "user",
            scopeId: payload.userId,
            kind: "order.placed",
            title: "Siparişiniz alındı",
            body: `${payload.orderNumber} numaralı siparişiniz alındı. Tutar: ${liraBicimi(payload.total)}`,
            url: siparisYolu(payload.orderNumber)
          }
        ]
      : [],

  "order.paid": ({ aggregateId, payload }) => {
    const drafts: NotificationDraft[] = [];
    if (payload.userId) {
      drafts.push({
        scope: "user",
        scopeId: payload.userId,
        kind: "order.paid",
        title: "Ödemeniz alındı",
        body: `${payload.orderNumber} numaralı siparişinizin ödemesi alındı. Mağazalar hazırlamaya başlayacak.`,
        url: siparisYolu(payload.orderNumber)
      });
    }
    for (const paket of paketler(payload)) {
      drafts.push({
        scope: "store",
        scopeId: paket.storeId,
        kind: "order.paid",
        title: "Yeni sipariş",
        body: `${payload.orderNumber} siparişinin ödemesi alındı. Paketi hazırlayabilirsiniz.`,
        url: paketYolu(paket.storeId, payload.orderNumber)
      });
    }
    return drafts;
  },

  "order.payment_failed": ({ aggregateId, payload }) =>
    payload.userId
      ? [
          {
            scope: "user",
            scopeId: payload.userId,
            kind: "order.payment_failed",
            title: "Ödeme tamamlanamadı",
            body: `${payload.orderNumber} numaralı sipariş iptal edildi, ürünler stoğa döndü.`,
            url: siparisYolu(payload.orderNumber)
          }
        ]
      : [],

  "order.cancelled": ({ aggregateId, payload }) => {
    const drafts: NotificationDraft[] = [];
    if (payload.userId) {
      // Süresinde ödenmeyen siparişi sistem iptal eder; müşteri nedenini görsün.
      const neden = payload.reason === "payment_timeout" ? ", ödemesi süresinde tamamlanmadığı için" : "";
      drafts.push({
        scope: "user",
        scopeId: payload.userId,
        kind: "order.cancelled",
        title: "Siparişiniz iptal edildi",
        body: `${payload.orderNumber} numaralı siparişiniz${neden} iptal edildi.`,
        url: siparisYolu(payload.orderNumber)
      });
    }
    // Mağaza bunu BİLMEK ZORUNDA: hazırlamaya başlamadan haberi olmalı.
    for (const paket of paketler(payload)) {
      drafts.push({
        scope: "store",
        scopeId: paket.storeId,
        kind: "order.cancelled",
        title: "Sipariş iptal edildi",
        body: `${payload.orderNumber} siparişini müşteri iptal etti. Hazırlamaya başlamayın.`,
        url: paketYolu(paket.storeId, payload.orderNumber)
      });
    }
    return drafts;
  },

  /*
   * Paket durumu değişti: yalnızca MÜŞTERİYE.
   *
   * Durumu mağazanın kendisi değiştiriyor; kendi yaptığı işi kendisine
   * bildirmek bildirim kutusunu gürültüye çevirirdi.
   */
  "order.package_status_changed": ({ aggregateId, payload }) => {
    const durum = PAKET_DURUMU[payload.status];
    if (!durum || !payload.userId) return [];
    return [
      {
        scope: "user",
        scopeId: payload.userId,
        kind: `order.package_${payload.status}`,
        title: durum.baslik,
        body: `${payload.orderNumber} — ${durum.metin}`,
        url: siparisYolu(payload.orderNumber)
      }
    ];
  },

  /* İade talepleri: yeni talep mağazaya; karar ve sonuç müşteriye. */
  "return.requested": ({ payload }) => {
    const drafts: NotificationDraft[] = [
      {
        scope: "store",
        scopeId: payload.storeId,
        kind: "return.requested",
        title: "Yeni iade talebi",
        body: `${payload.reference} — ${payload.orderNumber} siparişi için. Onaylayın ya da gerekçeyle reddedin.`,
        url: `/magaza/${payload.storeId}/iadeler/${encodeURIComponent(String(payload.reference))}`
      }
    ];
    if (payload.userId) {
      drafts.push({
        scope: "user",
        scopeId: payload.userId,
        kind: "return.requested",
        title: "İade talebiniz alındı",
        body: `${payload.reference} — mağaza inceleyip size dönecek.`,
        url: siparisYolu(payload.orderNumber)
      });
    }
    return drafts;
  },

  "return.approved": ({ payload }) =>
    payload.userId
      ? [
          {
            scope: "user",
            scopeId: payload.userId,
            kind: "return.approved",
            title: "İade talebiniz onaylandı",
            body: `${payload.reference} — ürünü mağazaya gönderebilirsiniz.`,
            url: siparisYolu(payload.orderNumber)
          }
        ]
      : [],

  "return.rejected": ({ payload }) =>
    payload.userId
      ? [
          {
            scope: "user",
            scopeId: payload.userId,
            kind: "return.rejected",
            title: "İade talebiniz reddedildi",
            body: `${payload.reference} — gerekçe sipariş sayfanızda.`,
            url: siparisYolu(payload.orderNumber)
          }
        ]
      : [],

  "return.completed": ({ payload }) =>
    payload.userId
      ? [
          {
            scope: "user",
            scopeId: payload.userId,
            kind: "return.completed",
            title: "İadeniz tamamlandı",
            body: `${payload.reference} — ${liraBicimi((Number(payload.refundCents) / 100).toFixed(2))} iade edildi.`,
            url: siparisYolu(payload.orderNumber)
          }
        ]
      : [],

  /* Garanti: yeni talep mağazaya; karar ve sonuç müşteriye. */
  "warranty.requested": ({ payload }) => {
    const drafts: NotificationDraft[] = [
      {
        scope: "store",
        scopeId: payload.storeId,
        kind: "warranty.requested",
        title: "Yeni garanti talebi",
        body: `${payload.reference} — ${payload.productName}. Kabul edin ya da gerekçeyle reddedin.`,
        url: `/magaza/${payload.storeId}/garanti/${encodeURIComponent(String(payload.reference))}`
      }
    ];
    if (payload.userId) {
      drafts.push({
        scope: "user",
        scopeId: payload.userId,
        kind: "warranty.requested",
        title: "Garanti talebiniz alındı",
        body: `${payload.reference} — mağaza inceleyip size dönecek.`,
        url: siparisYolu(payload.orderNumber)
      });
    }
    return drafts;
  },

  "warranty.approved": ({ payload }) =>
    payload.userId
      ? [
          {
            scope: "user",
            scopeId: payload.userId,
            kind: "warranty.approved",
            title: "Garanti talebiniz kabul edildi",
            body: `${payload.reference} — ürünü faturasıyla mağazaya gönderebilirsiniz.`,
            url: siparisYolu(payload.orderNumber)
          }
        ]
      : [],

  "warranty.rejected": ({ payload }) =>
    payload.userId
      ? [
          {
            scope: "user",
            scopeId: payload.userId,
            kind: "warranty.rejected",
            title: "Garanti talebiniz reddedildi",
            body: `${payload.reference} — gerekçe sipariş sayfanızda.`,
            url: siparisYolu(payload.orderNumber)
          }
        ]
      : [],

  "warranty.resolved": ({ payload }) => {
    if (!payload.userId) return [];
    const sonuc =
      payload.resolution === "repaired"
        ? "ürününüz onarıldı"
        : payload.resolution === "replaced"
          ? "ürününüz yenisiyle değiştirildi"
          : `${liraBicimi((Number(payload.refundCents) / 100).toFixed(2))} iade edildi`;
    return [
      {
        scope: "user",
        scopeId: payload.userId,
        kind: "warranty.resolved",
        title: "Garanti talebiniz sonuçlandı",
        body: `${payload.reference} — ${sonuc}.`,
        url: siparisYolu(payload.orderNumber)
      }
    ];
  },

  "support.ticket_opened": ({ aggregateId, payload }) => {
    const drafts: NotificationDraft[] = [];
    if (payload.userId) {
      drafts.push({
        scope: "user",
        scopeId: payload.userId,
        kind: "support.ticket_opened",
        title: "Destek talebiniz alındı",
        body: `${payload.reference} — ${payload.subject}`,
        url: "/hesabim/talepler"
      });
    }
    /*
     * Talep bir mağazaya açıldıysa o mağazanın kutusuna, açılmadıysa
     * yönetimin kutusuna düşer. İkisine birden düşmez: iki taraf da
     * "benim işim değil" diye bekleyebilir ya da ikisi birden yanıtlar.
     */
    if (payload.storeId) {
      drafts.push({
        scope: "store",
        scopeId: payload.storeId,
        kind: "support.ticket_opened",
        title: "Yeni destek talebi",
        body: `${payload.reference} — ${payload.subject}`,
        url: `/magaza/${payload.storeId}/talepler`
      });
    } else {
      drafts.push({
        scope: "admin",
        scopeId: null,
        kind: "support.ticket_opened",
        title: "Yeni destek talebi",
        body: `${payload.reference} — ${payload.subject}`,
        url: "/yonetim/talepler"
      });
    }
    void aggregateId;
    return drafts;
  },

  /*
   * Ürün sorusu: mağazanın kutusuna. Bağlantı ürün sayfasının soru-cevap
   * bölümüne gidiyor; satıcı yanıtı orada, ürünün yanında yazıyor.
   */
  "product.question_asked": ({ payload }) =>
    payload.storeId
      ? [
          {
            scope: "store",
            scopeId: payload.storeId,
            kind: "product.question_asked",
            title: "Yeni ürün sorusu",
            body: `${payload.productName}: ${String(payload.body ?? "").slice(0, 120)}`,
            url: `/urunler/${payload.storeSlug}/${payload.productSlug}#sorular`
          }
        ]
      : [],

  "product.question_answered": ({ payload }) =>
    payload.userId
      ? [
          {
            scope: "user",
            scopeId: payload.userId,
            kind: "product.question_answered",
            title: "Sorunuz yanıtlandı",
            body: `${payload.productName} — ${payload.answeredBy}`,
            url: `/urunler/${payload.storeSlug}/${payload.productSlug}#sorular`
          }
        ]
      : [],

  "product.review_moderated": ({ payload }) =>
    payload.userId
      ? [
          {
            scope: "user",
            scopeId: payload.userId,
            kind: "product.review_moderated",
            title: payload.status === "published" ? "Yorumunuz yeniden yayında" : "Yorumunuz yayından kaldırıldı",
            body: payload.reasonLabel ? `${payload.productName} — Gerekçe: ${payload.reasonLabel}` : String(payload.productName),
            url: "/hesabim"
          }
        ]
      : [],

  "product.review_replied": ({ payload }) =>
    payload.userId
      ? [
          {
            scope: "user",
            scopeId: payload.userId,
            kind: "product.review_replied",
            title: "Yorumunuza mağaza yanıt verdi",
            body: `${payload.productName} — ${payload.storeName}`,
            url: `/urunler/${payload.storeSlug}/${payload.productSlug}#yorumlar`
          }
        ]
      : [],

  /*
   * Yalnız site içi: ticari ileti sayılabileceği için onaysız e-posta gönderilmez (mail/templates.ts'te karşılığı yok).
   * Almak istemeyen ürünü favorilerinden çıkarır.
   */
  "product.favorite_alert": ({ payload }) => {
    const urunler: any[] = Array.isArray(payload.items) ? payload.items : [];
    if (!payload.userId || !urunler.length) return [];
    const ilk = urunler[0];
    const tek = urunler.length === 1;
    return [
      {
        scope: "user",
        scopeId: payload.userId,
        kind: "product.favorite_alert",
        title: !tek
          ? `Favorilerinizde ${urunler.length} ürün için gelişme var`
          : ilk.reason === "price_drop"
            ? "Favori ürününüzün fiyatı düştü"
            : "Favori ürününüz yeniden stokta",
        body: tek
          ? `${ilk.name} — ${liraBicimi(ilk.price)}`
          : `${urunler.slice(0, 2).map((u) => String(u.name).slice(0, 120)).join(", ")}${urunler.length > 2 ? " ve diğerleri" : ""}`,
        url: tek ? `/urunler/${ilk.storeSlug}/${ilk.productSlug}` : "/hesabim/favoriler"
      }
    ];
  },

  "support.ticket_answered": ({ payload }) =>
    payload.userId
      ? [
          {
            scope: "user",
            scopeId: payload.userId,
            kind: "support.ticket_answered",
            title: "Talebinize yanıt verildi",
            body: `${payload.reference} — ${payload.subject}`,
            url: "/hesabim/talepler"
          }
        ]
      : []
};

/**
 * Olayı bildirimlere çevirir; şablonu olmayan olay için boş dizi döner.
 *
 * Alıcısı belirsiz taslaklar (scopeId'si olması gerekirken boş kalanlar)
 * BURADA süzülüyor: olay beklenen alanı taşımıyorsa bildirim hiç yazılmasın,
 * veritabanı kısıtına çarpıp tüketiciyi döngüye sokmasın.
 */
export function renderNotifications(type: string, event: NotificationEvent): NotificationDraft[] {
  const template = templates[type];
  if (!template) return [];
  return template(event).filter((draft) => (draft.scope === "admin" ? draft.scopeId === null : Boolean(draft.scopeId)));
}

export { templates };
