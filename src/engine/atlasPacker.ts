import type { FloatingLayoutItem, VocabWord } from '../types';

export const PAGE_SIZE = 2048;
export const GLOSS_BAKE_FS = 34;

const GUTTER = 16;
const MIP_LEVELS = 5;
const WORD_BAKE_SCALE = 2.25;

const SERIF_STACK =
  '"Newsreader", "Source Serif 4", "Iowan Old Style", "Palatino Linotype", Georgia, "Times New Roman", serif';
const GLOSS_STACK =
  '"Noto Serif SC", "Source Han Serif SC", "Songti SC", STSong, SimSun, serif';

export interface AtlasSprite {
  layer: number;
  u0: number;
  v0: number;
  uw: number;
  vh: number;
  logicalW: number;
  logicalH: number;
  logicalTextW: number;
}

export interface WordAtlasEntry {
  item: FloatingLayoutItem;
  termSprite: AtlasSprite;
  glossSprite: AtlasSprite | null;
}

export interface AtlasPackResult {
  texture: WebGLTexture;
  entries: WordAtlasEntry[];
  whitePixelSprite: AtlasSprite;
  layers: number;
  sprites: number;
}

function setLetterSpacing(ctx: CanvasRenderingContext2D, value: string): void {
  const c = ctx as unknown as { letterSpacing?: string };
  if ('letterSpacing' in c) {
    c.letterSpacing = value;
  }
}

function bakeFontFor(kind: VocabWord['kind'], fs: number): string {
  const size = fs.toFixed(1);
  switch (kind) {
    case 'syllabus':
      return `500 ${size}px ${SERIF_STACK}`;
    case 'abstract':
      return `400 ${size}px ${SERIF_STACK}`;
    case 'polysemy':
      return `italic 400 ${size}px ${SERIF_STACK}`;
    case 'beyond':
    default:
      return `400 ${size}px ${SERIF_STACK}`;
  }
}

