// 输入：键盘 + 鼠标（世界坐标由渲染层换算后写入）
export class Input {
  readonly keys = new Set<string>();
  readonly pressed = new Set<string>();
  mouseX = 0;
  mouseY = 300;
  mouseDown = false;
  mousePressed = false;
  mouseReleased = false;
  hasMouse = false;
  px = 0;
  py = 0;
  private blocked = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab']);
  private onKeyDown = (e: KeyboardEvent) => {
    const k = e.code;
    if (this.blocked.has(k)) e.preventDefault();
    if (!this.keys.has(k)) this.pressed.add(k);
    this.keys.add(k);
  };
  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };
  private onMove = (e: PointerEvent) => {
    this.px = e.clientX;
    this.py = e.clientY;
    this.hasMouse = true;
  };
  private onDown = (e: PointerEvent) => {
    if (e.button === 0) {
      this.mouseDown = true;
      this.mousePressed = true;
    }
  };
  private onUp = (e: PointerEvent) => {
    if (e.button === 0) {
      this.mouseDown = false;
      this.mouseReleased = true;
    }
  };
  private onBlur = () => {
    this.keys.clear();
    this.mouseDown = false;
  };

  attach(target: HTMLElement): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    target.addEventListener('pointermove', this.onMove);
    target.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointerup', this.onUp);
  }

  isDown(...codes: string[]): boolean {
    for (const c of codes) if (this.keys.has(c)) return true;
    return false;
  }
  wasPressed(...codes: string[]): boolean {
    for (const c of codes) if (this.pressed.has(c)) return true;
    return false;
  }
  axis(): { x: number; y: number } {
    let x = 0, y = 0;
    if (this.isDown('KeyA', 'ArrowLeft')) x -= 1;
    if (this.isDown('KeyD', 'ArrowRight')) x += 1;
    if (this.isDown('KeyW', 'ArrowUp')) y += 1;
    if (this.isDown('KeyS', 'ArrowDown')) y -= 1;
    if (x !== 0 && y !== 0) {
      x *= Math.SQRT1_2;
      y *= Math.SQRT1_2;
    }
    return { x, y };
  }
  endFrame(): void {
    this.pressed.clear();
    this.mousePressed = false;
    this.mouseReleased = false;
  }
}
