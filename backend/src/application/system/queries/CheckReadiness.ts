"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import type { Cache, HealthReadModel } from "../../shared/contracts";

export class CheckReadinessQuery extends Query {}

export interface Readiness {
  readonly ready: boolean;
  readonly checks: Record<string, boolean>;
}

/**
 * Hazırlık denetimi: veritabanı ve önbellek yanıt veriyor mu?
 * Önbellek kapalıyken uygulama çalışmayı sürdürür (ADR-0103): durumu bildirilir
 * ama "hazır değil" saydırmaz.
 */
export class CheckReadinessHandler implements Handler<CheckReadinessQuery, Readiness> {
  private readonly readModel: HealthReadModel;
  private readonly cache: Cache;

  constructor({ healthReadModel, cache }: { healthReadModel: HealthReadModel; cache: Cache }) {
    this.readModel = healthReadModel;
    this.cache = cache;
  }

  async handle(): Promise<Readiness> {
    const check = async (name: string, probe: () => Promise<unknown>): Promise<[string, boolean]> => {
      try {
        await probe();
        return [name, true];
      } catch {
        return [name, false];
      }
    };

    const [[, database], [, yazildi]] = await Promise.all([
      check("database", () => this.readModel.ping()),
      check("cache", () => this.cache.set("health:ping", 1, 5))
    ]);
    // Önbellek hatayı yutar (set fırlatmaz); gerçek durum "available" alanındadır.
    const cache = yazildi && this.cache.available !== false;
    return { ready: database, checks: { database, cache } };
  }
}
