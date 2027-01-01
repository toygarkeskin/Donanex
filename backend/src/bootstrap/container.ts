"use strict";

/**
 * Composition root.
 *
 * Tüm somut sınıflar BURADA kurulur ve port isimlerine bağlanır. Başka hiçbir
 * dosya "hangi veritabanı", "hangi kuyruk" sorusunun cevabını bilmez; bu yüzden
 * bir altyapı bileşenini değiştirmek yalnızca bu dosyayı etkiler.
 *
 * Bağlamlar (bounded context) tek döngüyle kaydedilir: yeni bir bağlam eklemek
 * için burada kod değiştirmek gerekmez, MODULES listesine eklemek yeter.
 */
import type { Pool } from "pg";
import { DisabledPaymentGateway, IyzicoGateway } from "../infrastructure/payments/IyzicoGateway";

import { CommandBus, QueryBus } from "../application/shared/cqrs/bus";
import { loggingMiddleware } from "../application/shared/cqrs/logging";
import { assertPorts } from "../application/shared/ports";
import type { Cache, Logger, Services } from "../application/shared/contracts";
import type { UseCaseContext } from "../application/shared/authorize";
import type { HandlerClass } from "../application/shared/registry";
import type { AppConfig } from "../config/env";
import { WebAuthnCeremony } from "../infrastructure/security/WebAuthnCeremony";

import identity = require("../application/identity");
import stores = require("../application/stores");
import catalog = require("../application/catalog");
import ordering = require("../application/ordering");
import support = require("../application/support");
import notifications = require("../application/notifications");
import feedback = require("../application/feedback");
import content = require("../application/content");
import system = require("../application/system");
import media = require("../application/media");

const MODULES = [identity, stores, catalog, ordering, support, notifications, feedback, content, system, media];

import { PgUnitOfWork } from "../infrastructure/persistence/postgres/PgUnitOfWork";
import { PgCatalogReadModel } from "../infrastructure/persistence/postgres/read-models/PgCatalogReadModel";
import { PgStoreReadModel } from "../infrastructure/persistence/postgres/read-models/PgStoreReadModel";
import { PgCartReadModel } from "../infrastructure/persistence/postgres/read-models/PgCartReadModel";
import { PgOrderReadModel } from "../infrastructure/persistence/postgres/read-models/PgOrderReadModel";
import { PgReturnReadModel } from "../infrastructure/persistence/postgres/read-models/PgReturnReadModel";
import { PgWarrantyReadModel } from "../infrastructure/persistence/postgres/read-models/PgWarrantyReadModel";
import { PgSecurityReadModel } from "../infrastructure/persistence/postgres/read-models/PgSecurityReadModel";
import { FieldCipher } from "../infrastructure/security/FieldCipher";
import { WebPushSender } from "../infrastructure/notifications/WebPushSender";
import { TotpService } from "../infrastructure/security/TotpService";
import { PgSystemReadModel } from "../infrastructure/persistence/postgres/read-models/PgSystemReadModel";
import { RequestMetrics } from "../infrastructure/monitoring/RequestMetrics";
import { PgStockMovementReadModel } from "../infrastructure/persistence/postgres/read-models/PgStockMovementReadModel";
import { PgCouponReadModel } from "../infrastructure/persistence/postgres/read-models/PgCouponReadModel";
import { PgInventoryReadModel } from "../infrastructure/persistence/postgres/read-models/PgInventoryReadModel";
import { PgPersonalDataReadModel } from "../infrastructure/persistence/postgres/read-models/PgPersonalDataReadModel";
import { PgReconciliationReadModel } from "../infrastructure/persistence/postgres/read-models/PgReconciliationReadModel";
import { PgRiskReadModel } from "../infrastructure/persistence/postgres/read-models/PgRiskReadModel";
import { PgVariantReadModel } from "../infrastructure/persistence/postgres/read-models/PgVariantReadModel";
import { PgAnalyticsReadModel } from "../infrastructure/persistence/postgres/read-models/PgAnalyticsReadModel";
import { PgTransientStore } from "../infrastructure/persistence/postgres/PgTransientStore";
import { PgProviderRefundReadModel } from "../infrastructure/persistence/postgres/read-models/PgProviderRefundReadModel";
import { PgUserReadModel } from "../infrastructure/persistence/postgres/read-models/PgUserReadModel";
import { PgSupportReadModel } from "../infrastructure/persistence/postgres/read-models/PgSupportReadModel";
import { PgNotificationReadModel } from "../infrastructure/persistence/postgres/read-models/PgNotificationReadModel";
import { PgFeedbackReadModel } from "../infrastructure/persistence/postgres/read-models/PgFeedbackReadModel";
import { PgMediaReadModel } from "../infrastructure/persistence/postgres/read-models/PgMediaReadModel";
import { PgContentReadModel } from "../infrastructure/persistence/postgres/read-models/PgContentReadModel";
import { PgDashboardReadModel } from "../infrastructure/persistence/postgres/read-models/PgDashboardReadModel";
import { PgHealthReadModel } from "../infrastructure/persistence/postgres/read-models/PgHealthReadModel";

