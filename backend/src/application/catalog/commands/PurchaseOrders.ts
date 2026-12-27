"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../../../domain/shared/errors";
import { requireEmail, requireUuid } from "../../../domain/shared/guards";
import {
  PURCHASE_ORDER_STATUSES,
  assertPurchaseOrderTransition,
  purchaseOrderMail,
  validatePurchaseOrder,
  type PurchaseOrderStatus
} from "../../../domain/catalog/PurchaseOrder";
import { Money } from "../../../domain/shared/Money";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { Clock, IdGenerator, Mailer, PurchaseOrderPdf, Row, UnitOfWork } from "../../shared/contracts";

/*
 * Satın alma siparişi (mağaza, `catalog:product:write`). Taslak serbestçe düzenlenir; "verildi"
 * olunca kalemler kilitlenir (veritabanı da reddeder). Stok yalnız mal kabulle girer; sipariş stoğa dokunmaz.
 */

abstract class SiparisHandler {
  protected readonly unitOfWork: UnitOfWork;
  constructor({ unitOfWork }: { unitOfWork: UnitOfWork }) {
    this.unitOfWork = unitOfWork;
  }
}

/** Tedarikçi bu mağazanın ve etkin olmalı; kalemlerdeki ürünler bu mağazanın ve arşivde olmamalı. */
async function dogrula(repos: Parameters<Parameters<UnitOfWork["run"]>[0]>[0], storeId: string, veri: ReturnType<typeof validatePurchaseOrder>) {
  const tedarikci = await repos.inventory.findSupplier(storeId, veri.supplierId);
  if (!tedarikci) throw new NotFoundError("Tedarikçi bulunamadı.");
  if (!tedarikci.active) throw new ConflictError("Bu tedarikçi pasif; önce etkinleştirin.");
  const urunler = await repos.inventory.lockStoreProducts(storeId, veri.items.map((k) => k.productId));
  if (urunler.length !== veri.items.length) throw new NotFoundError("Siparişteki ürünlerden biri bu mağazada bulunamadı.");
  if (urunler.some((u) => u.status === "archived")) throw new ConflictError("Arşivlenmiş ürün siparişe eklenemez.");
}

export class CreatePurchaseOrderCommand extends Command {
  readonly storeId: string;
  readonly data: Row;
  constructor(input?: { storeId?: string; data?: Row }) {
    super();
    this.storeId = input?.storeId as string;
    this.data = input?.data ?? {};
  }
}

export class CreatePurchaseOrderHandler extends SiparisHandler implements Handler<CreatePurchaseOrderCommand, Row, UseCaseContext> {
  private readonly ids: IdGenerator;
  private readonly clock: Clock;
  constructor(deps: { unitOfWork: UnitOfWork; ids: IdGenerator; clock: Clock }) {
    super(deps);
    this.ids = deps.ids;
    this.clock = deps.clock;
  }

  async handle({ storeId, data }: CreatePurchaseOrderCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    assertCan(context, "catalog:product:write", { storeId });
    const veri = validatePurchaseOrder(data, this.clock.now());
    return this.unitOfWork.run(async (repos) => {
      await dogrula(repos, storeId, veri);
      const id = this.ids.uuid();
      const reference = await repos.inventory.nextPurchaseOrderReference();
      const kayit = await repos.inventory.createPurchaseOrder({ ...veri, id, storeId, reference, createdBy: context.actorId ?? null });
      await repos.audit.record({
        actorId: context.actorId ?? null,
        action: "purchase_order.created",
        resourceType: "purchase_order",
        resourceId: id,
        metadata: { reference },
        context
      });
      return { ...kayit, totalCostCents: veri.totalCostCents };
    });
  }
}

export class UpdatePurchaseOrderCommand extends Command {
  readonly storeId: string;
  readonly orderId: string;
  readonly data: Row;
  constructor(input?: { storeId?: string; orderId?: string; data?: Row }) {
    super();
    this.storeId = input?.storeId as string;
    this.orderId = input?.orderId as string;
    this.data = input?.data ?? {};
  }
}

export class UpdatePurchaseOrderHandler extends SiparisHandler implements Handler<UpdatePurchaseOrderCommand, Row, UseCaseContext> {
  private readonly clock: Clock;
  constructor(deps: { unitOfWork: UnitOfWork; clock: Clock }) {
    super(deps);
    this.clock = deps.clock;
  }

  async handle({ storeId, orderId, data }: UpdatePurchaseOrderCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    requireUuid(orderId, "Sipariş numarası");
    assertCan(context, "catalog:product:write", { storeId });
    const veri = validatePurchaseOrder(data, this.clock.now());
    return this.unitOfWork.run(async (repos) => {
      const siparis = await repos.inventory.lockPurchaseOrder(storeId, orderId);
      if (!siparis) throw new NotFoundError("Satın alma siparişi bulunamadı.");
      if (siparis.status !== "draft") throw new ConflictError("Yalnız taslak sipariş düzenlenir; verilmiş sipariş iptal edilip yenisi açılır.");
      await dogrula(repos, storeId, veri);
      await repos.inventory.replacePurchaseOrder(orderId, veri, context.actorId ?? null);
      await repos.audit.record({
        actorId: context.actorId ?? null,
        action: "purchase_order.updated",
        resourceType: "purchase_order",
        resourceId: orderId,
        context
      });
      return { id: orderId, reference: siparis.reference, status: siparis.status, totalCostCents: veri.totalCostCents };
    });
  }
}

