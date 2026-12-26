"use strict";

import type { Logger } from "../application/shared/contracts";
import type { CommandBus, QueryBus } from "../application/shared/cqrs/bus";
import type { UseCaseContext } from "../application/shared/authorize";
import type { OperationsProblem } from "../domain/system/OperationsHealth";
import { FindOperationsProblemsQuery, RecordOperationsAlertsCommand } from "../application/system";

/**
 * Sistem denetimi: worker, kuyruk, bakım işleri ve yedek. API sürecinde çalışır, çünkü worker kendi
 * durduğunu bildiremez. İlk denetim bir aralık sonradır: worker API'den sonra açılır.
 */
export function startOperationsWatch({
  commands,
  queries,
  logger,
  intervalMs = 5 * 60 * 1000
}: {
  commands: CommandBus<UseCaseContext>;
  queries: QueryBus<UseCaseContext>;
  logger: Logger;
  intervalMs?: number;
}): () => void {
  const denetle = async () => {
    try {
      const { problems } = await queries.ask<{ problems: OperationsProblem[] }>(new FindOperationsProblemsQuery());
      if (!problems.length) return;
      const { alerted } = await commands.execute<{ alerted: number }>(new RecordOperationsAlertsCommand({ problems }));
      if (alerted) logger.warn("Sistem uyarısı: {Problems}", { Problems: problems.map((p) => p.title).join("; ") });
    } catch (error) {
      logger.error("Sistem denetimi çalışmadı: {Reason}", { Reason: error instanceof Error ? error.message : String(error) });
    }
  };
  const timer = setInterval(denetle, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
