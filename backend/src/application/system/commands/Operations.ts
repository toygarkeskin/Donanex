"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ConflictError, NotFoundError } from "../../../domain/shared/errors";
import { RoleCodes } from "../../../domain/identity/Role";
import type { OperationsProblem } from "../../../domain/system/OperationsHealth";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { Clock, IdGenerator, Logger, Mailer, QueueMonitor, UnitOfWork } from "../../shared/contracts";

/* ----- ölü mektupları yeniden dene ----- */

export class RequeueFailedMessagesCommand extends Command {
  readonly queue: unknown;

  constructor(input?: { queue?: unknown }) {
    super();
    this.queue = input?.queue;
  }
}

/** Yeniden deneme güvenlidir: e-posta ve bildirim tüketicileri aynı olayı ikinci kez işlemez. */
export class RequeueFailedMessagesHandler implements Handler<RequeueFailedMessagesCommand, { requeued: number }, UseCaseContext> {
  private readonly queueMonitor: QueueMonitor;
  private readonly unitOfWork: UnitOfWork;

  constructor({ queueMonitor, unitOfWork }: { queueMonitor: QueueMonitor; unitOfWork: UnitOfWork }) {
    this.queueMonitor = queueMonitor;
    this.unitOfWork = unitOfWork;
  }

  async handle({ queue }: RequeueFailedMessagesCommand, context: UseCaseContext = {}): Promise<{ requeued: number }> {
    assertCan(context, "system:settings");
    if (typeof queue !== "string" || !this.queueMonitor.has(queue)) throw new NotFoundError("Kuyruk bulunamadı.");
    let requeued: number;
    try {
      requeued = await this.queueMonitor.requeueFailed(queue);
    } catch {
      throw new ConflictError("Kuyruk sunucusuna ulaşılamadı; biraz sonra yeniden deneyin.");
    }
    if (requeued) {
      await this.unitOfWork.run((repos) =>
        repos.audit.record({
          actorId: context.actorId ?? null,
          action: "system.queue_requeued",
          resourceType: "queue",
          resourceId: queue,
          metadata: { requeued },
          context
        })
      );
    }
    return { requeued };
  }
}

/* ----- yönetici uyarısı ----- */

export class RecordOperationsAlertsCommand extends Command {
  readonly problems: readonly OperationsProblem[];

  constructor(input?: { problems?: readonly OperationsProblem[] }) {
    super();
    this.problems = input?.problems ?? [];
  }
}

/**
 * Her sorunu günde bir kez yönetim bildirimine yazar ve yöneticilere e-posta gönderir.
 *
 * Kuyruktan GEÇMEZ: bildirilen sorun kuyruğun ya da worker'ın kendisi olabilir. Birden çok API
 * kopyası çalışsa da tekrar olmaz; tekilliği veritabanı sağlar (sorun kodu + gün).
 */
export class RecordOperationsAlertsHandler implements Handler<RecordOperationsAlertsCommand, { alerted: number }, UseCaseContext> {
  private readonly d: { unitOfWork: UnitOfWork; ids: IdGenerator; clock: Clock; mailer: Mailer; logger: Logger; publicUrl: string };

  constructor(d: { unitOfWork: UnitOfWork; ids: IdGenerator; clock: Clock; mailer: Mailer; logger: Logger; publicUrl: string }) {
    this.d = d;
  }

  async handle({ problems }: RecordOperationsAlertsCommand): Promise<{ alerted: number }> {
    if (!problems.length) return { alerted: 0 };
    const gun = this.d.clock.now().toISOString().slice(0, 10);
    const { yeni, alicilar } = await this.d.unitOfWork.run(async (repos) => {
      const yazilan: OperationsProblem[] = [];
      for (const p of problems) {
        const satirlar = await repos.notifications.addMany({
          sourceEventId: `${p.code}:${gun}`,
          items: [{ id: this.d.ids.uuid(), scope: "admin", scopeId: null, kind: "system.alert", title: p.title.slice(0, 160), body: p.detail, url: "/yonetim/sistem" }]
        });
        if (satirlar.length) yazilan.push(p);
      }
      return { yeni: yazilan, alicilar: yazilan.length ? await repos.roles.activeEmails(RoleCodes.SYSTEM_ADMIN) : [] };
    });
    if (!yeni.length) return { alerted: 0 };

    const text = [
      "Donanex'te ilgilenmeniz gereken bir durum var:",
      "",
      ...yeni.map((p) => `- ${p.title}. ${p.detail}`),
      "",
      `Ayrıntı: ${this.d.publicUrl}/yonetim/sistem`
    ].join("\n");
    for (const to of alicilar) {
      // Bildirim zaten yazıldı; e-posta gitmezse uyarı panelde durur.
      const gitti = await this.d.mailer.send({ to, subject: `Donanex sistem uyarısı: ${yeni[0]!.title}`, text }).catch(() => false);
      if (!gitti) this.d.logger.warn("Sistem uyarısı e-postayla gönderilemedi");
    }
    return { alerted: yeni.length };
  }
}
