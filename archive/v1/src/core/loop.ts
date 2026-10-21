// 游戏主循环：固定时间步 + timeScale（慢动作支持）
export class GameLoop {
  private raf = 0;
  private last = 0;
  private acc = 0;
  private running = false;
  timeScale = 1;
  /** 累计游戏时间（秒，受 timeScale 影响） */
  elapsed = 0;
  private updateFn: (dt: number) => void;

  constructor(updateFn: (dt: number) => void) {
    this.updateFn = updateFn;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const tick = (now: number) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(tick);
      let dt = Math.min((now - this.last) / 1000, 0.1);
      this.last = now;
      dt *= this.timeScale;
      this.acc += dt;
      // 固定步长 1/120s，最多累积 0.25s
      const STEP = 1 / 120;
      let steps = 0;
      while (this.acc >= STEP && steps < 30) {
        this.updateFn(STEP);
        this.elapsed += STEP;
        this.acc -= STEP;
        steps++;
      }
      if (steps >= 30) this.acc = 0;
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }
}
