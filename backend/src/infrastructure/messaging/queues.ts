"use strict";

/** Worker'ın dinlediği kuyruklar. "Sistem" sayfası da bu listeyi gösterir. */
export const EMAIL_QUEUE = "donanex.email";
export const NOTIFICATION_QUEUE = "donanex.notifications";

export const QUEUES = Object.freeze([
  Object.freeze({ name: EMAIL_QUEUE, label: "E-posta kuyruğu" }),
  Object.freeze({ name: NOTIFICATION_QUEUE, label: "Bildirim kuyruğu" })
]);

/** İşlenemeyen mesajların beklediği kuyruk. */
export const failedQueueOf = (queue: string): string => `${queue}.failed`;
