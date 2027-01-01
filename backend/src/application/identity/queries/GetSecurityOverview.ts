"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import { requireUuid } from "../../../domain/shared/guards";
import { securityScore } from "../../../domain/identity/SecurityScore";
import type { Clock, Row, UserReadModel } from "../../shared/contracts";

export class GetSecurityOverviewQuery extends Query {
  readonly userId: string;
  readonly currentSessionId: string | null;

  constructor(input?: { userId?: string; currentSessionId?: string | null }) {
    super();
    this.userId = input?.userId as string;
    this.currentSessionId = input?.currentSessionId ?? null;
  }
}

/**
 * Güvenlik merkezi: açık oturumlar (bu cihaz işaretli), passkey'ler, son
 * güvenlik olayları ve gerçek kontrollere dayanan puan + öneriler. Yalnızca
 * kullanıcının KENDİ verisi (kullanıcı kimliği oturumdan).
 */
export class GetSecurityOverviewHandler implements Handler<GetSecurityOverviewQuery, Row> {
  private readonly userReadModel: UserReadModel;
  private readonly clock: Clock;

  constructor({ userReadModel, clock }: { userReadModel: UserReadModel; clock: Clock }) {
    this.userReadModel = userReadModel;
    this.clock = clock;
  }

  async handle({ userId, currentSessionId }: GetSecurityOverviewQuery): Promise<Row> {
    requireUuid(userId, "Kullanıcı");
    const now = this.clock.now();
    const [oturumlar, passkeyler, olaylar, sayim] = await Promise.all([
      this.userReadModel.listSessions(userId, now),
      this.userReadModel.listPasskeys(userId),
      this.userReadModel.listSecurityEvents(userId, 20),
      this.userReadModel.securityCounts(userId, now)
    ]);

    const puan = securityScore({
      emailVerified: sayim.emailVerified,
      passkeyCount: passkeyler.length,
      activeSessionCount: oturumlar.length,
      trustedDeviceCount: sayim.trustedDevices,
      recentFailureCount: sayim.recentFailures
    });

    return {
      ...puan,
      sessions: oturumlar.map((o) => ({ ...o, current: o.id === currentSessionId })),
      passkeyCount: passkeyler.length,
      trustedDeviceCount: sayim.trustedDevices,
      recoveryCodesRemaining: sayim.recoveryCodes,
      totpEnabled: sayim.totpEnabled,
      events: olaylar
    };
  }
}