export class SetPurchaseOrderStatusCommand extends Command {
  readonly storeId: string;
  readonly orderId: string;
  readonly status: unknown;
  constructor(input?: { storeId?: string; orderId?: string; status?: unknown }) {
    super();
    this.storeId = input?.storeId as string;
    this.orderId = input?.orderId as string;
    this.status = input?.status;
  }
}

/** "ordered" (siparişi ver), "cancelled" ya da "received" (kısmen gelen siparişi kapat; tam kabulde kendiliğinden olur). */
export class SetPurchaseOrderStatusHandler extends SiparisHandler implements Handler<SetPurchaseOrderStatusCommand, Row, UseCaseContext> {
  async handle({ storeId, orderId, status }: SetPurchaseOrderStatusCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    requireUuid(orderId, "Sipariş numarası");
    assertCan(context, "catalog:product:write", { storeId });
    if (status !== "ordered" && status !== "cancelled" && status !== "received") {
      throw new ValidationError(
        PURCHASE_ORDER_STATUSES.includes(status as PurchaseOrderStatus) ? "Bu durum elle verilemez." : "Durum geçersiz."
      );
    }
    return this.unitOfWork.run(async (repos) => {
      const siparis = await repos.inventory.lockPurchaseOrder(storeId, orderId);
      if (!siparis) throw new NotFoundError("Satın alma siparişi bulunamadı.");
      assertPurchaseOrderTransition(siparis.status, status);
      if (status === "ordered") {
        // Onay eşiği: tutar eşiğe ulaşıyorsa, oluşturandan farklı yetkili birinin onayı olmadan sipariş verilmez.
        const esik = await repos.inventory.approvalThreshold(storeId);
        if (esik !== null && !siparis.approvedBy && (await repos.inventory.purchaseOrderTotalCents(orderId)) >= esik) {
          throw new ConflictError("Bu tutardaki sipariş, verilmeden önce başka bir yetkilinin onayını ister.", { reason: "approval_required" });
        }
      }
      if (status === "cancelled") {
        const bakiye = await repos.inventory.purchaseOrderBalance(orderId);
        if (bakiye.some((k) => k.received > 0)) throw new ConflictError("Mal kabul görmüş sipariş iptal edilemez.");
      }
      let eksik: Row = {};
      if (status === "received") {
        const bakiye = await repos.inventory.purchaseOrderBalance(orderId);
        if (!bakiye.some((k) => k.received > 0)) throw new ConflictError("Hiç mal kabul görmemiş sipariş kapatılamaz; iptal edin.");
        eksik = { missingUnits: bakiye.reduce((t, k) => t + Math.max(0, k.ordered - k.received), 0) };
      }
      const sonuc = await repos.inventory.setPurchaseOrderStatus(orderId, status);
      await repos.audit.record({
        actorId: context.actorId ?? null,
        action: `purchase_order.${status}`,
        resourceType: "purchase_order",
        resourceId: orderId,
        metadata: { from: siparis.status, to: status, ...eksik },
        context
      });
      return sonuc;
    });
  }
}

export class ApprovePurchaseOrderCommand extends Command {
  readonly storeId: string;
  readonly orderId: string;
  constructor(input?: { storeId?: string; orderId?: string }) {
    super();
    this.storeId = input?.storeId as string;
    this.orderId = input?.orderId as string;
  }
}

/** Taslağı onaylar. Onaylayan, siparişi oluşturandan ve son düzenleyenden farklı olmalı ve mağazayı yönetme yetkisi taşımalı. */
export class ApprovePurchaseOrderHandler extends SiparisHandler implements Handler<ApprovePurchaseOrderCommand, Row, UseCaseContext> {
  async handle({ storeId, orderId }: ApprovePurchaseOrderCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    requireUuid(orderId, "Sipariş numarası");
    assertCan(context, "store:write", { storeId });
    const onaylayan = context.actorId;
    if (!onaylayan) throw new ForbiddenError("Onay için oturum gerekir.");
    return this.unitOfWork.run(async (repos) => {
      const siparis = await repos.inventory.lockPurchaseOrder(storeId, orderId);
      if (!siparis) throw new NotFoundError("Satın alma siparişi bulunamadı.");
      if (siparis.status !== "draft") throw new ConflictError("Yalnız taslak sipariş onaylanır.");
      if (siparis.createdBy === onaylayan) throw new ForbiddenError("Kendi oluşturduğunuz siparişi onaylayamazsınız.");
      if (siparis.editedBy === onaylayan) throw new ForbiddenError("Son düzenlemeyi siz yaptınız; siparişi başka bir yetkili onaylamalı.");
      await repos.inventory.approvePurchaseOrder(orderId, onaylayan);
      await repos.audit.record({
        actorId: onaylayan,
        action: "purchase_order.approved",
        resourceType: "purchase_order",
        resourceId: orderId,
        context
      });
      return { id: orderId, reference: siparis.reference, approved: true };
    });
  }
}

