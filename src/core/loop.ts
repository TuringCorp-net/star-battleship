// 固定步长主循环：物理 120Hz，渲染每个 rAF；支持顿帧
export class Loop {
  private acc = 0;
  private last = 0;
  private raf = 0;
  private running = false;
  private freeze = 0;

  constructor(
    private readonly fixed: (dt: number) => void,
    private readonly render: (alpha: number, realDt: number) => void,
    private readonly step = 1 / 120,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now() / 1000;
    const frame = (now: number) => {
      if (!this.running) return;
      const t = now / 1000;
      let dt = Math.min(0.1, t - this.last);
      this.last = t;
      if (this.freeze > 0) {
        this.freeze -= dt;
        dt = 0;
      }
      this.acc += dt;
      let guard = 0;
      while (this.acc >= this.step && guard++ < 8) {
        this.fixed(this.step);
        this.acc -= this.step;
      }
      this.render(this.acc / this.step, dt);
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  addFreeze(seconds: number): void {
    this.freeze = Math.max(this.freeze, seconds);
  }
}
