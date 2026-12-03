import {
  EMPTY_FACET_FILTER,
  type FacetFilter,
  applyFacetFilter,
  buildCombinedCloudPool,
  groupDecksBySource,
  hasActiveFacets,
  labelForSourceGroup,
  sliceWordWindow,
  summarizeFacets,
} from './data/facets';
import { loadRuntimeDecks } from './data/runtimeDecks';
import { BoardCamera } from './engine/camera';
import { CanvasGalleryRenderer } from './engine/canvasRenderer';
import type { GalleryRenderer } from './engine/rendererTypes';
import { findScatterOverlaps, generateOrganicScatter } from './engine/scatter';
import { WebGLGalleryRenderer } from './engine/webglRenderer';
import type {
  FloatingLayoutItem,
  GlossMode,
  PassageDeck,
  PassageParagraph,
  PosGroup,
  VocabWord,
  WordKind,
  WordRarity,
} from './types';
import { escapeHtml } from './ui/annotate';
import { CornerHud } from './ui/hud';
import { renderPassageSheet, updateActiveSentenceHighlight } from './ui/passageSheet';
import { bindStageInteractions } from './ui/stageInput';
import { renderWordSheet } from './ui/wordSheet';

const COMBINED_DECK_ID = '__all__';

function createRenderer(canvas: HTMLCanvasElement): GalleryRenderer {
  try {
    return new WebGLGalleryRenderer(canvas);
  } catch {
    return new CanvasGalleryRenderer(canvas);
  }
}

function getPageLimit(): number {
  return window.innerWidth < 768 ? 60 : 80;
}

function storageKeyFor(deckId: string): string {
  return deckId === 'cet6-passage-one'
    ? 'float_words_p1_seen_v2'
    : `float_words_seen_v3:${deckId}`;
}