export class SetPurchaseOrderApprovalThresholdCommand extends Command {
  readonly storeId: string;
  readonly threshold: unknown;
  constructor(input?: { storeId?: string; threshold?: unknown }) {
    super();
    this.storeId = input?.storeId as string;
    this.threshold = input?.threshold;
  }
}

/** Onay eşiğini (TL) belirler; null ya da boş: onay istenmez. Yalnız mağazayı yönetme yetkisi. */
export class SetPurchaseOrderApprovalThresholdHandler extends SiparisHandler implements Handler<SetPurchaseOrderApprovalThresholdCommand, Row, UseCaseContext> {
  async handle({ storeId, threshold }: SetPurchaseOrderApprovalThresholdCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    assertCan(context, "store:write", { storeId });
    let cents: number | null = null;
    if (threshold !== undefined && threshold !== null && threshold !== "") {
      cents = Money.fromAmount(threshold as string | number, "Onay eşiği").cents;
      if (cents <= 0) throw new ValidationError("Onay eşiği sıfırdan büyük olmalı.");
    }
    return this.unitOfWork.run(async (repos) => {
      await repos.inventory.setApprovalThreshold(storeId, cents);
      await repos.audit.record({
        actorId: context.actorId ?? null,
        action: "purchase_order.approval_threshold_set",
        resourceType: "store",
        resourceId: storeId,
        metadata: { thresholdCents: cents },
        context
      });
      return { approvalThresholdCents: cents };
    });
  }
}

export class SendPurchaseOrderCommand extends Command {
  readonly storeId: string;
  readonly orderId: string;
  readonly email: unknown;
  constructor(input?: { storeId?: string; orderId?: string; email?: unknown }) {
    super();
    this.storeId = input?.storeId as string;
    this.orderId = input?.orderId as string;
    this.email = input?.email;
  }
}

/**
 * Verilmiş siparişi tedarikçiye e-postayla gönderir (düz metin). Adres istekte verilmezse tedarikçi kaydındakiyle gider.
 * Gönderim başarısızsa (SMTP yok/ulaşılamıyor) 409; "gönderildi" işareti yalnız başarıda yazılır.
 */
export class SendPurchaseOrderHandler extends SiparisHandler implements Handler<SendPurchaseOrderCommand, Row, UseCaseContext> {
  private readonly mailer: Mailer;
  private readonly pdf: PurchaseOrderPdf;
  constructor(deps: { unitOfWork: UnitOfWork; mailer: Mailer; purchaseOrderPdf: PurchaseOrderPdf }) {
    super(deps);
    this.mailer = deps.mailer;
    this.pdf = deps.purchaseOrderPdf;
  }

  async handle({ storeId, orderId, email }: SendPurchaseOrderCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    requireUuid(orderId, "Sipariş numarası");
    assertCan(context, "catalog:product:write", { storeId });
    const siparis = await this.unitOfWork.run((repos) => repos.inventory.purchaseOrderForMail(storeId, orderId));
    if (!siparis) throw new NotFoundError("Satın alma siparişi bulunamadı.");
    if (siparis.status !== "ordered" && siparis.status !== "received") {
      throw new ConflictError("Yalnız verilmiş sipariş tedarikçiye gönderilir.");
    }
    const adres = email !== undefined && email !== null && String(email).trim() !== "" ? requireEmail(email, "E-posta") : (siparis.supplierEmail as string | null);
    if (!adres) throw new ValidationError("Tedarikçinin e-postası kayıtlı değil; bir adres girin.");
    const girdi = {
      reference: siparis.reference,
      storeName: siparis.storeName,
      supplierName: siparis.supplierName,
      expectedDate: siparis.expectedDate,
      note: siparis.note,
      discountPercent: siparis.discountPercent,
      vatPercent: siparis.vatPercent,
      items: siparis.items
    };
    const { subject, text } = purchaseOrderMail(girdi);
    const ek = await this.pdf.render(girdi);
    const gitti = await this.mailer.send({ to: adres, subject, text, attachments: [{ filename: `${siparis.reference}.pdf`, content: ek, contentType: "application/pdf" }] });
    if (!gitti) throw new ConflictError("E-posta gönderilemedi; posta ayarlarını denetleyin.", { reason: "mail_failed" });
    await this.unitOfWork.run(async (repos) => {
      await repos.inventory.markPurchaseOrderEmailed(orderId);
      await repos.audit.record({
        actorId: context.actorId ?? null,
        action: "purchase_order.emailed",
        resourceType: "purchase_order",
        resourceId: orderId,
        metadata: { reference: siparis.reference },
        context
      });
    });
    return { id: orderId, reference: siparis.reference, emailed: true };
  }
}
