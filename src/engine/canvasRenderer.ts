import type { FloatingLayoutItem, VocabWord } from '../types';
import type {
  GalleryRenderer,
  RenderInput,
  RendererStats,
  ScreenRect,
} from './rendererTypes';

const SERIF_STACK =
  '"Newsreader", "Source Serif 4", "Iowan Old Style", "Palatino Linotype", Georgia, "Times New Roman", serif';
const GLOSS_STACK =
  '"Noto Serif SC", "Source Han Serif SC", "Songti SC", STSong, SimSun, serif';

const HIT_PAD_X = 14;
const HIT_PAD_Y = 10;
const NEAR_RADIUS = 245;
const MAX_FLOAT_PX = 8;
const TWO_PI = Math.PI * 2;

function softClamp(value: number, max: number): number {
  if (value <= 0) return 0;
  return max * Math.tanh(value / max);
}

function setLetterSpacing(ctx: CanvasRenderingContext2D, value: string): void {
  const c = ctx as unknown as { letterSpacing?: string };
  if ('letterSpacing' in c) {
    c.letterSpacing = value;
  }
}

function fontFor(kind: VocabWord['kind'], fs: number): string {
  const qfs = Math.round(fs * 2) / 2;
  const size = qfs.toFixed(1);
  switch (kind) {
    case 'syllabus':
      return `500 ${size}px ${SERIF_STACK}`;
    case 'abstract':
      return `400 ${size}px ${SERIF_STACK}`;
    case 'polysemy':
      return `italic 400 ${size}px ${SERIF_STACK}`;
    case 'beyond':
    default:
      return `${qfs < 26 ? 400 : 300} ${size}px ${SERIF_STACK}`;
  }
}

function fillFor(kind: VocabWord['kind']): string {
  switch (kind) {
    case 'syllabus':
      return '#121316';
    case 'abstract':
      return '#282b32';
    case 'polysemy':
      return '#472c25';
    case 'beyond':
    default:
      return '#223544';
  }
}

export class CanvasGalleryRenderer implements GalleryRenderer {
  readonly backend = 'canvas2d' as const;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private viewW = 0;
  private viewH = 0;
  private dpr: number;
  private background: CanvasGradient | null = null;

