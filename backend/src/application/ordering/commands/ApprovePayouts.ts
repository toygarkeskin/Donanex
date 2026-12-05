"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { RETURN_WINDOW_DAYS } from "../../../domain/ordering/ReturnRequest";
import type { UseCaseContext } from "../../shared/authorize";
import type { IdGenerator, PaymentGateway, Row, UnitOfWork } from "../../shared/contracts";
import type { Logger } from "../../shared/cqrs/logging";

/*
 * Pazaryeri hakedişi (worker).
 *
 * iyzico pazaryerinde mağaza payı, platform kalemi onaylayana kadar havuzda
 * bekler. Kalem; paketi teslim edildikten sonra iade süresi (14 gün) dolmuşsa,
 * paketin açık iade/garanti talebi ve sağlayıcıya iletilmemiş iadesi yoksa
 * onaylanır. Başarısız onay en fazla MAX_APPROVAL_ATTEMPTS kez denenir;
 * sonrası yönetim incelemesine kalır (mutabakat).
 */

export const MAX_APPROVAL_ATTEMPTS = 5;
export const PAYOUT_HOLD_DAYS = RETURN_WINDOW_DAYS;

export class ApprovePayoutsCommand extends Command {
  readonly limit: number;

  constructor(input?: { limit?: number }) {
    super();
    this.limit = input?.limit ?? 50;
  }
}

export class ApprovePayoutsHandler implements Handler<ApprovePayoutsCommand, Row, UseCaseContext> {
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

  async handle({ limit }: ApprovePayoutsCommand): Promise<Row> {
    const sayac = { approved: 0, failed: 0 };
    if (this.paymentGateway.provider === "none") return sayac;

    const adaylar = await this.unitOfWork.run((repos) =>
      repos.payments.payoutCandidates({ limit, holdDays: PAYOUT_HOLD_DAYS, maxAttempts: MAX_APPROVAL_ATTEMPTS })
    );
    for (const a of adaylar) {
      const cevap = await this.paymentGateway
        .approveItem({ providerTransactionId: String(a.providerTransactionId), conversationId: this.ids.uuid() })
        .catch((e: unknown) => ({ ok: false, reference: null, errorMessage: e instanceof Error ? e.message : String(e) }));
      await this.unitOfWork.run((repos) =>
        repos.payments.finishApproval(String(a.paymentId), String(a.orderItemId), {
          ok: cevap.ok,
          error: cevap.ok ? null : (cevap.errorMessage ?? "Sağlayıcı onayı reddetti.")
        })
      );
      if (cevap.ok) sayac.approved += 1;
      else {
        sayac.failed += 1;
        this.logger.warn("Hakediş onayı başarısız: {Reason}", { Reason: cevap.errorMessage, OrderItemId: a.orderItemId });
      }
    }
    return sayac;
  }
}
