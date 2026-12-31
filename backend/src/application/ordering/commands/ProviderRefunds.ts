"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ConflictError, NotFoundError, ValidationError } from "../../../domain/shared/errors";
import { requireText, requireUuid } from "../../../domain/shared/guards";
import { allocateRefund } from "../../../domain/ordering/RefundAllocation";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { IdGenerator, PaymentGateway, RefundResult, Row, UnitOfWork } from "../../shared/contracts";
import type { Logger } from "../../shared/cqrs/logging";

/*
 * İadelerin ödeme sağlayıcısına iletilmesi (worker).
 *
 * Çift iade yok:
 *  - her sağlayıcı çağrısından ÖNCE parça "sent" yazılır ve işlem kaydedilir;
 *  - çağrının sonucu bilinmiyorsa (zaman aşımı, bozuk yanıt) ya da
 *    kaydedilemezse parça "sent" kalır; o iade bir daha gönderilmez,
 *    "needs_review" olur (yönetici sağlayıcı panelinden bakar);
 *  - yeniden denemede yalnızca henüz başarılı olmamış tutar gönderilir.
 */

export class ProcessProviderRefundsCommand extends Command {
  readonly limit: number;

  constructor(input?: { limit?: number }) {
    super();
    this.limit = input?.limit ?? 20;
  }
}

/** Sonucu bilinmeyen iadede yöneticiye gösterilen açıklama. */
export const UNKNOWN_RESULT_MESSAGE =
  "Sağlayıcıdan kesin yanıt alınamadı; iade yapılmış olabilir. Sağlayıcı panelinden kontrol edin: iade yoksa oradan yapın, sonra tamamlandı işaretleyin.";

/** İşlemde bu kadar dakikadan uzun kalan iade yarıda kalmış sayılır. */
export const STALE_PROCESSING_MINUTES = 10;

export class ProcessProviderRefundsHandler implements Handler<ProcessProviderRefundsCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly paymentGateway: PaymentGateway;
  private readonly ids: IdGenerator;
  private readonly logger: Logger;

  constructor(s: { unitOfWork: UnitOfWork; paymentGateway: PaymentGateway; ids: IdGenerator; logger: Logger }) {
    this.unitOfWork = s.unitOfWork;
    this.paymentGateway = s.paymentGateway;
    this.ids = s.ids;
    this.logger = s.logger;
  }

  async handle({ limit }: ProcessProviderRefundsCommand): Promise<Row> {
    const sayac = { succeeded: 0, failed: 0, needsReview: 0 };
    const takili = await this.unitOfWork.run((repos) => repos.providerRefunds.markStaleProcessing(STALE_PROCESSING_MINUTES));
    sayac.needsReview += takili;
    if (this.paymentGateway.provider === "none") return sayac;

    const idler = await this.unitOfWork.run((repos) => repos.providerRefunds.claimPending(limit));
    for (const refundId of idler) {
      const sonuc = await this.birIade(refundId);
      sayac[sonuc] += 1;
    }
    return sayac;
  }

  private async birIade(refundId: string): Promise<"succeeded" | "failed" | "needsReview"> {
    // 1) Parçaları planla ve "sent" olarak yaz (çağrıdan ÖNCE kalıcı).
    let parcalar: { id: string; providerTransactionId: string; priceCents: number }[];
    try {
      parcalar = await this.unitOfWork.run(async (repos) => {
        const d = await repos.providerRefunds.detail(refundId);
        if (!d) throw new NotFoundError("İade bulunamadı.");
        if (Number(d.unknownParts) > 0) throw new ConflictError("Sonucu bilinmeyen sağlayıcı çağrısı var.", { reason: "unknown_parts" });
        const kalan = Number(d.amountCents) - Number(d.doneCents);
        if (kalan <= 0) return [];
        const plan = allocateRefund(kalan, (await repos.providerRefunds.candidates(refundId)) as never);
        const yazilan = plan.map((p) => ({ ...p, id: this.ids.uuid() }));
        for (const p of yazilan) await repos.providerRefunds.insertPart({ ...p, refundId });
        return yazilan;
      });
    } catch (hata) {
      const mesaj = hata instanceof Error ? hata.message : String(hata);
      await this.unitOfWork.run((repos) => repos.providerRefunds.setStatus(refundId, "needs_review", { error: mesaj }));
      this.logger.warn("Sağlayıcı iadesi incelemeye düştü: {Reason}", { Reason: mesaj, RefundId: refundId });
      return "needsReview";
    }

    // 2) Sağlayıcıya parça parça gönder; her sonucu ayrı kaydet.
    let hataMesaji: string | null = null;
    let belirsiz = false;
    for (const p of parcalar) {
      let cevap: RefundResult;
      try {
        cevap = await this.paymentGateway.refund({ providerTransactionId: p.providerTransactionId, priceCents: p.priceCents, conversationId: p.id });
      } catch (e) {
        // Yalnızca sağlayıcıya hiç ulaşmadığı kesin olan istek "başarısız" sayılır.
        if (!(e instanceof ConflictError && e.details?.notSent === true)) {
          belirsiz = true;
          continue;
        }
        cevap = { ok: false, reference: null, errorMessage: e.message };
      }
      await this.unitOfWork.run((repos) =>
        repos.providerRefunds.finishPart(p.id, {
          status: cevap.ok ? "succeeded" : "failed",
          reference: cevap.reference,
          error: cevap.errorMessage
        })
      );
      if (!cevap.ok) hataMesaji = cevap.errorMessage ?? "Sağlayıcı iadeyi reddetti.";
    }

    if (belirsiz) {
      await this.unitOfWork.run((repos) => repos.providerRefunds.setStatus(refundId, "needs_review", { error: UNKNOWN_RESULT_MESSAGE }));
      this.logger.warn("Sağlayıcı iadesinin sonucu bilinmiyor, incelemeye düştü", { RefundId: refundId });
      return "needsReview";
    }

    await this.unitOfWork.run((repos) =>
      repos.providerRefunds.setStatus(refundId, hataMesaji ? "failed" : "succeeded", { error: hataMesaji })
    );
    return hataMesaji ? "failed" : "succeeded";
  }
}

