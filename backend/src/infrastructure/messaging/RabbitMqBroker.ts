"use strict";

import amqplib, { type ChannelModel, type ConfirmChannel, type ConsumeMessage } from "amqplib";

import type { Logger } from "../../application/shared/contracts";
import { failedQueueOf } from "./queues";

export const EXCHANGE = "donanex.events";

/** Kuyruktan gelen mesajın tüketiciye verilen hali. */
export interface BrokerMessage {
  readonly type: string;
  readonly payload: unknown;
}

/** Testlerde kısaltılabilen süreler; üretimde varsayılanlar kullanılır. */
export interface BrokerOptions {
  readonly reconnectMs?: number;
  readonly retryDelayMs?: number;
  readonly maxRetries?: number;
  /** Mesaj ölü mektup kuyruğuna alınınca çağrılır (hata kaydı için). */
  readonly onDeadLetter?: (info: { queue: string; type: string; reason: string }) => void;
}

type Handler = (message: BrokerMessage) => Promise<unknown>;
interface Subscription {
  readonly queue: string;
  readonly patterns: readonly string[];
  readonly handler: Handler;
}

const RETRY_HEADER = "x-deneme";

/**
 * RabbitMQ bağlantısı ve topic exchange.
 *
 * Olaylar doğrudan kuyruğa değil, outbox üzerinden buraya gelir; bu yüzden
 * kuyruk geçici olarak erişilemez olsa bile hiçbir olay kaybolmaz, yalnızca
 * gecikir.
 *
 * Dayanıklılık:
 *  - Yayın onaylı kanaldan yapılır: broker mesajı almadan "yayınlandı" denmez.
 *  - Bağlantı kopunca başarılana kadar yeniden denenir ve abonelikler geri kurulur.
 *  - İşlenemeyen mesaj gecikmeli olarak birkaç kez yeniden denenir, sonra
 *    ölü mektup kuyruğuna (`<kuyruk>.failed`) gider.
 */
export class RabbitMqBroker {
  private readonly url: string;
  private readonly logger: Partial<Logger>;
  private readonly reconnectMs: number;
  private readonly retryDelayMs: number;
  private readonly maxRetries: number;
  private readonly onDeadLetter: BrokerOptions["onDeadLetter"];
  private readonly subscriptions: Subscription[] = [];
  private connection: ChannelModel | null = null;
  private channel: ConfirmChannel | null = null;
  private opening: Promise<ConfirmChannel> | null = null;
  /** Kasıtlı kapanışta yeniden bağlanma denenmesin. */
  private closing = false;

  constructor(url: string, logger: Partial<Logger> = console, options: BrokerOptions = {}) {
    this.url = url;
    this.logger = logger;
    this.reconnectMs = options.reconnectMs ?? 3000;
    this.retryDelayMs = options.retryDelayMs ?? 30_000;
    this.maxRetries = options.maxRetries ?? 5;
    this.onDeadLetter = options.onDeadLetter;
  }

  async connect(): Promise<ConfirmChannel> {
    if (this.channel) return this.channel;
    // Eşzamanlı çağrılar tek bağlantı açsın.
    this.opening ??= this.open().finally(() => {
      this.opening = null;
    });
    return this.opening;
  }

  private async open(): Promise<ConfirmChannel> {
    const connection = await amqplib.connect(this.url);
    connection.on("error", (error: Error) =>
      this.logger.warn?.("RabbitMQ bağlantı hatası: {Reason}", { Reason: error.message })
    );
    connection.on("close", () => {
      // Kurulumu yarım kalan bağlantının kapanışı yeni bir deneme zinciri başlatmaz.
      if (this.connection !== connection) return;
      this.channel = null;
      this.connection = null;
      this.reconnectLater();
    });
    try {
      return await this.setUp(connection);
    } catch (error) {
      await connection.close().catch(() => {});
      throw error;
    }
  }

  private async setUp(connection: ChannelModel): Promise<ConfirmChannel> {
    const channel = await connection.createConfirmChannel();
    await channel.assertExchange(EXCHANGE, "topic", { durable: true });
    // Kanal tek başına kapanırsa (ör. kuyruk hatası) bağlantıyla birlikte yenilenir.
    channel.on("error", (error: Error) => this.logger.warn?.("RabbitMQ kanal hatası: {Reason}", { Reason: error.message }));
    channel.on("close", () => {
      if (this.channel !== channel) return;
      this.channel = null;
      connection.close().catch(() => {});
    });
    for (const abonelik of this.subscriptions) await this.consume(channel, abonelik);

    this.connection = connection;
    this.channel = channel;
    return channel;
  }

