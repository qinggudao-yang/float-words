import { CATEGORY_META } from '../data/categories';
import {
  LEVEL_LABELS,
  POS_LABELS,
  RARITY_LABELS,
  inferLevel,
  inferPosGroup,
  inferRarity,
  labelForSourceGroup,
} from '../data/facets';
import type { PassageParagraph, VocabWord } from '../types';
import {
  bindInlineWordTriggers,
  escapeHtml,
  renderAnnotatedSentence,
  safeWordKind,
  speakWord,
} from './annotate';

export interface WordSheetOptions {
  word: VocabWord;
  allWords: VocabWord[];
  paragraphs: PassageParagraph[];
  navList: VocabWord[];
  onClose: () => void;
  onSelectWord: (wordId: string) => void;
  onOpenPassage: (wordId: string) => void;
}

export function renderWordSheet(container: HTMLElement, opts: WordSheetOptions): void {
  const { word, allWords, paragraphs, navList } = opts;
  const kind = safeWordKind(word.kind);
  const meta = CATEGORY_META[kind];
  const gaugeHtml = [1, 2, 3, 4]
    .map((n) => `<i class="${n <= meta.orderIndex ? 'is-on' : ''}"></i>`)
    .join('');

  const paraInfo =
    word.paragraph > 0 ? (paragraphs.find((p) => p.index === word.paragraph) ?? null) : null;
  const isCrossCloud = Boolean(word.occurrences && word.occurrences.length > 0 && paragraphs.length === 0);
  const paraLabel = isCrossCloud
    ? `跨篇出现 ${word.docFreq ?? word.occurrences!.length} 次`
    : paraInfo
      ? `Paragraph ${paraInfo.label} · ${paraInfo.theme}`
      : '拓展语境';

  const lv = inferLevel(word);
  const pg = word.posGroup ?? inferPosGroup(word.pos, word.term);
  const rr = inferRarity(word);
  const facetChips: string[] = [
    ...(word.sourceGroup ? [labelForSourceGroup(word.sourceGroup)] : []),
    LEVEL_LABELS[lv] ?? lv,
    POS_LABELS[pg] ?? pg,
    RARITY_LABELS[rr] ?? rr,
    ...(word.tags ?? []),
  ];
  const facetPillsHtml =
    `<div class="ws-facet-pills">` +
    facetChips.map((c) => `<span class="ws-facet-chip">${escapeHtml(c)}</span>`).join('') +
    `</div>`;

  const rows: Array<{ key: string; val: string; isTwist?: boolean }> = [];
  if (word.twist) rows.push({ key: '僻义', val: word.twist, isTwist: true });
  if (word.root) rows.push({ key: '词根', val: word.root });
  if (word.confusable) rows.push({ key: '辨析', val: word.confusable });
  if (word.paraphrase) rows.push({ key: '改写', val: word.paraphrase });
  if (word.note) rows.push({ key: '笔记', val: word.note });

  const ledgerRowsHtml = rows
    .map(
      (r) =>
        `<div class="ws-row-key">${escapeHtml(r.key)}</div>` +
        `<div class="ws-row-val${r.isTwist ? ' is-twist' : ''}">${escapeHtml(r.val)}</div>`,
    )
    .join('');

  let contextRowHtml = '';
  if (paraInfo) {
    const paraCandidates = allWords
      .filter((w) => w.paragraph === paraInfo.index)
      .slice()
      .sort((a, b) => b.matchInText.length - a.matchInText.length);

    let targetSentIdx = paraInfo.sentences.findIndex((s) => s.en === word.sentence);
    if (targetSentIdx === -1) {
      targetSentIdx = paraInfo.sentences.findIndex((s) =>
        s.en.toLowerCase().includes(word.matchInText.toLowerCase()),
      );
    }

    const paraEnHtml = paraInfo.sentences
      .map((s, sIdx) => {
        const isTarget = sIdx === targetSentIdx;
        const inner = renderAnnotatedSentence(s.en, paraCandidates, {
          highlightId: word.id,
          markHighlight: true,
          buttonClass: 'ws-para-word',
        });
        return `<span class="ws-para-sent${isTarget ? ' is-target' : ''}">${inner}</span>`;
      })
      .join(' ');

    const paraZhHtml = paraInfo.sentences
      .map((s, sIdx) => {
        const isTarget = sIdx === targetSentIdx;
        return `<span class="ws-para-zh-sent${isTarget ? ' is-target' : ''}">${escapeHtml(s.zh)}</span>`;
      })
      .join('');

    contextRowHtml =
      `  <div class="ws-row-key">原段</div>` +
      `  <div class="ws-row-val">` +
      `    <p class="ws-para-en">${paraEnHtml}</p>` +
      `    <div class="ws-para-zh-block">` +
      `      <p class="ws-para-zh">${paraZhHtml}</p>` +
      `      <button type="button" class="ws-jump-btn" id="ws-jump-passage">查看全文 →</button>` +
      `    </div>` +
      `  </div>`;
  } else if (isCrossCloud && word.occurrences) {
    const occHtml = word.occurrences
      .map((occ) => {
        const occWord: VocabWord = {
          ...word,
          matchInText: occ.matchInText || word.matchInText,
        };
        const q = renderAnnotatedSentence(occ.sentence, [occWord], {
          highlightId: word.id,
          markHighlight: true,
          buttonClass: 'ws-para-word',
        });
        const srcBadge = occ.sourceGroup ? `[${labelForSourceGroup(occ.sourceGroup)}] ` : '';
        const posTag = occ.pos && occ.pos !== word.pos ? ` (${occ.pos} ${occ.gloss ?? ''})` : '';
        return (
          `<div class="ws-occ-item">` +
          `  <div class="ws-occ-source">${escapeHtml(srcBadge + occ.deckTitle)}${occ.paragraph > 0 ? ` · P${occ.paragraph}` : ''}${escapeHtml(posTag)}</div>` +
          `  <p class="ws-quote">${q}</p>` +
          `  <p class="ws-quote-zh">${escapeHtml(occ.translation)}</p>` +
          `</div>`
        );
      })
      .join('');
    contextRowHtml =
      `  <div class="ws-row-key">出处</div>` +
      `  <div class="ws-row-val"><div class="ws-occ-list">${occHtml}</div></div>`;
  } else {
    const quoteHtml = renderAnnotatedSentence(word.sentence, [word], {
      highlightId: word.id,
      markHighlight: true,
      buttonClass: 'ws-para-word',
    });
    contextRowHtml =
      `  <div class="ws-row-key">语境</div>` +
      `  <div class="ws-row-val">` +
      `    <p class="ws-quote">${quoteHtml}</p>` +
      `    <div class="ws-quote-zh-row">` +
      `      <p class="ws-quote-zh">${escapeHtml(word.translation)}</p>` +
      `    </div>` +
      `  </div>`;
  }

  const idx = navList.findIndex((w) => w.id === word.id);
  const prevWord = navList[(idx - 1 + navList.length) % navList.length];
  const nextWord = navList[(idx + 1) % navList.length];
  const progressPct = (((idx + 1) / navList.length) * 100).toFixed(1);

  container.innerHTML =
    `<div class="ws-top">` +
    `  <div class="ws-meta-left">` +
    `    <span class="ws-gauge" aria-hidden="true">${gaugeHtml}</span>` +
    `    <span class="ws-cat-label">${escapeHtml(meta.label)}</span>` +
    `    <span class="corner-sep" aria-hidden="true">·</span>` +
    `    <span class="ws-para-tag">${escapeHtml(paraLabel)}</span>` +
    (word.ledger ? `    <span class="ws-ledger-note">总账核心</span>` : '') +
    `  </div>` +
    `  <button type="button" class="sheet-close" id="ws-close" aria-label="关闭">×</button>` +
    `</div>` +
    `<div class="ws-hero">` +
    `  <div class="ws-term-row">` +
    `    <h2 id="ws-term" class="ws-term kind-${kind}">${escapeHtml(word.term)}</h2>` +
    `    <div class="ws-phonetic-row">` +
    `      <span>${escapeHtml(word.phonetic)}</span>` +
    `      <button type="button" class="ws-speak" id="ws-speak" aria-label="朗读发音">` +
    `        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">` +
    `          <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>` +
    `          <path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>` +
    `          <path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>` +
    `        </svg>` +
    `      </button>` +
    `      <span class="ws-pos">${escapeHtml(word.pos)}</span>` +
    `    </div>` +
    `  </div>` +
    `  <p class="ws-gloss">${escapeHtml(word.gloss)}</p>` +
    `  <p class="ws-meaning">${escapeHtml(word.meaning)}</p>` +
    facetPillsHtml +
    `</div>` +
    `<div class="ws-ledger">` +
    ledgerRowsHtml +
    contextRowHtml +
    `</div>` +
    `<div class="ws-footer">` +
    `  <button type="button" class="ws-nav-btn" id="ws-prev">← ${escapeHtml(prevWord.term)}</button>` +
    `  <div class="ws-progress-wrap">` +
    `    <div class="ws-progress-track"><div class="ws-progress-fill" style="width:${progressPct}%"></div></div>` +
    `    <span class="ws-progress-num">${idx + 1} / ${navList.length}</span>` +
    `  </div>` +
    `  <button type="button" class="ws-nav-btn is-next" id="ws-next">${escapeHtml(nextWord.term)} →</button>` +
    `</div>`;

  (container.querySelector('#ws-close') as HTMLButtonElement).addEventListener(
    'click',
    opts.onClose,
  );
  const speakBtn = container.querySelector('#ws-speak') as HTMLButtonElement;
  speakBtn.addEventListener('click', () => speakWord(word.term, speakBtn));
  (container.querySelector('#ws-prev') as HTMLButtonElement).addEventListener('click', () =>
    opts.onSelectWord(prevWord.id),
  );
  (container.querySelector('#ws-next') as HTMLButtonElement).addEventListener('click', () =>
    opts.onSelectWord(nextWord.id),
  );

  bindInlineWordTriggers(container, '.ws-para-word', opts.onSelectWord);

  const jumpBtn = container.querySelector('#ws-jump-passage') as HTMLButtonElement | null;
  if (jumpBtn) {
    jumpBtn.addEventListener('click', () => opts.onOpenPassage(word.id));
  }
}
