"use strict";

import type { RouteContext } from "../types";
import type { BildirimDagitici } from "../support/bildirimAkisi";
import type { ChangePasswordResult, Sonuc } from "../support/results";

import { kullanici, yol } from "../support/params";
import { Router } from "express";
import { AddFavoriteCommand, RemoveFavoriteCommand, ListFavoritesQuery, GetLoyaltyQuery } from "../../../application/catalog";
import {
  GetCurrentUserQuery,
  UpdateProfileCommand,
  ChangePasswordCommand,
  SaveAddressCommand,
  DeleteAddressCommand,
  ListAddressesQuery,
  ListPasskeysQuery,
  BeginPasskeyRegistrationCommand,
  FinishPasskeyRegistrationCommand,
  RenamePasskeyCommand,
  DeletePasskeyCommand,
  GetSecurityOverviewQuery,
  RevokeSessionCommand,
  RevokeOtherSessionsCommand,
  ForgetTrustedDevicesCommand,
  ResendEmailVerificationCommand,
  GenerateRecoveryCodesCommand,
  BeginTotpSetupCommand,
  EnableTotpCommand,
  DisableTotpCommand,
  InspectDevicePairingCommand,
  ApproveDevicePairingCommand,
  ExportMyDataQuery,
  RecordDataExportCommand,
  DeleteAccountCommand
} from "../../../application/identity";
import {
  ListMyOrdersQuery,
  GetMyOrderQuery,
  CancelOrderCommand,
  RequestReturnCommand,
  ListMyReturnsQuery,
  RequestWarrantyClaimCommand,
  ListMyWarrantyClaimsQuery
} from "../../../application/ordering";
import { ApplyForStoreCommand } from "../../../application/stores";
import {
  ListTicketsQuery,
  GetTicketQuery,
  AddTicketAttachmentCommand,
  GetTicketAttachmentQuery
} from "../../../application/support";
import { ekGovdesi, ekGovdesiYoksa, dosyaAdi, ekiGonder } from "../support/ekler";
import {
  ListNotificationsQuery,
  CountUnreadNotificationsQuery,
  MarkNotificationReadCommand,
  MarkAllNotificationsReadCommand,
  GetNotificationPreferencesQuery,
  SavePushSubscriptionCommand,
  RemovePushSubscriptionCommand,
  SetNotificationPreferencesCommand
} from "../../../application/notifications";
import { requireAuth } from "../middleware/authenticate";
import { COOKIES, buildCookie, appendCookie, clearCookie } from "../support/cookies";

