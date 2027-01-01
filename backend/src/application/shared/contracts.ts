"use strict";

import type { NotificationMute, PreferenceChannel, PreferenceTopic } from "../../domain/notifications/Preferences";
import type { ReviewCandidate } from "../../domain/feedback/ReviewEligibility";

/**
 * Port arayüzleri — application katmanının dış dünyadan beklediği şekiller.
 *
 * ports.ts ÇALIŞMA ZAMANINDA doğrular (metot var mı), bu dosya DERLEMEDE
 * doğrular (doğru adla, doğru argümanlarla çağrılıyor mu ve gerçekten bir
 * şey döndürüyor mu). İkisi birlikte çalışır.
 *
 * İmzalar tahminle değil, infrastructure'daki gerçek sınıflardan çıkarıldı ve
 * her biri "implements" ile bağlandı; adaptör sözleşmeden saparsa derleme durur.
 *
 * Satır şekilleri hakkında dürüst sınır: sorgu sonuçları "Row" ile geçiyor.
 * Metot adları, argümanlar ve DÖNÜŞ OLUP OLMADIĞI tam tipli; satırın içindeki
 * alan adları henüz denetlenmiyor.
 */

import type { RoleAssignment as RoleAssignmentRow } from "../../domain/identity/AccessPolicy";
import type { CouponInput, CouponRule } from "../../domain/ordering/Coupon";
import type { ReceiptInput, SupplierInput } from "../../domain/catalog/GoodsReceipt";
import type { PurchaseOrderInput, PurchaseOrderStatus } from "../../domain/catalog/PurchaseOrder";
import type { JobRun, QueueState } from "../../domain/system/OperationsHealth";
import type { VariantGroupInput } from "../../domain/catalog/Variant";
import type { SubMerchantInput } from "../../domain/stores/SubMerchant";
import type { DomainEventShape } from "../../domain/shared/DomainEvent";
import type { CartLine } from "../../domain/ordering/Cart";
import type { OrderRef } from "../../domain/ordering/orderReference";

/** Veritabanı satırı. */
export type Row = Record<string, any>;

/**
 * Sayfalama alanları.
 *
 * Sorgu işleyicileri bu dördünü HER ZAMAN hesaplayıp geçirir: limit/offset
 * SQL'e, page/pageSize yanıttaki sayfa bilgisine gider. Row'un indeks imzası
 * "bu alanlar olabilir" der, bu arayüz "olmak zorunda" der — read model'ler
 * sayfalamayı kendileri uydurmasın diye ayrı tutuluyor.
 */
export interface Paging {
  readonly limit: number;
  readonly offset: number;
  readonly page: number;
  readonly pageSize: number;
}

/** Liste sorgusu girdisi: serbest filtreler + zorunlu sayfalama. */
export type ListFilters = Row & Paging;

/* ---------------------------------------------------------------- */
/* Yazma tarafı: repository'ler ve transaction sınırı                 */
/* ---------------------------------------------------------------- */

export interface UserRepository {
  createIfEmailFree(input: {
    id: string;
    email: string;
    fullName: string;
    phone: string | null;
    passwordHash: string;
  }): Promise<Row | null>;
  findCredentialsByEmail(email: string): Promise<Row | null>;
  findById(id: string): Promise<Row | null>;
  updatePasswordHash(id: string, passwordHash: string): Promise<void>;
  /** Oturum sürümünü artırır ve yeni değerini döndürür; eski jetonlar düşer. */
  changePassword(id: string, passwordHash: string): Promise<number | null>;
  updateProfile(id: string, input: { fullName: string; phone: string | null }): Promise<void>;
  markEmailVerified(id: string): Promise<void>;
  setStatus(id: string, status: string): Promise<void>;
  touchLastLogin(id: string): Promise<void>;
  addAddress(userId: string, address: Row): Promise<Row>;
  updateAddress(userId: string, addressId: string, address: Row): Promise<Row | null>;
  removeAddress(userId: string, addressId: string): Promise<boolean>;
}

export interface RoleRepository {
  findByCode(code: string): Promise<Row | null>;
  assign(input: { userId: string; roleCode: string; storeId?: string | null }): Promise<void>;
  revoke(input: { userId: string; roleCode: string; storeId?: string | null }): Promise<boolean>;
  /** roleCode + storeId + permissions döndürür; AccessPolicy doğrudan bunu alır. */
  listForUser(userId: string): Promise<RoleAssignmentRow[]>;
  countByCode(roleCode: string): Promise<number>;
  /** Bu kişi dışında rolü taşıyan ETKİN hesap sayısı; rol satırlarını kilitler (eşzamanlı silme ikisini de geçirmesin). */
  lockAndCountOtherActive(roleCode: string, userId: string): Promise<number>;
  hasRole(userId: string, roleCode: string): Promise<boolean>;
  /** Rolü taşıyan etkin hesapların e-postaları (yönetici uyarısı). */
  activeEmails(roleCode: string): Promise<string[]>;
}

export interface AuthSessionRepository {
  create(input: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
    ip?: string | null;
    userAgent?: string | null;
  }): Promise<Row>;
  findByTokenHash(tokenHash: string): Promise<Row | null>;
  findActiveByTokenHash(tokenHash: string, now: Date): Promise<Row | null>;
  findActiveById(id: string | null, now: Date): Promise<Row | null>;
  /** Kullanıcının KENDİ etkin oturumunu kapatır; başkasınınki ya da kapalıysa false. */
  revokeOwned(id: string, userId: string): Promise<boolean>;
  /** Kullanıcının etkin oturum kimlikleri (biri hariç tutulabilir). */
  listActiveIds(userId: string, now: Date, exceptId?: string | null): Promise<string[]>;
  /** Bu tarayıcı/uygulama ile daha önce oturum açılmış mı (yeni cihaz bildirimi). */
  seenUserAgent(userId: string, userAgent: string | null): Promise<{ any: boolean; same: boolean }>;
  revoke(id: string | null): Promise<void>;
  revokeAllForUser(userId: string): Promise<void>;
  purgeExpired(): Promise<void>;
}

export interface OAuthRepository {
  findClient(clientId: string): Promise<Row | null>;
  saveAuthorizationCode(code: Row): Promise<void>;
  /** Kodu TÜKETİR: tek kullanımlıktır ve doğrulamadan ÖNCE yakılır. */
  consumeAuthorizationCode(codeHash: string, now: Date): Promise<Row | null>;
  saveRefreshToken(token: Row): Promise<void>;
  findRefreshTokenByHash(tokenHash: string): Promise<Row | null>;
  /** false: jeton bu arada harcanmış ya da iptal edilmiş; yeni jeton üretilmemeli. */
  markRefreshTokenUsed(id: string, now: Date): Promise<boolean>;
  /** Çalınan jeton tespitinde tüm aileyi iptal eder. */
  revokeRefreshTokenFamily(familyId: string): Promise<void>;
  revokeRefreshTokensForUser(userId: string): Promise<void>;
  revokeRefreshTokensForSession(sessionId: string | null): Promise<void>;
  upsertClient(client: Row): Promise<void>;
  purgeExpired(): Promise<void>;
}

export interface VerificationTokenRepository {
  replace(input: { purpose: string; userId: string; tokenHash: string; expiresAt: Date }): Promise<void>;
  consume(purpose: string, tokenHash: string, now: Date): Promise<Row | null>;
  purgeExpired(): Promise<void>;
}

/** Girişteki e-posta kodunun bekleyen kaydı. */
export interface LoginChallenge {
  readonly id: string;
  readonly userId: string;
  readonly codeHash: string;
  readonly attempts: number;
  readonly sends: number;
  readonly lastSentAt: Date;
  readonly expiresAt: Date;
}

/** QR ile cihaz eşleştirme istekleri (belirteçlerin yalnızca özetleri). */
export interface DevicePairingRepository {
  create(input: Row): Promise<void>;
  lockById(id: string): Promise<Row | null>;
  lockByScanHash(scanHash: string): Promise<Row | null>;
  approve(id: string, userId: string): Promise<void>;
  deny(id: string): Promise<void>;
  /** Yeni yanlış deneme sayısını döndürür. */
  recordFailure(id: string): Promise<number>;
  complete(id: string): Promise<void>;
  purgeExpired(now: Date): Promise<void>;
}

/** Tek kullanımlık hesap kurtarma kodları (yalnızca özetleri). */
export interface RecoveryCodeRepository {
  replaceAll(userId: string, hashes: readonly string[]): Promise<void>;
  /** Kullanılmamış kodu atomik olarak tüketir; yoksa ya da kullanılmışsa false. */
  consume(userId: string, hash: string, now: Date): Promise<boolean>;
  remaining(userId: string): Promise<number>;
}

/** Tarayıcı bildirimi aboneliği: servis adresi ve şifreleme anahtarları. */
export interface PushSubscriptionRecord {
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
}

