import { CATEGORY_META, CATEGORY_ORDER } from '../data/categories';
import type { CameraState } from '../engine/camera';
import type { GlossMode, VocabWord, WordKind } from '../types';

export interface HudElements {
  wordCountLabel: HTMLElement;
  btnFit: HTMLButtonElement;
  btnGloss: HTMLButtonElement;
  catBarEl: HTMLElement;
  minimapEl: HTMLElement;
  minimapFrameEl: HTMLElement;
  btnZoomReset: HTMLButtonElement;
}

export class CornerHud {
  private readonly el: HudElements;
  private lastPctText = '';
  private lastAtFit: boolean | null = null;
  private lastShowMini: boolean | null = null;
  private lastMiniStyle = '';

  constructor(elements: HudElements) {
    this.el = elements;
  }

  sync(state: CameraState, worldW: number, worldH: number, viewW: number, viewH: number): void {
    const pctText = `${Math.round(state.zoom * 100)}%`;
    if (pctText !== this.lastPctText) {
      this.lastPctText = pctText;
      this.el.btnZoomReset.textContent = pctText;
    }

    const atFit = Math.abs(state.zoom - state.fitZoom) < 0.06;
    if (atFit !== this.lastAtFit) {
      this.lastAtFit = atFit;
      this.el.btnFit.textContent = atFit ? '主视' : '全景';
      this.el.btnFit.classList.toggle('is-active', atFit);
    }

    const showMini = state.zoom > 1.22;
    if (showMini !== this.lastShowMini) {
      this.lastShowMini = showMini;
      this.el.minimapEl.classList.toggle('is-visible', showMini);
    }
    if (showMini) {
      const vwNorm = Math.min(1, viewW / state.zoom / worldW);
      const vhNorm = Math.min(1, viewH / state.zoom / worldH);
      const vxNorm = (state.cx - (viewW / state.zoom) * 0.5) / worldW;
      const vyNorm = (state.cy - (viewH / state.zoom) * 0.5) / worldH;

      const boxW = 84;
      const boxH = 52;
      const wPx = Math.max(8, Math.min(boxW, vwNorm * boxW));
      const hPx = Math.max(6, Math.min(boxH, vhNorm * boxH));
      const lPx = Math.max(0, Math.min(boxW - wPx, vxNorm * boxW));
      const tPx = Math.max(0, Math.min(boxH - hPx, vyNorm * boxH));

      const styleStr = `${lPx.toFixed(1)},${tPx.toFixed(1)},${wPx.toFixed(1)},${hPx.toFixed(1)}`;
      if (styleStr !== this.lastMiniStyle) {
        this.lastMiniStyle = styleStr;
        this.el.minimapFrameEl.style.left = `${lPx.toFixed(1)}px`;
        this.el.minimapFrameEl.style.top = `${tPx.toFixed(1)}px`;
        this.el.minimapFrameEl.style.width = `${wPx.toFixed(1)}px`;
        this.el.minimapFrameEl.style.height = `${hPx.toFixed(1)}px`;
      }
    }
  }

  updateCountHeader(totalCount: number, activeCount: number, activeCategory: WordKind | 'all'): void {
    this.el.wordCountLabel.textContent =
      activeCategory === 'all'
        ? String(totalCount)
        : `${CATEGORY_META[activeCategory].shortLabel} · ${activeCount}`;
  }

  updateGlossButton(mode: GlossMode): void {
    this.el.btnGloss.textContent =
      mode === 'near' ? '释义·近' : mode === 'show' ? '释义·显' : '释义·隐';
    this.el.btnGloss.classList.toggle('is-active', mode === 'show');
  }

  renderCategoryBar(
    allWords: VocabWord[],
    activeCategory: WordKind | 'all',
    onSelect: (cat: WordKind | 'all') => void,
  ): void {
    const counts: Record<WordKind, number> = {
      syllabus: 0,
      abstract: 0,
      polysemy: 0,
      beyond: 0,
    };
    for (const w of allWords) counts[w.kind]++;

    const buttons = [
      `<button type="button" class="cat-btn${activeCategory === 'all' ? ' is-active' : ''}" data-cat="all">` +
        `<span>全部</span><span class="cat-btn-num">${allWords.length}</span></button>`,
      ...CATEGORY_ORDER.map((kind) => {
        const meta = CATEGORY_META[kind];
        return (
          `<button type="button" class="cat-btn${activeCategory === kind ? ' is-active' : ''}" data-cat="${kind}">` +
          `<span>${meta.shortLabel}</span><span class="cat-btn-num">${counts[kind]}</span></button>`
        );
      }),
    ];

    this.el.catBarEl.innerHTML = buttons.join('');
    this.el.catBarEl.querySelectorAll<HTMLButtonElement>('.cat-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cat = (btn.dataset.cat || 'all') as WordKind | 'all';
        onSelect(cat === activeCategory && cat !== 'all' ? 'all' : cat);
      });
    });
  }
}
