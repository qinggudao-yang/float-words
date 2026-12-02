import { CATEGORY_META, CATEGORY_ORDER } from '../data/categories';
import type { PassageParagraph, VocabWord, WordKind } from '../types';
import { bindInlineWordTriggers, escapeHtml, renderAnnotatedSentence } from './annotate';

export interface PassageSheetOptions {
  title: string;
  subtitle: string;
  paragraphs: PassageParagraph[];
  sourcePool: VocabWord[];
  activeCategory: WordKind | 'all';
  passageMarks: boolean;
  focusWordId: string | null;
  activeSentenceKey: string | null;
  onClose: () => void;
  onToggleMarks: (marks: boolean) => void;
  onSelectSentence: (key: string) => void;
  onSelectWord: (wordId: string) => void;
}

export function updateActiveSentenceHighlight(container: HTMLElement, key: string): void {
  container.querySelectorAll<HTMLElement>('.ps-sent').forEach((el) => {
    el.classList.toggle('is-active', el.dataset.key === key);
  });
  container.querySelectorAll<HTMLElement>('.ps-zh-item').forEach((el) => {
    el.classList.toggle('is-active', el.dataset.key === key);
  });
}

export function renderPassageSheet(container: HTMLElement, opts: PassageSheetOptions): void {
  const {
    title,
    subtitle,
    paragraphs,
    sourcePool,
    activeCategory,
    passageMarks,
    focusWordId,
    activeSentenceKey,
  } = opts;

  container.classList.toggle('hide-marks', !passageMarks);

  const visibleKinds = activeCategory === 'all' ? CATEGORY_ORDER : [activeCategory];
  const legendHtml = visibleKinds
    .map((kind) => {
      const meta = CATEGORY_META[kind];
      return `<span class="ps-legend-item"><i class="ps-swatch kind-${kind}"></i>${escapeHtml(meta.label)}</span>`;
    })
    .join('');

  const parasHtml = paragraphs
    .map((para) => {
      const paraCandidates = sourcePool
        .filter((w) => w.paragraph === para.index)
        .slice()
        .sort((a, b) => b.matchInText.length - a.matchInText.length);

      const enSentsHtml = para.sentences
        .map((s, sIdx) => {
          const key = `${para.index}-${sIdx}`;
          const activeClass = activeSentenceKey === key ? ' is-active' : '';
          const annotated = renderAnnotatedSentence(s.en, paraCandidates, {
            buttonClass: 'ps-word',
            focusedId: focusWordId,
          });
          return `<span class="ps-sent${activeClass}" data-key="${key}">${annotated}</span>`;
        })
        .join(' ');

      const zhSentsHtml = para.sentences
        .map((s, sIdx) => {
          const key = `${para.index}-${sIdx}`;
          const activeClass = activeSentenceKey === key ? ' is-active' : '';
          return `<div class="ps-zh-item${activeClass}" data-key="${key}">${escapeHtml(s.zh)}</div>`;
        })
        .join('');

      return (
        `<section class="ps-para">` +
        `  <div class="ps-para-rail">` +
        `    <span class="ps-roman">${escapeHtml(para.label)}</span>` +
        `    <span class="ps-theme">${escapeHtml(para.theme)}</span>` +
        `  </div>` +
        `  <p class="ps-en">${enSentsHtml}</p>` +
        `  <div class="ps-zh-col">${zhSentsHtml}</div>` +
        `</section>`
      );
    })
    .join('');

  const scopeSuffix =
    activeCategory === 'all' ? '' : ` · 仅标示「${CATEGORY_META[activeCategory].label}」`;

  container.innerHTML =
    `<div class="ps-header">` +
    `  <div>` +
    `    <h2 id="ps-heading" class="ps-title">${escapeHtml(title)}</h2>` +
    `    <p class="ps-subtitle">${escapeHtml(subtitle)} · 悬停或轻点英文句子即显边栏中文译文${escapeHtml(scopeSuffix)}</p>` +
    `  </div>` +
    `  <div class="ps-actions">` +
    `    <div class="ps-toggle" role="group" aria-label="原文词汇标示切换">` +
    `      <button type="button" id="btn-marks-on" class="${passageMarks ? 'is-active' : ''}">标词</button>` +
    `      <button type="button" id="btn-marks-off" class="${!passageMarks ? 'is-active' : ''}">净版</button>` +
    `    </div>` +
    `    <button type="button" class="sheet-close" id="ps-close" aria-label="关闭">×</button>` +
    `  </div>` +
    `</div>` +
    `<div class="ps-legend">${legendHtml}</div>` +
    `<div class="ps-paragraphs">${parasHtml}</div>`;

  (container.querySelector('#ps-close') as HTMLButtonElement).addEventListener(
    'click',
    opts.onClose,
  );
  (container.querySelector('#btn-marks-on') as HTMLButtonElement).addEventListener('click', () =>
    opts.onToggleMarks(true),
  );
  (container.querySelector('#btn-marks-off') as HTMLButtonElement).addEventListener('click', () =>
    opts.onToggleMarks(false),
  );

  container.querySelectorAll<HTMLElement>('.ps-sent').forEach((el) => {
    const key = el.dataset.key!;
    el.addEventListener('pointerenter', () => opts.onSelectSentence(key));
    el.addEventListener('click', () => opts.onSelectSentence(key));
  });

  bindInlineWordTriggers(container, '.ps-word', opts.onSelectWord);
}