export interface PushSubscriptionRepository {
  save(input: PushSubscriptionRecord & { id: string; userId: string; sessionId: string }): Promise<void>;
  /** Yalnızca açık oturumlara bağlı abonelikler. */
  listActive(userId: string, now: Date): Promise<PushSubscriptionRecord[]>;
  removeOwned(userId: string, endpoint: string): Promise<void>;
  removeEndpoint(endpoint: string): Promise<void>;
  purgeInactive(now: Date): Promise<number>;
}

/** Doğrulama uygulaması (TOTP) kaydı; secret açık hâliyle yalnızca bellekte. */
export interface TotpCredential {
  readonly secret: string;
  /** null: kurulum yarım, girişte sorulmaz. */
  readonly confirmedAt: Date | null;
}

export interface TotpRepository {
  find(userId: string): Promise<TotpCredential | null>;
  isActive(userId: string): Promise<boolean>;
  /** Etkin kayıt varsa dokunmaz ve false döner. */
  savePending(input: { id: string; userId: string; secret: string }): Promise<boolean>;
  confirm(userId: string, step: number, now: Date): Promise<boolean>;
  /** Kodun 30 saniyelik adımını tüketir; daha önce kullanıldıysa false. */
  useStep(userId: string, step: number): Promise<boolean>;
  /** Etkin bir kayıt silindiyse true. */
  remove(userId: string): Promise<boolean>;
}

export interface LoginChallengeRepository {
  /** emailed false: kod e-postayla gitmedi (doğrulama uygulaması); ilk e-posta beklemeden istenebilir. */
  create(input: { id: string; userId: string; codeHash: string; expiresAt: Date; emailed?: boolean }): Promise<void>;
  lock(id: string): Promise<LoginChallenge | null>;
  /** Yeni deneme sayısını döndürür. */
  recordFailure(id: string): Promise<number>;
  resend(input: { id: string; codeHash: string; expiresAt: Date; now: Date }): Promise<void>;
  remove(id: string): Promise<void>;
  trustDevice(input: { userId: string; tokenHash: string; expiresAt: Date }): Promise<void>;
  isTrustedDevice(userId: string, tokenHash: string, now: Date): Promise<boolean>;
  revokeTrustedDevices(userId: string): Promise<void>;
  purgeExpired(): Promise<void>;
}

/** Kayıtlı passkey (WebAuthn kimlik bilgisi). Özel anahtar hiçbir zaman sunucuda değil. */
export interface PasskeyRecord {
  readonly id: string;
  readonly userId: string;
  readonly credentialId: string;
  readonly publicKey: Uint8Array;
  readonly counter: number;
  readonly transports: string[];
  readonly deviceType: string;
  readonly backedUp: boolean;
  readonly name: string;
  readonly rpId: string;
  readonly createdAt: Date;
  readonly lastUsedAt: Date | null;
}

export interface PasskeyRepository {
  create(input: Omit<PasskeyRecord, "createdAt" | "lastUsedAt">): Promise<void>;
  findByCredentialId(credentialId: string): Promise<PasskeyRecord | null>;
  listForUser(userId: string): Promise<PasskeyRecord[]>;
  countForUser(userId: string): Promise<number>;
  /** Kullanıcının kendi passkey'i değilse false (başkasınınkine dokunulamaz). */
  rename(id: string, userId: string, name: string): Promise<boolean>;
  remove(id: string, userId: string): Promise<PasskeyRecord | null>;
  /** Hesabın bütün passkey'lerini siler; silinen sayıyı döner. Parola sıfırlamada kullanılır. */
  removeAllForUser(userId: string): Promise<number>;
  /** Sayaç YALNIZCA ileri gider; eşzamanlı ikinci kullanım güncellemez. */
  recordUse(id: string, counter: number, now: Date): Promise<boolean>;
}

export interface StoreRepository {
  create(store: Row): Promise<Row>;
  findById(id: string): Promise<Row | null>;
  exists(id: string): Promise<boolean>;
  slugExists(slug: string): Promise<boolean>;
  hasPendingApplication(userId: string): Promise<boolean>;
  update(id: string, data: Row): Promise<Row | null>;
  setStatus(id: string, status: string): Promise<Row | null>;
  /** Pazaryeri kaydı bir kez yazılır; zaten kayıtlıysa null. */
  setSubMerchant(id: string, input: { subMerchantKey: string; type: string; ibanLast4: string }): Promise<Row | null>;
}

export interface ProductRepository {
  reserveSlug(storeId: string, desired: string): Promise<string>;
  create(product: Row): Promise<Row>;
  createMany(products: readonly Row[]): Promise<number>;
  /** Toplu fiyat için satırları numara sırasıyla kilitler; yalnız bu mağazanın ürünleri döner. */
  lockPrices(storeId: string, productIds: readonly string[]): Promise<{ id: string; status: string; priceCents: number }[]>;
  setPrices(storeId: string, prices: readonly { id: string; priceCents: number }[]): Promise<void>;
  update(storeId: string, product: Row): Promise<Row | null>;
  setStatus(storeId: string, productId: string, status: string): Promise<Row | null>;
  remove(storeId: string, productId: string): Promise<boolean>;
  isReferencedByOrders(productId: string): Promise<boolean>;
  findPurchasable(productId: string): Promise<Row | null>;
  /**
   * SELECT … FOR UPDATE: eş zamanlı siparişlerde fazla satışı engeller.
   * Dizi değil MAP döndürür (ürün numarası -> satır).
   */
  lockForOrder(productIds: readonly string[]): Promise<Map<string, Row>>;
  decreaseStock(productId: string, quantity: number): Promise<void>;
  increaseStock(productId: string, quantity: number): Promise<void>;
}

export interface CategoryRepository {
  create(input: { id: string; name: string; slug: string; parentId: string | null }): Promise<Row | null>;
  findBySlug(slug: string): Promise<Row | null>;
  findById(id: string): Promise<Row | null>;
  /** Yönetimden tam kayıt; aynı kısa ad varsa null. */
  createManaged(input: {
    id: string;
    slug: string;
    name: string;
    parentId: string | null;
    description: string;
    imageUrl: string | null;
    position: number;
    status: string;
    seoTitle: string;
    seoDescription: string;
  }): Promise<Row | null>;
  /** version eşleşmezse null (başkası araya girdi). */
  update(input: {
    id: string;
    expectedVersion: number;
    name: string;
    parentId: string | null;
    description: string;
    imageUrl: string | null;
    position: number;
    status: string;
    seoTitle: string;
    seoDescription: string;
  }): Promise<Row | null>;
  /** Kategorinin tüm alt dallarının numaraları (kendisi hariç); döngü denetimi için. */
  descendantIds(id: string): Promise<string[]>;
  countProducts(id: string): Promise<number>;
  countChildren(id: string): Promise<number>;
  delete(id: string): Promise<void>;
}

export interface BrandRepository {
  create(input: { id: string; name: string; slug: string }): Promise<Row | null>;
  findBySlug(slug: string): Promise<Row | null>;
  findById(id: string): Promise<Row | null>;
  /** Yönetimden tam kayıt; aynı kısa ad varsa null. */
  createManaged(input: {
    id: string;
    slug: string;
    name: string;
    description: string;
    logoUrl: string | null;
    verified: boolean;
    status: string;
  }): Promise<Row | null>;
  /** version eşleşmezse null (başkası araya girdi). */
  update(input: {
    id: string;
    expectedVersion: number;
    name: string;
    description: string;
    logoUrl: string | null;
    verified: boolean;
    status: string;
  }): Promise<Row | null>;
}

export interface BannerRepository {
  create(input: { id: string; actorId: string | null; data: import("../../domain/content/Banner").Banner }): Promise<Row>;
  findForUpdate(id: string): Promise<Row | null>;
  update(input: {
    id: string;
    actorId: string | null;
    expectedVersion: number;
    data: import("../../domain/content/Banner").Banner;
  }): Promise<Row | null>;
  setStatus(input: { id: string; actorId: string | null; expectedVersion: number; status: string }): Promise<Row | null>;
}

export interface SitePageRepository {
  findForUpdate(slug: string): Promise<Row | null>;
  /** Kayıtlı bütün sayfa adresleri (ek sayfa sınırı için). */
  listSlugs(): Promise<string[]>;
  save(input: {
    slug: string;
    actorId: string | null;
    expectedVersion: number;
    data: import("../../domain/content/SitePage").SitePageDetails;
  }): Promise<Row | null>;
}

export interface SiteSettingRepository {
  findForUpdate(key: string): Promise<Row | null>;
  save(input: {
    key: string;
    actorId: string | null;
    expectedVersion: number;
    data: import("../../domain/content/SiteSettings").SiteDocument;
    status: import("../../domain/content/SiteSettings").SiteSettingStatus;
  }): Promise<Row | null>;
}

