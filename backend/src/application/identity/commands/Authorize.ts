"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ValidationError } from "../../../domain/shared/errors";
import {
  GrantTypes,
  assertRedirectUri,
  assertGrantAllowed,
  resolveScope,
  type OAuthClient
} from "../../../domain/identity/OAuthClient";
import { AUTHORIZATION_CODE_TTL_MS } from "../authPolicy";
import type { TransientStore, Clock, IdGenerator, OpaqueTokens, Row, UnitOfWork } from "../../shared/contracts";

/** /oauth/authorize sorgu parametreleri — tarayıcıdan gelir, hiçbirine güvenilmez. */
export interface AuthorizeParams {
  client_id?: unknown;
  redirect_uri?: unknown;
  response_type?: unknown;
  scope?: unknown;
  state?: unknown;
  nonce?: unknown;
  code_challenge?: unknown;
  code_challenge_method?: unknown;
  /** OIDC: "login" açık oturumu yok sayar, kimliği yeniden sorar. */
  prompt?: unknown;
}

/** Giriş beklerken önbellekte saklanan istek. */
export interface PendingAuthRequest {
  readonly clientId: string;
  readonly clientName: string;
  readonly redirectUri: string;
  readonly scope: string;
  readonly state: string | null;
  readonly nonce: string | null;
  readonly codeChallenge: string;
}

export type AuthorizeResult =
  | { outcome: "code"; redirectTo: string }
  | { outcome: "login_required"; authRequestId: string; redirectTo: string };

export class AuthorizeCommand extends Command {
  readonly params: AuthorizeParams;
  readonly ssoToken: string | null;

  constructor(input?: { params?: AuthorizeParams; ssoToken?: string | null }) {
    super();
    this.params = input?.params ?? {};
    this.ssoToken = input?.ssoToken ?? null;
  }
}

/**
 * OAuth 2.1 yetkilendirme adımı (/oauth/authorize).
 *
 *  - response_type yalnızca "code": örtük akış (implicit) desteklenmez.
 *  - PKCE (S256) ZORUNLUDUR; düz metin "plain" yöntemi kabul edilmez.
 *  - redirect_uri TAM eşleşmeyle doğrulanır, açık yönlendirme açığı kapalıdır.
 *
 * Tarayıcıda geçerli bir oturum varsa kod hemen üretilir (sessiz yenileme).
 * Yoksa istek saklanır ve kullanıcı arayüzün giriş sayfasına yönlendirilir;
 * giriş bitince SignIn aynı isteği tamamlar.
 */
export class AuthorizeHandler implements Handler<AuthorizeCommand, AuthorizeResult> {
  private readonly unitOfWork: UnitOfWork;
  private readonly opaqueTokens: OpaqueTokens;
  private readonly transientStore: TransientStore;
  private readonly clock: Clock;
  private readonly ids: IdGenerator;

  constructor({
    unitOfWork,
    opaqueTokens,
    transientStore,
    clock,
    ids
  }: {
    unitOfWork: UnitOfWork;
    opaqueTokens: OpaqueTokens;
    transientStore: TransientStore;
    clock: Clock;
    ids: IdGenerator;
  }) {
    this.unitOfWork = unitOfWork;
    this.opaqueTokens = opaqueTokens;
    this.transientStore = transientStore;
    this.clock = clock;
    this.ids = ids;
  }

