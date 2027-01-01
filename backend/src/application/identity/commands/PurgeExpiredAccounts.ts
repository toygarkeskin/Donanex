"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import type { UseCaseContext } from "../../shared/authorize";
import type { Clock, UnitOfWork } from "../../shared/contracts";

export class PurgeExpiredAccountsCommand extends Command {
  readonly limit: number;

  constructor(input?: { limit?: number }) {
    super();
    this.limit = input?.limit ?? 50;
  }
}

/**
 * Silinmiş hesapların saklama süresi dolan kayıtlarını kalıcı olarak yok eder:
 * siparişler, ödemeler, iadeler, garanti talepleri ve hesabın boş satırı.
 *
 * Her hesap ayrı transaction'dadır ve denetim kaydı aynı transaction'da yazılır:
 * kayıtsız imha olmaz. Kayıtta kişi bilgisi yoktur, yalnızca sayılar durur.
 */
export class PurgeExpiredAccountsHandler
  implements Handler<PurgeExpiredAccountsCommand, { accounts: number; orders: number }, UseCaseContext>
{
  private readonly unitOfWork: UnitOfWork;
  private readonly clock: Clock;

  constructor({ unitOfWork, clock }: { unitOfWork: UnitOfWork; clock: Clock }) {
    this.unitOfWork = unitOfWork;
    this.clock = clock;
  }

  async handle({ limit }: PurgeExpiredAccountsCommand): Promise<{ accounts: number; orders: number }> {
    let accounts = 0;
    let orders = 0;
    while (accounts < limit) {
      const sonuc = await this.unitOfWork.run(async (repos) => {
        const imha = await repos.accountDeletion.purgeNextExpired(this.clock.now());
        if (imha) {
          await repos.audit.record({
            actorId: null,
            action: "user.purged",
            resourceType: "user",
            resourceId: imha.userId,
            metadata: { orders: imha.orders, accountRemoved: imha.accountRemoved }
          });
        }
        return imha;
      });
      if (!sonuc) break;
      accounts += 1;
      orders += sonuc.orders;
    }
    return { accounts, orders };
  }
}