export interface ContentReadModel {
  getSetting(key: string): Promise<Row | null>;
  listSettingRevisions(key: string): Promise<Row[]>;
  listPages(): Promise<Row[]>;
  getPage(slug: string): Promise<Row | null>;
  listPageRevisions(slug: string): Promise<Row[]>;
  listBanners(): Promise<Row[]>;
  getBanner(id: string): Promise<Row | null>;
  listBannerRevisions(id: string): Promise<Row[]>;
  listPublished(placement: string): Promise<Row[]>;
}

/** Medya kütüphanesi yazma tarafı. `storeId` null = platform kapsamı. */
export interface MediaRepository {
  /** Aynı kapsamda aynı içerik (arşivsiz) varsa yeni kayıt açmaz: created=false ve mevcut kayıt döner. */
  create(input: {
    id: string;
    storeId: string | null;
    storageName: string;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    width: number;
    height: number;
    sha256: string;
    altText: string;
    tags: readonly string[];
    source: string;
    rightsStatus: string;
    uploadedBy: string;
  }): Promise<{ row: Row; created: boolean }>;
  /** Kapsam eşleşmezse null (başka mağazanın kaydı varlığını sızdırmaz). */
  findInScope(id: string, storeId: string | null): Promise<Row | null>;
  updateMeta(
    id: string,
    meta: { altText: string; tags: readonly string[]; source: string; rightsStatus: string }
  ): Promise<Row>;
  /** Medyayı kullanan kayıtlar (ürün, marka, mağaza...). */
  usageOf(storageName: string): Promise<Row[]>;
  /** Bu dosyalardan kaynağı ya da hakkı eksik olanların özgün adları. */
  findUnpublishable(storageNames: readonly string[]): Promise<string[]>;
  archive(id: string, actorId: string): Promise<Row>;
}

export interface MediaReadModel {
  list(input: {
    storeId: string | null;
    search?: string;
    tag?: string;
    archived: boolean;
    publishable?: boolean;
    limit: number;
    offset: number;
  }): Promise<{ items: Row[]; total: number }>;
  get(id: string, storeId: string | null): Promise<Row | null>;
  usageOf(storageName: string): Promise<Row[]>;
}

export interface CartRepository {
  findById(id: string | null): Promise<Row | null>;
  findByUser(userId: string): Promise<Row | null>;
  findOrCreateForUser(userId: string): Promise<Row>;
  createGuestCart(): Promise<Row>;
  listLines(cartId: string): Promise<CartLine[]>;
  setLine(cartId: string, productId: string, quantity: number): Promise<Row | null>;
  removeLine(cartId: string, productId: string): Promise<void>;
  replaceLines(cartId: string, lines: readonly CartLine[]): Promise<void>;
  remove(cartId: string): Promise<void>;
  markConverted(cartId: string, orderId: string): Promise<void>;
  /**
   * Sipariş için sepeti KİLİTLER; sepet artık etkin değilse (aynı anda gelen
   * öbür istek siparişe dönüştürdüyse) null döner.
   */
  lockActive(cartId: string): Promise<Row | null>;
  touch(cartId: string): Promise<void>;
  purgeAbandonedGuestCarts(before: Date): Promise<number>;
}

export interface OrderRepository {
  nextOrderNumber(): Promise<string>;
  /** Kullanıcı satırını kilitler ve sadakat puanı bakiyesini döndürür (puanla ödeme eşzamanlı harcanamaz). */
  lockLoyaltyBalance(userId: string): Promise<number>;
  create(order: Row): Promise<Row>;
  findById(id: string): Promise<Row | null>;
  lockForUser(orderId: string, userId: string | null): Promise<Row | null>;
  lockForPayment(input: {
    orderId: string;
    userId?: string | null;
    trackingCodeHash?: string | null;
  }): Promise<Row | null>;
  /** Yalnızca sahipliği başka yoldan kanıtlanmış akışlar için (ödeme sağlayıcısı geri dönüşü). */
  lockById(orderId: string): Promise<Row | null>;
  lockUnpaidOlderThan(cutoff: Date, limit: number): Promise<Row[]>;
  listPackages(orderId: string): Promise<Row[]>;
  listPackageStatuses(orderId: string): Promise<string[]>;
  listPackageItems(packageId: string): Promise<Row[]>;
  /**
   * Mağazanın paketini kilitler. Referans paket kimliği (UUID) ya da sipariş
   * numarası olabilir: bir siparişte her mağazanın tek paketi var
   * (UNIQUE(order_id, store_id)), numara tek pakete çözülüyor.
   */
  lockPackageForStore(ref: { id: string | null; number: string | null }, storeId: string): Promise<Row | null>;
  setStatus(orderId: string, status: string): Promise<Row | null>;
  setPackageStatus(packageId: string, status: string): Promise<Row | null>;
  /** Stoğun yalnızca BİR KEZ iade edilmesini sağlar. */
  markPackageStockReleased(packageId: string): Promise<void>;
  setPackageShipping(packageId: string, storeId: string, shipping: Row): Promise<Row | null>;
  recordPayment(payment: Row): Promise<void>;
}

/** İade talebi ve para iadesi kayıtları. Referans: kimlik (UUID) ya da iade numarası. */
export interface ReturnRepository {
  nextReference(): Promise<string>;
  /** Müşterinin kendi paketini kilitler (sipariş sahibi koşulu sorgunun parçası). */
  lockPackageForUser(packageId: string, userId: string): Promise<Row | null>;
  /**
   * Paketteki her ürün için satın alınan adet, fiyat ve şimdiye kadar iade
   * edilen ya da açık talepte duran adet (reddedilenler sayılmaz).
   */
  listReturnableItems(packageId: string): Promise<Row[]>;
  create(input: Row): Promise<Row>;
  lockForStore(ref: { id: string | null; number: string | null }, storeId: string): Promise<Row | null>;
  listItems(returnId: string): Promise<Row[]>;
  decide(returnId: string, status: string, storeNote: string | null): Promise<Row>;
  complete(returnId: string, refundCents: number, conditions: ReadonlyMap<string, string>): Promise<Row>;
  hasOpen(packageId: string): Promise<boolean>;
  /** Paketteki her kalem TAMAMLANMIŞ iadelerle tamamen geri geldi mi? */
  isFullyReturned(packageId: string): Promise<boolean>;
  refundedCents(packageId: string): Promise<number>;
  /** Para iadesi kaydı: yalnızca eklenir. */
  /** Brüt tutarı alır; müşteriye dönen nakit tutarı döndürür. */
  recordRefund(refund: Row): Promise<number>;
}

/** Garanti talepleri. Para iadesi ReturnRepository.recordRefund ile yazılır. */
export interface WarrantyRepository {
  nextReference(): Promise<string>;
  /** Paketteki her ürün: satın alınan, tamamlanmış iadeyle dönen ve açık garanti talebindeki adet. */
  listClaimableItems(packageId: string): Promise<Row[]>;
  create(input: Row): Promise<Row>;
  lockForStore(ref: { id: string | null; number: string | null }, storeId: string): Promise<Row | null>;
  decide(claimId: string, status: string, storeNote: string | null): Promise<Row>;
  resolve(claimId: string, resolution: string, storeNote: string | null, refundCents: number | null): Promise<Row>;
  takeReplacementStock(productId: string, quantity: number): Promise<boolean>;
}

export interface SupportRepository {
  createTicket(ticket: Row): Promise<Row>;
  findTicket(ticketId: string, storeId?: string | null): Promise<Row | null>;
  addMessage(input: {
    id: string;
    ticketId: string;
    authorUserId: string | null;
    body: string;
    isStaff: boolean;
  }): Promise<void>;
  /** priority null ise mevcut öncelik korunur — "dokunma" demektir. */
  setTicketStatus(ticketId: string, status: string, priority?: string | null): Promise<Row | null>;
  /**
   * Talebi kilitler (SELECT … FOR UPDATE). Ek eklerken sayı sınırı bu kilit
   * altında sayılıyor: kilit olmasa aynı anda gelen iki yükleme ikisi de
   * "4 ek var" görüp sınırı aşabilirdi.
   */
  lockTicket(ticketId: string, storeId?: string | null): Promise<Row | null>;
  countAttachments(ticketId: string): Promise<number>;
  addAttachment(attachment: {
    id: string;
    ticketId: string;
    uploadedBy: string | null;
    isStaff: boolean;
    fileName: string;
    originalName: string;
    contentType: string;
    sizeBytes: number;
  }): Promise<Row>;
}

/**
 * Bildirimin alıcısı.
 *
 * Üç tür alıcı var ve hepsi aynı eksende duruyor: kişi, mağaza ve yönetim.
 * Yazma ve okuma tarafı AYNI şekli kullanır, böylece "mağaza bildirimini
 * kullanıcı kapsamıyla sorgulamak" gibi bir karışma derlemede yakalanır.
 */
export type NotificationScope = "user" | "store" | "admin";