  async handle({ params, ssoToken }: AuthorizeCommand): Promise<AuthorizeResult> {
    const client = (await this.unitOfWork.run(({ oauth }) =>
      oauth.findClient(params.client_id as string)
    )) as OAuthClient | null;
    if (!client) throw new ValidationError("client_id tanınmıyor.");

    // redirect_uri doğrulanmadan ASLA o adrese yönlendirme yapılmaz.
    const redirectUri = assertRedirectUri(client, params.redirect_uri);
    assertGrantAllowed(client, GrantTypes.AUTHORIZATION_CODE);

    if (params.response_type !== "code") {
      throw new ValidationError('response_type yalnızca "code" olabilir.');
    }
    if (params.code_challenge_method !== "S256") {
      throw new ValidationError('code_challenge_method "S256" olmalıdır.');
    }
    if (typeof params.code_challenge !== "string" || params.code_challenge.length < 43) {
      throw new ValidationError("code_challenge zorunludur.");
    }

    const scope = resolveScope(client, params.scope);
    const request: PendingAuthRequest = {
      clientId: client.clientId,
      // İstemci adı burada saklanır: giriş sayfası bunu göstermek için
      // veritabanına gitmek zorunda kalmaz (sorgu tarafı yazma tarafına dokunmaz).
      clientName: (client as Row).name,
      redirectUri,
      scope,
      state: typeof params.state === "string" ? params.state.slice(0, 500) : null,
      nonce: typeof params.nonce === "string" ? params.nonce.slice(0, 500) : null,
      codeChallenge: params.code_challenge
    };

    /*
     * OIDC "prompt=login": açık oturum olsa da kimlik yeniden sorulur.
     * Telefon uygulaması bunu her girişte istiyor: (1) misafir sepeti
     * yalnızca parola/kod adımında hesaba taşınıyor, sessiz girişte sepet
     * kayboluyordu; (2) uygulama aynı cihazdaki tarayıcı oturumunu
     * devralmamalı.
     */
    const yenidenSor = typeof params.prompt === "string" && params.prompt.split(" ").includes("login");
    const session = yenidenSor ? null : await this.resolveSession(ssoToken);
    if (session) {
      const code = await this.issueCode(request, session);
      return { outcome: "code", redirectTo: this.buildRedirect(redirectUri, { code, state: request.state }) };
    }

    /*
     * Giriş gerekiyor: isteği sakla ve arayüzün giriş sayfasına gönder.
     *
     * Adres GÖRELİ: kullanıcı hangi adresten geldiyse (localhost, ağ IP'si,
     * tünel) giriş sayfası orada açılıyor. Önceden PUBLIC_URL'e gidiyordu;
     * PUBLIC_URL bir tünel adresiyken tünel ölünce bilgisayardan bile giriş
     * yapılamıyordu ("bağlantı yok"). PKCE doğrulayıcısı da başladığı adresin
     * deposunda; giriş sayfasının aynı adreste kalması bu yüzden de doğru.
     */
    const requestId = this.ids.uuid();
    await this.transientStore.set(`authreq:${requestId}`, request, 15 * 60);
    return {
      outcome: "login_required",
      authRequestId: requestId,
      redirectTo: `/giris?auth=${encodeURIComponent(requestId)}`
    };
  }

  async resolveSession(ssoToken: string | null): Promise<Row | null> {
    if (!ssoToken || !this.opaqueTokens.isWellFormed(ssoToken)) return null;
    return this.unitOfWork.run(({ authSessions }) =>
      authSessions.findActiveByTokenHash(this.opaqueTokens.hash(ssoToken), this.clock.now())
    );
  }

  async issueCode(request: PendingAuthRequest, session: Row): Promise<string> {
    const code = this.opaqueTokens.generate();
    await this.unitOfWork.run(({ oauth }) =>
      oauth.saveAuthorizationCode({
        codeHash: this.opaqueTokens.hash(code),
        clientId: request.clientId,
        userId: session.userId,
        sessionId: session.id,
        redirectUri: request.redirectUri,
        scope: request.scope,
        nonce: request.nonce,
        codeChallenge: request.codeChallenge,
        expiresAt: new Date(this.clock.now().getTime() + AUTHORIZATION_CODE_TTL_MS)
      })
    );
    return code;
  }

  buildRedirect(redirectUri: string, params: Record<string, string | null | undefined>): string {
    const url = new URL(redirectUri);
    for (const [key, value] of Object.entries(params)) {
      if (value !== null && value !== undefined) url.searchParams.set(key, value);
    }
    return url.toString();
  }
}
