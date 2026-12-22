const BEAT_MS = 1000;
const WINDOW_MS = 10_000;

/**
 * Whether this process's timers still run. A server up for days can lose them (Bun, after the machine slept): it
 * still answers requests, but nothing that goes by the clock moves, the Factory first. The beats of the last ten
 * seconds are counted, not only the latest one: on a frozen server the request asking may well set one off.
 */
export class TimerPulse {
  private beats: number[] = [];
  private readonly since: number;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly now: () => number = Date.now) { this.since = now(); }

  start(): void {
    this.timer ??= setInterval(() => this.beat(), BEAT_MS);
    this.timer.unref?.();
  }
  stop(): void { if (this.timer) clearInterval(this.timer); this.timer = null; }

  beat(): void { this.beats = [...this.beats.filter((t) => t > this.now() - WINDOW_MS), this.now()]; }

  frozen(): boolean {
    const from = this.now() - WINDOW_MS;
    return this.since <= from && this.beats.filter((t) => t > from).length < WINDOW_MS / BEAT_MS / 2;
  }
}
