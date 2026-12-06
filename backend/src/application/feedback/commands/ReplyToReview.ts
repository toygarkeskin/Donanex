"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { NotFoundError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import { EventTypes, domainEvent } from "../../../domain/shared/DomainEvent";
import { ReviewStatus, createReplyBody } from "../../../domain/feedback/ReviewModeration";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { IdGenerator, Row, UnitOfWork } from "../../shared/contracts";

export class ReplyToReviewCommand extends Command {
  readonly storeId: string;
  readonly reviewId: string;
  readonly body: unknown;

  constructor(input?: { storeId?: string; reviewId?: string; body?: unknown }) {
    super();
    this.storeId = input?.storeId as string;
    this.reviewId = input?.reviewId as string;
    this.body = input?.body;
  }
}

/**
 * Mağaza kendi ürününün yorumuna yanıt verir (`review:reply`, mağaza kapsamı).
 *
 * Tenant denetimi burada: yorumun ürünü, yetkinin sorulduğu mağazaya ait
 * olmalı; değilse 404 (başka mağazanın yorumunun varlığı sızmaz). Yanıt ayrı
 * tablodadır; puana, rozete ve yorum metnine dokunamaz. Yayında olmayan
 * yoruma yanıt verilmez. Yorum başına tek yanıt (yeniden gönderim günceller).
 */
export class ReplyToReviewHandler implements Handler<ReplyToReviewCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly ids: IdGenerator;

  constructor({ unitOfWork, ids }: { unitOfWork: UnitOfWork; ids: IdGenerator }) {
    this.unitOfWork = unitOfWork;
    this.ids = ids;
  }

  async handle({ storeId, reviewId, body }: ReplyToReviewCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    requireUuid(reviewId, "Yorum numarası");
    assertCan(context, "review:reply", { storeId });
    const metin = createReplyBody(body);
    const actorId = (context.actorId as string | null) ?? null;

    return this.unitOfWork.run(async (repos) => {
      const review = await repos.feedback.lockReviewForModeration(reviewId);
      if (!review || review.storeId !== storeId || review.status !== ReviewStatus.PUBLISHED) {
        throw new NotFoundError("Yorum bulunamadı.");
      }
      const reply = await repos.feedback.upsertReviewReply({
        id: this.ids.uuid(),
        reviewId,
        storeId,
        userId: actorId,
        body: metin
      });
      await repos.audit.record({
        actorId,
        action: "review.replied",
        resourceType: "review",
        resourceId: reviewId,
        metadata: { storeId, productId: review.productId },
        context
      });
      if (reply.created && review.userId) {
        await repos.outbox.add(
          domainEvent(EventTypes.REVIEW_REPLIED, "product", review.productId as string, {
            reviewId,
            userId: review.userId,
            productName: review.productName,
            storeName: review.storeName,
            storeSlug: review.storeSlug,
            productSlug: review.productSlug
          })
        );
      }
      return { ...reply, label: "Mağaza yanıtı", storeName: review.storeName };
    });
  }
}