/* ------------------------------------------------ yönetim: yeniden dene / çözüldü */

export class RetryProviderRefundCommand extends Command {
  readonly refundId: string;

  constructor(input?: { refundId?: string }) {
    super();
    this.refundId = input?.refundId as string;
  }
}

/** Başarısız iadeyi yeniden kuyruğa alır (yalnızca kalan tutar gönderilir). */
export class RetryProviderRefundHandler implements Handler<RetryProviderRefundCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;

  constructor({ unitOfWork }: { unitOfWork: UnitOfWork }) {
    this.unitOfWork = unitOfWork;
  }

  async handle({ refundId }: RetryProviderRefundCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(refundId, "İade numarası");
    assertCan(context, "order:refund");
    return this.unitOfWork.run(async (repos) => {
      const r = await repos.providerRefunds.lockForAdmin(refundId);
      if (!r) throw new NotFoundError("Sağlayıcı iadesi bulunamadı.");
      if (r.status !== "failed") {
        throw new ConflictError("Yalnızca başarısız iade yeniden denenir. İncelemedeki iadeyi sağlayıcı panelinden kontrol edip çözüldü işaretleyin.");
      }
      await repos.providerRefunds.setStatus(refundId, "pending");
      await repos.audit.record({ actorId: context.actorId ?? null, action: "refund.provider_retry", resourceType: "refund", resourceId: refundId, context });
      return { refundId, status: "pending" };
    });
  }
}

export class ResolveProviderRefundCommand extends Command {
  readonly refundId: string;
  readonly note: unknown;

  constructor(input?: { refundId?: string; note?: unknown }) {
    super();
    this.refundId = input?.refundId as string;
    this.note = input?.note;
  }
}

/**
 * İncelemedeki ya da başarısız iade, yönetici sağlayıcı panelinde iadenin
 * yapıldığını doğruladıktan sonra "tamamlandı" işaretlenir (not zorunlu).
 */
export class ResolveProviderRefundHandler implements Handler<ResolveProviderRefundCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;

  constructor({ unitOfWork }: { unitOfWork: UnitOfWork }) {
    this.unitOfWork = unitOfWork;
  }

  async handle({ refundId, note }: ResolveProviderRefundCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(refundId, "İade numarası");
    const not = requireText(note, "Not (sağlayıcı panelinde ne görüldü)", 500);
    assertCan(context, "order:refund");
    return this.unitOfWork.run(async (repos) => {
      const r = await repos.providerRefunds.lockForAdmin(refundId);
      if (!r) throw new NotFoundError("Sağlayıcı iadesi bulunamadı.");
      if (r.status !== "needs_review" && r.status !== "failed") {
        throw new ValidationError("Yalnızca incelemedeki ya da başarısız iade elle tamamlanır.");
      }
      await repos.providerRefunds.setStatus(refundId, "succeeded", { note: not });
      await repos.audit.record({ actorId: context.actorId ?? null, action: "refund.provider_resolved", resourceType: "refund", resourceId: refundId, context });
      return { refundId, status: "succeeded" };
    });
  }
}
