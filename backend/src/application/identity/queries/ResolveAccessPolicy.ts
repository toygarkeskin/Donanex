"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import { AccessPolicy, type RoleAssignment } from "../../../domain/identity/AccessPolicy";
import { ACCESS_POLICY_CACHE_TTL_SECONDS, revokedSessionKey } from "../authPolicy";
import type { Cache, UserReadModel } from "../../shared/contracts";

export class ResolveAccessPolicyQuery extends Query {
  readonly userId: string;
  /** Jetonun bağlı olduğu oturum: uzaktan kapatıldıysa jeton hemen reddedilir. */
  readonly sessionId: string | null;

  constructor(input?: { userId?: string; sessionId?: string | null }) {
    super();
    this.userId = input?.userId as string;
    this.sessionId = input?.sessionId ?? null;
  }
}

export interface ResolvedPolicy {
  readonly policy: AccessPolicy;
  /**
   * null ise kullanıcı silinmiş ya da askıya alınmıştır.
   * Jetondaki sürümle karşılaştırılır: parola değişince eski jetonlar düşer.
   */
  readonly sessionVersion: number | null;
  /** Bu oturum güvenlik merkezinden uzaktan kapatıldı (jeton ömrü dolana kadar işaretli). */
  readonly sessionRevoked?: boolean;
}

interface CachedPolicy {
  readonly assignments: RoleAssignment[];
  readonly sessionVersion: number;
}

/**
 * Kullanıcının güncel yetkilerini verir. Her istekte çağrıldığı için sonuç
 * önbelleklenir; rol değişimi, parola değişimi ve askıya alma anında
 * önbellek anahtarı silinir, böylece yetki değişiklikleri hemen etkili olur.
 *
 * İzinler jetonun içine gömülmez: aksi halde yetkisi alınan bir kullanıcı
 * jetonu süresi dolana kadar yetkili kalırdı.
 */
export class ResolveAccessPolicyHandler implements Handler<ResolveAccessPolicyQuery, ResolvedPolicy> {
  private readonly readModel: UserReadModel;
  private readonly cache: Cache;

  constructor({ userReadModel, cache }: { userReadModel: UserReadModel; cache: Cache }) {
    this.readModel = userReadModel;
    this.cache = cache;
  }

  async handle({ userId, sessionId }: ResolveAccessPolicyQuery): Promise<ResolvedPolicy> {
    const iptal =
      sessionId &&
      (this.cache.available === false
        ? await this.readModel.isSessionRevoked(sessionId)
        : await this.cache.get(revokedSessionKey(sessionId)));
    if (iptal) {
      return { policy: AccessPolicy.empty(), sessionVersion: null, sessionRevoked: true };
    }
    const key = `policy:${userId}`;
    const cached = await this.cache.get<CachedPolicy>(key);
    if (cached) {
      return { policy: new AccessPolicy(cached.assignments), sessionVersion: cached.sessionVersion };
    }

    const [assignments, sessionVersion] = await Promise.all([
      this.readModel.getAccessPolicy(userId),
      this.readModel.getSessionVersion(userId)
    ]);

    // Askıya alınmış kullanıcı önbelleğe yazılmaz; her istekte yeniden bakılır.
    if (sessionVersion !== null) {
      await this.cache.set(key, { assignments, sessionVersion }, ACCESS_POLICY_CACHE_TTL_SECONDS);
    }
    return { policy: new AccessPolicy(assignments), sessionVersion };
  }
}
