"use strict";

import type { RouteContext } from "../types";
import type { RoleAssignmentResult, Sonuc } from "../support/results";

import { yol } from "../support/params";
import { Router } from "express";
import {
  ListUsersQuery,
  AssignRoleCommand,
  SetUserStatusCommand,
  RevokeUserSessionsCommand
} from "../../../application/identity";
import {
  ListStoresForAdminQuery,
  SetStoreStatusCommand
} from "../../../application/stores";
import { CreateCategoryCommand } from "../../../application/catalog";
import {
  ListAdminOrdersQuery,
  GetAdminOrderQuery,
  GetPlatformReconciliationQuery,
  ListRiskOrdersQuery,
  GetOrderRiskQuery,
  ReviewOrderRiskCommand,
  GetPlatformAnalyticsQuery,
  ListProviderRefundsQuery,
  RetryProviderRefundCommand,
  ResolveProviderRefundCommand
} from "../../../application/ordering";
import {
  ListTicketsQuery,
  GetTicketQuery,
  ReplyToTicketCommand,
  AddTicketAttachmentCommand,
  GetTicketAttachmentQuery
} from "../../../application/support";
import { ekGovdesi, ekGovdesiYoksa, dosyaAdi, ekiGonder } from "../support/ekler";
import {
  ListNotificationsQuery,
  CountUnreadNotificationsQuery,
  MarkNotificationReadCommand,
  MarkAllNotificationsReadCommand
} from "../../../application/notifications";
import {
  GetDashboardQuery,
  GetAdminSecurityOverviewQuery,
  ListSecurityEventsQuery,
  GetSystemStatusQuery,
  ListSystemErrorsQuery,
  ResolveSystemErrorCommand
} from "../../../application/system";
import { requireAuth, requirePermission } from "../middleware/authenticate";
import { registerMediaRoutes } from "./media.routes";