export interface NotificationTarget {
  readonly scope: NotificationScope;
  /** Kullanıcı ya da mağaza numarası; yönetim bildirimlerinde null. */
  readonly scopeId: string | null;
}

/** Yazılacak bildirim. Metin ÜRETİLİP yazılır, görüntülemede türetilmez. */
export interface NewNotification extends NotificationTarget {
  readonly id: string;
  /** Olay tipi ("order.paid"); arayüz simgeyi buna göre seçer. */
  readonly kind: string;
  readonly title: string;
  readonly body?: string;
  /** Site içi yol; tam adres değil. */
  readonly url?: string | null;
}

export interface NotificationRepository {
  /**
   * Toplu yazar ve GERÇEKTEN eklenen satırları döndürür.
   *
   * sourceEventId verilirse aynı olay ikinci kez geldiğinde hiçbir şey
   * yazılmaz (kuyruk en-az-bir-kez teslim eder). Dönen listenin boş olması
   * "zaten yazılmıştı" demektir — çağıran gerçek zamanlı bildirimi de buna
   * göre yalnızca bir kez yayınlar.
   */
  addMany(input: { sourceEventId?: string | null; items: readonly NewNotification[] }): Promise<Row[]>;
  /** Alıcı sorgunun parçası: başkasının bildirimi okundu işaretlenemez. */
  markRead(target: NotificationTarget, notificationId: string): Promise<boolean>;
  markAllRead(target: NotificationTarget): Promise<number>;
  replaceMutes(userId: string, mutes: readonly NotificationMute[]): Promise<void>;
  isMuted(userId: string, topic: PreferenceTopic, channel: PreferenceChannel): Promise<boolean>;
}

/** Ürün yorumları ve soru-cevap — yazma tarafı. */
export interface FeedbackRepository {
  /** Yorum ve soru için ürünün kendisi: mağazası, vitrin adresi, durumu. */
  findProduct(productId: string): Promise<Row | null>;
  /** Kişinin bu ürünü içeren sipariş kalemleri (yorum hakkı adayları). */
  findReviewCandidates(userId: string, productId: string): Promise<ReviewCandidate[]>;
  /**
   * (kişi, ürün) çifti için işlem düzeyinde kilit: eşzamanlı gönderimler sıraya girer.
   * Satır kilidi yetmez; henüz yazılmamış yorumun satırı yok.
   */
  lockReviewSlot(userId: string, productId: string): Promise<void>;
  /** Kişinin bu üründeki mevcut yorumu, satır kilidiyle. */
  findOwnReview(userId: string, productId: string): Promise<Row | null>;
  /** Kişi başına ürün başına tek yorum: varsa günceller. */
  upsertReview(review: {
    id: string;
    productId: string;
    userId: string;
    authorName: string;
    rating: number;
    body: string;
    verifiedPurchase: boolean;
    orderItemId: string | null;
  }): Promise<Row>;
  /** Fotoğraf sayısı sınırı bu kilit altında sayılıyor. */
  lockReview(reviewId: string, productId: string): Promise<Row | null>;
  countReviewPhotos(reviewId: string): Promise<number>;
  addReviewPhoto(photo: { id: string; reviewId: string; imageUrl: string }): Promise<Row>;
  createQuestion(question: { id: string; productId: string; userId: string; authorName: string; body: string }): Promise<Row>;
  findQuestion(questionId: string, productId: string): Promise<Row | null>;
  addAnswer(answer: { id: string; questionId: string; userId: string | null; authorName: string; body: string }): Promise<Row>;
  /** Moderasyon/rapor/yanıt için yorum + ürünün mağazası; satır kilidiyle. */
  lockReviewForModeration(reviewId: string): Promise<Row | null>;
  setReviewStatus(input: { reviewId: string; status: string; reason: string | null; moderatedBy: string | null }): Promise<void>;
  /** Çift rapor: aynı kişi aynı yoruma ikinci kez rapor veremez; false dönerse kayıt zaten var. */
  addReviewReport(input: { id: string; reviewId: string; reporterId: string; reason: string }): Promise<boolean>;
  /** Yorum başına tek mağaza yanıtı: varsa günceller. */
  upsertReviewReply(input: { id: string; reviewId: string; storeId: string; userId: string | null; body: string }): Promise<Row>;
}

export interface OutboxRepository {
  /** Olay, onu doğuran veriyle AYNI transaction'da yazılır. */
  add(event: DomainEventShape): Promise<void>;
  claimPending(limit: number): Promise<Row[]>;
  markPublished(ids: readonly (string | number)[]): Promise<void>;
  markFailed(id: string | number, error: unknown): Promise<void>;
}

export interface AuditRepository {
  record(input: {
    actorId?: string | null;
    action: string;
    resourceType: string;
    resourceId?: string | null;
    metadata?: Row;
    context?: Row;
  }): Promise<void>;
}

/**
 * Transaction'ın ham bağlantısı.
 *
 * Yalnızca toplu SQL çalıştırmaya yeter; pg tipleri burada geçmez, böylece
 * application katmanı hangi veritabanını kullandığımızı bilmemeye devam eder.
 */
export interface TransactionClient {
  query(sql: string, params?: readonly unknown[]): Promise<{ rows: Row[]; rowCount: number | null }>;
}

/** Tek transaction içinde verilen repository seti. */
export interface Repositories {
  /**
   * Açık transaction'ın bağlantısı — KURULUM İŞLERİ İÇİN kaçış kapısı.
   *
   * Rol/izin kataloğunu domain'den veritabanına yansıtmak ya da demo veri
   * kurmak gibi tek seferlik toplu SQL'ler için var; her biri için repository
   * metodu açmak sözleşmeyi şişirirdi.
   *
   * Daha önce bu erişim `users.db` / `stores.db` üzerinden alınıyordu: hangi
   * repository'nin alanını açtığı tesadüfe kalmış, gizli bir bağımlılıktı.
   * Burada adı konuldu ki kullanımı görünür olsun — uygulama katmanının
   * komut ve sorgu handler'ları bunu KULLANMAZ.
   */
  readonly db: TransactionClient;
  readonly users: UserRepository;
  readonly roles: RoleRepository;
  readonly authSessions: AuthSessionRepository;
  readonly oauth: OAuthRepository;
  readonly verificationTokens: VerificationTokenRepository;
  readonly loginChallenges: LoginChallengeRepository;
  readonly recoveryCodes: RecoveryCodeRepository;
  readonly totp: TotpRepository;
  readonly pushSubscriptions: PushSubscriptionRepository;
  readonly devicePairings: DevicePairingRepository;
  readonly systemErrors: SystemErrorRepository;
  readonly jobRuns: JobRunRepository;
  readonly stockMovements: StockMovementRepository;
  readonly coupons: CouponRepository;
  readonly inventory: InventoryRepository;
  readonly riskReviews: RiskReviewRepository;
  readonly variants: VariantRepository;
  readonly payments: PaymentRepository;
  readonly providerRefunds: ProviderRefundRepository;
  readonly accountDeletion: AccountDeletionRepository;
  readonly passkeys: PasskeyRepository;
  readonly stores: StoreRepository;
  readonly products: ProductRepository;
  readonly categories: CategoryRepository;
  readonly brands: BrandRepository;
  readonly media: MediaRepository;
  readonly banners: BannerRepository;
  readonly sitePages: SitePageRepository;
  readonly siteSettings: SiteSettingRepository;
  readonly favorites: FavoriteRepository;
  readonly carts: CartRepository;
  readonly orders: OrderRepository;
  readonly returns: ReturnRepository;
  readonly warranty: WarrantyRepository;
  readonly support: SupportRepository;
  readonly notifications: NotificationRepository;
  readonly feedback: FeedbackRepository;
  readonly outbox: OutboxRepository;
  readonly audit: AuditRepository;
}

/**
 * Transaction sınırı.
 *
 * Açık transaction AsyncLocalStorage'da tutulur: iç içe run() çağrıları aynı
 * transaction'ı paylaşır, farklı istekler ASLA paylaşmaz.
 */
export interface UnitOfWork {
  run<T>(work: (repos: Repositories) => Promise<T>): Promise<T>;
  /** İçinde açılan bütün transaction'lar salt okunur olur (demo hesabı). */
  readOnly<T>(work: () => T): T;
}

/* ---------------------------------------------------------------- */
/* Okuma tarafı: read model'ler                                       */
/* ---------------------------------------------------------------- */

export interface FavoriteRepository {
  add(userId: string, productId: string): Promise<"added" | "exists" | "missing" | "limit">;
  remove(userId: string, productId: string): Promise<boolean>;
  /** Stoğu biten ürünleri işaretler; stok dönünce haber verilebilsin. */
  markOutOfStock(): Promise<void>;
  /** Ucuzlamış ya da stoğa dönmüş olabilecek favoriler; satırlar kilitlenir, karar domain'dedir. */
  claimAlertCandidates(input: { limit: number; minDropPercent: number; cooldownHours: number }): Promise<Row[]>;
  markAlerted(userId: string, productId: string): Promise<void>;
}

