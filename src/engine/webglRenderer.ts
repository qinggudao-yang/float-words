import type { FloatingLayoutItem, VocabWord } from '../types';
import {
  type AtlasSprite,
  GLOSS_BAKE_FS,
  type WordAtlasEntry,
  bakeWordGlossAtlas,
} from './atlasPacker';
import type {
  GalleryRenderer,
  RenderInput,
  RendererStats,
  ScreenRect,
} from './rendererTypes';
import {
  BG_FRAG,
  BG_VERT,
  QUAD_FRAG,
  QUAD_VERT,
  linkProgram,
} from './webglShaders';

const HIT_PAD_X = 14;
const HIT_PAD_Y = 10;
const NEAR_RADIUS = 245;
const MAX_FLOAT_PX = 8;
const TWO_PI = Math.PI * 2;
const FLOATS_PER_INSTANCE = 13;

const RGB_VERMILION: [number, number, number] = [181 / 255, 69 / 255, 48 / 255];
const RGB_GLOSS: [number, number, number] = [102 / 255, 107 / 255, 117 / 255];

function rgbFor(kind: VocabWord['kind']): [number, number, number] {
  switch (kind) {
    case 'syllabus':
      return [18 / 255, 19 / 255, 22 / 255];
    case 'abstract':
      return [40 / 255, 43 / 255, 50 / 255];
    case 'polysemy':
      return [71 / 255, 44 / 255, 37 / 255];
    case 'beyond':
    default:
      return [34 / 255, 53 / 255, 68 / 255];
  }
}

function softClamp(value: number, max: number): number {
  if (value <= 0) return 0;
  return max * Math.tanh(value / max);
}

export class WebGLGalleryRenderer implements GalleryRenderer {
  readonly backend = 'webgl2' as const;

  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private readonly bgProg: WebGLProgram;
  private readonly bgVao: WebGLVertexArrayObject;
  private readonly quadProg: WebGLProgram;
  private readonly quadVao: WebGLVertexArrayObject;
  private readonly instanceBuf: WebGLBuffer;
  private readonly uViewportLoc: WebGLUniformLocation;
  private readonly uAtlasLoc: WebGLUniformLocation;
  private readonly maxAniso: number;
  private readonly anisoExt: EXT_texture_filter_anisotropic | null;

  private atlasTex: WebGLTexture | null = null;
  private atlasLayers = 0;
  private atlasSprites = 0;
  private whitePixelSprite: AtlasSprite = {
    layer: 0,
    u0: 0,
    v0: 0,
    uw: 0,
    vh: 0,
    logicalW: 1,
    logicalH: 1,
    logicalTextW: 1,
  };

  private entries: WordAtlasEntry[] = [];
  private instanceData = new Float32Array(256 * FLOATS_PER_INSTANCE);
  private hitRects: ScreenRect[] = [];
  private rectById = new Map<string, ScreenRect>();
  private hoverMix = new Map<string, number>();

  private viewW = 1;
  private viewH = 1;
  private dpr = 1;
  private lastRenderSec: number | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    if (!gl) {
      throw new Error('WebGL2 context unavailable');
    }
    this.gl = gl;

    const anisoExt =
      gl.getExtension('EXT_texture_filter_anisotropic') ||
      gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic') ||
      gl.getExtension('MOZ_EXT_texture_filter_anisotropic');
    this.anisoExt = anisoExt;
    this.maxAniso = anisoExt
      ? Math.min(16, Number(gl.getParameter(anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) || 1)
      : 1;

    this.bgProg = linkProgram(gl, BG_VERT, BG_FRAG);
    this.bgVao = gl.createVertexArray()!;

    this.quadProg = linkProgram(gl, QUAD_VERT, QUAD_FRAG);
    this.quadVao = gl.createVertexArray()!;
    this.instanceBuf = gl.createBuffer()!;
    this.uViewportLoc = gl.getUniformLocation(this.quadProg, 'uViewport')!;
    this.uAtlasLoc = gl.getUniformLocation(this.quadProg, 'uAtlas')!;

    gl.bindVertexArray(this.quadVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuf);
    const stride = FLOATS_PER_INSTANCE * 4;

    const setupAttr = (name: string, size: number, offsetFloats: number) => {
      const loc = gl.getAttribLocation(this.quadProg, name);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, offsetFloats * 4);
      gl.vertexAttribDivisor(loc, 1);
    };