/** Sistem yöneticisi paneli. Her uç ayrı ayrı izin ister. */
export function adminRoutes({ commands, queries, limiters }: Pick<RouteContext, "commands" | "queries" | "limiters">): Router {
  const router = Router();
  router.use(requireAuth);

  // Medya kütüphanesi: PLATFORM kapsamı (bağlamsız izin: yalnız global rol karşılar).
  registerMediaRoutes(
    router,
    { commands, queries },
    { storeIdOf: () => null, may: (permission) => requirePermission(permission), uploadLimiter: limiters.mediaUpload },
    "/media"
  );

  router.get("/dashboard", requirePermission("system:settings"), async (req, res) => {
    res.json(await queries.ask(new GetDashboardQuery({ scope: "admin" }), req.context()));
  });

  /* ----- kullanıcılar ve roller ----- */

  router.get("/users", requirePermission("user:read"), async (req, res) => {
    res.json(await queries.ask(new ListUsersQuery(req.query), req.context()));
  });

  router.post("/users/:userId/roles", requirePermission("role:assign"), async (req, res) => {
    const result = await commands.execute<RoleAssignmentResult>(
      new AssignRoleCommand({
        userId: yol(req, "userId"),
        roleCode: req.body?.roleCode,
        storeId: req.body?.storeId ?? null,
        revoke: req.body?.revoke === true
      }),
      req.context()
    );
    res.json({ ...result, message: result.revoked ? "Rol kaldırıldı." : "Rol atandı." });
  });

  router.patch("/users/:userId/status", requirePermission("user:write"), async (req, res) => {
    const result = await commands.execute<Sonuc>(
      new SetUserStatusCommand({ userId: yol(req, "userId"), status: req.body?.status }),
      req.context()
    );
    res.json({ ...result, message: "Hesap durumu güncellendi." });
  });

  /* ----- sistem izleme ----- */

  router.get("/system", requirePermission("system:settings"), async (req, res) => {
    res.json(await queries.ask(new GetSystemStatusQuery(), req.context()));
  });

  router.get("/system/errors", requirePermission("system:settings"), async (req, res) => {
    res.json(await queries.ask(new ListSystemErrorsQuery({ filters: req.query }), req.context()));
  });

  router.post("/system/errors/:fingerprint/resolve", requirePermission("system:settings"), async (req, res) => {
    await commands.execute(new ResolveSystemErrorCommand({ fingerprint: yol(req, "fingerprint") }), req.context());
    res.json({ resolved: true, message: "Çözüldü olarak işaretlendi; tekrar olursa yeniden açılır." });
  });

  /* ----- güvenlik ----- */

  router.get("/security", requirePermission("system:audit"), async (req, res) => {
    res.json(await queries.ask(new GetAdminSecurityOverviewQuery(), req.context()));
  });

  router.get("/security/events", requirePermission("system:audit"), async (req, res) => {
    res.json(await queries.ask(new ListSecurityEventsQuery({ filters: req.query }), req.context()));
  });

  router.post("/users/:userId/sessions/revoke", requirePermission("user:write"), async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(new RevokeUserSessionsCommand({ userId: yol(req, "userId") }), req.context());
    res.json({ ...sonuc, message: `Kullanıcının ${sonuc.revoked} oturumu kapatıldı.` });
  });

  /* ----- mağazalar ----- */

  router.get("/stores", requirePermission("store:approve"), async (req, res) => {
    res.json(await queries.ask(new ListStoresForAdminQuery(req.query), req.context()));
  });

  router.patch("/stores/:storeId/status", requirePermission("store:approve"), async (req, res) => {
    const result = await commands.execute<Sonuc>(
      new SetStoreStatusCommand({ storeId: yol(req, "storeId"), status: req.body?.status }),
      req.context()
    );
    res.json({ ...result, message: "Mağaza durumu güncellendi." });
  });

  /* ----- kategoriler ----- */

  router.post("/categories", requirePermission("catalog:category:manage"), async (req, res) => {
    const category = await commands.execute(new CreateCategoryCommand({ data: req.body }), req.context());
    res.status(201).json(category);
  });

  /* ----- sağlayıcıya iletilen iadeler ----- */

  router.get("/provider-refunds", requirePermission("order:refund"), async (req, res) => {
    res.json(await queries.ask(new ListProviderRefundsQuery({ filters: req.query }), req.context()));
  });

  router.post("/provider-refunds/:refundId/retry", requirePermission("order:refund"), async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(new RetryProviderRefundCommand({ refundId: yol(req, "refundId") }), req.context());
    res.json({ ...sonuc, message: "İade yeniden kuyruğa alındı." });
  });

  router.post("/provider-refunds/:refundId/resolve", requirePermission("order:refund"), async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(
      new ResolveProviderRefundCommand({ refundId: yol(req, "refundId"), note: req.body?.note }),
      req.context()
    );
    res.json({ ...sonuc, message: "İade tamamlandı olarak işaretlendi." });
  });

  /* ----- analitik ----- */

  router.get("/analytics", requirePermission("order:read"), async (req, res) => {
    res.json(await queries.ask(new GetPlatformAnalyticsQuery({ days: req.query.days }), req.context()));
  });

  /* ----- risk (yalnızca inceleme desteği; otomatik işlem yok) ----- */

  router.get("/risk", requirePermission("order:read"), async (req, res) => {
    res.json(await queries.ask(new ListRiskOrdersQuery({ filters: req.query }), req.context()));
  });

  router.get("/orders/:orderRef/risk", requirePermission("order:read"), async (req, res) => {
    res.json(await queries.ask(new GetOrderRiskQuery({ orderRef: yol(req, "orderRef") }), req.context()));
  });

  router.post("/orders/:orderRef/risk-review", requirePermission("order:refund"), async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(
      new ReviewOrderRiskCommand({ orderRef: yol(req, "orderRef"), data: req.body }),
      req.context()
    );
    res.status(201).json({ ...sonuc, message: sonuc.decision === "legit" ? "Meşru olarak işaretlendi." : "Şüpheli olarak işaretlendi." });
  });

  /* ----- mutabakat ----- */

  router.get("/reconciliation", requirePermission("order:refund"), async (req, res) => {
    res.json(await queries.ask(new GetPlatformReconciliationQuery({ filters: req.query }), req.context()));
  });

  /* ----- siparişler ----- */

  router.get("/orders", requirePermission("order:read"), async (req, res) => {
    res.json(await queries.ask(new ListAdminOrdersQuery(req.query), req.context()));
  });

  router.get("/orders/:orderId", requirePermission("order:read"), async (req, res) => {
    res.json(await queries.ask(new GetAdminOrderQuery({ orderId: yol(req, "orderId") }), req.context()));
  });

  /* ----- destek ----- */

  router.get("/tickets", requirePermission("support:read"), async (req, res) => {
    res.json(await queries.ask(new ListTicketsQuery({ scope: "admin", filters: req.query }), req.context()));
  });

  router.get("/tickets/:ticketId", requirePermission("support:read"), async (req, res) => {
    res.json(
      await queries.ask(new GetTicketQuery({ scope: "admin", ticketId: yol(req, "ticketId") }), req.context())
    );
  });

  router.put("/tickets/:ticketId", requirePermission("support:respond"), async (req, res) => {
    const result = await commands.execute<Sonuc>(
      new ReplyToTicketCommand({ ticketId: yol(req, "ticketId"), data: req.body }),
      req.context()
    );
    res.json({ ...result, message: "Talep güncellendi." });
  });

  router.post("/tickets/:ticketId/ekler", requirePermission("support:respond"), ekGovdesi, async (req, res) => {
    if (ekGovdesiYoksa(req, res)) return;
    const ek = await commands.execute(
      new AddTicketAttachmentCommand({
        scope: "admin",
        ticketId: yol(req, "ticketId"),
        originalName: dosyaAdi(req),
        content: req.body
      }),
      req.context()
    );
    res.status(201).json(ek);
  });

  router.get("/tickets/:ticketId/ekler/:ekId", requirePermission("support:read"), async (req, res) => {
    ekiGonder(
      res,
      await queries.ask(
        new GetTicketAttachmentQuery({
          scope: "admin",
          ticketId: yol(req, "ticketId"),
          attachmentId: yol(req, "ekId")
        }),
        req.context()
      )
    );
  });

  /* ----- bildirimler -----
     Yönetimin ortak kutusu: kimseye bağlı değil, "notification:read" iznini
     sistem genelinde taşıyan herkes aynı kutuyu görür. */

  router.get("/notifications", requirePermission("notification:read"), async (req, res) => {
    res.json(await queries.ask(new ListNotificationsQuery({ feed: "admin", filters: req.query }), req.context()));
  });

  router.get("/notifications/unread-count", requirePermission("notification:read"), async (req, res) => {
    res.json(await queries.ask(new CountUnreadNotificationsQuery({ feed: "admin" }), req.context()));
  });

  router.post("/notifications/:notificationId/read", requirePermission("notification:read"), async (req, res) => {
    res.json(
      await commands.execute(
        new MarkNotificationReadCommand({ feed: "admin", notificationId: yol(req, "notificationId") }),
        req.context()
      )
    );
  });

  router.post("/notifications/read-all", requirePermission("notification:read"), async (req, res) => {
    res.json(await commands.execute(new MarkAllNotificationsReadCommand({ feed: "admin" }), req.context()));
  });

  return router;
}