/** Kullanıcının kendi hesabı. Tüm uçlar yalnızca kendi verisine erişir. */
export function accountRoutes({
  commands,
  queries,
  config,
  limiters,
  bildirimler
}: Pick<RouteContext, "commands" | "queries" | "config" | "limiters"> & {
  bildirimler?: BildirimDagitici | null;
}): Router {
  const router = Router();
  router.use(requireAuth);

  router.get("/", async (req, res) => {
    res.json(await queries.ask(new GetCurrentUserQuery({ userId: kullanici(req) }), req.context()));
  });

  router.put("/profile", async (req, res) => {
    const profile = await commands.execute<Sonuc>(
      new UpdateProfileCommand({ userId: kullanici(req), data: req.body }),
      req.context()
    );
    res.json({ ...profile, message: "Bilgileriniz güncellendi." });
  });

  /**
   * Kişisel veri dökümü (KVKK erişim talebi): hesaba bağlı veriler JSON
   * dosyası olarak iner. Önce denetim kaydı yazılır; yanıt önbelleğe alınmaz.
   */
  router.get("/data-export", limiters.dataExport, async (req, res) => {
    await commands.execute(new RecordDataExportCommand({ userId: kullanici(req) }), req.context());
    const veri = await queries.ask<Sonuc>(new ExportMyDataQuery({ userId: kullanici(req) }), req.context());
    const gun = String(veri.generatedAt).slice(0, 10);
    res.set("Cache-Control", "no-store");
    res.set("Content-Disposition", `attachment; filename="donanex-verilerim-${gun}.json"`);
    res.type("application/json").send(JSON.stringify(veri, null, 2));
  });

  /**
   * Hesabı sil (KVKK silme talebi): mevcut parola ve "HESABIMI SİL" onayı.
   * Kişisel veriler hemen anonimleşir, mali kayıtlar 10 yıl saklanır. Oturum
   * çerezleri burada silinir.
   */
  router.post("/delete-account", limiters.passwordChange, async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(
      new DeleteAccountCommand({ userId: kullanici(req), currentPassword: req.body?.currentPassword, confirm: req.body?.confirm }),
      req.context()
    );
    appendCookie(res, clearCookie(COOKIES.SSO, { secure: config.cookieSecure, sameSite: "Lax" }));
    appendCookie(res, clearCookie(COOKIES.REFRESH, { secure: config.cookieSecure, sameSite: "Strict" }));
    res.json({ ...sonuc, message: "Hesabınız silindi." });
  });

  /** Doğrulama bağlantısını yeniden gönderir (önceki bağlantı geçersiz olur). */
  router.post("/email/verification", limiters.emailVerification, async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(new ResendEmailVerificationCommand({ userId: kullanici(req) }), req.context());
    res.json({
      ...sonuc,
      message: sonuc.alreadyVerified ? "E-posta adresiniz zaten doğrulanmış." : `Doğrulama bağlantısı ${sonuc.email} adresine gönderildi.`
    });
  });

  /**
   * Yeni kurtarma kodları (eskiler geçersiz olur). Mevcut parola gerekli;
   * kodların açık hâli yalnızca bu yanıtta döner, önbelleğe alınmaz.
   */
  router.post("/recovery-codes", limiters.passwordChange, async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(
      new GenerateRecoveryCodesCommand({ userId: kullanici(req), currentPassword: req.body?.currentPassword }),
      req.context()
    );
    res.set("Cache-Control", "no-store");
    res.json({ ...sonuc, message: "Yeni kurtarma kodları oluşturuldu; eski kodlar artık geçersiz." });
  });

  /* ----- doğrulama uygulaması (TOTP) ----- */

  router.post("/totp/setup", limiters.passwordChange, async (req, res) => {
    const kurulum = await commands.execute<Sonuc>(
      new BeginTotpSetupCommand({ userId: kullanici(req), currentPassword: req.body?.currentPassword }),
      req.context()
    );
    res.set("Cache-Control", "no-store");
    res.json(kurulum);
  });

  router.post("/totp/enable", limiters.passwordChange, async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(new EnableTotpCommand({ userId: kullanici(req), code: req.body?.code }), req.context());
    res.json({ ...sonuc, message: "Doğrulama uygulaması açıldı; girişte kod uygulamadan sorulacak." });
  });

  router.post("/totp/disable", limiters.passwordChange, async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(
      new DisableTotpCommand({ userId: kullanici(req), currentPassword: req.body?.currentPassword }),
      req.context()
    );
    res.json({ ...sonuc, message: "Doğrulama uygulaması kapatıldı; girişte kod e-postayla gelecek." });
  });

  /* ----- QR ile cihaz eşleştirme (girişli cihaz tarafı) ----- */

  router.post("/qr/inspect", async (req, res) => {
    res.json(
      await commands.execute(new InspectDevicePairingCommand({ userId: kullanici(req), scanToken: req.body?.scanToken }), req.context())
    );
  });

  router.post("/qr/approve", limiters.passwordChange, async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(
      new ApproveDevicePairingCommand({
        userId: kullanici(req),
        scanToken: req.body?.scanToken,
        code: req.body?.code,
        approve: req.body?.approve
      }),
      req.context()
    );
    res.json({
      ...sonuc,
      message: sonuc.approved ? "Onaylandı. Yeni cihazda oturum açılıyor." : "Giriş isteği reddedildi."
    });
  });

  /* ----- güvenlik merkezi (yalnızca kendi hesabı) ----- */

  router.get("/security", async (req, res) => {
    res.json(
      await queries.ask(
        new GetSecurityOverviewQuery({ userId: kullanici(req), currentSessionId: req.auth?.sessionId ?? null }),
        req.context()
      )
    );
  });

  router.delete("/sessions/:sessionId", async (req, res) => {
    await commands.execute(new RevokeSessionCommand({ userId: kullanici(req), sessionId: yol(req, "sessionId") }), req.context());
    res.json({ revoked: true, message: "Oturum kapatıldı." });
  });

  router.post("/sessions/revoke-others", async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(
      new RevokeOtherSessionsCommand({ userId: kullanici(req), currentSessionId: req.auth?.sessionId ?? null }),
      req.context()
    );
    res.json({ ...sonuc, message: "Bu cihaz dışındaki oturumlar kapatıldı." });
  });

  router.delete("/trusted-devices", async (req, res) => {
    await commands.execute(new ForgetTrustedDevicesCommand({ userId: kullanici(req) }), req.context());
    res.json({ forgotten: true, message: "Hatırlanan cihazlar unutturuldu; bir sonraki girişte kod sorulacak." });
  });

  /* ----- passkey'ler (yalnızca kendi hesabı; kullanıcı kimliği oturumdan) ----- */

  router.get("/passkeys", async (req, res) => {
    res.json({ items: await queries.ask(new ListPasskeysQuery({ userId: kullanici(req) }), req.context()) });
  });

  // Kayıt töreni: önce seçenekler, sonra cihazın yanıtı. Origin tarayıcıdan, sitenin kendi adresi olmalı.
  router.post("/passkeys/options", limiters.passwordChange, async (req, res) => {
    res.json(
      await commands.execute(
        new BeginPasskeyRegistrationCommand({ userId: kullanici(req), origin: req.get("origin") ?? null }),
        req.context()
      )
    );
  });

  router.post("/passkeys", limiters.passwordChange, async (req, res) => {
    const passkey = await commands.execute<Sonuc>(
      new FinishPasskeyRegistrationCommand({
        userId: kullanici(req),
        origin: req.get("origin") ?? null,
        response: req.body?.response,
        name: req.body?.name
      }),
      req.context()
    );
    res.status(201).json({ ...passkey, message: "Passkey eklendi." });
  });

  router.patch("/passkeys/:passkeyId", async (req, res) => {
    res.json(
      await commands.execute(
        new RenamePasskeyCommand({ userId: kullanici(req), passkeyId: yol(req, "passkeyId"), name: req.body?.name }),
        req.context()
      )
    );
  });

  router.delete("/passkeys/:passkeyId", async (req, res) => {
    await commands.execute(new DeletePasskeyCommand({ userId: kullanici(req), passkeyId: yol(req, "passkeyId") }), req.context());
    res.json({ deleted: true, message: "Passkey silindi." });
  });

  router.put("/password", limiters.passwordChange, async (req, res) => {
    const { session } = await commands.execute<ChangePasswordResult>(
      new ChangePasswordCommand({
        userId: kullanici(req),
        currentPassword: req.body?.currentPassword,
        newPassword: req.body?.newPassword
      }),
      req.context()
    );
    // Bu cihaz oturumda kalır, diğerleri düşer.
    appendCookie(
      res,
      buildCookie(COOKIES.SSO, session.token, {
        maxAgeSeconds: session.maxAgeSeconds,
        secure: config.cookieSecure,
        sameSite: "Lax"
      })
    );
    res.json({
      message: "Parolanız değiştirildi. Diğer cihazlardaki oturumlarınız kapatıldı.",
      reauthenticate: true
    });
  });

  /* ----- adresler ----- */

  // Favoriler: kullanıcı kimliği oturumdan gelir.
  router.get("/loyalty", async (req, res) => {
    res.json(await queries.ask(new GetLoyaltyQuery({ userId: kullanici(req) })));
  });

  router.get("/favorites", async (req, res) => {
    res.json(await queries.ask(new ListFavoritesQuery({ userId: kullanici(req) })));
  });

  router.put("/favorites/:productId", async (req, res) => {
    res.json(await commands.execute(new AddFavoriteCommand({ userId: kullanici(req), productId: yol(req, "productId") })));
  });

  router.delete("/favorites/:productId", async (req, res) => {
    res.json(await commands.execute(new RemoveFavoriteCommand({ userId: kullanici(req), productId: yol(req, "productId") })));
  });

  router.get("/addresses", async (req, res) => {
    res.json({ items: await queries.ask(new ListAddressesQuery({ userId: kullanici(req) })) });
  });

  router.post("/addresses", async (req, res) => {
    const address = await commands.execute(
      new SaveAddressCommand({ userId: kullanici(req), data: req.body }),
      req.context()
    );
    res.status(201).json(address);
  });

  router.put("/addresses/:addressId", async (req, res) => {
    const address = await commands.execute(
      new SaveAddressCommand({ userId: kullanici(req), addressId: yol(req, "addressId"), data: req.body }),
      req.context()
    );
    res.json(address);
  });

  router.delete("/addresses/:addressId", async (req, res) => {
    await commands.execute(
      new DeleteAddressCommand({ userId: kullanici(req), addressId: yol(req, "addressId") }),
      req.context()
    );
    res.status(204).end();
  });

  /* ----- siparişler ----- */

  router.get("/orders", async (req, res) => {
    res.json(await queries.ask(new ListMyOrdersQuery({ userId: kullanici(req), filters: req.query })));
  });

  router.get("/orders/:orderId", async (req, res) => {
    res.json(await queries.ask(new GetMyOrderQuery({ userId: kullanici(req), orderId: yol(req, "orderId") })));
  });

  router.post("/orders/:orderId/cancel", async (req, res) => {
    const result = await commands.execute<Sonuc>(
      new CancelOrderCommand({ userId: kullanici(req), orderId: yol(req, "orderId") }),
      req.context()
    );
    res.json({ ...result, message: "Siparişiniz iptal edildi." });
  });

  /* ----- iadeler ----- */

  router.get("/returns", async (req, res) => {
    res.json(await queries.ask(new ListMyReturnsQuery({ userId: kullanici(req), filters: req.query })));
  });

  router.post("/returns", async (req, res) => {
    const talep = await commands.execute<Sonuc>(
      new RequestReturnCommand({ userId: kullanici(req), packageId: req.body?.packageId, data: req.body }),
      req.context()
    );
    res.status(201).json({ ...talep, message: `İade talebiniz alındı (${talep.reference}). Mağaza inceleyip size e-postayla dönecek.` });
  });

  /* ----- garanti ----- */

  router.get("/warranty-claims", async (req, res) => {
    res.json(await queries.ask(new ListMyWarrantyClaimsQuery({ userId: kullanici(req), filters: req.query })));
  });

  router.post("/warranty-claims", async (req, res) => {
    const talep = await commands.execute<Sonuc>(
      new RequestWarrantyClaimCommand({ userId: kullanici(req), packageId: req.body?.packageId, data: req.body }),
      req.context()
    );
    res.status(201).json({ ...talep, message: `Garanti talebiniz alındı (${talep.reference}). Mağaza inceleyip size e-postayla dönecek.` });
  });

  /* ----- destek ----- */

  router.get("/tickets", async (req, res) => {
    res.json(
      await queries.ask(
        new ListTicketsQuery({ scope: "mine", userId: kullanici(req), filters: req.query }),
        req.context()
      )
    );
  });

  router.get("/tickets/:ticketId", async (req, res) => {
    res.json(
      await queries.ask(
        new GetTicketQuery({ scope: "mine", userId: kullanici(req), ticketId: yol(req, "ticketId") }),
        req.context()
      )
    );
  });

  /* ----- talep ekleri -----
     Yalnızca talebin SAHİBİ ekleyip indirebilir; sahiplik handler'da ve
     read model sorgusunda ayrıca soruluyor. */

  router.post("/tickets/:ticketId/ekler", limiters.support, ekGovdesi, async (req, res) => {
    if (ekGovdesiYoksa(req, res)) return;
    const ek = await commands.execute(
      new AddTicketAttachmentCommand({
        scope: "mine",
        userId: kullanici(req),
        ticketId: yol(req, "ticketId"),
        originalName: dosyaAdi(req),
        content: req.body
      }),
      req.context()
    );
    res.status(201).json(ek);
  });

  router.get("/tickets/:ticketId/ekler/:ekId", async (req, res) => {
    ekiGonder(
      res,
      await queries.ask(
        new GetTicketAttachmentQuery({
          scope: "mine",
          userId: kullanici(req),
          ticketId: yol(req, "ticketId"),
          attachmentId: yol(req, "ekId")
        }),
        req.context()
      )
    );
  });

  /* ----- bildirimler ----- */

  router.get("/notifications", async (req, res) => {
    res.json(
      await queries.ask(new ListNotificationsQuery({ feed: "mine", userId: kullanici(req), filters: req.query }))
    );
  });

  router.get("/notifications/unread-count", async (req, res) => {
    res.json(await queries.ask(new CountUnreadNotificationsQuery({ feed: "mine", userId: kullanici(req) })));
  });

  /**
   * Gerçek zamanlı bildirim akışı (Server-Sent Events).
   *
   * TEK bağlantı, kişinin görebildiği bütün kutuları taşır: kendi
   * bildirimleri, yetkili olduğu mağazaların ve —sistem yöneticisiyse—
   * yönetimin. Kutu başına ayrı bağlantı açmak aynı veriyi birden çok kez
   * taşımak ve her panel geçişinde bağlantıyı yeniden kurmak olurdu.
   *
   * İzin listesi JETONDAN değil, her istekte sunucuda çözülen yetkiden
   * (req.auth.policy) çıkar: bir kişinin mağaza yetkisi alındıktan sonra
   * bağlantısını yenilediğinde o mağazanın bildirimleri artık gelmez.
   *
   * Kanal kurulamazsa 503: istemci bunu görüp yoklamaya düşüyor.
   */
  router.get("/notifications/stream", async (req, res) => {
    const userId = kullanici(req);
    if (!bildirimler?.available) {
      res.status(503).json({ error: "stream_unavailable", message: "Gerçek zamanlı bildirim şu an kapalı." });
      return;
    }

    const policy = req.auth?.policy;
    const keys = new Set<string>([`user:${userId}`]);
    for (const storeId of policy?.storeIds ?? []) keys.add(`store:${storeId}`);
    if (policy?.isSystemAdmin()) keys.add("admin:");

    try {
      await bildirimler.aboneOl();
    } catch {
      res.status(503).json({ error: "stream_unavailable", message: "Gerçek zamanlı bildirim şu an kapalı." });
      return;
    }
    bildirimler.bagla(res, keys);
  });

  router.post("/notifications/:notificationId/read", async (req, res) => {
    res.json(
      await commands.execute(
        new MarkNotificationReadCommand({
          feed: "mine",
          userId: kullanici(req),
          notificationId: yol(req, "notificationId")
        }),
        req.context()
      )
    );
  });

  router.post("/notifications/read-all", async (req, res) => {
    res.json(
      await commands.execute(
        new MarkAllNotificationsReadCommand({ feed: "mine", userId: kullanici(req) }),
        req.context()
      )
    );
  });

  /* Tarayıcı bildirimi: publicKey null ise sitede kapalıdır, arayüz seçeneği göstermez. */
  router.get("/push", (_req, res) => {
    res.json({ publicKey: config.vapid?.publicKey ?? null });
  });

  router.put("/push", async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(
      new SavePushSubscriptionCommand({ userId: kullanici(req), sessionId: req.auth?.sessionId ?? null, subscription: req.body?.subscription }),
      req.context()
    );
    res.json({ ...sonuc, message: "Bu tarayıcıda bildirimler açıldı." });
  });

  router.delete("/push", async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(
      new RemovePushSubscriptionCommand({ userId: kullanici(req), endpoint: req.body?.endpoint }),
      req.context()
    );
    res.json({ ...sonuc, message: "Bu tarayıcıda bildirimler kapatıldı." });
  });

  router.get("/notification-preferences", async (req, res) => {
    res.json(await queries.ask(new GetNotificationPreferencesQuery({ userId: kullanici(req) })));
  });

  router.put("/notification-preferences", async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(
      new SetNotificationPreferencesCommand({ userId: kullanici(req), topics: req.body?.topics }),
      req.context()
    );
    res.json({ ...sonuc, message: "Bildirim tercihleriniz kaydedildi." });
  });

  /* ----- mağaza başvurusu ----- */

  router.post("/store-application", limiters.storeApplication, async (req, res) => {
    const store = await commands.execute(
      new ApplyForStoreCommand({ userId: kullanici(req), data: req.body }),
      req.context()
    );
    res.status(201).json({
      store,
      message: "Başvurunuz alındı. Yönetici onayından sonra satışa başlayabilirsiniz."
    });
  });

  return router;
}