import { RsaTokenIssuer } from "../infrastructure/security/RsaTokenIssuer";
import { ScryptPasswordHasher } from "../infrastructure/security/ScryptPasswordHasher";
import { OpaqueTokenService } from "../infrastructure/security/OpaqueTokenService";
import { Pkce } from "../infrastructure/security/Pkce";
import { safeEqual } from "../infrastructure/security/safeEqual";
import { PdfKitPurchaseOrderPdf } from "../infrastructure/pdf/PurchaseOrderPdf";
import { createMailer } from "../infrastructure/mail/NodemailerMailer";
import { LocalFileStorage } from "../infrastructure/storage/LocalFileStorage";
import { SharpImageOptimizer } from "../infrastructure/storage/SharpImageOptimizer";
import { LocalAttachmentStorage } from "../infrastructure/storage/LocalAttachmentStorage";
import path from "node:path";
import { RabbitMqQueueMonitor } from "../infrastructure/messaging/RabbitMqQueueMonitor";
import { SystemClock } from "../infrastructure/support/Clock";
import { UuidGenerator } from "../infrastructure/support/Ids";

export interface ContainerDeps {
  readonly pool: Pool;
  /** Redis ya da bellek içi; ikisi de aynı Cache sözleşmesini karşılar. */
  readonly cache: Cache;
  readonly logger: Logger;
  readonly config: AppConfig;
}

/**
 * Yüklenen dosya deposu açılışta klasörünü hazırlayabilir.
 *
 * init() isteğe bağlıdır: uygulama katmanının sözleşmesinde yer almaz (dosyayı
 * nereye yazdığımız onun işi değil) ve testlerde overrides ile verilen sahte
 * bir depoda hiç bulunmayabilir. Bu yüzden çağıran `init?.()` ile çağırır.
 */
export interface BuiltServices extends Services {
  readonly fileStorage: Services["fileStorage"] & { init?(): Promise<void> };
  readonly attachmentStorage: Services["attachmentStorage"] & { init?(): Promise<void> };
}

export interface Container {
  readonly commands: CommandBus<UseCaseContext>;
  readonly queries: QueryBus<UseCaseContext>;
  readonly services: BuiltServices;
}

/**
 * @param deps      havuz, önbellek, günlükçü ve ayarlar
 * @param overrides testlerde sahte servis vermek için
 */
