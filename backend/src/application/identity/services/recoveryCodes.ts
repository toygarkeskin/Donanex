"use strict";

import { RECOVERY_CODE_COUNT, recoveryCodeFromHex } from "../../../domain/identity/RecoveryCode";
import type { OpaqueTokens, Repositories } from "../../shared/contracts";

/** Yeni kurtarma kodu seti yazar (eskiler silinir) ve açık hâllerini döndürür; veritabanında yalnızca özetleri kalır. */
export async function replaceRecoveryCodes(repos: Repositories, opaqueTokens: OpaqueTokens, userId: string): Promise<string[]> {
  const kodlar = new Set<string>();
  while (kodlar.size < RECOVERY_CODE_COUNT) kodlar.add(recoveryCodeFromHex(opaqueTokens.generate()));
  const liste = [...kodlar];
  await repos.recoveryCodes.replaceAll(
    userId,
    liste.map((kod) => opaqueTokens.hash(kod))
  );
  return liste;
}
