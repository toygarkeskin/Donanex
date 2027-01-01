"use strict";

import { AsyncLocalStorage } from "node:async_hooks";
import type { FieldCipher } from "../../security/FieldCipher";
import type { Pool, PoolClient } from "pg";

import { PgUserRepository } from "./repositories/PgUserRepository";
import { PgRoleRepository } from "./repositories/PgRoleRepository";
import { PgAuthSessionRepository } from "./repositories/PgAuthSessionRepository";
import { PgOAuthRepository } from "./repositories/PgOAuthRepository";
import { PgVerificationTokenRepository } from "./repositories/PgVerificationTokenRepository";
import { PgLoginChallengeRepository } from "./repositories/PgLoginChallengeRepository";
import { PgRecoveryCodeRepository } from "./repositories/PgRecoveryCodeRepository";
import { PgTotpRepository } from "./repositories/PgTotpRepository";
import { PgPushSubscriptionRepository } from "./repositories/PgPushSubscriptionRepository";
import { PgDevicePairingRepository } from "./repositories/PgDevicePairingRepository";
import { PgSystemErrorRepository } from "./repositories/PgSystemErrorRepository";
import { PgJobRunRepository } from "./repositories/PgJobRunRepository";
import { PgStockMovementRepository } from "./repositories/PgStockMovementRepository";
import { PgCouponRepository } from "./repositories/PgCouponRepository";
import { PgInventoryRepository } from "./repositories/PgInventoryRepository";
import { PgRiskReviewRepository } from "./repositories/PgRiskReviewRepository";
import { PgVariantRepository } from "./repositories/PgVariantRepository";
import { PgPaymentRepository } from "./repositories/PgPaymentRepository";
import { PgProviderRefundRepository } from "./repositories/PgProviderRefundRepository";
import { PgAccountDeletionRepository } from "./repositories/PgAccountDeletionRepository";
import { PgStoreRepository } from "./repositories/PgStoreRepository";
import { PgProductRepository } from "./repositories/PgProductRepository";
import { PgCategoryRepository } from "./repositories/PgCategoryRepository";
import { PgBrandRepository } from "./repositories/PgBrandRepository";
import { PgMediaRepository } from "./repositories/PgMediaRepository";
import { PgBannerRepository } from "./repositories/PgBannerRepository";
import { PgSitePageRepository } from "./repositories/PgSitePageRepository";
import { PgSiteSettingRepository } from "./repositories/PgSiteSettingRepository";
import { PgFavoriteRepository } from "./repositories/PgFavoriteRepository";
import { PgPasskeyRepository } from "./repositories/PgPasskeyRepository";
import { PgCartRepository } from "./repositories/PgCartRepository";
import { PgOrderRepository } from "./repositories/PgOrderRepository";
import { PgReturnRepository } from "./repositories/PgReturnRepository";
import { PgWarrantyRepository } from "./repositories/PgWarrantyRepository";
import { PgSupportRepository } from "./repositories/PgSupportRepository";
import { PgNotificationRepository } from "./repositories/PgNotificationRepository";
import { PgFeedbackRepository } from "./repositories/PgFeedbackRepository";
import { PgOutboxRepository } from "./repositories/PgOutboxRepository";
import { PgAuditRepository } from "./repositories/PgAuditRepository";

import type { Repositories, UnitOfWork } from "../../../application/shared/contracts";

/**
 * Yazma tarafının transaction sınırı.
 *
 * Callback'e aynı bağlantıyı paylaşan repository'ler verilir; callback hata
 * fırlatırsa hepsi birlikte geri alınır. Böylece "siparişi yazdım ama stoğu
 * düşemedim" gibi yarım durumlar oluşmaz.
 *
 * İç içe run() çağrıları aynı transaction'ı yeniden kullanır. Açık transaction
 * AsyncLocalStorage'da tutulur — NESNE ÜZERİNDE DEĞİL. Bu ayrım kritiktir:
 * tek bir UnitOfWork örneği tüm istekler tarafından paylaşıldığı için, açık
 * transaction bir alanda (this.active gibi) saklansaydı eş zamanlı iki istek
 * birbirinin transaction'ına yazardı. O durumda stok kontrolü gibi kilide
 * dayanan kurallar sessizce bozulur (iki sipariş aynı son ürünü satabilir).
 */
