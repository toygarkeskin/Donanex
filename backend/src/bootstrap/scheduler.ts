"use strict";

import type { Logger, Services } from "../application/shared/contracts";
import type { CommandBus } from "../application/shared/cqrs/bus";
import type { UseCaseContext } from "../application/shared/authorize";

import { ApprovePayoutsCommand, ExpireUnpaidOrdersCommand, ProcessProviderRefundsCommand } from "../application/ordering";
import { PurgeExpiredAccountsCommand } from "../application/identity";
import { SendFavoriteAlertsCommand } from "../application/catalog";
import { RecordSystemErrorCommand } from "../application/system";
import { maskSensitive } from "../domain/system/ErrorReport";
import { UNPAID_ORDER_TTL_MINUTES, GUEST_CART_TTL_MS } from "../application/identity/authPolicy";

/**
 * Arka plan bakım işleri. Yalnızca worker sürecinde çalışır; API konteyneri
 * kaç kopya olursa olsun bu işler bir kez yapılır.
 */
export function startScheduler({
  commands,
  unitOfWork,
  transientStore,
  logger,
  intervalMs = 5 * 60 * 1000
}: {
  commands: CommandBus<UseCaseContext>;
  unitOfWork: Services["unitOfWork"];
  transientStore: Services["transientStore"];
  logger: Logger;
  intervalMs?: number;
}): () => void {
  const jobs: { name: string; run: () => Promise<Record<string, number> | null> }[] = [
    {
      name: "expire-unpaid-orders",
      run: async () => {
        const { expired } = await commands.execute<{ expired: number }>(
          new ExpireUnpaidOrdersCommand({ olderThanMinutes: UNPAID_ORDER_TTL_MINUTES })
        );
        return expired ? { Expired: expired } : null;
      }
    },
    {
      // İadelerin ödeme sağlayıcısına iletilmesi (benzetim modunda yalnızca takılı kalanları işaretler).
      name: "provider-refunds",
      run: async () => {
        const r = await commands.execute<{ succeeded: number; failed: number; needsReview: number }>(
          new ProcessProviderRefundsCommand({ limit: 20 })
        );
        return r.succeeded || r.failed || r.needsReview
          ? { Succeeded: r.succeeded, Failed: r.failed, NeedsReview: r.needsReview }
          : null;
      }
    },
    {
      // Pazaryeri hakedişi: iade süresi dolan kalemlerin mağaza payı sağlayıcıda onaylanır.
      name: "approve-payouts",
      run: async () => {
        const r = await commands.execute<{ approved: number; failed: number }>(new ApprovePayoutsCommand({ limit: 50 }));
        return r.approved || r.failed ? { Approved: r.approved, Failed: r.failed } : null;
      }
    },
    {
      name: "favorite-alerts",
      run: async () => {
        const r = await commands.execute<{ users: number; products: number }>(new SendFavoriteAlertsCommand({ limit: 500 }));
        return r.users ? { Users: r.users, Products: r.products } : null;
      }
    },
    {
      name: "purge-expired-tokens",
      run: async () =>
        unitOfWork.run(async ({ oauth, authSessions, verificationTokens, loginChallenges, devicePairings, pushSubscriptions }) => {
          await oauth.purgeExpired();
          await authSessions.purgeExpired();
          await verificationTokens.purgeExpired();
          await loginChallenges.purgeExpired();
          await devicePairings.purgeExpired(new Date());
          await pushSubscriptions.purgeInactive(new Date());
          return null;
        })
    },
    {
      // KVKK: silinmiş hesapların 10 yıllık saklama süresi dolan mali kayıtları.
      name: "purge-expired-accounts",
      run: async () => {
        const r = await commands.execute<{ accounts: number; orders: number }>(new PurgeExpiredAccountsCommand());
        return r.accounts ? { Accounts: r.accounts, Orders: r.orders } : null;
      }
    },
    {
      name: "purge-transient-entries",
      run: async () => {
        await transientStore.purgeExpired();
        return null;
      }
    },
    {
      name: "purge-abandoned-carts",
      run: async () =>
        unitOfWork.run(async ({ carts }) => {
          const removed = await carts.purgeAbandonedGuestCarts(new Date(Date.now() - GUEST_CART_TTL_MS));
          return removed ? { Removed: removed } : null;
        })
    }
  ];

  const everyMinutes = Math.max(1, Math.round(intervalMs / 60_000));
  // Durum yazılamazsa iş yine yapılmıştır; yalnız günlüğe düşer.
  const durumYaz = (is: () => Promise<void>) =>
    is().catch((e: unknown) => logger.warn("Bakım işi durumu yazılamadı: {Reason}", { Reason: e instanceof Error ? e.message : String(e) }));

  let calisiyor = false;
  const runAll = async () => {
    // Uzun süren tur bitmeden yenisi başlamaz.
    if (calisiyor) return;
    calisiyor = true;
    try {
      await turuCalistir();
    } finally {
      calisiyor = false;
    }
  };
  const turuCalistir = async () => {
    for (const job of jobs) {
      try {
        const result = await job.run();
        await durumYaz(() => unitOfWork.run(({ jobRuns }) => jobRuns.succeeded(job.name, everyMinutes)));
        if (result) logger.info("Bakım işi {Job} çalıştı", { Job: job.name, ...result });
      } catch (error) {
        const mesaj = error instanceof Error ? error.message : String(error);
        logger.error("Bakım işi {Job} başarısız: {Reason}", { Job: job.name, Reason: mesaj });
        await durumYaz(() => unitOfWork.run(({ jobRuns }) => jobRuns.failed(job.name, everyMinutes, maskSensitive(mesaj))));
        await durumYaz(async () => {
          await commands.execute(new RecordSystemErrorCommand({ source: "worker", message: mesaj, path: `/bakim/${job.name}` }));
        });
      }
    }
  };

  const timer = setInterval(runAll, intervalMs);
  timer.unref();
  runAll();

  return () => clearInterval(timer);
}

