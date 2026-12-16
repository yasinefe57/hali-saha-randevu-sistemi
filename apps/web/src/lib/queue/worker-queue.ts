export type JobType = "NOTIFICATION_DISPATCH" | "REPORT_EXPORT" | "WAITLIST_FANOUT";

export interface QueueJob<TPayload = unknown> {
  id: string;
  type: JobType;
  payload: TPayload;
  attempts: number;
  maxAttempts: number;
  createdAt: number;
}

export interface WorkerQueueOptions {
  concurrency?: number;
  maxAttempts?: number;
}

/**
 * Bildirim, rapor ve ağır işleri ana istek döngüsünden ayıran
 * concurrency kontrollü worker kuyruğu.
 */
export class WorkerQueue {
  private queue: QueueJob[] = [];
  private activeCount = 0;
  private available = true;
  private readonly concurrency: number;
  private readonly maxAttempts: number;
  private handlers = new Map<JobType, (payload: unknown) => Promise<void>>();
  public deadLetterQueue: QueueJob[] = [];
  public processedCount = 0;

  constructor(options: WorkerQueueOptions = {}) {
    this.concurrency = Math.max(1, options.concurrency ?? Number(process.env["WORKER_CONCURRENCY"] || 5));
    this.maxAttempts = Math.max(1, options.maxAttempts ?? 3);
  }

  setAvailable(isAvailable: boolean): void {
    this.available = isAvailable;
  }

  registerHandler<T>(type: JobType, handler: (payload: T) => Promise<void>): void {
    this.handlers.set(type, handler as (payload: unknown) => Promise<void>);
  }

  async enqueue<T>(type: JobType, payload: T): Promise<{ enqueued: boolean; jobId: string }> {
    const jobId = `${type}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    if (!this.available) {
      return { enqueued: false, jobId };
    }
    this.queue.push({
      id: jobId,
      type,
      payload,
      attempts: 0,
      maxAttempts: this.maxAttempts,
      createdAt: Date.now(),
    });
    void this.drain();
    return { enqueued: true, jobId };
  }

  async drain(): Promise<void> {
    while (this.activeCount < this.concurrency && this.queue.length > 0) {
      const job = this.queue.shift();
      if (!job) break;
      this.activeCount++;
      this.processJob(job).finally(() => {
        this.activeCount--;
        if (this.queue.length > 0) {
          void this.drain();
        }
      });
    }
  }

  private async processJob(job: QueueJob): Promise<void> {
    const handler = this.handlers.get(job.type);
    if (!handler) {
      this.deadLetterQueue.push(job);
      return;
    }
    try {
      job.attempts += 1;
      await handler(job.payload);
      this.processedCount += 1;
    } catch {
      if (job.attempts < job.maxAttempts) {
        this.queue.push(job);
      } else {
        this.deadLetterQueue.push(job);
      }
    }
  }

  getStats() {
    return {
      pending: this.queue.length,
      active: this.activeCount,
      concurrency: this.concurrency,
      processed: this.processedCount,
      deadLetter: this.deadLetterQueue.length,
    };
  }
}

export const workerQueue = new WorkerQueue({ concurrency: 5, maxAttempts: 3 });