export function buildContainer(
  { pool, cache, logger, config }: ContainerDeps,
  overrides: Partial<Services> = {}
): Container {
  const clock = new SystemClock();
  // Alan şifreleme: üretimde anahtar zorunlu (validateConfig); geliştirmede TOKEN_PEPPER'dan türetilir.
  const cipher = FieldCipher.fromSpec(config.dataEncryptionKeys ?? "", config.isProduction ? undefined : config.tokenPepper);

  const services: BuiltServices = {
    // yazma tarafı
    unitOfWork: new PgUnitOfWork(pool, cipher),

    // okuma tarafı
    catalogReadModel: new PgCatalogReadModel(pool),
    storeReadModel: new PgStoreReadModel(pool),
    cartReadModel: new PgCartReadModel(pool),
    orderReadModel: new PgOrderReadModel(pool, cipher),
    returnReadModel: new PgReturnReadModel(pool),
    warrantyReadModel: new PgWarrantyReadModel(pool, cipher),
    securityReadModel: new PgSecurityReadModel(pool),
    systemReadModel: new PgSystemReadModel(pool),
    stockMovementReadModel: new PgStockMovementReadModel(pool),
    couponReadModel: new PgCouponReadModel(pool),
    inventoryReadModel: new PgInventoryReadModel(pool),
    personalDataReadModel: new PgPersonalDataReadModel(pool, cipher),
    reconciliationReadModel: new PgReconciliationReadModel(pool),
    riskReadModel: new PgRiskReadModel(pool),
    variantReadModel: new PgVariantReadModel(pool),
    analyticsReadModel: new PgAnalyticsReadModel(pool),
    providerRefundReadModel: new PgProviderRefundReadModel(pool),
    requestMetrics: new RequestMetrics(),
    queueMonitor: new RabbitMqQueueMonitor(config.rabbitUrl),
    userReadModel: new PgUserReadModel(pool, cipher),
    supportReadModel: new PgSupportReadModel(pool),
    notificationReadModel: new PgNotificationReadModel(pool),
    feedbackReadModel: new PgFeedbackReadModel(pool),
    contentReadModel: new PgContentReadModel(pool),
    dashboardReadModel: new PgDashboardReadModel(pool),
    healthReadModel: new PgHealthReadModel(pool),
    mediaReadModel: new PgMediaReadModel(pool),

    // güvenlik
    tokenIssuer: new RsaTokenIssuer({
      privateKeyPem: config.jwt.privateKey,
      publicKeyPem: config.jwt.publicKey,
      issuer: config.issuer,
      clock
    }),
    passwordHasher: new ScryptPasswordHasher(),
    opaqueTokens: new OpaqueTokenService(config.tokenPepper),
    totp: new TotpService(),
    pkce: new Pkce(),
    passkeyCeremony: new WebAuthnCeremony(),
    safeEqual,

    // altyapı
    cache,
    transientStore: new PgTransientStore(pool),
    secretBox: {
      seal: (text: string) => cipher.encrypt(text, "transient") as string,
      open: (sealed: string) => cipher.decrypt(sealed, "transient") as string
    },
    mailer: createMailer(config.smtp, logger),
    pushSender: new WebPushSender(config.vapid ?? null),
    fileStorage: new LocalFileStorage({ directory: config.uploadDir }),
    imageOptimizer: new SharpImageOptimizer(),
    purchaseOrderPdf: new PdfKitPurchaseOrderPdf(),
    // Ekler yükleme klasörünün ALT klasöründe: "/yuklenen" herkese açık
    // sunuyor ve onun ad kalıbı "/" içeremediği için buraya ulaşamıyor.
    attachmentStorage: new LocalAttachmentStorage({ directory: path.join(config.uploadDir, "ekler") }),
    clock,
    ids: new UuidGenerator(),
    logger,

    // handler'ların ihtiyaç duyduğu ayarlar
    publicUrl: config.publicUrl,
    paymentsMode: config.paymentsMode,
    demoLogin: config.demoLogin === true,
    paymentGateway:
      config.paymentsMode === "iyzico" && config.iyzico
        ? new IyzicoGateway({ apiKey: config.iyzico.apiKey, secretKey: config.iyzico.secretKey, baseUrl: config.iyzico.baseUrl })
        : new DisabledPaymentGateway(),
    paymentBuyerIdentityNumber: config.iyzico?.buyerIdentityNumber ?? "11111111111",
    paymentMarketplace: config.paymentsMode === "iyzico" && config.iyzico?.marketplace !== false,
    platformCommissionBps: config.platformCommissionBps ?? 1000,
    // Passkey'in geçerli olduğu siteler: PUBLIC_URL ve giriş dönüşü için
    // kayıtlı yerel adresler (aynı güven listesi).
    passkeyOrigins: Object.freeze(
      [...new Set([config.publicUrl, ...config.extraRedirectUris].map((adres) => new URL(adres).origin))]
    ),

    ...overrides
  };

  // Port sözleşmesi açılışta doğrulanır; eksik bir metot ilk istekte değil,
  // sunucu kalkarken yakalanır. (Derleme zamanı karşılığı: Services arayüzü.)
  assertPorts(services);

  const commands = new CommandBus<UseCaseContext>().use(loggingMiddleware(logger));
  const queries = new QueryBus<UseCaseContext>();

  for (const module of MODULES) {
    for (const [Message, Handler] of module.commandHandlers) {
      commands.register(Message, new (Handler as HandlerClass)(services));
    }
    for (const [Message, Handler] of module.queryHandlers) {
      queries.register(Message, new (Handler as HandlerClass)(services));
    }
  }

  logger.info("{Commands} komut ve {Queries} sorgu kaydedildi", {
    Commands: commands.registeredCount,
    Queries: queries.registeredCount
  });

  return { commands, queries, services };
}

export { MODULES };
