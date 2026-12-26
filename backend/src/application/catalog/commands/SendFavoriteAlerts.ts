"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ALERT_COOLDOWN_HOURS, MIN_DROP_PERCENT, favoriteAlertReason, type FavoriteState } from "../../../domain/catalog/FavoriteAlert";
import { domainEvent, EventTypes } from "../../../domain/shared/DomainEvent";
import { Money } from "../../../domain/shared/Money";
import type { UseCaseContext } from "../../shared/authorize";
import type { Row, UnitOfWork } from "../../shared/contracts";

export class SendFavoriteAlertsCommand extends Command {
  readonly limit: number;

  constructor(input?: { limit?: number }) {
    super();
    this.limit = input?.limit ?? 500;
  }
}

/**
 * Favorideki ürün ucuzladığında ya da stoğa döndüğünde kişiye haber verir. Worker'ın bakım işi çağırır
 * (HTTP ucu yok). Ürünü değiştiren her yol (form, toplu fiyat, CSV, mal kabul, iade) ayrı ayrı olay
 * üretmek yerine sonuç karşılaştırılır: hiçbir yol atlanmaz, kişi başına tek bildirim çıkar.
 */
export class SendFavoriteAlertsHandler implements Handler<SendFavoriteAlertsCommand, { users: number; products: number }, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;

  constructor({ unitOfWork }: { unitOfWork: UnitOfWork }) {
    this.unitOfWork = unitOfWork;
  }

  handle({ limit }: SendFavoriteAlertsCommand): Promise<{ users: number; products: number }> {
    return this.unitOfWork.run(async (repos) => {
      await repos.favorites.markOutOfStock();
      const adaylar = await repos.favorites.claimAlertCandidates({ limit, minDropPercent: MIN_DROP_PERCENT, cooldownHours: ALERT_COOLDOWN_HOURS });

      const kisiler = new Map<string, Row[]>();
      for (const aday of adaylar) {
        const reason = favoriteAlertReason(aday as unknown as FavoriteState);
        if (!reason) continue;
        const liste = kisiler.get(aday.userId) ?? [];
        liste.push({
          reason,
          name: aday.name,
          storeSlug: aday.storeSlug,
          productSlug: aday.productSlug,
          price: Money.fromCents(aday.priceCents).toDecimalString()
        });
        kisiler.set(aday.userId, liste);
        await repos.favorites.markAlerted(aday.userId, aday.productId);
      }
      for (const [userId, items] of kisiler) {
        await repos.outbox.add(domainEvent(EventTypes.FAVORITE_ALERT, "user", userId, { userId, items }));
      }
      return { users: kisiler.size, products: [...kisiler.values()].reduce((t, l) => t + l.length, 0) };
    });
  }
}