export interface CatalogReadModel {
  /** Kullanıcının favorileri: vitrin kartı biçimi, en son eklenen önce, satıştan kalkanlar dışarıda. */
  listFavorites(userId: string): Promise<Row[]>;
  /** Sadakat puanı: bakiye ve son hareketler (en yeni önce, en çok 50). */
  loyaltySummary(userId: string): Promise<Row>;
  listProducts(filters: ListFilters): Promise<Row>;
  getProductBySlug(storeSlug: string, productSlug: string): Promise<Row | null>;
  listCategories(): Promise<Row[]>;
  listStoreProducts(storeId: string, filters: ListFilters): Promise<Row>;
  getProductForStore(storeId: string, productId: string): Promise<Row | null>;
  /** `tumu`: ürünü olmayan markalar da (ürün formu için); yoksa yalnız vitrindekiler. */
  listBrands(options?: { tumu?: boolean }): Promise<Row[]>;
  getBrandBySlug(slug: string): Promise<Row | null>;
  /** Yönetim: gizli ve ürünsüz markalar dahil. */
  listBrandsForAdmin(): Promise<Row[]>;
  /** Yönetim: gizli ve ürünsüz kategoriler dahil. */
  listCategoriesForAdmin(): Promise<Row[]>;
  listBrandStores(brandId: string): Promise<Row[]>;
  /** Verilen ürünlerin kategori kısa adları (tekrarsız). */
  categorySlugsOf(productIds: readonly string[]): Promise<string[]>;
  /**
   * Öneri listesi. preferSlugs sırasındaki kategoriler önce gelir,
   * excludeSlugs ve excludeProductIds hiç gelmez, kategoriler arasında
   * dönüşümlü dizilir (tek kategori listeyi doldurmasın).
   */
  listRecommendations(input: {
    preferSlugs: readonly string[];
    excludeSlugs: readonly string[];
    excludeProductIds: readonly string[];
    limit: number;
  }): Promise<Row[]>;
}

export interface StoreReadModel {
  getBySlug(slug: string): Promise<Row | null>;
  listPublic(filters: ListFilters): Promise<Row>;
  listForAdmin(filters: ListFilters): Promise<Row>;
  getForMember(storeId: string): Promise<Row | null>;
  listMembers(storeId: string): Promise<Row[]>;
  /** Mağaza KİMLİKLERİ alır (kullanıcı değil): panel menüsü için. */
  listForMember(storeIds: readonly string[]): Promise<Row[]>;
}

export interface CartProductRow extends Row {
  readonly id: string;
  readonly priceCents: number;
}

export interface CartReadModel {
  /** Satırlar ve güncel ürün bilgisi birlikte döner; dizi değil nesne. */
  getLines(cartId: string): Promise<{ lines: CartLine[]; products: CartProductRow[] }>;
  findCartId(input: { userId?: string | null; guestCartId?: string | null }): Promise<string | null>;
}

/**
 * Sipariş detayı sorguları ARTIK REFERANS ALIYOR, düz kimlik değil.
 *
 * Referans ya iç kimliği (UUID) ya da müşteriye gösterilen sipariş
 * numarasını taşır; hangisiyle eşleşileceği SQL'e açıkça iletilir. Böylece
 * okunur adresler ("…/siparisler/PZ-2026-001005") eski UUID bağlantılarını
 * kırmadan çalışıyor. Ayrıntısı: domain/ordering/orderReference.
 */
export interface OrderReadModel {
  listForUser(userId: string, filters: ListFilters): Promise<Row>;
  getForUser(ref: OrderRef, userId: string): Promise<Row | null>;
  getByTrackingCode(orderNumber: string, trackingCodeHash: string): Promise<Row | null>;
  listForStore(storeId: string, filters: ListFilters): Promise<Row>;
  /**
   * Sıra: önce referans, sonra mağaza.
   *
   * Burada referansın "id" alanı PAKET kimliğidir, sipariş kimliği değil —
   * mağaza panelinde görülen birim pakettir. "number" ise siparişin
   * numarasıdır ve mağaza ile birlikte tek bir paketi gösterir, çünkü bir
   * siparişin bir mağazada yalnızca BİR paketi olabilir (şemada
   * UNIQUE (order_id, store_id)).
   */
  getForStore(ref: OrderRef, storeId: string): Promise<Row | null>;
  listForAdmin(filters: ListFilters): Promise<Row>;
  getForAdmin(ref: OrderRef): Promise<Row | null>;
}

export interface ReturnReadModel {
  listForStore(storeId: string, filters: ListFilters): Promise<Row>;
  getForStore(ref: { id: string | null; number: string | null }, storeId: string): Promise<Row | null>;
  listForUser(userId: string, filters: ListFilters): Promise<Row>;
}

export interface WarrantyReadModel {
  listForStore(storeId: string, filters: ListFilters): Promise<Row>;
  getForStore(ref: { id: string | null; number: string | null }, storeId: string): Promise<Row | null>;
  listForUser(userId: string, filters: ListFilters): Promise<Row>;
}

/** Yönetici güvenlik panosu ve aranabilir güvenlik olayları. */
export interface SecurityReadModel {
  overview(now: Date): Promise<Row>;
  listEvents(filters: ListFilters): Promise<Row>;
}

export interface UserReadModel {
  getProfile(userId: string): Promise<Row | null>;
  listForAdmin(filters: ListFilters): Promise<Row>;
  /** Ham rol atamalarını döndürür; AccessPolicy nesnesini çağıran kurar. */
  getAccessPolicy(userId: string): Promise<RoleAssignmentRow[]>;
  getSessionVersion(userId: string): Promise<number | null>;
  isSessionRevoked(sessionId: string): Promise<boolean>;
  listAddresses(userId: string): Promise<Row[]>;
  /** Kullanıcının passkey'leri (açık anahtar dışarı verilmez). */
  listPasskeys(userId: string): Promise<Row[]>;
  /** Etkin oturumlar: cihaz, IP, başlangıç, son etkinlik, istemci (web/mobil). */
  listSessions(userId: string, now: Date): Promise<Row[]>;
  /** Kullanıcının son güvenlik olayları (giriş, parola, passkey, oturum…). */
  listSecurityEvents(userId: string, limit: number): Promise<Row[]>;
  /** Güvenlik puanının dayandığı sayımlar. */
  securityCounts(
    userId: string,
    now: Date
  ): Promise<{ trustedDevices: number; recentFailures: number; emailVerified: boolean; recoveryCodes: number; totpEnabled: boolean }>;
}

export interface SupportReadModel {
  listForUser(userId: string, filters: ListFilters): Promise<Row>;
  listForStore(storeId: string, filters: ListFilters): Promise<Row>;
  listForAdmin(filters: ListFilters): Promise<Row>;
  get(ticketId: string, scope: Row): Promise<Row | null>;
  /** Kapsam sorgunun içinde: başka talebin ya da başkasının talebinin eki dönmez. */
  getAttachment(ticketId: string, attachmentId: string, scope: Row): Promise<Row | null>;
}

/** Ürün yorumları ve soru-cevap — okuma tarafı (herkese açık). */
export interface FeedbackReadModel {
  /** Yorumlar + özet (ortalama, adet, yıldız dağılımı). */
  listReviews(productId: string, paging: ListFilters): Promise<Row>;
  /** Sorular, yanıtlarıyla birlikte. */
  listQuestions(productId: string, paging: ListFilters): Promise<Row>;
  /** Yönetici moderasyon listesi: tüm durumlar, rapor sayısı ve son gerekçe ile. */
  listReviewsForModeration(filter: { status?: string; productId?: string }, paging: ListFilters): Promise<Row>;
  /** Mağaza paneli: yalnız o mağazanın ürünlerinin yayındaki yorumları ve yanıtları. */
  listStoreReviews(storeId: string, filter: { replied?: boolean }, paging: ListFilters): Promise<Row>;
  /** Kişinin sipariş kalemleri ve mevcut yorumu: "yorum yazabilir miyim" sorusu için. */
  reviewEligibility(userId: string, productId: string): Promise<{ candidates: ReviewCandidate[]; ownReview: { rating: number; body: string } | null }>;
}

export interface NotificationReadModel {
  list(target: NotificationTarget, paging: ListFilters): Promise<Row>;
  /** Zilin yanındaki sayı; her sayfada çalışır, bu yüzden tek COUNT. */
  countUnread(target: NotificationTarget): Promise<number>;
  mutes(userId: string): Promise<NotificationMute[]>;
  emailMuted(email: string, topic: PreferenceTopic): Promise<boolean>;
}

export interface DashboardReadModel {
  adminSummary(): Promise<Row>;
  storeSummary(storeId: string): Promise<Row>;
}

export interface HealthReadModel {
  ping(): Promise<unknown>;
}

