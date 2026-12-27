"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ConflictError, NotFoundError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import { Money } from "../../../domain/shared/Money";
import { applyPercent, validateBulkPrice } from "../../../domain/catalog/BulkPrice";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { Cache, UnitOfWork } from "../../shared/contracts";

export class BulkUpdatePricesCommand extends Command {
  readonly storeId: string;
  readonly productIds: unknown;
  readonly percent: unknown;

  constructor(input?: { storeId?: string; productIds?: unknown; percent?: unknown }) {
    super();
    this.storeId = input?.storeId as string;
    this.productIds = input?.productIds;
    this.percent = input?.percent;
  }
}

/**
 * Seçilen ürünlerin fiyatını yüzdeyle değiştirir. Hepsi ya da hiçbiri: listede bu mağazanın olmayan
 * tek ürün varsa hiçbir fiyat değişmez. Fiyat geçmişini veritabanı tetikleyicisi yazar.
 */
export class BulkUpdatePricesHandler implements Handler<BulkUpdatePricesCommand, { count: number }, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly cache: Cache;

  constructor({ unitOfWork, cache }: { unitOfWork: UnitOfWork; cache: Cache }) {
    this.unitOfWork = unitOfWork;
    this.cache = cache;
  }

  async handle({ storeId, productIds, percent }: BulkUpdatePricesCommand, context: UseCaseContext = {}): Promise<{ count: number }> {
    requireUuid(storeId, "Mağaza numarası");
    assertCan(context, "catalog:product:write", { storeId });
    const veri = validateBulkPrice({ productIds, percent });

    await this.unitOfWork.run(async (repos) => {
      const urunler = await repos.products.lockPrices(storeId, veri.productIds);
      if (urunler.length !== veri.productIds.length) throw new NotFoundError("Seçilen ürünlerden biri bu mağazada bulunamadı.");
      if (urunler.some((u) => u.status === "archived")) throw new ConflictError("Arşivlenmiş ürünün fiyatı değiştirilemez.");
      // Fiyat geçmişindeki "kim" bilgisi bu bağlamdan okunur.
      await repos.stockMovements.setContext({ reason: "manual_adjustment", referenceType: "product", actorId: context.actorId ?? null });
      await repos.products.setPrices(
        storeId,
        urunler.map((u) => ({ id: u.id, priceCents: applyPercent(Money.fromCents(u.priceCents), veri.percentBps).cents }))
      );
      await repos.audit.record({
        actorId: context.actorId ?? null,
        action: "product.prices_updated",
        resourceType: "store",
        resourceId: storeId,
        metadata: { percent: veri.percentBps / 100, count: urunler.length, productIds: veri.productIds },
        context
      });
    });

    await this.cache.deleteByPrefix("catalog:");
    return { count: veri.productIds.length };
  }
}
