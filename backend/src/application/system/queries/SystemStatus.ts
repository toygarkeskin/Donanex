"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import { ValidationError } from "../../../domain/shared/errors";
import { ErrorSource } from "../../../domain/system/ErrorReport";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { Cache, HealthReadModel, RequestMetricsPort, Row, SystemReadModel } from "../../shared/contracts";

/** Worker her 30 sn'de Redis'e nabız yazar; bu süreden eskiyse "yanıt vermiyor". */
export const WORKER_HEARTBEAT_KEY = "nabiz:worker";
export const WORKER_STALE_SECONDS = 90;

/* ----- sistem durumu ----- */

export class GetSystemStatusQuery extends Query {}

type Bagimlilik = {
  healthReadModel: HealthReadModel;
  systemReadModel: SystemReadModel;
  requestMetrics: RequestMetricsPort;
  cache: Cache;
};

/**
 * Yönetici "Sistem" sayfası: bağımlılıkların sağlığı, worker nabzı, bekleyen
 * olaylar, bu API kopyasının son 15 dakikalık istek ölçümleri ve açık hata
 * sayıları. Yalnızca sistem ayarı izni olan görür.
 */
export class GetSystemStatusHandler implements Handler<GetSystemStatusQuery, Row, UseCaseContext> {
  private readonly d: Bagimlilik;

  constructor(d: Bagimlilik) {
    this.d = d;
  }

  async handle(_q: GetSystemStatusQuery, context: UseCaseContext = {}): Promise<Row> {
    assertCan(context, "system:settings");
    const dene = async <T>(is: () => Promise<T>): Promise<{ ok: boolean; value: T | null }> => {
      try {
        return { ok: true, value: await is() };
      } catch {
        return { ok: false, value: null };
      }
    };
    const [db, cache, nabiz, kuyruk, hatalar] = await Promise.all([
      dene(() => this.d.healthReadModel.ping()),
      dene(() => this.d.cache.set("health:ping", 1, 5)),
      dene(() => this.d.cache.get<{ at: string; host?: string }>(WORKER_HEARTBEAT_KEY)),
      dene(() => this.d.systemReadModel.outboxBacklog()),
      dene(() => this.d.systemReadModel.errorCounts())
    ]);
    const nabizYasi = nabiz.value?.at ? Math.round((Date.now() - new Date(nabiz.value.at).getTime()) / 1000) : null;
    return {
      checks: {
        database: db.ok,
        // Önbellek hatayı yutar (set fırlatmaz); gerçek durum "available" alanındadır.
        cache: cache.ok && this.d.cache.available !== false,
        worker: nabizYasi !== null && nabizYasi <= WORKER_STALE_SECONDS
      },
      worker: { lastHeartbeatSeconds: nabizYasi, host: nabiz.value?.host ?? null },
      outbox: kuyruk.value,
      errors: hatalar.value,
      metrics: this.d.requestMetrics.snapshot()
    };
  }
}

/* ----- hata listesi ----- */

export class ListSystemErrorsQuery extends Query {
  readonly filters: { status?: unknown; source?: unknown; page?: unknown; pageSize?: unknown };

  constructor(input?: { filters?: { status?: unknown; source?: unknown; page?: unknown; pageSize?: unknown } }) {
    super();
    this.filters = input?.filters ?? {};
  }
}

export class ListSystemErrorsHandler implements Handler<ListSystemErrorsQuery, Row, UseCaseContext> {
  private readonly readModel: SystemReadModel;

  constructor({ systemReadModel }: { systemReadModel: SystemReadModel }) {
    this.readModel = systemReadModel;
  }

  handle({ filters }: ListSystemErrorsQuery, context: UseCaseContext = {}): Promise<Row> {
    assertCan(context, "system:settings");
    const status = filters.status === "resolved" ? "resolved" : filters.status === "all" ? null : "open";
    const kaynak = filters.source;
    if (kaynak !== undefined && kaynak !== "" && !(Object.values(ErrorSource) as unknown[]).includes(kaynak)) {
      throw new ValidationError("Kaynak api, web ya da worker olmalı.");
    }
    const page = Math.max(1, Number(filters.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(filters.pageSize) || 30));
    return this.readModel.listErrors({
      status,
      source: kaynak || null,
      limit: pageSize,
      offset: (page - 1) * pageSize,
      page,
      pageSize
    });
  }
}
