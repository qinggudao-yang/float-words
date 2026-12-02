export interface CameraState {
  cx: number;
  cy: number;
  zoom: number;
  fitZoom: number;
  isMoving: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export class BoardCamera {
  worldW: number;
  worldH: number;
  viewW: number;
  viewH: number;

  cx: number;
  cy: number;
  clz: number;

  tx: number;
  ty: number;
  tlz: number;

  vx = 0;
  vy = 0;
  dragging = false;

  minZoom = 0.30;
  maxZoom = 4.5;

  constructor(worldW: number, worldH: number, viewW: number, viewH: number) {
    this.worldW = worldW;
    this.worldH = worldH;
    this.viewW = Math.max(320, viewW);
    this.viewH = Math.max(240, viewH);

    this.cx = worldW * 0.5;
    this.cy = worldH * 0.5;
    this.tx = this.cx;
    this.ty = this.cy;

    this.updateZoomBounds();
    this.clz = 0;
    this.tlz = 0;
  }

  get fitZoom(): number {
    const fx = (this.viewW * 0.88) / this.worldW;
    const fy = (this.viewH * 0.84) / this.worldH;
    return Math.min(1.0, Math.max(0.32, Math.min(fx, fy)));
  }

  private updateZoomBounds(): void {
    this.minZoom = Math.min(0.45, Math.max(0.28, this.fitZoom * 0.88));
    this.maxZoom = 4.5;
  }

  resize(viewW: number, viewH: number, worldW = this.worldW, worldH = this.worldH): void {
    this.viewW = Math.max(320, viewW);
    this.viewH = Math.max(240, viewH);
    this.worldW = worldW;
    this.worldH = worldH;
    this.updateZoomBounds();
    this.tlz = clamp(this.tlz, Math.log(this.minZoom), Math.log(this.maxZoom));
    this.clz = clamp(this.clz, Math.log(this.minZoom), Math.log(this.maxZoom));
    this.clampTargets(false);
  }

  private clampTargets(softPull: boolean): void {
    const padX = Math.max(80, this.worldW * 0.04);
    const padY = Math.max(70, this.worldH * 0.04);
    const minX = -padX * 0.2;
    const maxX = this.worldW + padX * 0.2;
    const minY = -padY * 0.2;
    const maxY = this.worldH + padY * 0.2;

    if (softPull) {
      if (this.tx < minX) this.tx += (minX - this.tx) * 0.28;
      if (this.tx > maxX) this.tx += (maxX - this.tx) * 0.28;
      if (this.ty < minY) this.ty += (minY - this.ty) * 0.28;
      if (this.ty > maxY) this.ty += (maxY - this.ty) * 0.28;
    } else {
      this.tx = clamp(this.tx, minX, maxX);
      this.ty = clamp(this.ty, minY, maxY);
    }
  }

  step(dtSec: number): CameraState {
    const dt = clamp(dtSec, 0.001, 0.05);

    if (!this.dragging) {
      if (Math.hypot(this.vx, this.vy) > 4) {
        this.tx += this.vx * dt;
        this.ty += this.vy * dt;
        const decay = Math.exp(-dt * 7.6);
        this.vx *= decay;
        this.vy *= decay;
      } else {
        this.vx = 0;
        this.vy = 0;
      }
      this.clampTargets(true);
    }

    const kPos = this.dragging ? 1 - Math.exp(-dt / 0.02) : 1 - Math.exp(-dt / 0.082);
    const kZoom = 1 - Math.exp(-dt / 0.082);

    const dx = this.tx - this.cx;
    const dy = this.ty - this.cy;
    const dlz = this.tlz - this.clz;

    this.cx += dx * kPos;
    this.cy += dy * kPos;
    this.clz += dlz * kZoom;

    const isMoving =
      this.dragging ||
      Math.abs(dx) > 0.35 ||
      Math.abs(dy) > 0.35 ||
      Math.abs(dlz) > 0.002 ||
      Math.hypot(this.vx, this.vy) > 4;

    if (!isMoving) {
      this.cx = this.tx;
      this.cy = this.ty;
      this.clz = this.tlz;
    }

    return {
      cx: this.cx,
      cy: this.cy,
      zoom: Math.exp(this.clz),
      fitZoom: this.fitZoom,
      isMoving,
    };
  }

  beginDrag(): void {
    this.dragging = true;
    this.vx = 0;
    this.vy = 0;
  }

  dragBy(dxScreen: number, dyScreen: number, dtSec: number): void {
    const z = Math.exp(this.clz);
    let dxWorld = -dxScreen / z;
    let dyWorld = -dyScreen / z;

    if ((this.tx < 0 && dxWorld < 0) || (this.tx > this.worldW && dxWorld > 0)) {
      dxWorld *= 0.34;
    }
    if ((this.ty < 0 && dyWorld < 0) || (this.ty > this.worldH && dyWorld > 0)) {
      dyWorld *= 0.34;
    }

    this.tx += dxWorld;
    this.ty += dyWorld;
    const safeDt = Math.max(0.008, dtSec);
    this.vx = this.vx * 0.45 + (dxWorld / safeDt) * 0.55;
    this.vy = this.vy * 0.45 + (dyWorld / safeDt) * 0.55;
  }

  endDrag(): void {
    this.dragging = false;
    const speed = Math.hypot(this.vx, this.vy);
    const maxSpeed = 2400;
    if (speed > maxSpeed) {
      this.vx = (this.vx / speed) * maxSpeed;
      this.vy = (this.vy / speed) * maxSpeed;
    }
  }

  panByScreen(dxScreen: number, dyScreen: number): void {
    const z = Math.exp(this.tlz);
    this.tx += dxScreen / z;
    this.ty += dyScreen / z;
    this.clampTargets(false);
  }

  zoomAt(screenX: number, screenY: number, deltaLogZoom: number): void {
    const curTargetZoom = Math.exp(this.tlz);
    const anchorWorldX = this.tx + (screenX - this.viewW * 0.5) / curTargetZoom;
    const anchorWorldY = this.ty + (screenY - this.viewH * 0.5) / curTargetZoom;

    const nextLogZoom = clamp(
      this.tlz + deltaLogZoom,
      Math.log(this.minZoom),
      Math.log(this.maxZoom),
    );
    const nextZoom = Math.exp(nextLogZoom);

    this.tlz = nextLogZoom;
    this.tx = anchorWorldX - (screenX - this.viewW * 0.5) / nextZoom;
    this.ty = anchorWorldY - (screenY - this.viewH * 0.5) / nextZoom;
    this.clampTargets(false);
  }

  zoomBy(factor: number): void {
    this.zoomAt(this.viewW * 0.5, this.viewH * 0.5, Math.log(factor));
  }

  flyTo(wx: number, wy: number, targetZoom?: number): void {
    this.vx = 0;
    this.vy = 0;
    this.tx = wx;
    this.ty = wy;
    if (targetZoom !== undefined) {
      this.tlz = clamp(Math.log(targetZoom), Math.log(this.minZoom), Math.log(this.maxZoom));
    }
    this.clampTargets(false);
  }

  fitAll(): void {
    this.flyTo(this.worldW * 0.5, this.worldH * 0.5, this.fitZoom);
  }

  resetOpening(): void {
    this.flyTo(this.worldW * 0.5, this.worldH * 0.5, 1.0);
  }

  snapNow(): void {
    this.vx = 0;
    this.vy = 0;
    this.cx = this.tx;
    this.cy = this.ty;
    this.clz = this.tlz;
  }

  getState(): CameraState {
    const zoom = Math.exp(this.clz);
    return {
      cx: this.cx,
      cy: this.cy,
      zoom,
      fitZoom: this.fitZoom,
      isMoving:
        this.dragging ||
        Math.abs(this.tlz - this.clz) > 0.002 ||
        Math.abs(this.tx - this.cx) > 0.35 ||
        Math.abs(this.ty - this.cy) > 0.35,
    };
  }
}