function loadSeenIds(deckId: string, persist: boolean): Set<string> {
  if (!persist) return new Set();
  try {
    const raw = localStorage.getItem(storageKeyFor(deckId));
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.filter((x) => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function saveSeenIds(deckId: string, ids: Set<string>, persist: boolean): void {
  if (!persist) return;
  try {
    localStorage.setItem(storageKeyFor(deckId), JSON.stringify([...ids]));
  } catch {
    // 离线只读环境忽略存储写入失败
  }
}

interface FloatQaApi {
  getMetrics: () => Record<string, unknown>;
  getWordRect: (
    id: string,
  ) => { x: number; y: number; w: number; h: number; boxX: number; boxY: number } | null;
  openWord: (id: string) => void;
  openPassage: (focusId?: string | null) => void;
  closeSheets: () => void;
  setZoom: (z: number) => void;
  fitAll: () => void;
  resetOpening: () => void;
  setCategory: (k: WordKind | 'all') => void;
  setGlossMode: (m: GlossMode) => void;
  hoverSentence: (p: number, s: number) => void;
  setDeck: (deckId: string) => void;
  setFacets: (patch: Partial<FacetFilter>) => void;
  nextPage: () => void;
  getLibraryMetrics: () => Record<string, unknown>;
}

declare global {
  interface Window {
    __FLOAT_QA__?: FloatQaApi;
  }
}

export function mountFloatWordsApp(fallbackDecks: PassageDeck[]): void {
  const payload = loadRuntimeDecks(fallbackDecks);
  const allDecks = payload.decks;
  const emptyStateEl = document.getElementById('empty-state') as HTMLElement | null;
  const emptyStateMsg = document.getElementById('empty-state-msg') as HTMLElement | null;
  const btnEmptyReset = document.getElementById('btn-empty-reset') as HTMLButtonElement | null;
  if (allDecks.length === 0) {
    document.querySelectorAll<HTMLElement>('.corner').forEach((control) => { control.hidden = true; });
    if (emptyStateEl && emptyStateMsg) {
      emptyStateMsg.textContent = '未加载到有效词包，请检查内嵌 JSON 数据。';
      if (btnEmptyReset) btnEmptyReset.hidden = true;
      emptyStateEl.hidden = false;
    }
    return;
  }

  const isMultiDeck = allDecks.length > 1;
  // Per architectural decision: single injected share HTML does not write global progress; library & default do.
  const persistSeen = !(payload.injected && !isMultiDeck);
  const combinedCloudPool: VocabWord[] = isMultiDeck ? buildCombinedCloudPool(allDecks) : [];

  const stageEl = document.getElementById('stage') as HTMLElement;
  const canvasEl = document.getElementById('gallery-canvas') as HTMLCanvasElement;
  const btnDeckSwitch = document.getElementById('btn-deck-switch') as HTMLButtonElement | null;
  const deckTitleLabel = document.getElementById('deck-title-label') as HTMLElement | null;
  const deckSep = document.getElementById('deck-sep') as HTMLElement | null;
  const deckMenuEl = document.getElementById('deck-menu') as HTMLElement | null;
  const btnPassage = document.getElementById('btn-passage') as HTMLButtonElement;
  const passageTitleLabel = document.getElementById('passage-title-label') as HTMLElement | null;
  const btnPage = document.getElementById('btn-page') as HTMLButtonElement | null;
  const pageSep = document.getElementById('page-sep') as HTMLElement | null;
  const btnFilter = document.getElementById('btn-filter') as HTMLButtonElement | null;
  const filterPanelEl = document.getElementById('filter-panel') as HTMLElement | null;
  const btnFit = document.getElementById('btn-fit') as HTMLButtonElement;
  const btnGloss = document.getElementById('btn-gloss') as HTMLButtonElement;
  const btnShuffle = document.getElementById('btn-shuffle') as HTMLButtonElement;
  const btnZoomOut = document.getElementById('btn-zoom-out') as HTMLButtonElement;
  const btnZoomReset = document.getElementById('btn-zoom-reset') as HTMLButtonElement;
  const btnZoomIn = document.getElementById('btn-zoom-in') as HTMLButtonElement;

  const wordBackdrop = document.getElementById('word-backdrop') as HTMLElement;
  const wordSheet = document.getElementById('word-sheet') as HTMLElement;
  const passageBackdrop = document.getElementById('passage-backdrop') as HTMLElement;
  const passageSheet = document.getElementById('passage-sheet') as HTMLElement;

  const hud = new CornerHud({
    wordCountLabel: document.getElementById('word-count-label') as HTMLElement,
    btnFit,
    btnGloss,
    catBarEl: document.getElementById('cat-bar') as HTMLElement,
    minimapEl: document.getElementById('minimap') as HTMLElement,
    minimapFrameEl: document.getElementById('minimap-frame') as HTMLElement,
    btnZoomReset,
  });

  const reducedMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);

  // Active deck & faceted filter state
  let activeDeckId: string = allDecks[0].id;
  let currentPool: VocabWord[] = allDecks[0].words;
  let currentParagraphs: PassageParagraph[] = allDecks[0].paragraphs;
  let currentTitle = allDecks[0].title;
  let currentSubtitle = allDecks[0].subtitle;
  let wordById = new Map<string, VocabWord>(currentPool.map((w) => [w.id, w]));

  let facets: FacetFilter = { ...EMPTY_FACET_FILTER };
  let pageIndex = 0;
  let seedCounter = 20261129;

  // For single-deck mode: allow up to 110 words on 1 page so standard single-article galleries stay unsplit.
  function effectivePageSize(): number {
    if (activeDeckId !== COMBINED_DECK_ID && currentPool.length <= 110) {
      return Math.max(110, currentPool.length);
    }
    return getPageLimit();
  }

  let matchedWords: VocabWord[] = applyFacetFilter(currentPool, facets);
  let windowSlice = sliceWordWindow(matchedWords, pageIndex, effectivePageSize());
  let activeWords: VocabWord[] = windowSlice.words;

  let layoutResult = generateOrganicScatter(activeWords, seedCounter);
  let items: FloatingLayoutItem[] = layoutResult.items;
  let worldW = layoutResult.worldWidth;
  let worldH = layoutResult.worldHeight;

  const renderer: GalleryRenderer = createRenderer(canvasEl);
  renderer.resize(window.innerWidth, window.innerHeight);
  renderer.setItems(items);

  const camera = new BoardCamera(worldW, worldH, window.innerWidth, window.innerHeight);

  let glossMode: GlossMode = 'near';
  let seenIds = loadSeenIds(activeDeckId, persistSeen);

  let openWordId: string | null = null;
  let passageOpen = false;
  let passageMarks = true;
  let passageFocusWordId: string | null = null;
  let activeSentenceKey: string | null = '1-0';
  let deckMenuOpen = false;
  let filterOpen = false;

  let pointerX = window.innerWidth * 0.5;
  let pointerY = window.innerHeight * 0.5;
  let pointerActive = false;
  let hoveredWordId: string | null = null;
  let lastVisibleCount = 0;
  let idleTimer: number | null = null;
  let rafId: number | null = null;
  let lastFrameTime = performance.now();

  function bumpActivity(): void {
    document.body.classList.remove('is-idle');
    if (idleTimer !== null) window.clearTimeout(idleTimer);
    idleTimer = window.setTimeout(() => {
      if (!openWordId && !passageOpen && !deckMenuOpen && !filterOpen) {
        document.body.classList.add('is-idle');
      }
    }, 3200);
  }

  function renderOnce(now = performance.now()): void {
    const dtSec = (now - lastFrameTime) / 1000;
    lastFrameTime = now;

    const camState = camera.step(dtSec);
    lastVisibleCount = renderer.render({
      cx: camState.cx,
      cy: camState.cy,
      zoom: camState.zoom,
      timeSec: now / 1000,
      isMoving: camState.isMoving,
      reducedMotion,
      glossMode,
      pointerX,
      pointerY,
      pointerActive,
      hoveredWordId,
      seenIds,
    });
    hud.sync(camState, worldW, worldH, camera.viewW, camera.viewH);
  }

  function tick(now: number): void {
    if (openWordId || passageOpen || document.hidden) {
      rafId = null;
      return;
    }
    renderOnce(now);
    rafId = requestAnimationFrame(tick);
  }

  function ensureLoop(): void {
    if (rafId !== null || openWordId || passageOpen || document.hidden) return;
    lastFrameTime = performance.now();
    rafId = requestAnimationFrame(tick);
  }

  function stopLoop(): void {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function frameCurrentWorld(): void {
    if (!hasActiveFacets(facets) && activeWords.length >= 60) {
      camera.resetOpening();
    } else {
      camera.flyTo(worldW * 0.5, worldH * 0.5, Math.min(1.0, camera.fitZoom * 1.04));
    }
  }

  function syncTopBar(): void {
    const isCombined = activeDeckId === COMBINED_DECK_ID;
    document.title = `浮词 · ${currentTitle}`;

    if (btnDeckSwitch && deckSep && deckTitleLabel) {
      btnDeckSwitch.hidden = !isMultiDeck;
      deckSep.hidden = !isMultiDeck || isCombined;
      deckTitleLabel.textContent = isCombined
        ? `全馆词云 (${allDecks.length}篇)`
        : `书架 (${allDecks.length})`;
    }

    if (passageTitleLabel) {
      if (isCombined && facets.sourceGroup !== 'all') {
        passageTitleLabel.textContent = `仅看「${labelForSourceGroup(facets.sourceGroup)}」词云`;
      } else {
        passageTitleLabel.textContent = isCombined ? '全馆去重词云' : currentTitle;
      }
    }
    btnPassage.disabled = isCombined || currentParagraphs.length === 0;

    if (emptyStateEl && emptyStateMsg) {
      const isEmpty = windowSlice.totalMatched === 0;
      emptyStateEl.hidden = !isEmpty;
      if (isEmpty) {
        emptyStateMsg.textContent = '当前筛选条件下无匹配词';
        if (btnEmptyReset) btnEmptyReset.hidden = !hasActiveFacets(facets);
      }
    }

    const countText =
      windowSlice.pageCount > 1
        ? `${activeWords.length}/${windowSlice.totalMatched}`
        : String(windowSlice.totalMatched);
    hud.updateCountHeader(currentPool.length, windowSlice.totalMatched, facets.kind);
    const wcEl = document.getElementById('word-count-label');
    if (wcEl && (hasActiveFacets(facets) || windowSlice.pageCount > 1)) {
      wcEl.textContent = countText;
    }

    if (btnPage && pageSep) {
      const showPage = windowSlice.pageCount > 1;
      btnPage.hidden = !showPage;
      pageSep.hidden = !showPage;
      if (showPage) {
        btnPage.textContent = `${windowSlice.pageIndex + 1}/${windowSlice.pageCount} 幕 ↻`;
      }
    }

    if (btnFilter) {
      const activeNonKind =
        facets.sourceGroup !== 'all' ||
        facets.sourceSub !== 'all' ||
        facets.level !== 'all' ||
        facets.posGroup !== 'all' ||
        facets.rarity !== 'all' ||
        facets.tag !== 'all';
      btnFilter.classList.toggle('has-active', activeNonKind);
      btnFilter.setAttribute('aria-expanded', String(filterOpen));
    }
  }

  function rebuildCanvas(resetFrame = true): void {
    matchedWords = applyFacetFilter(currentPool, facets);
    windowSlice = sliceWordWindow(matchedWords, pageIndex, effectivePageSize());
    pageIndex = windowSlice.pageIndex;
    activeWords = windowSlice.words;

    layoutResult = generateOrganicScatter(activeWords, seedCounter);
    items = layoutResult.items;
    worldW = layoutResult.worldWidth;
    worldH = layoutResult.worldHeight;

    renderer.setItems(items);
    camera.resize(window.innerWidth, window.innerHeight, worldW, worldH);
    if (resetFrame) {
      frameCurrentWorld();
      camera.snapNow();
    }
    hud.renderCategoryBar(currentPool, facets.kind, (cat) => setFacets({ kind: cat }));
    syncTopBar();
    if (filterOpen) renderFilterPanel();
    if (deckMenuOpen) renderDeckMenu();
    renderOnce();
    bumpActivity();
  }

  function setDeck(deckId: string): void {
    if (deckId === COMBINED_DECK_ID && isMultiDeck) {
      activeDeckId = COMBINED_DECK_ID;
      currentPool = combinedCloudPool;
      currentParagraphs = [];
      currentTitle = '全馆词云';
      currentSubtitle = `汇集 ${allDecks.length} 篇文章 · 去重 ${combinedCloudPool.length} 词`;
    } else {
      const found = allDecks.find((d) => d.id === deckId) ?? allDecks[0];
      activeDeckId = found.id;
      currentPool = found.words;
      currentParagraphs = found.paragraphs;
      currentTitle = found.title;
      currentSubtitle = found.subtitle;
    }
    wordById = new Map<string, VocabWord>(currentPool.map((w) => [w.id, w]));
    seenIds = loadSeenIds(activeDeckId, persistSeen);
    facets = { ...EMPTY_FACET_FILTER };
    pageIndex = 0;
    deckMenuOpen = false;
    if (deckMenuEl) deckMenuEl.hidden = true;
    if (btnDeckSwitch) btnDeckSwitch.setAttribute('aria-expanded', 'false');
    rebuildCanvas(true);
  }

  function setFacets(patch: Partial<FacetFilter>): void {
    facets = { ...facets, ...patch };
    pageIndex = 0;
    rebuildCanvas(true);
  }

  function resetFacets(): void {
    setFacets(EMPTY_FACET_FILTER);
  }

  function setCategory(cat: WordKind | 'all'): void {
    setFacets({ kind: cat });
  }

  function nextPage(): void {
    if (windowSlice.pageCount <= 1) return;
    pageIndex = (pageIndex + 1) % windowSlice.pageCount;
    rebuildCanvas(true);
  }

  function setGlossMode(mode: GlossMode): void {
    glossMode = mode;
    hud.updateGlossButton(mode);
    renderOnce();
  }

  function renderDeckMenu(): void {
    if (!deckMenuEl || !isMultiDeck) return;
    const isAll = activeDeckId === COMBINED_DECK_ID;
    const rows: string[] = [];
    rows.push(
      `<button type="button" class="deck-menu-item${isAll && facets.sourceGroup === 'all' ? ' is-active' : ''}" data-deck-id="${COMBINED_DECK_ID}">` +
        `<span><span class="deck-menu-name">全馆去重词云</span><span class="deck-menu-sub">跨 ${allDecks.length} 篇文章 · 每幕最多 ${getPageLimit()} 词</span></span>` +
        `<span class="deck-menu-meta">${combinedCloudPool.length} 词</span>` +
        `</button>`,
    );

    const buckets = groupDecksBySource(allDecks);
    for (const bucket of buckets) {
      const groupActive = isAll && facets.sourceGroup === bucket.group;
      rows.push(`<div class="deck-menu-divider"></div>`);
      rows.push(
        `<div class="deck-group-head">` +
          `<span class="deck-group-label">${escapeHtml(bucket.label)}<em>${bucket.decks.length}篇 · ${bucket.uniqueWordCount}词</em></span>` +
          `<button type="button" class="deck-group-cloud${groupActive ? ' is-active' : ''}" data-group-cloud="${escapeHtml(bucket.group)}">仅看此类词云 →</button>` +
          `</div>`,
      );
      for (const d of bucket.decks) {
        const active = activeDeckId === d.id;
        rows.push(
          `<button type="button" class="deck-menu-item${active ? ' is-active' : ''}" data-deck-id="${escapeHtml(d.id)}">` +
            `<span><span class="deck-menu-name">${escapeHtml(d.title)}</span><span class="deck-menu-sub">${escapeHtml(d.sourceSub || d.source || d.subtitle)}</span></span>` +
            `<span class="deck-menu-meta">${d.words.length} 词</span>` +
            `</button>`,
        );
      }
    }
    deckMenuEl.innerHTML = rows.join('');
    deckMenuEl.querySelectorAll<HTMLButtonElement>('[data-deck-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.deckId;
        if (id) setDeck(id);
      });
    });
    deckMenuEl.querySelectorAll<HTMLButtonElement>('[data-group-cloud]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const grp = btn.dataset.groupCloud;
        if (!grp) return;
        setDeck(COMBINED_DECK_ID);
        setFacets({ sourceGroup: grp, sourceSub: 'all' });
      });
    });
  }

  function renderFilterPanel(): void {
    if (!filterPanelEl) return;
    const summary = summarizeFacets(currentPool, facets.sourceGroup);

    const makeRow = <T extends string>(
      title: string,
      groupAttr: string,
      currentVal: T | 'all',
      options: Array<{ key: T; label: string; count: number }>,
    ): string => {
      if (options.length === 0) return '';
      const chips = [
        `<button type="button" class="fp-chip${currentVal === 'all' ? ' is-active' : ''}" data-fg="${groupAttr}" data-fv="all">全部</button>`,
        ...options.map(
          (o) =>
            `<button type="button" class="fp-chip${currentVal === o.key ? ' is-active' : ''}" data-fg="${groupAttr}" data-fv="${escapeHtml(o.key)}">${escapeHtml(o.label)}<em>${o.count}</em></button>`,
        ),
      ].join('');
      return `<div class="fp-group"><div class="fp-label">${title}</div><div class="fp-chips">${chips}</div></div>`;
    };

    const tagOpts = summary.tags.map((t) => ({ key: t.key, label: t.key, count: t.count }));
    const showSourceGroups = summary.sourceGroups.length > 1;
    const showSourceSubs = summary.sourceSubs.length > 1;

    filterPanelEl.innerHTML =
      `<div class="fp-head">` +
      `  <span class="fp-title">多维词云筛选</span>` +
      `  <button type="button" class="fp-reset" id="fp-reset">重置</button>` +
      `</div>` +
      (showSourceGroups ? makeRow('来源大类', 'sourceGroup', facets.sourceGroup, summary.sourceGroups) : '') +
      (showSourceSubs ? makeRow('来源细类 / 套卷', 'sourceSub', facets.sourceSub, summary.sourceSubs) : '') +
      makeRow('难度等级', 'level', facets.level, summary.levels) +
      makeRow('词性', 'posGroup', facets.posGroup, summary.posGroups) +
      makeRow('常用 / 生僻', 'rarity', facets.rarity, summary.rarities) +
      (tagOpts.length > 0 ? makeRow('主题与扩展标签', 'tag', facets.tag, tagOpts) : '') +
      `<div class="fp-foot">` +
      `  <span>命中 ${windowSlice.totalMatched} / ${currentPool.length} 词</span>` +
      `  <span>当前画幕 ${activeWords.length} 词${windowSlice.pageCount > 1 ? `（第 ${windowSlice.pageIndex + 1}/${windowSlice.pageCount} 幕）` : ''}</span>` +
      `</div>`;

    filterPanelEl.querySelector('#fp-reset')?.addEventListener('click', resetFacets);

    filterPanelEl.querySelectorAll<HTMLButtonElement>('.fp-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        const g = btn.dataset.fg;
        const v = btn.dataset.fv ?? 'all';
        if (g === 'sourceGroup') setFacets({ sourceGroup: v, sourceSub: 'all' });
        else if (g === 'sourceSub') setFacets({ sourceSub: v });
        else if (g === 'level') setFacets({ level: v });
        else if (g === 'posGroup') setFacets({ posGroup: v as PosGroup | 'all' });
        else if (g === 'rarity') setFacets({ rarity: v as WordRarity | 'all' });
        else if (g === 'tag') setFacets({ tag: v });
      });
    });
  }

  function closePopovers(): void {
    deckMenuOpen = false;
    filterOpen = false;
    if (deckMenuEl) deckMenuEl.hidden = true;
    if (filterPanelEl) filterPanelEl.hidden = true;
    if (btnDeckSwitch) btnDeckSwitch.setAttribute('aria-expanded', 'false');
    if (btnFilter) btnFilter.setAttribute('aria-expanded', 'false');
  }

  function getNavigationWordList(currentId: string): VocabWord[] {
    return activeWords.some((w) => w.id === currentId) ? activeWords : currentPool;
  }

  function openWordSheet(wordId: string, flyCanvas = false): void {
    const word = wordById.get(wordId);
    if (!word) return;
    closePopovers();

    openWordId = wordId;
    seenIds.add(wordId);
    saveSeenIds(activeDeckId, seenIds, persistSeen);

    if (flyCanvas) {
      const item = items.find((it) => it.word.id === wordId);
      if (item) {
        const z = camera.getState().zoom;
        camera.flyTo(item.x, item.y, z < 1.25 ? 1.32 : z);
        camera.snapNow();
      }
    }

    renderOnce();
    stopLoop();

    renderWordSheet(wordSheet, {
      word,
      allWords: currentPool,
      paragraphs: currentParagraphs,
      navList: getNavigationWordList(word.id),
      onClose: closeSheets,
      onSelectWord: (nextId) => openWordSheet(nextId, true),
      onOpenPassage: (focusId) => openPassageSheet(focusId),
    });

    document.body.classList.add('has-modal');
    document.body.classList.remove('is-idle');
    wordBackdrop.hidden = false;
    passageBackdrop.hidden = true;
    passageOpen = false;
  }

  function renderCurrentPassage(): void {
    renderPassageSheet(passageSheet, {
      title: currentTitle,
      subtitle: currentSubtitle,
      paragraphs: currentParagraphs,
      sourcePool: hasActiveFacets(facets) ? matchedWords : currentPool,
      activeCategory: facets.kind,
      passageMarks,
      focusWordId: passageFocusWordId,
      activeSentenceKey,
      onClose: closeSheets,
      onToggleMarks: (marks) => {
        passageMarks = marks;
        renderCurrentPassage();
      },
      onSelectSentence: (key) => {
        activeSentenceKey = key;
        updateActiveSentenceHighlight(passageSheet, key);
      },
      onSelectWord: (wordId) => openWordSheet(wordId, false),
    });
  }

  function openPassageSheet(focusWordId: string | null = null): void {
    if (activeDeckId === COMBINED_DECK_ID || currentParagraphs.length === 0) return;
    closePopovers();
    passageOpen = true;
    openWordId = null;
    passageFocusWordId = focusWordId;
    stopLoop();

    if (focusWordId) {
      const fw = wordById.get(focusWordId);
      const para = fw && fw.paragraph > 0 ? currentParagraphs.find((p) => p.index === fw.paragraph) : null;
      if (fw && para) {
        const sIdx = para.sentences.findIndex((s) =>
          s.en.toLowerCase().includes(fw.matchInText.toLowerCase()),
        );
        if (sIdx !== -1) activeSentenceKey = `${para.index}-${sIdx}`;
      }
    }

    renderCurrentPassage();
    document.body.classList.add('has-modal');
    document.body.classList.remove('is-idle');
    wordBackdrop.hidden = true;
    passageBackdrop.hidden = false;

    if (focusWordId) {
      requestAnimationFrame(() => {
        const target = passageSheet.querySelector<HTMLElement>(
          `.ps-word[data-word-id="${CSS.escape(focusWordId)}"]`,
        );
        if (target) target.scrollIntoView({ block: 'center', behavior: 'smooth' });
      });
    }
  }

  function closeSheets(): void {
    closePopovers();
    openWordId = null;
    passageOpen = false;
    passageFocusWordId = null;
    wordBackdrop.hidden = true;
    passageBackdrop.hidden = true;
    document.body.classList.remove('has-modal');
    bumpActivity();
    renderOnce();
    ensureLoop();
  }

  bindStageInteractions({
    stageEl,
    camera,
    renderer,
    hasModal: () => Boolean(openWordId || passageOpen),
    hasWordOpen: () => Boolean(openWordId),
    hasPassageOpen: () => passageOpen,
    onPointerHover: (x, y, hoveredId) => {
      pointerX = x;
      pointerY = y;
      pointerActive = true;
      hoveredWordId = hoveredId;
    },
    onWordClick: (id) => openWordSheet(id, true),
    onFrameWorld: frameCurrentWorld,
    onStepWord: (delta) => {
      if (!openWordId) return;
      const navList = getNavigationWordList(openWordId);
      const idx = navList.findIndex((w) => w.id === openWordId);
      const next = navList[(idx + delta + navList.length) % navList.length];
      openWordSheet(next.id, true);
    },
    onCloseSheets: closeSheets,
    onClosePopovers: closePopovers,
    onActivity: bumpActivity,
  });

  btnEmptyReset?.addEventListener('click', resetFacets);

  if (btnDeckSwitch && deckMenuEl) {
    btnDeckSwitch.addEventListener('click', (ev) => {
      ev.stopPropagation();
      filterOpen = false;
      if (filterPanelEl) filterPanelEl.hidden = true;
      deckMenuOpen = !deckMenuOpen;
      if (deckMenuOpen) renderDeckMenu();
      deckMenuEl.hidden = !deckMenuOpen;
      btnDeckSwitch.setAttribute('aria-expanded', String(deckMenuOpen));
      bumpActivity();
    });
  }

  if (btnFilter && filterPanelEl) {
    btnFilter.addEventListener('click', (ev) => {
      ev.stopPropagation();
      deckMenuOpen = false;
      if (deckMenuEl) deckMenuEl.hidden = true;
      filterOpen = !filterOpen;
      if (filterOpen) renderFilterPanel();
      filterPanelEl.hidden = !filterOpen;
      btnFilter.setAttribute('aria-expanded', String(filterOpen));
      bumpActivity();
    });
  }

  if (btnPage) {
    btnPage.addEventListener('click', () => nextPage());
  }

  document.addEventListener('click', (ev) => {
    const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [];
    const t = ev.target as Node | null;
    const inDeck = Boolean(
      deckMenuEl && (path.includes(deckMenuEl) || (t && deckMenuEl.contains(t)) || (btnDeckSwitch && (path.includes(btnDeckSwitch) || t === btnDeckSwitch))),
    );
    if (deckMenuOpen && deckMenuEl && !inDeck) {
      deckMenuOpen = false;
      deckMenuEl.hidden = true;
      btnDeckSwitch?.setAttribute('aria-expanded', 'false');
    }
    const inFilter = Boolean(
      filterPanelEl && (path.includes(filterPanelEl) || (t && filterPanelEl.contains(t)) || (btnFilter && (path.includes(btnFilter) || t === btnFilter))),
    );
    if (filterOpen && filterPanelEl && !inFilter) {
      filterOpen = false;
      filterPanelEl.hidden = true;
      btnFilter?.setAttribute('aria-expanded', 'false');
    }
  });

  btnPassage.addEventListener('click', () => openPassageSheet(null));
  btnFit.addEventListener('click', () => {
    const curZ = camera.getState().zoom;
    if (Math.abs(curZ - camera.fitZoom) < 0.06) camera.resetOpening();
    else camera.fitAll();
    bumpActivity();
  });
  btnGloss.addEventListener('click', () => {
    const order: GlossMode[] = ['near', 'show', 'hide'];
    setGlossMode(order[(order.indexOf(glossMode) + 1) % order.length]);
    bumpActivity();
  });
  btnShuffle.addEventListener('click', () => {
    seedCounter += 17;
    layoutResult = generateOrganicScatter(activeWords, seedCounter);
    items = layoutResult.items;
    worldW = layoutResult.worldWidth;
    worldH = layoutResult.worldHeight;
    renderer.setItems(items);
    camera.resize(window.innerWidth, window.innerHeight, worldW, worldH);
    frameCurrentWorld();
    camera.snapNow();
    renderOnce();
    bumpActivity();
  });
  btnZoomOut.addEventListener('click', () => {
    camera.zoomBy(1 / 1.28);
    bumpActivity();
  });
  btnZoomIn.addEventListener('click', () => {
    camera.zoomBy(1.28);
    bumpActivity();
  });
  btnZoomReset.addEventListener('click', () => {
    camera.resetOpening();
    bumpActivity();
  });
  wordBackdrop.addEventListener('click', (ev) => {
    if (ev.target === wordBackdrop) closeSheets();
  });
  passageBackdrop.addEventListener('click', (ev) => {
    if (ev.target === passageBackdrop) closeSheets();
  });

  window.addEventListener('resize', () => {
    renderer.resize(window.innerWidth, window.innerHeight);
    camera.resize(window.innerWidth, window.innerHeight, worldW, worldH);
    renderOnce();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopLoop();
    else ensureLoop();
  });

  setGlossMode('near');
  hud.renderCategoryBar(currentPool, facets.kind, setCategory);
  syncTopBar();
  camera.snapNow();
  renderOnce();
  ensureLoop();
  bumpActivity();

  window.__FLOAT_QA__ = {
    getMetrics: () => {
      const st = camera.getState();
      const stats = renderer.getStats();
      return {
        renderer: stats.backend,
        atlasLayers: stats.atlasLayers,
        atlasSprites: stats.atlasSprites,
        drawCalls: stats.drawCalls,
        wordCount: items.length,
        activeWordsCount: items.length,
        totalMatched: windowSlice.totalMatched,
        pageIndex: windowSlice.pageIndex,
        pageCount: windowSlice.pageCount,
        activeDeckId,
        deckCount: allDecks.length,
        ledgerCount: currentPool.filter((w) => w.ledger).length,
        worldW,
        worldH,
        zoom: Math.round(st.zoom * 1000) / 1000,
        fitZoom: Math.round(st.fitZoom * 1000) / 1000,
        overlaps: findScatterOverlaps(items, 1, worldW, worldH).length,
        visibleWordCount: lastVisibleCount,
        openWordId,
        passageOpen,
        activeCategory: facets.kind,
        facets: { ...facets },
        glossMode,
      };
    },
    getWordRect: (id) => {
      const r = renderer.getWordRect(id);
      return r ? { x: r.centerX, y: r.centerY, w: r.w, h: r.h, boxX: r.x, boxY: r.y } : null;
    },
    openWord: (id) => openWordSheet(id, false),
    openPassage: (focusId = null) => openPassageSheet(focusId),
    closeSheets,
    setZoom: (z) => {
      const st = camera.getState();
      camera.flyTo(st.cx, st.cy, z);
      camera.snapNow();
      renderOnce();
    },
    fitAll: () => {
      camera.fitAll();
      camera.snapNow();
      renderOnce();
    },
    resetOpening: () => {
      camera.resetOpening();
      camera.snapNow();
      renderOnce();
    },
    setCategory,
    setGlossMode,
    hoverSentence: (p, s) => {
      activeSentenceKey = `${p}-${s}`;
      updateActiveSentenceHighlight(passageSheet, activeSentenceKey);
    },
    setDeck,
    setFacets,
    nextPage,
    getLibraryMetrics: () => ({
      deckCount: allDecks.length,
      deckIds: allDecks.map((d) => d.id),
      combinedUniqueCount: combinedCloudPool.length,
      activeDeckId,
      facetsSummary: summarizeFacets(currentPool),
    }),
  };
}