  private items: FloatingLayoutItem[] = [];
  private textWidthCache = new Map<string, number>();
  private hitRects: ScreenRect[] = [];
  private rectById = new Map<string, ScreenRect>();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false })!;
    this.ctx = ctx;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.viewW = canvas.clientWidth || canvas.width || 1;
    this.viewH = canvas.clientHeight || canvas.height || 1;
  }

  resize(viewW: number, viewH: number): void {
    this.viewW = viewW;
    this.viewH = viewH;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.round(viewW * this.dpr));
    this.canvas.height = Math.max(1, Math.round(viewH * this.dpr));
    this.background = null;
  }

  setItems(items: FloatingLayoutItem[]): void {
    this.items = items;
    this.textWidthCache.clear();
    this.hitRects.length = 0;
    this.rectById.clear();
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      this.textWidthCache.set(item.word.id, this.measureUnscaled(item));
    }
  }

  render(input: RenderInput): number {
    const ctx = this.ctx;
    const { viewW, viewH } = this;
    const zoom = input.zoom;
    const halfW = viewW / 2;
    const halfH = viewH / 2;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalAlpha = 1;
    setLetterSpacing(ctx, '0px');

    if (!this.background) {
      const radius = Math.max(1, Math.hypot(viewW, viewH) / 2);
      const g = ctx.createRadialGradient(halfW, halfH, 0, halfW, halfH, radius);
      g.addColorStop(0, '#fefefd');
      g.addColorStop(0.56, '#fbfaf7');
      g.addColorStop(1, '#f4f1ea');
      this.background = g;
    }
    ctx.fillStyle = this.background;
    ctx.fillRect(0, 0, viewW, viewH);

    const clock = input.reducedMotion ? 0 : input.timeSec;

    this.hitRects.length = 0;
    this.rectById.clear();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    let visible = 0;
    const items = this.items;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const word = item.word;
      const fs = item.fontSize * zoom;
      if (fs < 4) continue;

      const ampX = softClamp(item.driftAmpX * zoom, MAX_FLOAT_PX);
      const ampY = softClamp(item.driftAmpY * zoom, MAX_FLOAT_PX);
      const durX = item.driftDurX > 0 ? item.driftDurX : 1;
      const durY = item.driftDurY > 0 ? item.driftDurY : 1;
      const floatX = input.reducedMotion
        ? 0
        : ampX * Math.sin(((clock + item.driftDelay) / durX) * TWO_PI);
      const floatY = input.reducedMotion
        ? 0
        : ampY * Math.sin(((clock + item.driftDelay) / durY) * TWO_PI + Math.PI / 2);

      // 保留亚像素浮点位置以消除 1px 阶梯跳变
      const sx = halfW + (item.x - input.cx) * zoom + floatX;
      const sy = halfH + (item.y - input.cy) * zoom + floatY;

      if (sx < -520 || sx > viewW + 520 || sy < -220 || sy > viewH + 220) continue;

      const hovered = input.hoveredWordId === word.id;
      const kind = word.kind;
      const isBeyond = kind === 'beyond';

      let alpha = word.tier === 1 ? 0.98 : word.tier === 2 ? 0.91 : 0.8;
      if (fs < 10) alpha *= Math.max(0.55, fs / 10);
      if (hovered) alpha = 1;

      ctx.font = fontFor(kind, fs);
      setLetterSpacing(ctx, isBeyond ? (fs * 0.028).toFixed(2) + 'px' : '0px');
      ctx.fillStyle = hovered ? '#b54530' : fillFor(kind);
      ctx.globalAlpha = alpha;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(word.term, sx, sy);

      const base = this.textWidthCache.get(word.id) ?? 0;
      const textW = item.fontSize > 0 ? base * (fs / item.fontSize) : base;

      setLetterSpacing(ctx, '0px');

      const rectW = textW + HIT_PAD_X * 2;
      const rectH = fs * 1.2 + HIT_PAD_Y * 2;
      const rect: ScreenRect = {
        id: word.id,
        x: sx - rectW / 2,
        y: sy - rectH / 2,
        w: rectW,
        h: rectH,
        centerX: sx,
        centerY: sy,
      };
      this.hitRects.push(rect);
      this.rectById.set(word.id, rect);
      visible++;

      if (input.seenIds.has(word.id)) {
        const ly = sy + fs * 0.56;
        ctx.globalAlpha = 1;
        ctx.strokeStyle = 'rgba(181, 69, 48, 0.42)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(sx - textW / 2, ly);
        ctx.lineTo(sx + textW / 2, ly);
        ctx.stroke();
      }

      let nearAlpha = 0;
      if (input.glossMode === 'show') {
        nearAlpha = 0.78;
      } else if (input.glossMode === 'hide') {
        nearAlpha = 0;
      } else if (hovered) {
        nearAlpha = 1;
      } else if (input.pointerActive) {
        const d = Math.hypot(input.pointerX - sx, input.pointerY - sy);
        if (d < NEAR_RADIUS) {
          const t = 1 - d / NEAR_RADIUS;
          nearAlpha = t * t;
        }
      }

      if (nearAlpha > 0.03 && word.gloss) {
        const gs = Math.max(12, Math.min(17, Math.round(fs * 0.23)));
        ctx.font = `400 ${gs}px ${GLOSS_STACK}`;
        ctx.fillStyle = '#666b75';
        ctx.globalAlpha = nearAlpha * 0.94;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(word.gloss, sx, sy + Math.max(15, fs * 0.68));
      }
    }

    ctx.globalAlpha = 1;
    setLetterSpacing(ctx, '0px');
    return visible;
  }

  hitTest(screenX: number, screenY: number): string | null {
    const rects = this.hitRects;
    for (let i = rects.length - 1; i >= 0; i--) {
      const r = rects[i];
      if (screenX >= r.x && screenX <= r.x + r.w && screenY >= r.y && screenY <= r.y + r.h) {
        return r.id;
      }
    }
    return null;
  }

  getWordRect(id: string): ScreenRect | null {
    const r = this.rectById.get(id);
    return r ? { ...r } : null;
  }

  getStats(): RendererStats {
    return {
      backend: 'canvas2d',
      atlasLayers: 0,
      atlasSprites: this.items.length,
      drawCalls: 1,
    };
  }

  destroy(): void {
    this.textWidthCache.clear();
    this.hitRects.length = 0;
    this.rectById.clear();
  }

  private measureUnscaled(item: FloatingLayoutItem): number {
    const ctx = this.ctx;
    const size = item.fontSize > 0 ? item.fontSize : 1;
    ctx.font = fontFor(item.word.kind, size);
    setLetterSpacing(
      ctx,
      item.word.kind === 'beyond' ? (size * 0.028).toFixed(2) + 'px' : '0px',
    );
    const w = ctx.measureText(item.word.term).width;
    setLetterSpacing(ctx, '0px');
    return w;
  }
}