/** Sistem izleme: bekleyen olaylar ve hata kaydı (yönetim "Sistem" sayfası). */
export interface SystemReadModel {
  outboxBacklog(): Promise<Row>;
  jobRuns(): Promise<(JobRun & { lastSuccessAt: Date | null; lastFailureAt: Date | null })[]>;
  errorCounts(): Promise<Row>;
  listErrors(filters: ListFilters): Promise<Row>;
}

/** Süreç içi istek ölçümü (son 15 dk; bkz. RequestMetrics). */
export interface RequestMetricsPort {
  record(key: string, status: number, durationMs: number): void;
  snapshot(): Row;
}

/* Ödeme sağlayıcısı (ödeme formu). Kart bilgisi bu sözleşmede hiç yok. */
export interface CheckoutAddress {
  readonly contactName: string;
  readonly city: string;
  readonly country: string;
  readonly address: string;
  readonly zipCode?: string | null;
}

export interface CheckoutLine {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly priceCents: number;
  readonly subMerchantKey?: string | null;
  readonly subMerchantPriceCents?: number | null;
}

export interface CheckoutRequest {
  readonly conversationId: string;
  readonly basketId: string;
  readonly priceCents: number;
  readonly paidPriceCents: number;
  readonly callbackUrl: string;
  readonly buyer: {
    readonly id: string;
    readonly name: string;
    readonly surname: string;
    readonly identityNumber: string;
    readonly email: string;
    readonly gsmNumber: string;
    readonly registrationAddress: string;
    readonly city: string;
    readonly country: string;
    readonly ip?: string | null;
  };
  readonly shippingAddress: CheckoutAddress;
  readonly billingAddress: CheckoutAddress;
  readonly lines: readonly CheckoutLine[];
}

export interface CheckoutSession {
  readonly token: string;
  readonly paymentPageUrl: string;
}

export interface CheckoutResult {
  readonly ok: boolean;
  readonly paymentStatus: string | null;
  readonly paymentId: string | null;
  readonly paidPriceCents: number | null;
  readonly basketId: string | null;
  readonly conversationId: string | null;
  readonly fraudStatus: number | null;
  readonly items: readonly {
    itemId: string;
    paymentTransactionId: string;
    priceCents: number;
    subMerchantKey?: string | null;
    subMerchantPriceCents?: number | null;
  }[];
  readonly errorMessage: string | null;
}

/** Alt üye işyeri kaydı: doğrulanmış bilgiler yalnızca sağlayıcıya gider, saklanmaz. */
export interface SubMerchantRequest extends SubMerchantInput {
  readonly conversationId: string;
  /** Donanex tarafındaki kimlik (mağaza kimliği). */
  readonly externalId: string;
  /** Mağazanın görünen adı. */
  readonly name: string;
}

export interface RefundResult {
  readonly ok: boolean;
  readonly reference: string | null;
  readonly errorMessage: string | null;
}

export interface PaymentGateway {
  readonly provider: string;
  initializeCheckout(request: CheckoutRequest): Promise<CheckoutSession>;
  retrieveCheckout(token: string): Promise<CheckoutResult>;
  refund(request: { providerTransactionId: string; priceCents: number; conversationId: string }): Promise<RefundResult>;
  /** Pazaryeri: mağazayı alt üye işyeri olarak kaydeder; sağlayıcının anahtarını döndürür. */
  createSubMerchant(request: SubMerchantRequest): Promise<{ subMerchantKey: string }>;
  /** Pazaryeri: kalemin mağaza payını onaylar (hakedişin mağazaya aktarılması). */
  approveItem(request: { providerTransactionId: string; conversationId: string }): Promise<RefundResult>;
  verifyWebhookSignature(payload: Row, signature: string): boolean;
}

export interface AccountDeletionRepository {
  blockers(userId: string): Promise<Row>;
  anonymize(userId: string, input: { anonEmail: string; purgeAfter: Date }): Promise<void>;
  /** Saklama süresi dolan BİR silinmiş hesabın kayıtlarını yok eder; yoksa null. */
  purgeNextExpired(now: Date): Promise<{ userId: string; orders: number; accountRemoved: boolean } | null>;
}

export interface ProviderRefundRepository {
  /** Fazla ödemenin tamamı için iade açar; ödeme başına bir kez. */
  openForPayment(input: { id: string; paymentId: string; provider: string }): Promise<void>;
  claimPending(limit: number): Promise<string[]>;
  markStaleProcessing(olderThanMinutes: number): Promise<number>;
  detail(refundId: string): Promise<Row | null>;
  candidates(refundId: string): Promise<Row[]>;
  insertPart(input: { id: string; refundId: string; providerTransactionId: string; priceCents: number }): Promise<void>;
  finishPart(id: string, input: { status: "succeeded" | "failed"; reference?: string | null; error?: string | null }): Promise<void>;
  setStatus(refundId: string, status: string, input?: { error?: string | null; note?: string | null }): Promise<void>;
  lockForAdmin(refundId: string): Promise<Row | null>;
}

export interface ProviderRefundReadModel {
  list(filters: { status: string | null; limit: number; offset: number }): Promise<{ items: Row[]; total: number }>;
}

export interface PaymentRepository {
  checkoutLines(orderId: string): Promise<Row[]>;
  /** Pazaryeri: onaylanmaya hazır kalemler (teslim + bekleme süresi, açık iade/garanti yok). */
  payoutCandidates(input: { limit: number; holdDays: number; maxAttempts: number }): Promise<Row[]>;
  finishApproval(paymentId: string, orderItemId: string, result: { ok: boolean; error: string | null }): Promise<void>;
  checkoutContact(orderId: string): Promise<Row | null>;
  createAttempt(input: { id: string; orderId: string; provider: string; tokenHash: string }): Promise<void>;
  lockAttemptByToken(tokenHash: string): Promise<Row | null>;
  finishAttempt(id: string, input: { status: string; providerPaymentId?: string | null; errorMessage?: string | null }): Promise<void>;
  recordItems(
    paymentId: string,
    items: readonly {
      orderItemId: string;
      providerTransactionId: string;
      priceCents: number;
      subMerchantKey?: string | null;
      subMerchantPriceCents?: number | null;
    }[]
  ): Promise<void>;
  /** Bu olay daha önce işlenip kaydedildi mi? */
  seenWebhookEvent(provider: string, eventKey: string): Promise<boolean>;
  /** Olayı işlenmiş olarak kaydeder; ilk kayıtsa true. */
  rememberWebhookEvent(provider: string, eventKey: string): Promise<boolean>;
}

export interface AnalyticsReadModel {
  storeAnalytics(storeId: string, days: number): Promise<Row>;
  platformAnalytics(days: number): Promise<Row>;
}

export interface VariantReadModel {
  forProduct(storeId: string, productId: string): Promise<Row | null>;
}

export interface VariantRepository {
  createGroup(input: VariantGroupInput & { id: string; storeId: string }): Promise<Row>;
  findGroup(storeId: string, groupId: string): Promise<Row | null>;
  lockProduct(storeId: string, productId: string): Promise<Row | null>;
  conflicts(
    storeId: string,
    input: { groupId: string; key: string; sku: string; exceptProductId: string | null }
  ): Promise<{ option: boolean; sku: boolean }>;
  skuTaken(storeId: string, sku: string, exceptProductId: string): Promise<boolean>;
  setProductVariant(
    storeId: string,
    productId: string,
    variant: { groupId: string; options: Record<string, string>; key: string } | null
  ): Promise<Row | null>;
  removeGroupIfEmpty(storeId: string, groupId: string): Promise<void>;
}

/** Sipariş risk sinyalleri (puan domain'de hesaplanır). */
export interface RiskReadModel {
  factsForOrder(orderId: string): Promise<Row | null>;
  factsByReference(ref: { id: string | null; number: string | null }): Promise<Row | null>;
  recentFacts(days: number, limit: number): Promise<Row[]>;
}

export interface RiskReviewRepository {
  findOrder(ref: { id: string | null; number: string | null }): Promise<Row | null>;
  record(input: { id: string; orderId: string; reviewerId: string | null; decision: string; note: string | null }): Promise<Row>;
}

/** Mutabakat: günlük satış/tahsilat/iade özeti ve tutarsızlıklar. */
export interface ReconciliationReadModel {
  storeReport(storeId: string, from: string, to: string): Promise<Row>;
  platformReport(from: string, to: string): Promise<Row>;
}

/** Kişinin kendi verisinin dökümü (KVKK erişim talebi). */
export interface PersonalDataReadModel {
  exportForUser(userId: string): Promise<Row | null>;
}

