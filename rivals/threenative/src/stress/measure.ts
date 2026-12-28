export interface IFrameInput {
  readonly endMs: number;
  /** Renderer frame id (`raw.info.frame`) the GPU sample's `frame` refers to. */
  readonly frameId: number;
  /** True only when this frame reached the display. */
  readonly presented: boolean;
  readonly cpuMs: number;
}

export interface IMeasureRow {
  readonly frameId: number;
  readonly frameTime: number;
  readonly cpuTime: number;
  gpuTime: number | null;
}

export interface IRecorderOptions {
  readonly startMs: number;
  readonly settleMs: number;
  readonly profileMs: number;
  readonly maxFlushFrames?: number;
}

export class FrameRecorder {
  phase: "settle" | "profile" | "flush" = "settle";
  readonly rows: IMeasureRow[] = [];
  #prevPresentedEnd: number | undefined;
  #profileStartMs = 0;
  #flushFrames = 0;
  #maxFlushFrames: number;
  #settleMs: number;
  #profileMs: number;
  #startMs: number;
  #pendingGpu = new Map<number, number>();
  #seenGpuFrames = new Set<number>();
  #closed = false;
  readonly #byFrame = new Map<number, IMeasureRow>();

  constructor(options: IRecorderOptions) {
    this.#startMs = options.startMs;
    this.#settleMs = options.settleMs;
    this.#profileMs = options.profileMs;
    this.#maxFlushFrames = options.maxFlushFrames ?? 120;
  }

  get pendingGpuCount(): number {
    return this.#pendingGpu.size;
  }

  get unresolvedGpuCount(): number {
    let count = 0;
    for (const row of this.rows) if (row.gpuTime === null) count += 1;
    return count;
  }

  get done(): boolean {
    if (!this.#closed) {
      const ready =
        this.#flushFrames >= 1 &&
        ((this.rows.length > 0 && this.unresolvedGpuCount === 0) ||
          this.#flushFrames > this.#maxFlushFrames);
      if (ready) this.#closed = true;
    }
    return this.#closed;
  }

  noteFrame(input: IFrameInput): void {
    if (this.#closed || !input.presented) return;
    if (this.phase === "settle") {
      this.#prevPresentedEnd = input.endMs;
      if (input.endMs - this.#startMs >= this.#settleMs) {
        this.phase = "profile";
        this.#profileStartMs = input.endMs;
      }
      return;
    }
    if (this.phase === "profile") {
      const frameTime =
        this.#prevPresentedEnd === undefined ? input.cpuMs : input.endMs - this.#prevPresentedEnd;
      this.#prevPresentedEnd = input.endMs;
      const row: IMeasureRow = {
        frameId: input.frameId,
        frameTime,
        cpuTime: input.cpuMs,
        gpuTime: this.#pendingGpu.get(input.frameId) ?? null,
      };
      if (row.gpuTime !== null) this.#pendingGpu.delete(input.frameId);
      for (const pending of this.#pendingGpu.keys()) {
        if (pending < input.frameId) this.#pendingGpu.delete(pending);
      }
      this.rows.push(row);
      this.#byFrame.set(input.frameId, row);
      if (input.endMs - this.#profileStartMs >= this.#profileMs) {
        this.phase = "flush";
        this.#flushFrames = 0;
      }
      return;
    }
    this.#flushFrames += 1;
  }

  noteGpuSample(sample: { readonly frame: number; readonly ms: number }): void {
    if (!Number.isFinite(sample.ms) || sample.ms < 0) return;
    if (!Number.isInteger(sample.frame) || this.#seenGpuFrames.has(sample.frame)) return;
    this.#seenGpuFrames.add(sample.frame);
    const row = this.#byFrame.get(sample.frame);
    if (row === undefined) {
      this.#pendingGpu.set(sample.frame, sample.ms);
      return;
    }
    if (row.gpuTime === null) row.gpuTime = sample.ms;
  }
}

export interface IStressMeta {
  readonly built: Record<string, number>;
  readonly randomState: number;
  readonly adapter: string;
  readonly viewport: string;
  readonly shadow: { readonly requested: string; readonly error: string | null; readonly setting: string };
}

export function formatCsv(rows: readonly IMeasureRow[]): string {
  let csv = "FrameTime,CpuTime,GPUTime\n";
  for (const row of rows) {
    csv += `${row.frameTime.toFixed(4)},${row.cpuTime.toFixed(4)},${(row.gpuTime ?? 0).toFixed(4)}\n`;
  }
  return csv;
}

export function formatMeta(meta: IStressMeta): IStressMeta {
  return meta;
}

export function resultLines(rows: readonly IMeasureRow[], meta: IStressMeta): string[] {
  const lines = rows.map(
    (row) =>
      `STRESS_ROW ${row.frameTime.toFixed(6)} ${row.cpuTime.toFixed(6)} ${(row.gpuTime ?? 0).toFixed(6)}`,
  );
  lines.push(`STRESS_META ${JSON.stringify(meta)}`);
  return lines;
}
