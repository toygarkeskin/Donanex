"use strict";

import { liraBicimi } from "../paraBicimi";

/**
 * E-posta metinleri. Tek yerde tutulur ki ton ve bağlantı biçimi her yerde aynı olsun.
 * Her şablon hem düz metin hem HTML üretir.
 */
const HTML_KACIS: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
};

/** Şablonlara giren her değer buradan geçer: e-postaya HTML enjekte edilemez. */
const escapeHtml = (value: unknown): string =>
  String(value ?? "").replace(/[&<>"']/g, (char) => HTML_KACIS[char] ?? char);

/** Üretilen e-postanın üç parçası; hepsi zorunlu. */
export interface EmailContent {
  readonly subject: string;
  readonly text: string;
  readonly html: string;
}

/** Şablonun ihtiyaç duyduğu ortam bilgisi (bağlantıları kurmak için). */
export interface TemplateOptions {
  readonly publicUrl: string;
}

type Template = (payload: any, options: TemplateOptions) => EmailContent;

function layout(title: string, bodyHtml: string): string {
  return `<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;background:#f6f7f9;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1f2430">
  <div style="max-width:560px;margin:0 auto;padding:32px 20px">
    <div style="font-weight:700;font-size:20px;margin-bottom:20px">Donanex</div>
    <div style="background:#fff;border-radius:12px;padding:28px;line-height:1.6">
      ${bodyHtml}
    </div>
    <p style="color:#6b7280;font-size:12px;margin-top:20px">
      Bu ileti Donanex tarafından otomatik gönderildi; lütfen yanıtlamayın.
    </p>
  </div>
</body></html>`;
}

const button = (href: string, label: string): string =>
  `<p style="margin:24px 0"><a href="${escapeHtml(href)}" style="background:#1f2430;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;display:inline-block">${escapeHtml(label)}</a></p>`;

const templates: Record<string, Template> = {
  "user.registered": ({ fullName, verificationToken }, { publicUrl }) => {
    const link = `${publicUrl}/eposta-dogrula#token=${verificationToken}`;
    return {
      subject: "Donanex'a hoş geldiniz — e-postanızı doğrulayın",
      text: `Merhaba ${fullName},\n\nDonanex hesabınız oluşturuldu. E-posta adresinizi doğrulamak için:\n\n${link}\n\nBu bağlantı 3 gün geçerlidir.`,
      html: layout(
        "Hoş geldiniz",
        `<p>Merhaba <strong>${escapeHtml(fullName)}</strong>,</p>
         <p>Donanex hesabınız oluşturuldu. E-posta adresinizi doğrulayarak tüm özellikleri kullanmaya başlayabilirsiniz.</p>
         ${button(link, "E-postamı doğrula")}
         <p style="color:#6b7280;font-size:13px">Bağlantı 3 gün geçerlidir.</p>`
      )
    };
  },

  /*
   * Giriş kodu. Konu satırında kod YOK: telefon bildirimleri ve kilit ekranı
   * konuyu gösteriyor, kod orada herkese görünmesin.
   */
  "user.login_code_requested": ({ fullName, code, expiresInMinutes }) => {
    const dakika = Number(expiresInMinutes) || 10;
    const kod = escapeHtml(code);
    return {
      subject: "Donanex giriş kodunuz",
      text: `Merhaba ${fullName},\n\nGiriş kodunuz: ${code}\n\nKod ${dakika} dakika geçerlidir. Bu girişi siz yapmadıysanız parolanızı değiştirin; kodu kimseyle paylaşmayın.`,
      html: layout(
        "Giriş kodu",
        `<p>Merhaba <strong>${escapeHtml(fullName)}</strong>,</p>
         <p>Donanex hesabınıza giriş için doğrulama kodunuz:</p>
         <p style="font-size:32px;font-weight:700;letter-spacing:8px;font-family:monospace;margin:24px 0;color:#111827">${kod}</p>
         <p style="color:#6b7280;font-size:13px">Kod ${dakika} dakika geçerlidir. Donanex çalışanları bu kodu asla sormaz. Bu girişi siz yapmadıysanız parolanızı hemen değiştirin.</p>`
      )
    };
  },

  "user.email_verification_requested": ({ fullName, verificationToken }, { publicUrl }) => {
    const link = `${publicUrl}/eposta-dogrula#token=${verificationToken}`;
    return {
      subject: "E-posta adresinizi doğrulayın",
      text: `Merhaba ${fullName},

E-posta adresinizi doğrulamak için:

${link}

Bu bağlantı 3 gün geçerlidir; daha önce gönderilen bağlantılar artık çalışmaz.`,
      html: layout(
        "E-posta doğrulama",
        `<p>Merhaba <strong>${escapeHtml(fullName)}</strong>,</p>
         <p>Hesap ayarlarınızdan yeni bir doğrulama bağlantısı istediniz.</p>
         ${button(link, "E-postamı doğrula")}
         <p style="color:#6b7280;font-size:13px">Bağlantı 3 gün geçerlidir; daha önce gönderilen bağlantılar artık çalışmaz. Bu isteği siz yapmadıysanız yok sayabilirsiniz.</p>`
      )
    };
  },

  "user.recovery_codes_generated": ({ fullName }, { publicUrl }) => ({
    subject: "Kurtarma kodlarınız yenilendi",
    text: `Merhaba ${fullName},\n\nHesabınız için yeni kurtarma kodları oluşturuldu; eski kodlar artık çalışmaz.\n\nBunu siz yapmadıysanız hemen parolanızı değiştirin ve kodları yeniden oluşturun: ${publicUrl}/hesabim/ayarlar`,
    html: layout(
      "Kurtarma kodlarınız yenilendi",
      `<p>Merhaba <strong>${escapeHtml(fullName)}</strong>,</p>
       <p>Hesabınız için yeni kurtarma kodları oluşturuldu; eski kodlar artık çalışmaz.</p>
       <p>Bunu siz yapmadıysanız hemen parolanızı değiştirin ve kodları yeniden oluşturun.</p>
       ${button(`${publicUrl}/hesabim/ayarlar`, "Ayarlara git")}`
    )
  }),

  "user.totp_enabled": ({ fullName }, { publicUrl }) => ({
    subject: "Doğrulama uygulaması açıldı",
    text: `Merhaba ${fullName},\n\nHesabınıza girişte artık e-posta kodu yerine doğrulama uygulamanızdaki kod istenecek. Hatırlanan cihazlar unutuldu.\n\nBunu siz yapmadıysanız hemen parolanızı değiştirin: ${publicUrl}/parola-unuttum`,
    html: layout(
      "Doğrulama uygulaması açıldı",
      `<p>Merhaba <strong>${escapeHtml(fullName)}</strong>,</p>
       <p>Hesabınıza girişte artık e-posta kodu yerine doğrulama uygulamanızdaki kod istenecek. Hatırlanan cihazlar unutuldu.</p>
       <p>Bunu siz yapmadıysanız hemen parolanızı değiştirin.</p>
       ${button(`${publicUrl}/parola-unuttum`, "Parolamı değiştir")}`
    )
  }),

  "user.totp_disabled": ({ fullName }, { publicUrl }) => ({
    subject: "Doğrulama uygulaması kapatıldı",
    text: `Merhaba ${fullName},\n\nHesabınıza girişte artık yeniden e-postanıza gönderilen kod istenecek.\n\nBunu siz yapmadıysanız hemen parolanızı değiştirin: ${publicUrl}/parola-unuttum`,
    html: layout(
      "Doğrulama uygulaması kapatıldı",
      `<p>Merhaba <strong>${escapeHtml(fullName)}</strong>,</p>
       <p>Hesabınıza girişte artık yeniden e-postanıza gönderilen kod istenecek.</p>
       <p>Bunu siz yapmadıysanız hemen parolanızı değiştirin.</p>
       ${button(`${publicUrl}/parola-unuttum`, "Parolamı değiştir")}`
    )
  }),

  "user.recovery_code_used": ({ fullName, remaining, revokedSessions, ip }, { publicUrl }) => ({
    subject: "Hesabınıza kurtarma koduyla giriş yapıldı",
    text: `Merhaba ${fullName},\n\nHesabınıza doğrulama kodu yerine bir kurtarma koduyla giriş yapıldı (IP: ${ip ?? "bilinmiyor"}). Güvenliğiniz için diğer ${revokedSessions} oturum kapatıldı ve hatırlanan cihazlar unutuldu. Kalan kurtarma kodu: ${remaining}.\n\nBu siz değilseniz hemen parolanızı değiştirin: ${publicUrl}/parola-unuttum`,
    html: layout(
      "Kurtarma koduyla giriş",
      `<p>Merhaba <strong>${escapeHtml(fullName)}</strong>,</p>
       <p>Hesabınıza doğrulama kodu yerine bir <strong>kurtarma koduyla</strong> giriş yapıldı (IP: ${escapeHtml(ip ?? "bilinmiyor")}).</p>
       <p>Güvenliğiniz için diğer ${escapeHtml(revokedSessions)} oturum kapatıldı ve hatırlanan cihazlar unutuldu. Kalan kurtarma kodu: <strong>${escapeHtml(remaining)}</strong>.</p>
       <p>Bu siz değilseniz hemen parolanızı değiştirin.</p>
       ${button(`${publicUrl}/parola-unuttum`, "Parolamı değiştir")}`
    )
  }),

  "user.password_reset_requested": ({ fullName, resetToken }, { publicUrl }) => {
    // Jeton "#" sonrasında taşınır: sunucu günlüklerine ve Referer başlığına düşmez.
    const link = `${publicUrl}/parola-sifirla#token=${resetToken}`;
    return {
      subject: "Parola sıfırlama isteği",
      text: `Merhaba ${fullName},\n\nParolanızı sıfırlamak için 30 dakika içinde şu bağlantıyı açın:\n\n${link}\n\nBu isteği siz yapmadıysanız bu e-postayı yok sayabilirsiniz.`,
      html: layout(
        "Parola sıfırlama",
        `<p>Merhaba <strong>${escapeHtml(fullName)}</strong>,</p>
         <p>Parolanızı sıfırlamak için aşağıdaki düğmeye tıklayın.</p>
         ${button(link, "Parolamı sıfırla")}
         <p style="color:#6b7280;font-size:13px">Bağlantı 30 dakika geçerlidir. Bu isteği siz yapmadıysanız hiçbir şey yapmanıza gerek yok.</p>`
      )
    };
  },

  "user.password_changed": ({ fullName }) => ({
    subject: "Parolanız değiştirildi",
    text: `Merhaba ${fullName},\n\nHesabınızın parolası değiştirildi ve diğer cihazlardaki oturumlarınız kapatıldı.\n\nBu işlemi siz yapmadıysanız hemen destek ekibiyle iletişime geçin.`,
    html: layout(
      "Parolanız değiştirildi",
      `<p>Merhaba <strong>${escapeHtml(fullName)}</strong>,</p>
       <p>Hesabınızın parolası değiştirildi ve diğer cihazlardaki oturumlarınız kapatıldı.</p>
       <p><strong>Bu işlemi siz yapmadıysanız</strong> hemen destek ekibiyle iletişime geçin.</p>`
    )
  }),

  "user.account_deleted": ({ fullName, retentionYears }) => ({
    subject: "Hesabınız silindi",
    text: `Merhaba ${fullName},\n\nDonanex hesabınız isteğiniz üzerine silindi. Adınız, iletişim bilgileriniz, adresleriniz ve oturumlarınız silindi ya da anonimleştirildi.\n\nYasal yükümlülük gereği sipariş ve ödeme tutarları ${retentionYears} yıl, kimliğinizle ilişkilendirilmeden saklanır.\n\nBu işlemi siz yapmadıysanız hemen destek ekibiyle iletişime geçin.`,
    html: layout(
      "Hesabınız silindi",
      `<p>Merhaba <strong>${escapeHtml(fullName)}</strong>,</p>
       <p>Donanex hesabınız isteğiniz üzerine silindi. Adınız, iletişim bilgileriniz, adresleriniz ve oturumlarınız silindi ya da anonimleştirildi.</p>
       <p>Yasal yükümlülük gereği sipariş ve ödeme tutarları ${escapeHtml(retentionYears)} yıl, kimliğinizle ilişkilendirilmeden saklanır.</p>
       <p><strong>Bu işlemi siz yapmadıysanız</strong> hemen destek ekibiyle iletişime geçin.</p>`
    )
  }),

  "user.passkey_added": ({ fullName, passkeyName }, { publicUrl }) => ({
    subject: "Hesabınıza yeni passkey eklendi",
    text: `Merhaba ${fullName},\n\nHesabınıza "${passkeyName}" adlı yeni bir passkey eklendi. Bu cihazla artık parola yazmadan giriş yapabilirsiniz.\n\nBu işlemi siz yapmadıysanız hemen parolanızı değiştirin ve passkey'i silin: ${publicUrl}/hesabim/ayarlar`,
    html: layout(
      "Yeni passkey eklendi",
      `<p>Merhaba <strong>${escapeHtml(fullName)}</strong>,</p>
       <p>Hesabınıza <strong>${escapeHtml(passkeyName)}</strong> adlı yeni bir passkey eklendi. Bu cihazla artık parola yazmadan giriş yapabilirsiniz.</p>
       <p><strong>Bu işlemi siz yapmadıysanız</strong> hemen parolanızı değiştirin ve passkey'i silin.</p>
       ${button(`${publicUrl}/hesabim/ayarlar`, "Güvenlik ayarlarına git")}`
    )
  }),

  "user.new_device_signin": ({ fullName, device, ip, method }, { publicUrl }) => {
    const yol = method === "passkey" ? "passkey" : method === "guvenilen_cihaz" ? "hatırlanan cihaz" : "parola ve e-posta kodu";
    return {
      subject: "Hesabınıza yeni bir cihazdan giriş yapıldı",
      text: `Merhaba ${fullName},\n\nHesabınıza daha önce kullanılmamış bir cihazdan giriş yapıldı.\nCihaz: ${device}\nIP: ${ip ?? "bilinmiyor"}\nYöntem: ${yol}\n\nBu siz değilseniz hemen parolanızı değiştirin ve oturumu kapatın: ${publicUrl}/hesabim/guvenlik`,
      html: layout(
        "Yeni cihazdan giriş",
        `<p>Merhaba <strong>${escapeHtml(fullName)}</strong>,</p>
         <p>Hesabınıza daha önce kullanılmamış bir cihazdan giriş yapıldı.</p>
         <p>Cihaz: <strong>${escapeHtml(device)}</strong><br>IP: ${escapeHtml(ip ?? "bilinmiyor")}<br>Yöntem: ${escapeHtml(yol)}</p>
         <p><strong>Bu siz değilseniz</strong> hemen parolanızı değiştirin ve oturumu kapatın.</p>
         ${button(`${publicUrl}/hesabim/guvenlik`, "Güvenlik merkezine git")}`
      )
    };
  },

  "user.passkey_removed": ({ fullName, passkeyName }, { publicUrl }) => ({
    subject: "Hesabınızdan bir passkey silindi",
    text: `Merhaba ${fullName},\n\nHesabınızdan "${passkeyName}" adlı passkey silindi. O cihazla artık parolasız giriş yapılamaz.\n\nBu işlemi siz yapmadıysanız hemen parolanızı değiştirin: ${publicUrl}/hesabim/ayarlar`,
    html: layout(
      "Passkey silindi",
      `<p>Merhaba <strong>${escapeHtml(fullName)}</strong>,</p>
       <p>Hesabınızdan <strong>${escapeHtml(passkeyName)}</strong> adlı passkey silindi. O cihazla artık parolasız giriş yapılamaz.</p>
       <p><strong>Bu işlemi siz yapmadıysanız</strong> hemen parolanızı değiştirin.</p>`
    )
  }),

  "order.placed": ({ fullName, orderNumber, total, trackingCode, isGuest }, { publicUrl }) => {
    const trackLink = `${publicUrl}/siparis-takip?no=${encodeURIComponent(orderNumber)}`;
    const guestNote = isGuest
      ? `\n\nSiparişinizi takip etmek için takip kodunuz: ${trackingCode}\nBu kodu saklayın.`
      : "";
    return {
      subject: `Siparişiniz alındı — ${orderNumber}`,
      text: `Merhaba ${fullName},\n\n${orderNumber} numaralı siparişiniz alındı. Tutar: ${liraBicimi(total)}.${guestNote}\n\nTakip: ${trackLink}`,
      html: layout(
        "Siparişiniz alındı",
        `<p>Merhaba <strong>${escapeHtml(fullName)}</strong>,</p>
         <p><strong>${escapeHtml(orderNumber)}</strong> numaralı siparişiniz alındı.</p>
         <p>Tutar: <strong>${escapeHtml(liraBicimi(total))}</strong></p>
         ${isGuest ? `<p>Takip kodunuz: <code style="background:#f1f3f5;padding:4px 8px;border-radius:6px">${escapeHtml(trackingCode)}</code><br><span style="color:#6b7280;font-size:13px">Bu kodu saklayın; siparişinizi takip etmek için gerekir.</span></p>` : ""}
         ${button(trackLink, "Siparişimi takip et")}`
      )
    };
  },

  "order.paid": ({ fullName, orderNumber }) => ({
    subject: `Ödemeniz alındı — ${orderNumber}`,
    text: `Merhaba ${fullName},\n\n${orderNumber} numaralı siparişinizin ödemesi alındı. Mağazalar siparişinizi hazırlamaya başlayacak.`,
    html: layout(
      "Ödemeniz alındı",
      `<p>Merhaba <strong>${escapeHtml(fullName)}</strong>,</p>
       <p><strong>${escapeHtml(orderNumber)}</strong> numaralı siparişinizin ödemesi alındı. Mağazalar siparişinizi hazırlamaya başlayacak.</p>`
    )
  }),

  "order.payment_failed": ({ fullName, orderNumber }) => ({
    subject: `Ödeme tamamlanamadı — ${orderNumber}`,
    text: `Merhaba ${fullName},\n\n${orderNumber} numaralı siparişinizin ödemesi tamamlanamadı ve sipariş iptal edildi. Ürünler yeniden stoğa alındı.`,
    html: layout(
      "Ödeme tamamlanamadı",
      `<p>Merhaba <strong>${escapeHtml(fullName)}</strong>,</p>
       <p><strong>${escapeHtml(orderNumber)}</strong> numaralı siparişinizin ödemesi tamamlanamadı ve sipariş iptal edildi.</p>`
    )
  }),

  "order.cancelled": ({ fullName, orderNumber, reason }, { publicUrl }) => {
    /*
     * Süresinde ödenmeyen siparişi sistem iptal eder: neden yazılır. Para alınmadığı söylenmez,
     * çünkü banka sonucu iptalden sonra da gelebiliyor; o durumda müşteri destekle görüşmeli.
     */
    const odenmedi = reason === "payment_timeout";
    const neden = odenmedi ? ", ödemesi süresinde tamamlanmadığı için" : "";
    return {
      subject: `Siparişiniz iptal edildi — ${orderNumber}`,
      text: `Merhaba ${fullName},\n\n${orderNumber} numaralı siparişiniz${neden} iptal edildi.${odenmedi ? `\n\nÜrünleri hâlâ istiyorsanız yeniden sipariş verebilirsiniz. Kartınızdan tutar çekildiyse destek ekibine yazın: ${publicUrl}/destek` : ""}`,
      html: layout(
        "Siparişiniz iptal edildi",
        `<p>Merhaba <strong>${escapeHtml(fullName)}</strong>,</p>
         <p><strong>${escapeHtml(orderNumber)}</strong> numaralı siparişiniz${neden} iptal edildi.</p>
         ${odenmedi ? `<p>Ürünleri hâlâ istiyorsanız yeniden sipariş verebilirsiniz. Kartınızdan tutar çekildiyse destek ekibine yazın.</p>${button(`${publicUrl}/destek`, "Destek talebi aç")}` : ""}`
      )
    };
  },

  "order.package_status_changed": ({ fullName, orderNumber, status }, { publicUrl }) => {
    const labels: Record<string, string> = {
      preparing: "hazırlanıyor",
      shipped: "kargoya verildi",
      delivered: "teslim edildi",
      cancelled: "iptal edildi",
      refunded: "iade edildi"
    };
    const label = labels[status] || status;
    return {
      subject: `Sipariş durumu güncellendi — ${orderNumber}`,
      text: `Merhaba ${fullName},\n\n${orderNumber} numaralı siparişinizin bir paketi ${label}.\n\nTakip: ${publicUrl}/siparis-takip?no=${encodeURIComponent(orderNumber)}`,
      html: layout(
        "Sipariş durumu güncellendi",
        `<p>Merhaba <strong>${escapeHtml(fullName)}</strong>,</p>
         <p><strong>${escapeHtml(orderNumber)}</strong> numaralı siparişinizin bir paketi <strong>${escapeHtml(label)}</strong>.</p>
         ${button(`${publicUrl}/siparis-takip?no=${encodeURIComponent(orderNumber)}`, "Siparişimi görüntüle")}`
      )
    };
  },

  /*
   * İade talepleri: e-posta yalnızca MÜŞTERİYE. Mağaza panelde ve zilde görüyor.
   * Bağlantılar giriş gerektiren sipariş sayfasına gidiyor (talep yalnızca
   * hesabı olan müşteri tarafından açılabiliyor).
   */
  "return.requested": ({ fullName, orderNumber, reference, items }, { publicUrl }) => {
    const link = `${publicUrl}/hesabim/siparisler/${encodeURIComponent(orderNumber)}`;
    const liste = (Array.isArray(items) ? items : []).map((i: any) => `${i.quantity} × ${i.name}`);
    return {
      subject: `İade talebiniz alındı — ${reference}`,
      text: `Merhaba ${fullName},\n\n${orderNumber} siparişiniz için iade talebiniz (${reference}) alındı:\n${liste.join("\n")}\n\nMağaza talebi inceleyip size dönecek. Onaylanmadan ürünü kargoya vermeyin.\n\n${link}`,
      html: layout(
        "İade talebiniz alındı",
        `<p>Merhaba <strong>${escapeHtml(fullName)}</strong>,</p>
         <p><strong>${escapeHtml(orderNumber)}</strong> siparişiniz için iade talebiniz (<strong>${escapeHtml(reference)}</strong>) alındı.</p>
         <ul>${liste.map((s: string) => `<li>${escapeHtml(s)}</li>`).join("")}</ul>
         <p>Mağaza talebi inceleyip size dönecek. <strong>Onaylanmadan ürünü kargoya vermeyin.</strong></p>
         ${button(link, "Siparişimi görüntüle")}`
      )
    };
  },

  "return.approved": ({ fullName, orderNumber, reference, storeNote }, { publicUrl }) => {
    const link = `${publicUrl}/hesabim/siparisler/${encodeURIComponent(orderNumber)}`;
    return {
      subject: `İade talebiniz onaylandı — ${reference}`,
      text: `Merhaba ${fullName},\n\n${reference} numaralı iade talebiniz onaylandı. Ürünü faturasıyla birlikte, orijinal kutusunda mağazaya gönderin; ürün mağazaya ulaşıp kontrol edilince para iadeniz yapılacak.${storeNote ? `\n\nMağazanın notu: ${storeNote}` : ""}\n\n${link}`,
      html: layout(
        "İade talebiniz onaylandı",
        `<p>Merhaba <strong>${escapeHtml(fullName)}</strong>,</p>
         <p><strong>${escapeHtml(reference)}</strong> numaralı iade talebiniz onaylandı. Ürünü faturasıyla birlikte, orijinal kutusunda mağazaya gönderin. Ürün mağazaya ulaşıp kontrol edilince para iadeniz yapılacak.</p>
         ${storeNote ? `<p style="color:#6b7280;font-size:13px;margin-bottom:4px">Mağazanın notu</p><blockquote style="margin:0;padding:10px 14px;background:#f6f7f9">${escapeHtml(storeNote)}</blockquote>` : ""}
         ${button(link, "Siparişimi görüntüle")}`
      )
    };
  },

  "return.rejected": ({ fullName, orderNumber, reference, storeNote }, { publicUrl }) => {
    const link = `${publicUrl}/hesabim/siparisler/${encodeURIComponent(orderNumber)}`;
    return {
      subject: `İade talebiniz reddedildi — ${reference}`,
      text: `Merhaba ${fullName},\n\n${reference} numaralı iade talebiniz mağaza tarafından reddedildi.\n\nGerekçe: ${storeNote ?? "-"}\n\nKarara itiraz etmek için destek talebi açabilirsiniz: ${publicUrl}/destek\n\n${link}`,
      html: layout(
        "İade talebiniz reddedildi",
        `<p>Merhaba <strong>${escapeHtml(fullName)}</strong>,</p>
         <p><strong>${escapeHtml(reference)}</strong> numaralı iade talebiniz mağaza tarafından reddedildi.</p>
         <p style="color:#6b7280;font-size:13px;margin-bottom:4px">Gerekçe</p>
         <blockquote style="margin:0 0 12px;padding:10px 14px;background:#f6f7f9">${escapeHtml(storeNote ?? "-")}</blockquote>
         <p>Karara itiraz etmek için destek talebi açabilirsiniz.</p>
         ${button(`${publicUrl}/destek`, "Destek talebi aç")}`
      )
    };
  },

  "return.completed": ({ fullName, orderNumber, reference, refundCents }, { publicUrl }) => {
    const tutar = liraBicimi((Number(refundCents) / 100).toFixed(2));
    const link = `${publicUrl}/hesabim/siparisler/${encodeURIComponent(orderNumber)}`;
    return {
      subject: `İadeniz tamamlandı — ${reference}`,
      text: `Merhaba ${fullName},\n\n${reference} numaralı iadeniz tamamlandı. ${tutar} ödemenizi yaptığınız yönteme iade edildi; bankanıza göre hesabınıza geçmesi birkaç iş günü sürebilir.\n\n${link}`,
      html: layout(
        "İadeniz tamamlandı",
        `<p>Merhaba <strong>${escapeHtml(fullName)}</strong>,</p>
         <p><strong>${escapeHtml(reference)}</strong> numaralı iadeniz tamamlandı. <strong>${escapeHtml(tutar)}</strong> ödemenizi yaptığınız yönteme iade edildi; bankanıza göre hesabınıza geçmesi birkaç iş günü sürebilir.</p>
         ${button(link, "Siparişimi görüntüle")}`
      )
    };
  },

  /* Garanti talepleri: e-posta yalnızca MÜŞTERİYE. */
  "warranty.requested": ({ fullName, orderNumber, reference, productName }, { publicUrl }) => {
    const link = `${publicUrl}/hesabim/siparisler/${encodeURIComponent(orderNumber)}`;
    return {
      subject: `Garanti talebiniz alındı — ${reference}`,
      text: `Merhaba ${fullName},\n\n"${productName}" için garanti talebiniz (${reference}) alındı. Mağaza inceleyip size dönecek; kabul edilmeden ürünü göndermeyin.\n\n${link}`,
      html: layout(
        "Garanti talebiniz alındı",
        `<p>Merhaba <strong>${escapeHtml(fullName)}</strong>,</p>
         <p><strong>${escapeHtml(productName)}</strong> için garanti talebiniz (<strong>${escapeHtml(reference)}</strong>) alındı.</p>
         <p>Mağaza inceleyip size dönecek. <strong>Kabul edilmeden ürünü göndermeyin.</strong></p>
         ${button(link, "Siparişimi görüntüle")}`
      )
    };
  },

  "warranty.approved": ({ fullName, orderNumber, reference, productName, storeNote }, { publicUrl }) => {
    const link = `${publicUrl}/hesabim/siparisler/${encodeURIComponent(orderNumber)}`;
    return {
      subject: `Garanti talebiniz kabul edildi — ${reference}`,
      text: `Merhaba ${fullName},\n\n"${productName}" için garanti talebiniz kabul edildi. Ürünü faturasıyla birlikte mağazaya gönderin; inceleme sonucunda ürün onarılacak, değiştirilecek ya da ücreti iade edilecek.${storeNote ? `\n\nMağazanın notu: ${storeNote}` : ""}\n\n${link}`,
      html: layout(
        "Garanti talebiniz kabul edildi",
        `<p>Merhaba <strong>${escapeHtml(fullName)}</strong>,</p>
         <p><strong>${escapeHtml(productName)}</strong> için garanti talebiniz (<strong>${escapeHtml(reference)}</strong>) kabul edildi. Ürünü faturasıyla birlikte mağazaya gönderin; inceleme sonucunda ürün onarılacak, değiştirilecek ya da ücreti iade edilecek.</p>
         ${storeNote ? `<p style="color:#6b7280;font-size:13px;margin-bottom:4px">Mağazanın notu</p><blockquote style="margin:0;padding:10px 14px;background:#f6f7f9">${escapeHtml(storeNote)}</blockquote>` : ""}
         ${button(link, "Siparişimi görüntüle")}`
      )
    };
  },

  "warranty.rejected": ({ fullName, reference, productName, storeNote }, { publicUrl }) => ({
    subject: `Garanti talebiniz reddedildi — ${reference}`,
    text: `Merhaba ${fullName},\n\n"${productName}" için garanti talebiniz (${reference}) mağaza tarafından reddedildi.\n\nGerekçe: ${storeNote ?? "-"}\n\nKarara itiraz etmek için destek talebi açabilirsiniz: ${publicUrl}/destek`,
    html: layout(
      "Garanti talebiniz reddedildi",
      `<p>Merhaba <strong>${escapeHtml(fullName)}</strong>,</p>
       <p><strong>${escapeHtml(productName)}</strong> için garanti talebiniz (<strong>${escapeHtml(reference)}</strong>) mağaza tarafından reddedildi.</p>
       <p style="color:#6b7280;font-size:13px;margin-bottom:4px">Gerekçe</p>
       <blockquote style="margin:0 0 12px;padding:10px 14px;background:#f6f7f9">${escapeHtml(storeNote ?? "-")}</blockquote>
       <p>Karara itiraz etmek için destek talebi açabilirsiniz.</p>
       ${button(`${publicUrl}/destek`, "Destek talebi aç")}`
    )
  }),

  "warranty.resolved": ({ fullName, orderNumber, reference, productName, resolution, storeNote, refundCents }, { publicUrl }) => {
    const link = `${publicUrl}/hesabim/siparisler/${encodeURIComponent(orderNumber)}`;
    const sonuc =
      resolution === "repaired"
        ? "ürününüz onarıldı ve size geri gönderiliyor"
        : resolution === "replaced"
          ? "ürününüz yenisiyle değiştirildi ve size gönderiliyor"
          : `${liraBicimi((Number(refundCents) / 100).toFixed(2))} ödemenizi yaptığınız yönteme iade edildi`;
    return {
      subject: `Garanti talebiniz sonuçlandı — ${reference}`,
      text: `Merhaba ${fullName},\n\n"${productName}" için garanti talebiniz (${reference}) sonuçlandı: ${sonuc}.${storeNote ? `\n\nMağazanın notu: ${storeNote}` : ""}\n\n${link}`,
      html: layout(
        "Garanti talebiniz sonuçlandı",
        `<p>Merhaba <strong>${escapeHtml(fullName)}</strong>,</p>
         <p><strong>${escapeHtml(productName)}</strong> için garanti talebiniz (<strong>${escapeHtml(reference)}</strong>) sonuçlandı: ${escapeHtml(sonuc)}.</p>
         ${storeNote ? `<p style="color:#6b7280;font-size:13px;margin-bottom:4px">Mağazanın notu</p><blockquote style="margin:0;padding:10px 14px;background:#f6f7f9">${escapeHtml(storeNote)}</blockquote>` : ""}
         ${button(link, "Siparişimi görüntüle")}`
      )
    };
  },

  "store.approved": ({ name }, { publicUrl }) => ({
    subject: "Mağaza başvurunuz onaylandı",
    text: `${name} mağazanız onaylandı. Artık ürün ekleyip satış yapabilirsiniz.\n\nPanel: ${publicUrl}/magaza`,
    html: layout(
      "Mağazanız onaylandı",
      `<p><strong>${escapeHtml(name)}</strong> mağazanız onaylandı. Artık ürün ekleyip satış yapabilirsiniz.</p>
       ${button(`${publicUrl}/magaza`, "Mağaza paneline git")}`
    )
  }),

  // Onay bekleyen başvuru da askıya alınabiliyor: o zaman vitrinden kalkan ürün yok, metin ayrılıyor.
  "store.suspended": ({ fullName, name, previousStatus }, { publicUrl }) => {
    const basvuru = previousStatus === "pending";
    const baslik = basvuru ? "Mağaza başvurunuz askıya alındı" : "Mağazanız askıya alındı";
    const durum = basvuru
      ? "için mağaza başvurunuz askıya alındı; mağaza satışa açılmadı."
      : "mağazanız askıya alındı. Ürünleriniz vitrinde görünmüyor ve yeni sipariş alınmıyor.";
    return {
      subject: baslik,
      text: `Merhaba ${fullName},\n\n${name} ${durum}\n\nAyrıntı için destek ekibine yazın: ${publicUrl}/destek`,
      html: layout(
        baslik,
        `<p>Merhaba <strong>${escapeHtml(fullName)}</strong>,</p>
         <p><strong>${escapeHtml(name)}</strong> ${durum}</p>
         <p>Ayrıntı için destek ekibine yazın.</p>
         ${button(`${publicUrl}/destek`, "Destek talebi aç")}`
      )
    };
  },

  "product.question_answered": ({ fullName, productName, question, answer, answeredBy, storeSlug, productSlug }, { publicUrl }) => {
    const link = `${publicUrl}/urunler/${storeSlug}/${productSlug}#sorular`;
    return {
      subject: `Sorunuz yanıtlandı — ${productName}`,
      text: `Merhaba ${fullName},\n\n"${productName}" hakkındaki sorunuz yanıtlandı.\n\nSorunuz: ${question}\n${answeredBy}: ${answer}\n\n${link}`,
      html: layout(
        "Sorunuz yanıtlandı",
        `<p>Merhaba <strong>${escapeHtml(fullName)}</strong>,</p>
         <p><strong>${escapeHtml(productName)}</strong> hakkındaki sorunuz yanıtlandı.</p>
         <p style="color:#6b7280;font-size:13px;margin-bottom:4px">Sorunuz</p>
         <blockquote style="margin:0 0 12px;padding:10px 14px;background:#f6f7f9">${escapeHtml(question)}</blockquote>
         <p style="color:#6b7280;font-size:13px;margin-bottom:4px">${escapeHtml(answeredBy)}</p>
         <blockquote style="margin:0;padding:10px 14px;background:#f6f7f9;border-left:3px solid #1f2430">${escapeHtml(answer)}</blockquote>
         ${button(link, "Ürüne git")}`
      )
    };
  },

  "support.ticket_opened": ({ fullName, reference, subject }) => ({
    subject: `Destek talebiniz alındı — ${reference}`,
    text: `Merhaba ${fullName},\n\n"${subject}" konulu destek talebiniz alındı. Talep numaranız: ${reference}.`,
    html: layout(
      "Destek talebiniz alındı",
      `<p>Merhaba <strong>${escapeHtml(fullName)}</strong>,</p>
       <p>"${escapeHtml(subject)}" konulu talebiniz alındı.</p>
       <p>Talep numaranız: <strong>${escapeHtml(reference)}</strong></p>`
    )
  }),

  "support.ticket_answered": ({ fullName, reference, body }) => ({
    subject: `Destek talebinize yanıt verildi — ${reference}`,
    text: `Merhaba ${fullName},\n\n${reference} numaralı talebinize yanıt verildi:\n\n${body}`,
    html: layout(
      "Talebinize yanıt verildi",
      `<p>Merhaba <strong>${escapeHtml(fullName)}</strong>,</p>
       <p><strong>${escapeHtml(reference)}</strong> numaralı talebinize yanıt verildi:</p>
       <blockquote style="margin:16px 0;padding:12px 16px;background:#f6f7f9;border-left:3px solid #1f2430">${escapeHtml(body)}</blockquote>`
    )
  })
};

/** Olay tipine karşılık gelen e-postayı üretir; şablon yoksa null döner. */
export function renderEmail(type: string, payload: any, options: TemplateOptions): EmailContent | null {
  const template = templates[type];
  return template ? template(payload, options) : null;
}

export { templates };
