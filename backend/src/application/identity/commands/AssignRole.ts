"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ValidationError, NotFoundError, ConflictError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import { RoleCodes } from "../../../domain/identity/Role";
import { isDemoUser } from "../../../domain/identity/DemoAccount";
import type { UseCaseContext } from "../../shared/authorize";
import type { Cache, Clock, UnitOfWork } from "../../shared/contracts";
import { REVOKED_SESSION_MARK_SECONDS, revokedSessionKey } from "../authPolicy";

export class AssignRoleCommand extends Command {
  readonly userId: string;
  readonly roleCode: string;
  readonly storeId: string | null;
  readonly revoke: boolean;

  constructor(input?: { userId?: string; roleCode?: string; storeId?: string | null; revoke?: unknown }) {
    super();
    this.userId = input?.userId as string;
    this.roleCode = input?.roleCode as string;
    this.storeId = input?.storeId ?? null;
    this.revoke = input?.revoke === true;
  }
}

export interface RoleAssignmentResult {
  readonly userId: string;
  readonly roleCode: string;
  readonly storeId: string | null;
  readonly revoked: boolean;
}

/**
 * Rol atama ve geri alma. Yalnızca "role:assign" iznine sahip (sistem yöneticisi)
 * kişi çağırabilir; yetki denetimi rotada yapılır.
 *
 * Mağazaya bağlı roller mağaza kimliği olmadan, sistem genelindeki roller
 * mağaza kimliğiyle atanamaz.
 */
export class AssignRoleHandler implements Handler<AssignRoleCommand, RoleAssignmentResult, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly cache: Cache;
  private readonly clock: Clock;

  constructor({ unitOfWork, cache, clock }: { unitOfWork: UnitOfWork; cache: Cache; clock: Clock }) {
    this.unitOfWork = unitOfWork;
    this.cache = cache;
    this.clock = clock;
  }

  async handle(
    { userId, roleCode, storeId, revoke }: AssignRoleCommand,
    context: UseCaseContext = {}
  ): Promise<RoleAssignmentResult> {
    requireUuid(userId, "Kullanıcı numarası");

    let kapatilan: string[] = [];
    const result = await this.unitOfWork.run(async (repos) => {
      const role = await repos.roles.findByCode(roleCode);
      if (!role) throw new ValidationError("Rol bulunamadı.");

      const needsStore = role.scope === "store";
      if (needsStore && !storeId) throw new ValidationError("Bu rol bir mağazaya bağlı olmalı.");
      if (!needsStore && storeId) throw new ValidationError("Bu rol bir mağazaya bağlanamaz.");
      if (storeId && !(await repos.stores.exists(storeId))) throw new NotFoundError("Mağaza bulunamadı.");

      const user = await repos.users.findById(userId);
      if (!user) throw new NotFoundError("Kullanıcı bulunamadı.");
      // Herkesin girebildiği hesabın yetkisi değişmez.
      if (isDemoUser(user.id)) throw new ConflictError("Demo hesabının rolü değiştirilemez.");

      if (revoke) {
        // Sistemde en az bir ETKİN yönetici kalmalı (askıdaki sayılmaz).
        if (
          roleCode === RoleCodes.SYSTEM_ADMIN &&
          (await repos.roles.hasRole(userId, RoleCodes.SYSTEM_ADMIN)) &&
          (await repos.roles.lockAndCountOtherActive(RoleCodes.SYSTEM_ADMIN, userId)) === 0
        ) {
          throw new ConflictError("Sistemdeki son yöneticinin rolü kaldırılamaz.");
        }
        await repos.roles.revoke({ userId, roleCode, storeId });
      } else {
        // Yeni yönetici ikinci adımla yeniden girer: açık oturumu kodsuz (kayıt, hatırlanan cihaz) açılmış olabilir.
        if (roleCode === RoleCodes.SYSTEM_ADMIN && !(await repos.roles.hasRole(userId, RoleCodes.SYSTEM_ADMIN))) {
          kapatilan = await repos.authSessions.listActiveIds(userId, this.clock.now(), null);
          for (const id of kapatilan) await repos.authSessions.revokeOwned(id, userId);
          await repos.oauth.revokeRefreshTokensForUser(userId);
          await repos.loginChallenges.revokeTrustedDevices(userId);
        }
        await repos.roles.assign({ userId, roleCode, storeId });
      }

      await repos.audit.record({
        actorId: context.actorId ?? null,
        action: revoke ? "role.revoked" : "role.assigned",
        resourceType: "user",
        resourceId: userId,
        metadata: { roleCode, storeId },
        context
      });
      return { userId, roleCode, storeId, revoked: revoke };
    });

    // Yetki değişimi anında geçerli olmalı: önbellekteki eski kayıt silinir.
    await this.cache.delete(`policy:${userId}`);
    await Promise.all(kapatilan.map((id) => this.cache.set(revokedSessionKey(id), true, REVOKED_SESSION_MARK_SECONDS)));
    return result;
  }
}
