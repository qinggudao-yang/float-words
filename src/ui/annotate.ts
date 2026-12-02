import type { VocabWord, WordKind } from '../types';

const VALID_KINDS = new Set<WordKind>(['syllabus', 'abstract', 'polysemy', 'beyond']);

export function safeWordKind(kind: unknown): WordKind {
  return typeof kind === 'string' && VALID_KINDS.has(kind as WordKind)
    ? (kind as WordKind)
    : 'syllabus';
}

export function escapeHtml(str: string | null | undefined): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function speakWord(term: string, btn: HTMLButtonElement): void {
  if (typeof window.speechSynthesis === 'undefined') return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(term);
    utter.lang = 'en-US';
    utter.rate = 0.92;
    btn.classList.add('is-speaking');
    utter.onend = () => btn.classList.remove('is-speaking');
    utter.onerror = () => btn.classList.remove('is-speaking');
    window.speechSynthesis.speak(utter);
  } catch {
    btn.classList.remove('is-speaking');
  }
}

export interface AnnotateOptions {
  highlightId?: string | null;
  markHighlight?: boolean;
  buttonClass: string;
  focusedId?: string | null;
}

export function renderAnnotatedSentence(
  en: string,
  candidates: VocabWord[],
  opts: AnnotateOptions,
): string {
  if (candidates.length === 0) return escapeHtml(en);

  interface SpanMatch {
    start: number;
    end: number;
    word: VocabWord;
  }

  const taken: SpanMatch[] = [];
  const lowerEn = en.toLowerCase();

  for (const w of candidates) {
    const needle = w.matchInText.toLowerCase();
    let searchFrom = 0;
    while (searchFrom < lowerEn.length) {
      const idx = lowerEn.indexOf(needle, searchFrom);
      if (idx === -1) break;
      const end = idx + needle.length;
      const before = idx > 0 ? lowerEn[idx - 1] : ' ';
      const after = end < lowerEn.length ? lowerEn[end] : ' ';
      const validBoundary = !/[a-z]/.test(before) && !/[a-z]/.test(after);
      const overlaps = taken.some((t) => !(end <= t.start || idx >= t.end));
      if (validBoundary && !overlaps) {
        taken.push({ start: idx, end, word: w });
        break;
      }
      searchFrom = idx + 1;
    }
  }

  taken.sort((a, b) => a.start - b.start);

  let out = '';
  let cursor = 0;
  for (const t of taken) {
    if (t.start > cursor) out += escapeHtml(en.slice(cursor, t.start));
    const slice = escapeHtml(en.slice(t.start, t.end));
    if (opts.markHighlight && opts.highlightId === t.word.id) {
      out += `<mark>${slice}</mark>`;
    } else {
      const focusedClass = opts.focusedId === t.word.id ? ' is-focused' : '';
      const cls = `${escapeHtml(opts.buttonClass)} kind-${safeWordKind(t.word.kind)}${focusedClass}`;
      out += `<span role="button" tabindex="0" class="${cls}" data-word-id="${escapeHtml(t.word.id)}">${slice}</span>`;
    }
    cursor = t.end;
  }
  if (cursor < en.length) out += escapeHtml(en.slice(cursor));
  return out;
}

export function bindInlineWordTriggers(
  root: HTMLElement,
  selector: string,
  onSelect: (wordId: string) => void,
): void {
  root.querySelectorAll<HTMLElement>(selector).forEach((el) => {
    const activate = (ev: Event) => {
      ev.stopPropagation();
      const targetId = el.dataset.wordId;
      if (targetId) onSelect(targetId);
    };
    el.addEventListener('click', activate);
    el.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        activate(ev);
      }
    });
  });
}
