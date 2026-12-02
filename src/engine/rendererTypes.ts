import type { FloatingLayoutItem, GlossMode } from '../types';

export interface RenderInput {
  cx: number;
  cy: number;
  zoom: number;
  timeSec: number;
  isMoving: boolean;
  reducedMotion: boolean;
  glossMode: GlossMode;
  pointerX: number;
  pointerY: number;
  pointerActive: boolean;
  hoveredWordId: string | null;
  seenIds: ReadonlySet<string>;
}

export interface ScreenRect {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  centerX: number;
  centerY: number;
}

export interface RendererStats {
  backend: 'webgl2' | 'canvas2d';
  atlasLayers: number;
  atlasSprites: number;
  drawCalls: number;
}

export interface GalleryRenderer {
  readonly backend: 'webgl2' | 'canvas2d';
  resize(viewW: number, viewH: number): void;
  setItems(items: FloatingLayoutItem[]): void;
  render(input: RenderInput): number;
  hitTest(screenX: number, screenY: number): string | null;
  getWordRect(id: string): ScreenRect | null;
  getStats(): RendererStats;
  destroy(): void;
}