export interface InventoryRepository {
  createSupplier(input: SupplierInput & { id: string; storeId: string }): Promise<Row | null>;
  setSupplierActive(storeId: string, supplierId: string, active: boolean): Promise<Row | null>;
  findSupplier(storeId: string, supplierId: string): Promise<Row | null>;
  lockStoreProducts(storeId: string, productIds: readonly string[]): Promise<Row[]>;
  nextReceiptReference(): Promise<string>;
  createReceipt(
    input: ReceiptInput & { id: string; storeId: string; reference: string; createdBy: string | null; purchaseOrderId?: string | null }
  ): Promise<Row>;
  nextPurchaseOrderReference(): Promise<string>;
  createPurchaseOrder(input: PurchaseOrderInput & { id: string; storeId: string; reference: string; createdBy: string | null }): Promise<Row>;
  /** Siparişi kilitler (yalnız bu mağazanınkini döndürür). */
  lockPurchaseOrder(storeId: string, id: string): Promise<{ id: string; reference: string; status: PurchaseOrderStatus; supplierId: string; createdBy: string | null; editedBy: string | null; approvedBy: string | null } | null>;
  purchaseOrderTotalCents(id: string): Promise<number>;
  approvalThreshold(storeId: string): Promise<number | null>;
  setApprovalThreshold(storeId: string, cents: number | null): Promise<void>;
  approvePurchaseOrder(id: string, userId: string): Promise<void>;
  markPurchaseOrderEmailed(id: string): Promise<void>;
  purchaseOrderForMail(storeId: string, id: string): Promise<Row | null>;
  /** Taslak siparişin tedarikçi, tarih, not ve kalemlerini baştan yazar. */
  replacePurchaseOrder(id: string, input: PurchaseOrderInput, editedBy: string | null): Promise<void>;
  setPurchaseOrderStatus(id: string, status: PurchaseOrderStatus): Promise<Row>;
  /** Kalem başına sipariş ve bağlı kabullerle alınan adet. */
  purchaseOrderBalance(id: string): Promise<{ productId: string; ordered: number; received: number }[]>;
}

export interface InventoryReadModel {
  listSuppliers(storeId: string): Promise<Row[]>;
  listReceipts(storeId: string, filters: ListFilters): Promise<Row>;
  getReceipt(storeId: string, ref: { id: string | null; number: string | null }): Promise<Row | null>;
  productCostHistory(storeId: string, productId: string, filters: ListFilters): Promise<Row | null>;
  /** Satış fiyatı geçmişi (en yeni önce); her satırda değişim yüzdesi ve anormal işareti. */
  productPriceHistory(storeId: string, productId: string, filters: ListFilters): Promise<Row | null>;
  /** Kritik stoktaki ürünler (stok <= eşik) için satın alma önerisi: son 30 gün satışı, son tedarikçi ve alış fiyatı. */
  reorderSuggestions(storeId: string, threshold: number): Promise<Row[]>;
  listPurchaseOrders(storeId: string, filters: ListFilters): Promise<Row>;
  getPurchaseOrder(storeId: string, ref: { id: string | null; number: string | null }): Promise<Row | null>;
  purchaseOrderForMail(storeId: string, id: string): Promise<Row | null>;
  /** Tedarikçi başına kabul sayısı, adet, tutar, ürün çeşidi, son kabul ve ortalama kabul aralığı. */
  supplierPerformance(storeId: string): Promise<Row[]>;
}

export interface CouponRepository {
  create(input: CouponInput & { id: string; storeId: string; createdBy: string | null }): Promise<Row | null>;
  setActive(storeId: string, couponId: string, active: boolean): Promise<Row | null>;
  lockByCode(code: string): Promise<CouponRule | null>;
  usage(couponId: string, buyerKey: string): Promise<{ total: number; buyer: number }>;
  recordRedemption(input: {
    id: string;
    couponId: string;
    orderId: string;
    packageId: string;
    buyerKey: string;
    discountCents: number;
  }): Promise<void>;
}

export interface CouponReadModel {
  listForStore(storeId: string, filters: ListFilters): Promise<Row>;
  findByCode(code: string): Promise<CouponRule | null>;
  usage(couponId: string, buyerKey: string | null): Promise<{ total: number; buyer: number }>;
}

/** Stok hareketinin nedeni; kaydı veritabanı tetikleyicisi yazar. */
export interface StockMovementContext {
  readonly reason:
    | "order_placed"
    | "order_cancelled"
    | "return_restock"
    | "warranty_replacement"
    | "product_created"
    | "manual_adjustment"
    | "import"
    | "goods_receipt"
    | "seed";
  readonly referenceType?: string | null;
  readonly reference?: string | null;
  readonly actorId?: string | null;
}

export interface StockMovementRepository {
  setContext(ctx: StockMovementContext): Promise<void>;
}

export interface StockMovementReadModel {
  listForProduct(storeId: string, productId: string, filters: ListFilters): Promise<Row>;
}

export interface SystemErrorRepository {
  record(input: Row): Promise<void>;
  resolve(fingerprint: string): Promise<boolean>;
}

/** Bakım işlerinin son durumu (iş başına tek satır). */
export interface JobRunRepository {
  succeeded(name: string, everyMinutes: number): Promise<void>;
  failed(name: string, everyMinutes: number, error: string): Promise<void>;
}

/** Kuyruk sayıları ve ölü mektuplar; kuyruk sunucusuna ulaşılamazsa hata verir. */
export interface QueueMonitor {
  has(queue: string): boolean;
  inspect(): Promise<QueueState[]>;
  /** İşlenemeyen mesajları asıl kuyruğa geri koyar; taşınan adedi döner. */
  requeueFailed(queue: string): Promise<number>;
}

/* ---------------------------------------------------------------- */
/* Güvenlik ve altyapı servisleri                                     */
/* ---------------------------------------------------------------- */

/**
 * JWT üretimi ve doğrulaması.
 *
 * issue* metotları imzalı jetonun KENDİSİNİ (string) döndürür, nesne değil.
 * verifyAccessToken geçersiz jetonda fırlatmaz, null döner: çağıran "geçersiz"
 * durumunu olağan bir akış olarak ele alır.
 */
export interface TokenIssuer {
  issueAccessToken(input: Row): Promise<string>;
  issueIdToken(input: Row): Promise<string>;
  verifyAccessToken(token: unknown, options?: { audience?: string | null }): Promise<Row | null>;
  jwks(): Row;
}

export interface OpaqueTokens {
  generate(): string;
  /** Kullanıcının elle yazacağı kısa kod: yalnızca rakam, kriptografik rastgele. */
  numericCode(length: number): string;
  hash(token: unknown): string;
  /** Tip daraltıcı: geçen değer çağıran tarafta artık string olarak bilinir. */
  isWellFormed(token: unknown): token is string;
}

/** Tarayıcı bildirimi gönderimi; publicKey null ise özellik kapalı. */
export interface PushSender {
  readonly publicKey: string | null;
  /** "gone": abonelik artık yok, silinmeli. Diğer hatalar fırlatılır. */
  send(subscription: PushSubscriptionRecord, payload: string): Promise<"sent" | "gone">;
}

/** Doğrulama uygulaması kodları (RFC 6238). */
export interface Totp {
  generateSecret(): string;
  /** Uygulamanın QR ile okuduğu adres. */
  uri(secret: string, account: string): string;
  /** Kod geçerliyse 30 saniyelik adım numarası, değilse null. */
  matchStep(secret: string, code: string, now: Date): number | null;
}

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  /**
   * stored unknown: veritabanindaki ozet bozuk, eksik ya da eski bicimde
   * olabilir. Uygulama bunu zaten ele aliyor; imza da bunu soyluyor ki
   * cagiran "yukarida dogrulanmistir" varsayimina kapilmasin.
   */
  verify(password: string, stored: unknown): Promise<boolean>;
  /**
   * Kullanıcı yokken de aynı süreyi harcar: zamanlama sızıntısını kapatır.
   * Her zaman false döner; verilen parolayı da özetler ki süre eşleşsin.
   */
  verifyDummy(password?: unknown): Promise<false>;
  needsRehash(stored: unknown): boolean;
}

export interface Pkce {
  /** Sıra önemli: önce doğrulayıcı, sonra saklanan meydan okuma. */
  verify(verifier: unknown, challenge: unknown): boolean;
  challengeFor(verifier: string): string;
}

/**
 * Önbellek.
 *
 * ttlSeconds ZORUNLU: süresiz önbellek girdisi, veri değiştiğinde sessizce
 * eskimiş yanıt döndürmenin en kolay yoludur. Her çağıran ömrünü bilinçli
 * seçmek durumunda.
 */
/** Geçici kayda yazılacak gizli değeri şifreler. */
export interface SecretBox {
  seal(text: string): string;
  open(sealed: string): string;
}

