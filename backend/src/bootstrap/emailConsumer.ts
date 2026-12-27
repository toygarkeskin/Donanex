"use strict";

import type { Logger, Row, Services } from "../application/shared/contracts";
import type { AppConfig } from "../config/env";
import type { BrokerMessage, RabbitMqBroker } from "../infrastructure/messaging/RabbitMqBroker";
import { EMAIL_QUEUE } from "../infrastructure/messaging/queues";

import type { QueryBus } from "../application/shared/cqrs/bus";
import type { UseCaseContext } from "../application/shared/authorize";

import { IsEmailMutedQuery } from "../application/notifications";
import { renderEmail } from "../infrastructure/mail/templates";
import { maskEmail } from "../infrastructure/logging/maskEmail";

const QUEUE = EMAIL_QUEUE;
const PATTERNS = ["user.*", "order.*", "return.*", "warranty.*", "store.*", "support.*", "product.*"];

/**
 * Tek olayın e-postası: şablon, alıcı ve kişinin bildirim tercihi.
 * Testler de bu işlevi çağırır; kural iki yerde ayrı yazılmasın.
 *
 * @returns gönderilecek bir şey yoksa "yok"
 */
export async function sendEventEmail(
  type: string,
  data: Row,
  { mailer, queries, publicUrl }: { mailer: Services["mailer"]; queries: QueryBus<UseCaseContext>; publicUrl: string }
): Promise<"yok" | "gitti" | "gitmedi"> {
  const email = renderEmail(type, data, { publicUrl });
  const recipient = data.email as string | undefined;
  if (!email || !recipient) return "yok";

  // Paket olayı tek türde gelir; tercih ise duruma göre ayrılır (iptal ve iade kapatılamaz).
  const kind = type === "order.package_status_changed" ? `order.package_${String(data.status)}` : type;
  const { muted } = await queries.ask<{ muted: boolean }>(new IsEmailMutedQuery({ email: recipient, kind }));
  if (muted) return "yok";

  return (await mailer.send({ to: recipient, ...email })) ? "gitti" : "gitmedi";
}

/**
 * Kuyruktan gelen olayları e-postaya çevirir.
 *
 * E-posta gönderimi isteğin kritik yolundan çıkarılmıştır: müşteri siparişini
 * verdiğinde SMTP'nin yavaşlığı ya da arızası onu bekletmez. Gönderim
 * başarısız olursa mesaj ölü mektup kuyruğuna düşer ve kaybolmaz.
 */
export function startEmailConsumer({
  broker,
  mailer,
  queries,
  config,
  logger,
  transientStore
}: {
  broker: RabbitMqBroker;
  mailer: Services["mailer"];
  queries: QueryBus<UseCaseContext>;
  config: AppConfig;
  logger: Logger;
  transientStore?: Services["transientStore"];
}): Promise<void> {
  return broker.subscribe(QUEUE, PATTERNS, async ({ type, payload }: BrokerMessage) => {
    const govde = payload as Row;
    const data = (govde.payload ?? govde) as Row;
    const anahtar = govde.id ? `mail:${String(govde.id)}` : null;
    if (anahtar && (await transientStore?.get(anahtar))) return;
    const sonuc = await sendEventEmail(type, data, { mailer, queries, publicUrl: config.publicUrl });
    if (sonuc === "yok") return; // E-postası olmayan ya da alıcının kapattığı olay.
    if (sonuc === "gitmedi") throw new Error(`E-posta gönderilemedi: ${type}`);

    if (anahtar) await transientStore?.set(anahtar, true, 7 * 24 * 60 * 60);
    logger.info("Olay e-postaya dönüştürüldü: {EventType}", { EventType: type, Recipient: maskEmail(String(data.email)) });
  });
}

export { QUEUE };
