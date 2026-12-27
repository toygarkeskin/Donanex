"use strict";

import amqplib, { type ConfirmChannel } from "amqplib";

import type { QueueMonitor } from "../../application/shared/contracts";
import type { QueueState } from "../../domain/system/OperationsHealth";
import { QUEUES, failedQueueOf } from "./queues";

/** Tek istekte en çok bu kadar mesaj geri alınır; kalanı için düğmeye yeniden basılır. */
const REQUEUE_LIMIT = 500;

/**
 * Kuyruk sayıları ve ölü mektupların yeniden denenmesi. API kuyruğa sürekli bağlı değildir:
 * bağlantı yalnız yönetici sayfayı açtığında ya da denetim çalıştığında kurulur ve kapanır.
 */
export class RabbitMqQueueMonitor implements QueueMonitor {
  private readonly url: string;
  private readonly queues: readonly { name: string; label: string }[];

  constructor(url: string, queues: readonly { name: string; label: string }[] = QUEUES) {
    this.url = url;
    this.queues = queues;
  }

  has(queue: string): boolean {
    return this.queues.some((q) => q.name === queue);
  }

  inspect(): Promise<QueueState[]> {
    return this.withChannel(async (channel) => {
      const sonuc: QueueState[] = [];
      for (const { name, label } of this.queues) {
        const ana = await channel.checkQueue(name);
        const hatali = await channel.checkQueue(failedQueueOf(name));
        sonuc.push({ name, label, waiting: ana.messageCount, consumers: ana.consumerCount, failed: hatali.messageCount });
      }
      return sonuc;
    });
  }

  /** Mesaj, kopyası asıl kuyruğa ulaştığı onaylanmadan silinmez. */
  requeueFailed(queue: string): Promise<number> {
    return this.withChannel(async (channel) => {
      const kaynak = failedQueueOf(queue);
      // Sayı baştan alınır: yeniden başarısız olan mesaj aynı turda dönüp durmasın.
      const adet = Math.min((await channel.checkQueue(kaynak)).messageCount, REQUEUE_LIMIT);
      let tasinan = 0;
      for (; tasinan < adet; tasinan++) {
        const mesaj = await channel.get(kaynak, { noAck: false });
        if (!mesaj) break;
        channel.sendToQueue(queue, mesaj.content, {
          persistent: true,
          contentType: "application/json",
          type: mesaj.properties.type || mesaj.fields.routingKey
        });
        await channel.waitForConfirms();
        channel.ack(mesaj);
      }
      return tasinan;
    });
  }

  private async withChannel<T>(is: (channel: ConfirmChannel) => Promise<T>): Promise<T> {
    if (!this.url) throw new Error("Kuyruk adresi tanımlı değil.");
    const connection = await amqplib.connect(this.url, { timeout: 3000 });
    // Dinleyicisi olmayan "error" olayı süreci düşürür; hata zaten çağrıdan fırlıyor.
    connection.on("error", () => {});
    try {
      const channel = await connection.createConfirmChannel();
      channel.on("error", () => {});
      const sonuc = await is(channel);
      await channel.close();
      return sonuc;
    } finally {
      await connection.close().catch(() => {});
    }
  }
}
