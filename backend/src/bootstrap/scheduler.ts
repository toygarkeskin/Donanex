"use strict";

import type { Logger, Services } from "../application/shared/contracts";
import type { CommandBus } from "../application/shared/cqrs/bus";
import type { UseCaseContext } from "../application/shared/authorize";

import { ApprovePayoutsCommand, ExpireUnpaidOrdersCommand, ProcessProviderRefundsCommand } from "../application/ordering";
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
      name: "purge-expired-tokens",
      run: async () =>
        unitOfWork.run(async ({ oauth, authSessions, verificationTokens, loginChallenges, devicePairings }) => {
          await oauth.purgeExpired();
          await authSessions.purgeExpired();
          await verificationTokens.purgeExpired();
          await loginChallenges.purgeExpired();
          await devicePairings.purgeExpired(new Date());
          return null;
        })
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

  const runAll = async () => {
    for (const job of jobs) {
      try {
        const result = await job.run();
        if (result) logger.info("Bakım işi {Job} çalıştı", { Job: job.name, ...result });
      } catch (error) {
        const mesaj = error instanceof Error ? error.message : String(error);
        logger.error("Bakım işi {Job} başarısız: {Reason}", { Job: job.name, Reason: mesaj });
      }
    }
  };

  const timer = setInterval(runAll, intervalMs);
  timer.unref();
  runAll();

  return () => clearInterval(timer);
}

