"use strict";

import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransportFuture,
  type RegistrationResponseJSON
} from "@simplewebauthn/server";
import type { PasskeyCeremony, Row } from "../../application/shared/contracts";

/**
 * WebAuthn törenleri — @simplewebauthn/server üzerine ince bir katman.
 *
 * Kriptografi (imza, COSE anahtar, CBOR, attestation) kütüphanede; burada
 * yazılmıyor. Ayarlar sabit ve güvenli:
 *  - userVerification "required": cihaz parmak izi / yüz / PIN İSTEMEK
 *    zorunda; yalnızca "dokunma" yetmez. Passkey böylece tek başına iki
 *    etkenli (sahip olunan cihaz + biyometri/PIN) sayılabiliyor.
 *  - residentKey "required": kullanıcı adı yazmadan giriş (keşfedilebilir kimlik).
 *  - attestation "none": cihaz modeli/seri bilgisi istenmiyor (gereksiz kişisel veri).
 *  - Doğrulamada beklenen challenge, origin ve RP ID AÇIKÇA veriliyor; hata
 *    ya da uyuşmazlıkta null dönüyor (ayrıntı dışarı sızmıyor).
 */
export class WebAuthnCeremony implements PasskeyCeremony {
  async registrationOptions(input: {
    rpId: string;
    rpName: string;
    userId: string;
    userName: string;
    userDisplayName: string;
    exclude: { credentialId: string; transports: string[] }[];
  }): Promise<{ options: Row; challenge: string }> {
    const options = await generateRegistrationOptions({
      rpName: input.rpName,
      rpID: input.rpId,
      userName: input.userName,
      userDisplayName: input.userDisplayName,
      userID: new TextEncoder().encode(input.userId),
      attestationType: "none",
      // Aynı cihaza ikinci kez kayıt olmasın.
      excludeCredentials: input.exclude.map((c) => ({
        id: c.credentialId,
        transports: c.transports as AuthenticatorTransportFuture[]
      })),
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
      supportedAlgorithmIDs: [-7, -257]
    });
    return { options: options as unknown as Row, challenge: options.challenge };
  }

  async verifyRegistration(input: {
    response: unknown;
    expectedChallenge: string;
    expectedOrigin: string;
    expectedRpId: string;
  }) {
    try {
      const sonuc = await verifyRegistrationResponse({
        response: input.response as RegistrationResponseJSON,
        expectedChallenge: input.expectedChallenge,
        expectedOrigin: input.expectedOrigin,
        expectedRPID: input.expectedRpId,
        requireUserVerification: true
      });
      if (!sonuc.verified || !sonuc.registrationInfo) return null;
      const { credential, credentialDeviceType, credentialBackedUp } = sonuc.registrationInfo;
      return {
        credentialId: credential.id,
        publicKey: credential.publicKey,
        counter: credential.counter,
        transports: (credential.transports ?? []) as string[],
        deviceType: credentialDeviceType,
        backedUp: credentialBackedUp
      };
    } catch {
      return null;
    }
  }

  async authenticationOptions(input: { rpId: string }): Promise<{ options: Row; challenge: string }> {
    // allowCredentials boş: tarayıcı bu siteye ait passkey'leri kendisi önerir.
    const options = await generateAuthenticationOptions({ rpID: input.rpId, userVerification: "required" });
    return { options: options as unknown as Row, challenge: options.challenge };
  }

  async verifyAuthentication(input: {
    response: unknown;
    expectedChallenge: string;
    expectedOrigin: string;
    expectedRpId: string;
    credential: { credentialId: string; publicKey: Uint8Array; counter: number; transports: string[] };
  }) {
    try {
      const sonuc = await verifyAuthenticationResponse({
        response: input.response as AuthenticationResponseJSON,
        expectedChallenge: input.expectedChallenge,
        expectedOrigin: input.expectedOrigin,
        expectedRPID: input.expectedRpId,
        requireUserVerification: true,
        credential: {
          id: input.credential.credentialId,
          publicKey: input.credential.publicKey as Uint8Array<ArrayBuffer>,
          counter: input.credential.counter,
          transports: input.credential.transports as AuthenticatorTransportFuture[]
        }
      });
      return sonuc.verified ? { newCounter: sonuc.authenticationInfo.newCounter } : null;
    } catch {
      return null;
    }
  }

  credentialIdOf(response: unknown): string | null {
    const id = (response as { id?: unknown } | null)?.id;
    return typeof id === "string" && /^[A-Za-z0-9_-]{16,1024}$/.test(id) ? id : null;
  }
}