export function bakeWordGlossAtlas(
  gl: WebGL2RenderingContext,
  items: FloatingLayoutItem[],
  anisoExt: EXT_texture_filter_anisotropic | null,
  maxAniso: number,
): AtlasPackResult {
  const entries: WordAtlasEntry[] = [];
  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d')!;

  const pages: HTMLCanvasElement[] = [];
  const pageCtxs: CanvasRenderingContext2D[] = [];
  let shelfX = GUTTER;
  let shelfY = GUTTER;
  let shelfRowH = 0;

  const addPage = () => {
    const c = document.createElement('canvas');
    c.width = PAGE_SIZE;
    c.height = PAGE_SIZE;
    const pctx = c.getContext('2d')!;
    pctx.clearRect(0, 0, PAGE_SIZE, PAGE_SIZE);
    pages.push(c);
    pageCtxs.push(pctx);
    shelfX = GUTTER;
    shelfY = GUTTER;
    shelfRowH = 0;
  };

  addPage();

  // 第 0 层左上预留 8x8 纯白块，供 visited 细下划线合批绘制
  pageCtxs[0].fillStyle = '#ffffff';
  pageCtxs[0].fillRect(2, 2, 8, 8);
  const whitePixelSprite: AtlasSprite = {
    layer: 0,
    u0: 4 / PAGE_SIZE,
    v0: 4 / PAGE_SIZE,
    uw: 4 / PAGE_SIZE,
    vh: 4 / PAGE_SIZE,
    logicalW: 1,
    logicalH: 1,
    logicalTextW: 1,
  };
  shelfX = GUTTER + 16;

  const allocateSlot = (w: number, h: number): { layer: number; x: number; y: number } => {
    const bw = Math.min(w, PAGE_SIZE - GUTTER * 2);
    const bh = Math.min(h, PAGE_SIZE - GUTTER * 2);
    if (shelfX + bw + GUTTER > PAGE_SIZE) {
      shelfX = GUTTER;
      shelfY += shelfRowH + GUTTER;
      shelfRowH = 0;
    }
    if (shelfY + bh + GUTTER > PAGE_SIZE) {
      addPage();
    }
    const x = shelfX;
    const y = shelfY;
    shelfX += bw + GUTTER;
    if (bh > shelfRowH) shelfRowH = bh;
    return { layer: pages.length - 1, x, y };
  };

  let spriteCount = 0;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const w = item.word;

    let bakeScale = WORD_BAKE_SCALE;
    let bakeFs = item.fontSize * bakeScale;
    const isBeyond = w.kind === 'beyond';
    mctx.font = bakeFontFor(w.kind, bakeFs);
    setLetterSpacing(mctx, isBeyond ? (bakeFs * 0.028).toFixed(2) + 'px' : '0px');
    let tm = mctx.measureText(w.term);
    let rawW = Math.max(
      tm.width,
      (tm.actualBoundingBoxLeft ?? 0) + (tm.actualBoundingBoxRight ?? tm.width),
    );
    const maxAllowW = PAGE_SIZE - GUTTER * 2 - 28;
    if (rawW > maxAllowW) {
      bakeScale *= maxAllowW / rawW;
      bakeFs = item.fontSize * bakeScale;
      mctx.font = bakeFontFor(w.kind, bakeFs);
      setLetterSpacing(mctx, isBeyond ? (bakeFs * 0.028).toFixed(2) + 'px' : '0px');
      tm = mctx.measureText(w.term);
      rawW = Math.max(
        tm.width,
        (tm.actualBoundingBoxLeft ?? 0) + (tm.actualBoundingBoxRight ?? tm.width),
      );
    }

    const ascent = tm.actualBoundingBoxAscent ?? bakeFs * 0.85;
    const descent = tm.actualBoundingBoxDescent ?? bakeFs * 0.35;
    const boxW = Math.ceil(rawW + Math.max(20, bakeFs * 0.18));
    const boxH = Math.ceil(Math.max(bakeFs * 1.48, ascent + descent + 16));

    const wordSlot = allocateSlot(boxW, boxH);
    const pctx = pageCtxs[wordSlot.layer];
    pctx.save();
    pctx.font = bakeFontFor(w.kind, bakeFs);
    setLetterSpacing(pctx, isBeyond ? (bakeFs * 0.028).toFixed(2) + 'px' : '0px');
    pctx.fillStyle = '#ffffff';
    pctx.textAlign = 'center';
    pctx.textBaseline = 'middle';
    pctx.fillText(w.term, wordSlot.x + boxW * 0.5, wordSlot.y + boxH * 0.5);
    pctx.restore();
    spriteCount++;

    const termSprite: AtlasSprite = {
      layer: wordSlot.layer,
      u0: wordSlot.x / PAGE_SIZE,
      v0: wordSlot.y / PAGE_SIZE,
      uw: boxW / PAGE_SIZE,
      vh: boxH / PAGE_SIZE,
      logicalW: boxW / bakeScale,
      logicalH: boxH / bakeScale,
      logicalTextW: tm.width / bakeScale,
    };

    let glossSprite: AtlasSprite | null = null;
    if (w.gloss) {
      mctx.font = `400 ${GLOSS_BAKE_FS}px ${GLOSS_STACK}`;
      setLetterSpacing(mctx, '0px');
      const gm = mctx.measureText(w.gloss);
      const gBoxW = Math.ceil(gm.width + 18);
      const gBoxH = Math.ceil(GLOSS_BAKE_FS * 1.55 + 10);
      const gSlot = allocateSlot(gBoxW, gBoxH);
      const gctx = pageCtxs[gSlot.layer];
      gctx.save();
      gctx.font = `400 ${GLOSS_BAKE_FS}px ${GLOSS_STACK}`;
      gctx.fillStyle = '#ffffff';
      gctx.textAlign = 'center';
      gctx.textBaseline = 'middle';
      gctx.fillText(w.gloss, gSlot.x + gBoxW * 0.5, gSlot.y + gBoxH * 0.5);
      gctx.restore();
      spriteCount++;

      glossSprite = {
        layer: gSlot.layer,
        u0: gSlot.x / PAGE_SIZE,
        v0: gSlot.y / PAGE_SIZE,
        uw: gBoxW / PAGE_SIZE,
        vh: gBoxH / PAGE_SIZE,
        logicalW: gBoxW,
        logicalH: gBoxH,
        logicalTextW: gm.width,
      };
    }

    entries.push({ item, termSprite, glossSprite });
  }

  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, MIP_LEVELS, gl.RGBA8, PAGE_SIZE, PAGE_SIZE, pages.length);

  for (let layer = 0; layer < pages.length; layer++) {
    gl.texSubImage3D(
      gl.TEXTURE_2D_ARRAY,
      0,
      0,
      0,
      layer,
      PAGE_SIZE,
      PAGE_SIZE,
      1,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      pages[layer],
    );
  }

  gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAX_LEVEL, MIP_LEVELS - 1);
  if (anisoExt && maxAniso > 1) {
    gl.texParameterf(gl.TEXTURE_2D_ARRAY, anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, maxAniso);
  }
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);

  return {
    texture: tex,
    entries,
    whitePixelSprite,
    layers: pages.length,
    sprites: spriteCount,
  };
}