export class PgUnitOfWork implements UnitOfWork {
  private readonly pool: Pool;
  /** Her istek kendi async bağlamında kendi transaction'ını görür. */
  private readonly current = new AsyncLocalStorage<Repositories>();
  /** Demo istekleri: açılan transaction veritabanında salt okunurdur. */
  private readonly saltOkunur = new AsyncLocalStorage<boolean>();
  private readonly cipher: FieldCipher;

  constructor(pool: Pool, cipher: FieldCipher) {
    this.pool = pool;
    this.cipher = cipher;
  }

  buildRepositories(client: PoolClient): Repositories {
    return {
      // Kurulum işlerinin toplu SQL için kullandığı kaçış kapısı.
      db: client,
      users: new PgUserRepository(client, this.cipher),
      roles: new PgRoleRepository(client),
      authSessions: new PgAuthSessionRepository(client),
      oauth: new PgOAuthRepository(client),
      verificationTokens: new PgVerificationTokenRepository(client),
      loginChallenges: new PgLoginChallengeRepository(client),
      recoveryCodes: new PgRecoveryCodeRepository(client),
      totp: new PgTotpRepository(client, this.cipher),
      pushSubscriptions: new PgPushSubscriptionRepository(client),
      devicePairings: new PgDevicePairingRepository(client),
      systemErrors: new PgSystemErrorRepository(client),
      jobRuns: new PgJobRunRepository(client),
      stockMovements: new PgStockMovementRepository(client),
      coupons: new PgCouponRepository(client),
      inventory: new PgInventoryRepository(client),
      riskReviews: new PgRiskReviewRepository(client),
      variants: new PgVariantRepository(client),
      payments: new PgPaymentRepository(client, this.cipher),
      providerRefunds: new PgProviderRefundRepository(client),
      accountDeletion: new PgAccountDeletionRepository(client, this.cipher),
      stores: new PgStoreRepository(client),
      products: new PgProductRepository(client),
      categories: new PgCategoryRepository(client),
      brands: new PgBrandRepository(client),
      media: new PgMediaRepository(client),
      banners: new PgBannerRepository(client),
      sitePages: new PgSitePageRepository(client),
      siteSettings: new PgSiteSettingRepository(client),
      favorites: new PgFavoriteRepository(client),
      passkeys: new PgPasskeyRepository(client),
      carts: new PgCartRepository(client),
      orders: new PgOrderRepository(client, this.cipher),
      returns: new PgReturnRepository(client),
      warranty: new PgWarrantyRepository(client),
      support: new PgSupportRepository(client),
      notifications: new PgNotificationRepository(client),
      feedback: new PgFeedbackRepository(client),
      outbox: new PgOutboxRepository(client),
      audit: new PgAuditRepository(client)
    };
  }

  readOnly<T>(work: () => T): T {
    return this.saltOkunur.run(true, work);
  }

  async run<T>(work: (repos: Repositories) => Promise<T>): Promise<T> {
    const active = this.current.getStore();
    if (active) return work(active);

    const client = await this.pool.connect();
    const repos = this.buildRepositories(client);
    try {
      await client.query(this.saltOkunur.getStore() ? "BEGIN READ ONLY" : "BEGIN");
      const result = await this.current.run(repos, () => work(repos));
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        const mesaj = rollbackError instanceof Error ? rollbackError.message : String(rollbackError);
        console.error("Geri alma hatası:", mesaj);
      }
      throw error;
    } finally {
      client.release();
    }
  }
}
