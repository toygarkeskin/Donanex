"use strict";

/**
 * Sistemin yöneticinin bilmesi gereken sorunları. "Sistem" sayfası ile yönetici uyarısı
 * AYNI kuralı kullanır: sayfada görünen sorun ile gönderilen uyarı ayrışmasın.
 */
export const BACKUP_JOB = "backup";
/** Bekleyen en eski olay bu süreyi aşarsa kuyruk ya da worker çalışmıyor demektir. */
export const OUTBOX_STALE_SECONDS = 300;
/** Art arda bu kadar başarısızlık geçici sayılmaz. */
export const JOB_FAILURE_LIMIT = 3;

export const JOB_LABELS: Record<string, string> = {
  [BACKUP_JOB]: "Yedekleme",
  "expire-unpaid-orders": "Ödenmeyen siparişleri kapatma",
  "provider-refunds": "Para iadelerini iletme",
  "approve-payouts": "Hakediş onayı",
  "favorite-alerts": "Favori bildirimleri",
  "purge-expired-tokens": "Süresi dolan jetonları silme",
  "purge-expired-accounts": "Saklama süresi dolan kayıtları imha",
  "purge-transient-entries": "Geçici kayıtları silme",
  "purge-abandoned-carts": "Terk edilen sepetleri silme"
};

export interface JobRun {
  readonly name: string;
  readonly everyMinutes: number;
  /** Son başarının üstünden geçen dakika; hiç başarmadıysa ilk kayıttan beri geçen süre. */
  readonly minutesSinceSuccess: number;
  readonly neverSucceeded: boolean;
  readonly consecutiveFailures: number;
  readonly lastError: string | null;
}

export interface QueueState {
  readonly name: string;
  readonly label: string;
  readonly waiting: number;
  readonly consumers: number;
  readonly failed: number;
}

export interface OperationsFacts {
  /** null: ölçülemedi (Redis kapalı); "worker durdu" denmez. */
  readonly workerAlive: boolean | null;
  readonly outboxOldestSeconds: number;
  /** null: kuyruk sunucusuna ulaşılamadı. */
  readonly queues: readonly QueueState[] | null;
  readonly jobs: readonly JobRun[];
}

export interface OperationsProblem {
  /** Kısa ve sabit: aynı sorun günde bir kez bildirilir (source_event_id 40 karakter). */
  readonly code: string;
  readonly title: string;
  readonly detail: string;
}

export const jobLabel = (name: string): string => JOB_LABELS[name] ?? name;

/** Beklenen aralığın iki katı ve 15 dakika pay: tek atlanan tur uyarı üretmez. */
export const isJobStale = (job: JobRun): boolean => job.minutesSinceSuccess > job.everyMinutes * 2 + 15;

export function findProblems(facts: OperationsFacts): OperationsProblem[] {
  const sorunlar: OperationsProblem[] = [];
  const ekle = (code: string, title: string, detail: string) => sorunlar.push({ code, title, detail });

  if (facts.workerAlive === false) {
    ekle("worker", "Arka plan servisi yanıt vermiyor", "E-posta, bildirim, iade ve hakediş işleri durmuş olabilir.");
  }
  if (facts.queues === null) ekle("rabbit", "Kuyruk sunucusuna ulaşılamıyor", "Olaylar kaybolmaz; kuyruk dönene kadar bekler.");
  if (facts.outboxOldestSeconds > OUTBOX_STALE_SECONDS) {
    ekle("outbox", "Olaylar gönderilemiyor", `En eski olay ${Math.round(facts.outboxOldestSeconds / 60)} dakikadır bekliyor.`);
  }
  for (const q of facts.queues ?? []) {
    if (q.failed > 0) ekle(`dlq:${q.name}`.slice(0, 29), `${q.label}: işlenemeyen mesaj var`, `${q.failed} mesaj yeniden denenmeyi bekliyor.`);
  }

  // Worker durduysa bütün işler gecikir; tek neden için tek uyarı yeter. Yedek ayrı bir servistir.
  const isler = facts.jobs.filter((job) => job.name === BACKUP_JOB || facts.workerAlive !== false);
  for (const job of isler) {
    const gecikti = isJobStale(job);
    if (!gecikti && job.consecutiveFailures < JOB_FAILURE_LIMIT) continue;
    ekle(
      `job:${job.name}`.slice(0, 29),
      job.name === BACKUP_JOB ? "Yedek alınamıyor" : `Bakım işi çalışmıyor: ${jobLabel(job.name)}`,
      job.lastError ?? `Son başarının üstünden ${Math.round(job.minutesSinceSuccess / 60)} saat geçti.`
    );
  }
  return sorunlar;
}
