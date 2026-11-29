"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { NotFoundError, ValidationError } from "../../../domain/shared/errors";
import { sanitizeErrorReport } from "../../../domain/system/ErrorReport";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { OpaqueTokens, Row, UnitOfWork } from "../../shared/contracts";

/* ----- hata kaydı (API hata yakalayıcısı ve tarayıcı bildirimi) ----- */

export class RecordSystemErrorCommand extends Command {
  readonly report: { source?: unknown; message?: unknown; path?: unknown; status?: unknown; requestId?: unknown };

  constructor(input?: { source?: unknown; message?: unknown; path?: unknown; status?: unknown; requestId?: unknown }) {
    super();
    this.report = input ?? {};
  }
}

/**
 * Hatayı maskeleyip gruplayarak kaydeder. Geçersiz bildirim sessizce yok
 * sayılır (tarayıcıdan gelen gürültü sistemi meşgul etmesin).
 */
export class RecordSystemErrorHandler implements Handler<RecordSystemErrorCommand, Row> {
  private readonly unitOfWork: UnitOfWork;
  private readonly opaqueTokens: OpaqueTokens;

  constructor({ unitOfWork, opaqueTokens }: { unitOfWork: UnitOfWork; opaqueTokens: OpaqueTokens }) {
    this.unitOfWork = unitOfWork;
    this.opaqueTokens = opaqueTokens;
  }

  async handle({ report }: RecordSystemErrorCommand): Promise<Row> {
    const temiz = sanitizeErrorReport(report);
    if (!temiz) return { recorded: false };
    // Grup kimliği: kaynak + mesaj + yol özeti (aynı hata tek satırda toplanır).
    const fingerprint = this.opaqueTokens.hash(`hata|${temiz.source}|${temiz.message}|${temiz.path ?? ""}`);
    const requestId = typeof report.requestId === "string" ? report.requestId.slice(0, 64) : null;
    await this.unitOfWork.run((repos) => repos.systemErrors.record({ ...temiz, fingerprint, requestId }));
    return { recorded: true, fingerprint };
  }
}

/* ----- yönetici: hata grubunu çözüldü işaretle ----- */

export class ResolveSystemErrorCommand extends Command {
  readonly fingerprint: unknown;

  constructor(input?: { fingerprint?: unknown }) {
    super();
    this.fingerprint = input?.fingerprint;
  }
}

/** Çözüldü işaretlenen hata tekrar olursa kendiliğinden yeniden açılır. */
export class ResolveSystemErrorHandler implements Handler<ResolveSystemErrorCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;

  constructor({ unitOfWork }: { unitOfWork: UnitOfWork }) {
    this.unitOfWork = unitOfWork;
  }

  async handle({ fingerprint }: ResolveSystemErrorCommand, context: UseCaseContext = {}): Promise<Row> {
    assertCan(context, "system:settings");
    if (typeof fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(fingerprint)) throw new ValidationError("Hata kimliği geçersiz.");
    const sonuc = await this.unitOfWork.run(async (repos) => {
      const ok = await repos.systemErrors.resolve(fingerprint);
      if (ok) {
        await repos.audit.record({
          actorId: context.actorId ?? null,
          action: "system.error_resolved",
          resourceType: "system_error",
          resourceId: fingerprint,
          context
        });
      }
      return ok;
    });
    if (!sonuc) throw new NotFoundError("Açık hata kaydı bulunamadı.");
    return { resolved: true };
  }
}