    setupAttr('aRect', 4, 0);
    setupAttr('aUv', 4, 4);
    setupAttr('aLayer', 1, 8);
    setupAttr('aColor', 4, 9);
    gl.bindVertexArray(null);

    this.viewW = canvas.clientWidth || canvas.width || 1;
    this.viewH = canvas.clientHeight || canvas.height || 1;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
  }

  resize(viewW: number, viewH: number): void {
    this.viewW = Math.max(1, viewW);
    this.viewH = Math.max(1, viewH);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.round(this.viewW * this.dpr));
    this.canvas.height = Math.max(1, Math.round(this.viewH * this.dpr));
  }

  setItems(items: FloatingLayoutItem[]): void {
    const gl = this.gl;
    if (this.atlasTex) {
      gl.deleteTexture(this.atlasTex);
      this.atlasTex = null;
    }

    this.hitRects.length = 0;
    this.rectById.clear();

    const packed = bakeWordGlossAtlas(gl, items, this.anisoExt, this.maxAniso);
    this.atlasTex = packed.texture;
    this.entries = packed.entries;
    this.whitePixelSprite = packed.whitePixelSprite;
    this.atlasLayers = packed.layers;
    this.atlasSprites = packed.sprites;
  }

  private ensureInstanceCapacity(quadCount: number): void {
    const needed = quadCount * FLOATS_PER_INSTANCE;
    if (this.instanceData.length < needed) {
      let nextCap = this.instanceData.length;
      while (nextCap < needed) nextCap *= 2;
      this.instanceData = new Float32Array(nextCap);
    }
  }

  render(input: RenderInput): number {
    const gl = this.gl;
    const { viewW, viewH } = this;
    const zoom = input.zoom;
    const halfW = viewW * 0.5;
    const halfH = viewH * 0.5;

    const dt =
      this.lastRenderSec === null
        ? 0.016
        : Math.min(0.05, Math.max(0.001, input.timeSec - this.lastRenderSec));
    this.lastRenderSec = input.timeSec;
    const hoverK = 1 - Math.exp(-dt / 0.075);

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);

    gl.disable(gl.BLEND);
    gl.useProgram(this.bgProg);
    gl.bindVertexArray(this.bgVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    this.hitRects.length = 0;
    this.rectById.clear();

    if (!this.atlasTex || this.entries.length === 0) {
      gl.bindVertexArray(null);
      return 0;
    }

    const clock = input.reducedMotion ? 0 : input.timeSec;
    this.ensureInstanceCapacity(this.entries.length * 3);

    let instanceCount = 0;
    let visible = 0;
    const buf = this.instanceData;

    const pushQuad = (
      cx: number,
      cy: number,
      hw: number,
      hh: number,
      sp: AtlasSprite,
      r: number,
      g: number,
      b: number,
      a: number,
    ) => {
      const o = instanceCount * FLOATS_PER_INSTANCE;
      buf[o] = cx;
      buf[o + 1] = cy;
      buf[o + 2] = hw;
      buf[o + 3] = hh;
      buf[o + 4] = sp.u0;
      buf[o + 5] = sp.v0;
      buf[o + 6] = sp.uw;
      buf[o + 7] = sp.vh;
      buf[o + 8] = sp.layer;
      buf[o + 9] = r;
      buf[o + 10] = g;
      buf[o + 11] = b;
      buf[o + 12] = a;
      instanceCount++;
    };

    for (let i = 0; i < this.entries.length; i++) {
      const { item, termSprite, glossSprite } = this.entries[i];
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

      const sx = halfW + (item.x - input.cx) * zoom + floatX;
      const sy = halfH + (item.y - input.cy) * zoom + floatY;

      if (sx < -520 || sx > viewW + 520 || sy < -220 || sy > viewH + 220) continue;

      const hovered = input.hoveredWordId === word.id;
      const prevMix = this.hoverMix.get(word.id) ?? 0;
      const mix = prevMix + ((hovered ? 1 : 0) - prevMix) * hoverK;
      if (mix > 0.002) this.hoverMix.set(word.id, mix);
      else this.hoverMix.delete(word.id);

      let alpha = word.tier === 1 ? 0.98 : word.tier === 2 ? 0.91 : 0.8;
      if (fs < 10) alpha *= Math.max(0.55, fs / 10);
      alpha = alpha + (1 - alpha) * mix;

      const [br, bg, bb] = rgbFor(word.kind);
      const r = br + (RGB_VERMILION[0] - br) * mix;
      const g = bg + (RGB_VERMILION[1] - bg) * mix;
      const b = bb + (RGB_VERMILION[2] - bb) * mix;

      pushQuad(
        sx,
        sy,
        termSprite.logicalW * zoom * 0.5,
        termSprite.logicalH * zoom * 0.5,
        termSprite,
        r,
        g,
        b,
        alpha,
      );

      const textW = termSprite.logicalTextW * zoom;
      const rectW = textW + HIT_PAD_X * 2;
      const rectH = fs * 1.2 + HIT_PAD_Y * 2;
      const rect: ScreenRect = {
        id: word.id,
        x: sx - rectW * 0.5,
        y: sy - rectH * 0.5,
        w: rectW,
        h: rectH,
        centerX: sx,
        centerY: sy,
      };
      this.hitRects.push(rect);
      this.rectById.set(word.id, rect);
      visible++;

      if (input.seenIds.has(word.id)) {
        pushQuad(
          sx,
          sy + fs * 0.56,
          textW * 0.48,
          0.55,
          this.whitePixelSprite,
          RGB_VERMILION[0],
          RGB_VERMILION[1],
          RGB_VERMILION[2],
          0.42,
        );
      }

      if (glossSprite) {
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

        if (nearAlpha > 0.03) {
          const gs = Math.max(12, Math.min(17, Math.round(fs * 0.23)));
          const gScale = gs / GLOSS_BAKE_FS;
          pushQuad(
            sx,
            sy + Math.max(15, fs * 0.68),
            glossSprite.logicalW * gScale * 0.5,
            glossSprite.logicalH * gScale * 0.5,
            glossSprite,
            RGB_GLOSS[0],
            RGB_GLOSS[1],
            RGB_GLOSS[2],
            nearAlpha * 0.94,
          );
        }
      }
    }

    if (instanceCount > 0) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      gl.useProgram(this.quadProg);
      gl.uniform2f(this.uViewportLoc, viewW, viewH);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.atlasTex);
      gl.uniform1i(this.uAtlasLoc, 0);

      gl.bindVertexArray(this.quadVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuf);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        buf.subarray(0, instanceCount * FLOATS_PER_INSTANCE),
        gl.DYNAMIC_DRAW,
      );
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, instanceCount);
      gl.bindVertexArray(null);
    }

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
      backend: 'webgl2',
      atlasLayers: this.atlasLayers,
      atlasSprites: this.atlasSprites,
      drawCalls: 2,
    };
  }

  destroy(): void {
    const gl = this.gl;
    if (this.atlasTex) {
      gl.deleteTexture(this.atlasTex);
      this.atlasTex = null;
    }
    gl.deleteBuffer(this.instanceBuf);
    gl.deleteVertexArray(this.bgVao);
    gl.deleteVertexArray(this.quadVao);
    gl.deleteProgram(this.bgProg);
    gl.deleteProgram(this.quadProg);
    this.entries = [];
    this.hitRects.length = 0;
    this.rectById.clear();
  }
}