export interface Cache {
  /** false: önbellek şu an erişilemiyor (belirtilmezse erişilebilir sayılır). */
  readonly available?: boolean;
  get<T = any>(key: string): Promise<T | null>;
  set(key: string, value: unknown, ttlSeconds: number): Promise<void>;
  delete(key: string): Promise<void>;
  deleteByPrefix(prefix: string): Promise<void>;
  /**
   * Oku ve SİL, tek adımda (atomik). Tek kullanımlık değerler için: aynı
   * değeri iki eşzamanlı istek birden alamaz (passkey töreni).
   */
  take<T = any>(key: string): Promise<T | null>;
  /** Sayacı atomik artırır ve ömrünü yeniler. Önbellek erişilemezse 0 döner. */
  increment(key: string, ttlSeconds: number): Promise<number>;
  /** Yalnızca anahtar yoksa yazar (atomik). Önbellek erişilemezse true döner. */
  add(key: string, value: unknown, ttlSeconds: number): Promise<boolean>;
}

/**
 * Kısa ömürlü ama KAYBOLMAMASI gereken kayıtlar (bekleyen giriş, passkey töreni).
 * Önbellekten farkı: erişilemezse sessizce yutmaz, hata verir.
 */
export interface TransientStore {
  set(key: string, value: unknown, ttlSeconds: number): Promise<void>;
  get<T = any>(key: string): Promise<T | null>;
  /** Oku ve sil, atomik. */
  take<T = any>(key: string): Promise<T | null>;
  purgeExpired(): Promise<void>;
}

/**
 * E-posta gönderimi.
 *
 * Gönderim başarısız olursa FIRLATMAZ, false döner: kayıt ya da sipariş akışı
 * posta sunucusu yüzünden yarıda kalmasın. Sonucu önemseyen çağıran denetler.
 */
export interface Mailer {
  send(message: Row): Promise<boolean>;
}

/** Satın alma siparişini PDF'e çevirir (Türkçe karakterli yazı tipi gömülü). */
export interface PurchaseOrderPdf {
  render(order: import("../../domain/catalog/PurchaseOrder").PurchaseOrderMailInput): Promise<Buffer>;
}

/** Vitrin görselini yüklemeden önce hafifletir (WebP, azami genişlik, üst veri temizliği). */
export interface ImageOptimizer {
  optimize(content: Buffer): Promise<Buffer>;
}

export interface FileStorage {
  /**
   * `maxBytes` verilmezse varsayılan sınır (2 MB) geçerlidir; medya
   * kütüphanesi kendi sınırını verir. `sha256` içeriğin özetidir (çift
   * yükleme tespiti için).
   */
  save(
    content: Buffer,
    options?: { maxBytes?: number }
  ): Promise<{ fileName: string; contentType: string; size: number; sha256: string }>;
  read(fileName: string): Promise<{ content: Buffer; contentType: string }>;
  /** Kayıt yazılamazsa diskte sahipsiz görsel kalmasın diye (yorum fotoğrafları). */
  remove(fileName: string): Promise<void>;
}

/**
 * Destek talebi ekleri. Ürün görsellerinden AYRI bir depo: görseller herkese
 * açık sunuluyor, ekler ise yalnızca talebe erişimi olana.
 */
export interface AttachmentStorage {
  save(content: Buffer): Promise<{ fileName: string; contentType: string; size: number }>;
  read(fileName: string): Promise<{ content: Buffer; contentType: string }>;
  /** Kayıt yazılamazsa diskte sahipsiz dosya kalmasın diye. */
  remove(fileName: string): Promise<void>;
}

export interface Clock {
  now(): Date;
}

export interface IdGenerator {
  uuid(): string;
}

export type { Logger } from "./cqrs/logging";

import type { Logger as LoggerPort } from "./cqrs/logging";

/* ---------------------------------------------------------------- */
/* Composition root'un ürettiği servis torbası                        */
/* ---------------------------------------------------------------- */

/**
 * WebAuthn törenleri (kayıt ve giriş). Kriptografi kütüphanede; application
 * katmanı yalnızca sonuçları görür. Seçenekler tarayıcıya olduğu gibi gider.
 */
export interface PasskeyCeremony {
  registrationOptions(input: {
    rpId: string;
    rpName: string;
    userId: string;
    userName: string;
    userDisplayName: string;
    exclude: { credentialId: string; transports: string[] }[];
  }): Promise<{ options: Row; challenge: string }>;
  verifyRegistration(input: {
    response: unknown;
    expectedChallenge: string;
    expectedOrigin: string;
    expectedRpId: string;
  }): Promise<{
    credentialId: string;
    publicKey: Uint8Array;
    counter: number;
    transports: string[];
    deviceType: string;
    backedUp: boolean;
  } | null>;
  authenticationOptions(input: { rpId: string }): Promise<{ options: Row; challenge: string }>;
  verifyAuthentication(input: {
    response: unknown;
    expectedChallenge: string;
    expectedOrigin: string;
    expectedRpId: string;
    credential: { credentialId: string; publicKey: Uint8Array; counter: number; transports: string[] };
  }): Promise<{ newCounter: number } | null>;
  /** Yanıttaki kimlik bilgisi kimliği (doğrulamadan önce kaydı bulmak için). */
  credentialIdOf(response: unknown): string | null;
}

/**
 * Handler'lara verilen bağlı portlar.
 *
 * ports.ts'teki PORTS listesinin derleme zamanı karşılığıdır: orası açılışta
 * "bu metot var mı" diye bakar, burası daha önce — kodu yazarken — bakar.
 * İkisi birlikte tutulmalı; bir port eklenirse hem PORTS'a hem buraya girer.
 *
 * Somut sınıfların hiçbiri burada adı geçmez: application katmanı hangi
 * veritabanını ya da kuyruğu kullandığımızı bilmemeye devam eder.
 */
export interface Services {
  /* yazma tarafı */
  readonly unitOfWork: UnitOfWork;

  /* okuma tarafı */
  readonly catalogReadModel: CatalogReadModel;
  readonly storeReadModel: StoreReadModel;
  readonly cartReadModel: CartReadModel;
  readonly orderReadModel: OrderReadModel;
  readonly returnReadModel: ReturnReadModel;
  readonly warrantyReadModel: WarrantyReadModel;
  readonly securityReadModel: SecurityReadModel;
  readonly systemReadModel: SystemReadModel;
  readonly stockMovementReadModel: StockMovementReadModel;
  readonly couponReadModel: CouponReadModel;
  readonly inventoryReadModel: InventoryReadModel;
  readonly personalDataReadModel: PersonalDataReadModel;
  readonly reconciliationReadModel: ReconciliationReadModel;
  readonly riskReadModel: RiskReadModel;
  readonly variantReadModel: VariantReadModel;
  readonly analyticsReadModel: AnalyticsReadModel;
  readonly paymentGateway: PaymentGateway;
  readonly providerRefundReadModel: ProviderRefundReadModel;
  /** Sağlayıcıya gönderilen alıcı kimlik numarası (TCKN toplanmadığı için yer tutucu). */
  readonly paymentBuyerIdentityNumber: string;
  /** iyzico pazaryeri bölünmesi açık mı (yalnızca iyzico modunda). */
  readonly paymentMarketplace: boolean;
  /** Platform komisyonu, baz puan (1000 = %10); sipariş anında pakete yazılır. */
  readonly platformCommissionBps: number;
  readonly requestMetrics: RequestMetricsPort;
  readonly queueMonitor: QueueMonitor;
  readonly userReadModel: UserReadModel;
  readonly supportReadModel: SupportReadModel;
  readonly notificationReadModel: NotificationReadModel;
  readonly feedbackReadModel: FeedbackReadModel;
  readonly contentReadModel: ContentReadModel;
  readonly dashboardReadModel: DashboardReadModel;
  readonly healthReadModel: HealthReadModel;
  readonly mediaReadModel: MediaReadModel;

  /* güvenlik */
  readonly tokenIssuer: TokenIssuer;
  readonly opaqueTokens: OpaqueTokens;
  readonly passwordHasher: PasswordHasher;
  readonly totp: Totp;
  readonly pkce: Pkce;
  readonly passkeyCeremony: PasskeyCeremony;
  /** Sabit süreli karşılaştırma; jeton eşlemede kullanılır. */
  readonly safeEqual: (a: unknown, b: unknown) => boolean;

  /* altyapı */
  readonly cache: Cache;
  readonly transientStore: TransientStore;
  readonly secretBox: SecretBox;
  readonly mailer: Mailer;
  readonly pushSender: PushSender;
  readonly purchaseOrderPdf: PurchaseOrderPdf;
  readonly fileStorage: FileStorage;
  readonly imageOptimizer: ImageOptimizer;
  readonly attachmentStorage: AttachmentStorage;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly logger: LoggerPort;

  /* handler'ların ihtiyaç duyduğu ayarlar */
  readonly publicUrl: string;
  readonly paymentsMode: string;
  /** Parolasız tanıtım girişi açık mı (DEMO_LOGIN). */
  readonly demoLogin: boolean;
  /**
   * Passkey'in kabul edildiği site adresleri (origin). PUBLIC_URL ve
   * geliştirmedeki yerel adresler; başka bir siteden gelen tören reddedilir.
   */
  readonly passkeyOrigins: readonly string[];
}