  private reconnectLater(): void {
    if (this.closing) return;
    setTimeout(() => {
      if (this.closing) return;
      this.connect().catch(() => this.reconnectLater());
    }, this.reconnectMs);
  }

  /** Kalıcı (persistent) yayın; broker onaylamadan dönmez, onaylamazsa fırlatır. */
  async publish(type: string, payload: unknown): Promise<boolean> {
    const channel = await this.connect();
    channel.publish(EXCHANGE, type, Buffer.from(JSON.stringify(payload)), {
      contentType: "application/json",
      persistent: true,
      timestamp: Date.now(),
      type
    });
    await channel.waitForConfirms();
    return true;
  }

  /**
   * @param queue    dayanıklı kuyruk adı
   * @param patterns bağlanacak yönlendirme desenleri (ör. "order.*")
   * @param handler  mesajı işleyen fonksiyon; fırlatırsa mesaj gecikmeli
   *                 yeniden denenir, hakkı bitince ölü mektup kuyruğuna gider
   */
  async subscribe(queue: string, patterns: readonly string[], handler: Handler): Promise<void> {
    const channel = await this.connect();
    const abonelik = { queue, patterns, handler };
    await this.consume(channel, abonelik);
    this.subscriptions.push(abonelik);
  }

  private async consume(channel: ConfirmChannel, { queue, patterns, handler }: Subscription): Promise<void> {
    await channel.assertQueue(queue, {
      durable: true,
      deadLetterExchange: `${EXCHANGE}.dlx`
    });
    await channel.assertExchange(`${EXCHANGE}.dlx`, "topic", { durable: true });
    const hatali = failedQueueOf(queue);
    await channel.assertQueue(hatali, { durable: true });
    /*
     * Eski kurulumda her ".failed" kuyruğu ortak ölü mektup exchange'ine "#" ile bağlıydı: bir kuyruğun
     * hatası bütün ".failed" kuyruklarına düşüyordu. Artık mesaj doğrudan kendi kuyruğuna yazılır;
     * eski bağ varsa kaldırılır (yoksa etkisizdir). Kuyruk ayarı değiştirilemediği için exchange durur.
     */
    await channel.unbindQueue(hatali, `${EXCHANGE}.dlx`, "#");
    // Bekleme kuyruğu: süre dolunca mesaj varsayılan exchange ile asıl kuyruğa döner.
    await channel.assertQueue(`${queue}.retry`, {
      durable: true,
      deadLetterExchange: "",
      deadLetterRoutingKey: queue
    });

    for (const pattern of patterns) await channel.bindQueue(queue, EXCHANGE, pattern);
    await channel.prefetch(10);

    await channel.consume(queue, async (message: ConsumeMessage | null) => {
      if (!message) return;
      const type = message.properties.type || message.fields.routingKey;
      try {
        await handler({ type, payload: JSON.parse(message.content.toString("utf8")) });
        channel.ack(message);
      } catch (error) {
        const mesaj = error instanceof Error ? error.message : String(error);
        const deneme = Number(message.properties.headers?.[RETRY_HEADER] ?? 0);
        this.logger.error?.("Kuyruk mesajı işlenemedi: {Reason}", {
          Reason: mesaj,
          Queue: queue,
          RoutingKey: type,
          Attempt: deneme + 1
        });
        try {
          if (deneme >= this.maxRetries) {
            // Sonsuz döngüye girmesin: kendi ölü mektup kuyruğuna alınır, "Sistem" sayfasından yeniden denenir.
            channel.sendToQueue(hatali, message.content, { persistent: true, contentType: "application/json", type });
            await channel.waitForConfirms();
            channel.ack(message);
            this.onDeadLetter?.({ queue, type, reason: mesaj });
            return;
          }
          channel.sendToQueue(`${queue}.retry`, message.content, {
            persistent: true,
            type,
            expiration: String(this.retryDelayMs),
            headers: { [RETRY_HEADER]: deneme + 1 }
          });
          // Kopya broker'a ulaşmadan asıl mesaj onaylanmaz.
          await channel.waitForConfirms();
          channel.ack(message);
        } catch {
          // Kanal kapandıysa onaylanmamış mesajı broker yeniden teslim eder.
        }
      }
    });
  }

  async close(): Promise<void> {
    this.closing = true;
    try {
      if (this.channel) await this.channel.close();
      if (this.connection) await this.connection.close();
    } catch {
      /* kapanırken hata önemsiz */
    }
  }
}
