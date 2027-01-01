"use strict";

/**
 * Parolasız tanıtım girişinin hesapları.
 *
 * Kimlikler SABİT: bir isteğin demo hesabından geldiği veritabanına bakmadan
 * bilinir. Kural oturuma değil hesaba bağlıdır; bu hesaplara hangi yolla
 * girilirse girilsin salt okunur kalır (DEMO_LOGIN sonradan kapatılsa da).
 *
 * Demo mağazası "askıda" kurulur: vitrinde, aramada ve sepette yer almaz,
 * kimse sipariş veremez. Panelinde bu yüzden gerçek bir müşterinin adı,
 * adresi ya da telefonu hiç bulunmaz.
 */
export const DEMO_CUSTOMER_ID = "d3300000-0000-4000-8000-000000000001";
export const DEMO_STORE_OWNER_ID = "d3300000-0000-4000-8000-000000000002";
export const DEMO_STORE_ID = "d3300000-0000-4000-8000-000000000003";

export type DemoKind = "customer" | "store";

const DEMO_USERS: Readonly<Record<DemoKind, string>> = Object.freeze({
  customer: DEMO_CUSTOMER_ID,
  store: DEMO_STORE_OWNER_ID
});

export const demoUserId = (kind: unknown): string | null =>
  kind === "customer" || kind === "store" ? DEMO_USERS[kind] : null;

export const isDemoUser = (userId: unknown): boolean =>
  userId === DEMO_CUSTOMER_ID || userId === DEMO_STORE_OWNER_ID;