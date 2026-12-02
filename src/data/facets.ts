import type {
  PassageDeck,
  PosGroup,
  SourceGroup,
  VocabWord,
  WordKind,
  WordLevel,
  WordOccurrence,
  WordRarity,
} from '../types';

export interface FacetFilter {
  kind: WordKind | 'all';
  sourceGroup: SourceGroup | 'all';
  sourceSub: string | 'all';
  level: string | 'all';
  posGroup: PosGroup | 'all';
  rarity: WordRarity | 'all';
  tag: string | 'all';
}

export const EMPTY_FACET_FILTER: FacetFilter = {
  kind: 'all',
  sourceGroup: 'all',
  sourceSub: 'all',
  level: 'all',
  posGroup: 'all',
  rarity: 'all',
  tag: 'all',
};

export const SOURCE_GROUP_LABELS: Record<string, string> = {
  'cet6-real': '六级真题',
  'cet6-practice': '六级模拟精读',
  social: '社媒 / 推特',
  web: '外刊 / 网页',
  book: '英文原著 / 书摘',
  other: '其他来源',
};

export const SOURCE_GROUP_ORDER = ['cet6-real', 'cet6-practice', 'web', 'social', 'book', 'other'];

export const LEVEL_LABELS: Record<string, string> = {
  cet4: '四级',
  cet6: '六级',
  kaoyan: '考研',
  ielts: '雅思',
  gre: 'GRE',
  beyond: '超纲',
};

export const POS_LABELS: Record<PosGroup, string> = {
  'n.': '名词 n.',
  'v.': '动词 v.',
  'adj.': '形容词 adj.',
  'adv.': '副词 adv.',
  phrase: '短语/搭配',
  other: '其他',
};

export const RARITY_LABELS: Record<WordRarity, string> = {
  common: '常用高频',
  academic: '学术中频',
  rare: '生僻低频',
};

export function labelForSourceGroup(group?: string): string {
  if (!group) return SOURCE_GROUP_LABELS.other;
  return SOURCE_GROUP_LABELS[group] ?? group;
}

export function inferDeckSourceGroup(deck: PassageDeck): SourceGroup {
  if (deck.sourceGroup) return deck.sourceGroup;
  const hay = `${deck.id} ${deck.source ?? ''} ${deck.subtitle ?? ''}`.toLowerCase();
  if (hay.includes('真题') || /202\d-\d\d.*cet6/.test(hay)) return 'cet6-real';
  if (hay.includes('cet-6') || hay.includes('cet6') || hay.includes('六级')) return 'cet6-practice';
  if (hay.includes('twitter') || hay.includes('x.com') || hay.includes('推特')) return 'social';
  if (hay.includes('book') || hay.includes('书摘') || hay.includes('原著')) return 'book';
  if (hay.includes('http') || hay.includes('web') || hay.includes('外刊')) return 'web';
  return 'other';
}

export function inferDeckSourceSub(deck: PassageDeck): string {
  if (deck.sourceSub) return deck.sourceSub;
  return deck.source || deck.title;
}

export function inferPosGroup(pos: string, term: string): PosGroup {
  const p = (pos || '').toLowerCase().trim();
  if (p.includes('phr') || p.includes('idiom') || p.includes('搭配') || p.includes('短语')) {
    return 'phrase';
  }
  if (term.trim().includes(' ')) return 'phrase';
  if (/\badv\b/.test(p) || p.startsWith('adv.')) return 'adv.';
  if (/\badj\b/.test(p) || p.startsWith('adj.')) return 'adj.';
  if (/\bv\.|\bvt\.|\bvi\.|\bverb\b/.test(p) || p === 'v') return 'v.';
  if (/\bn\.|\bnoun\b/.test(p) || p === 'n') return 'n.';
  return 'other';
}

export function inferLevel(word: VocabWord): WordLevel | string {
  if (word.level) return word.level;
  if (word.kind === 'beyond') return 'beyond';
  return 'cet6';
}

export function inferRarity(word: VocabWord): WordRarity {
  if (word.rarity) return word.rarity;
  if (word.kind === 'beyond') return 'rare';
  if (word.tier === 3) return 'common';
  return 'academic';
}

const VALID_WORD_KINDS = new Set<WordKind>(['syllabus', 'abstract', 'polysemy', 'beyond']);

export function enrichWordFacets(
  word: VocabWord,
  deckSourceGroup?: SourceGroup,
  deckSourceSub?: string,
): VocabWord {
  const safeKind: WordKind = VALID_WORD_KINDS.has(word.kind) ? word.kind : 'syllabus';
  const safeTier: 1 | 2 | 3 = word.tier === 1 || word.tier === 2 || word.tier === 3 ? word.tier : 2;
  const safeGloss = typeof word.gloss === 'string' ? word.gloss : '';
  const safePos = typeof word.pos === 'string' ? word.pos : '';
  const normalized: VocabWord = {
    ...word,
    kind: safeKind,
    tier: safeTier,
    matchInText: word.matchInText || word.term,
    phonetic: typeof word.phonetic === 'string' ? word.phonetic : '',
    pos: safePos,
    gloss: safeGloss,
    meaning: typeof word.meaning === 'string' && word.meaning ? word.meaning : safeGloss,
    sentence: typeof word.sentence === 'string' ? word.sentence : '',
    translation: typeof word.translation === 'string' ? word.translation : '',
    paragraph: Number.isFinite(Number(word.paragraph)) ? Number(word.paragraph) : 0,
  };
  const posGroup = normalized.posGroup ?? inferPosGroup(normalized.pos, normalized.term);
  const level = inferLevel(normalized);
  const rarity = inferRarity(normalized);
  const sg = normalized.sourceGroup ?? deckSourceGroup ?? 'other';
  const ss = normalized.sourceSub ?? deckSourceSub;
  const sourceGroups = Array.from(new Set([...(normalized.sourceGroups ?? []), sg]));
  const sourceSubs = Array.from(new Set([...(normalized.sourceSubs ?? []), ...(ss ? [ss] : [])]));
  const tags = Array.isArray(normalized.tags) ? normalized.tags : [];
  return {
    ...normalized,
    posGroup,
    level,
    rarity,
    sourceGroup: sg,
    sourceGroups,
    sourceSub: ss,
    sourceSubs,
    tags,
  };
}

export function enrichDeck(deck: PassageDeck): PassageDeck {
  const sg = inferDeckSourceGroup(deck);
  const ss = inferDeckSourceSub(deck);
  return {
    ...deck,
    sourceGroup: sg,
    sourceSub: ss,
    words: deck.words.map((w) => enrichWordFacets(w, sg, ss)),
  };
}

/**
 * Deduplicate words across all loaded decks for cross-article word-cloud mode.
 * Preserves all sourceGroups & sourceSubs each word appeared in!
 */
export function buildCombinedCloudPool(decks: PassageDeck[]): VocabWord[] {
  const byKey = new Map<string, VocabWord>();
  const deckKeysByWord = new Map<string, Set<string>>();
  for (let deckIdx = 0; deckIdx < decks.length; deckIdx++) {
    const deck = enrichDeck(decks[deckIdx]);
    const uniqueDeckKey = `${deckIdx}:${deck.id}`;
    const sg = deck.sourceGroup!;
    const ss = deck.sourceSub!;
    for (const w of deck.words) {
      const key = w.term.trim().toLowerCase();
      const occ: WordOccurrence = {
        deckId: deck.id,
        deckTitle: deck.title,
        sourceGroup: sg,
        sourceSub: ss,
        paragraph: w.paragraph,
        sentence: w.sentence,
        translation: w.translation,
        matchInText: w.matchInText,
        pos: w.pos,
        posGroup: w.posGroup ?? inferPosGroup(w.pos, w.term),
        kind: w.kind,
        level: inferLevel(w),
        rarity: inferRarity(w),
        gloss: w.gloss,
        meaning: w.meaning,
        tags: w.tags ? [...w.tags] : [],
      };
      const existing = byKey.get(key);
      if (!existing) {
        deckKeysByWord.set(key, new Set([uniqueDeckKey]));
        byKey.set(key, {
          ...w,
          id: `cloud:${encodeURIComponent(key)}`,
          docFreq: 1,
          sourceGroup: sg,
          sourceGroups: [sg],
          sourceSub: ss,
          sourceSubs: [ss],
          occurrences: [occ],
          tags: Array.from(new Set([...(w.tags || [])])),
        });
      } else {
        const seenDecks = deckKeysByWord.get(key)!;
        seenDecks.add(uniqueDeckKey);
        const occs = existing.occurrences ?? [];
        const hasSameOcc = occs.some(
          (o) =>
            o.deckId === deck.id &&
            o.paragraph === occ.paragraph &&
            o.sentence === occ.sentence &&
            (o.matchInText ?? '') === (occ.matchInText ?? ''),
        );
        if (!hasSameOcc) occs.push(occ);
        const distinctDecks = seenDecks.size;
        const mergedTags = Array.from(new Set([...(existing.tags || []), ...(w.tags || [])]));
        const mergedSgs = Array.from(new Set([...(existing.sourceGroups || []), sg]));
        const mergedSss = Array.from(new Set([...(existing.sourceSubs || []), ss]));
        const primarySg = mergedSgs.includes('cet6-real') ? 'cet6-real' : existing.sourceGroup;
        byKey.set(key, {
          ...existing,
          docFreq: distinctDecks,
          tier: distinctDecks >= 2 ? 1 : existing.tier,
          sourceGroup: primarySg,
          sourceGroups: mergedSgs,
          sourceSubs: mergedSss,
          occurrences: occs,
          tags: mergedTags,
        });
      }
    }
  }
  return Array.from(byKey.values()).sort((a, b) => {
    const fd = (b.docFreq ?? 1) - (a.docFreq ?? 1);
    if (fd !== 0) return fd;
    return a.tier - b.tier;
  });
}

export function hasActiveFacets(f: FacetFilter): boolean {
  return (
    f.kind !== 'all' ||
    f.sourceGroup !== 'all' ||
    f.sourceSub !== 'all' ||
    f.level !== 'all' ||
    f.posGroup !== 'all' ||
    f.rarity !== 'all' ||
    f.tag !== 'all'
  );
}

function occurrenceMatchesFilter(occ: WordOccurrence, fallbackWord: VocabWord, filter: FacetFilter): boolean {
  const kind = occ.kind ?? fallbackWord.kind;
  const sg = occ.sourceGroup ?? fallbackWord.sourceGroup ?? 'other';
  const ss = occ.sourceSub ?? fallbackWord.sourceSub ?? '';
  const lv = occ.level ?? inferLevel(fallbackWord);
  const pg = occ.posGroup ?? fallbackWord.posGroup ?? inferPosGroup(occ.pos ?? fallbackWord.pos, fallbackWord.term);
  const rr = occ.rarity ?? inferRarity(fallbackWord);
  const tags = occ.tags ?? fallbackWord.tags ?? [];

  if (filter.kind !== 'all' && kind !== filter.kind) return false;
  if (filter.sourceGroup !== 'all' && sg !== filter.sourceGroup) return false;
  if (filter.sourceSub !== 'all' && ss !== filter.sourceSub) return false;
  if (filter.level !== 'all' && lv !== filter.level) return false;
  if (filter.posGroup !== 'all' && pg !== filter.posGroup) return false;
  if (filter.rarity !== 'all' && rr !== filter.rarity) return false;
  if (filter.tag !== 'all' && !tags.includes(filter.tag)) return false;
  return true;
}

export function applyFacetFilter(pool: VocabWord[], filter: FacetFilter): VocabWord[] {
  return pool.filter((w) => {
    if (w.occurrences && w.occurrences.length > 0) {
      return w.occurrences.some((occ) => occurrenceMatchesFilter(occ, w, filter));
    }
    if (filter.kind !== 'all' && w.kind !== filter.kind) return false;
    if (filter.sourceGroup !== 'all') {
      const sgs = w.sourceGroups ?? (w.sourceGroup ? [w.sourceGroup] : []);
      if (!sgs.includes(filter.sourceGroup)) return false;
    }
    if (filter.sourceSub !== 'all') {
      const sss = w.sourceSubs ?? (w.sourceSub ? [w.sourceSub] : []);
      if (!sss.includes(filter.sourceSub)) return false;
    }
    if (filter.level !== 'all' && inferLevel(w) !== filter.level) return false;
    if (filter.posGroup !== 'all' && (w.posGroup ?? inferPosGroup(w.pos, w.term)) !== filter.posGroup) {
      return false;
    }
    if (filter.rarity !== 'all' && inferRarity(w) !== filter.rarity) return false;
    if (filter.tag !== 'all' && !(w.tags && w.tags.includes(filter.tag))) return false;
    return true;
  });
}

export interface WindowSlice {
  words: VocabWord[];
  totalMatched: number;
  pageIndex: number;
  pageCount: number;
  pageSize: number;
}

export function sliceWordWindow(
  matched: VocabWord[],
  pageIndex: number,
  pageSize = 80,
): WindowSlice {
  const safeSize = Math.max(16, pageSize);
  const totalMatched = matched.length;
  if (totalMatched <= safeSize) {
    return { words: matched, totalMatched, pageIndex: 0, pageCount: 1, pageSize: safeSize };
  }
  const pageCount = Math.ceil(totalMatched / safeSize);
  const safeIdx = ((pageIndex % pageCount) + pageCount) % pageCount;
  const start = safeIdx * safeSize;
  return {
    words: matched.slice(start, start + safeSize),
    totalMatched,
    pageIndex: safeIdx,
    pageCount,
    pageSize: safeSize,
  };
}

export interface FacetOptionsSummary {
  sourceGroups: Array<{ key: SourceGroup; label: string; count: number }>;
  sourceSubs: Array<{ key: string; label: string; count: number }>;
  levels: Array<{ key: string; label: string; count: number }>;
  posGroups: Array<{ key: PosGroup; label: string; count: number }>;
  rarities: Array<{ key: WordRarity; label: string; count: number }>;
  tags: Array<{ key: string; count: number }>;
}

export function summarizeFacets(
  pool: VocabWord[],
  activeSourceGroup: SourceGroup | 'all' = 'all',
): FacetOptionsSummary {
  const sgMap = new Map<string, number>();
  const ssMap = new Map<string, number>();
  const levelMap = new Map<string, number>();
  const posMap = new Map<PosGroup, number>();
  const rarityMap = new Map<WordRarity, number>();
  const tagMap = new Map<string, number>();

  for (const w of pool) {
    if (w.occurrences && w.occurrences.length > 0) {
      const wordSgs = new Set<string>();
      const wordSss = new Set<string>();
      const wordLevels = new Set<string>();
      const wordPos = new Set<PosGroup>();
      const wordRarity = new Set<WordRarity>();
      const wordTags = new Set<string>();

      for (const occ of w.occurrences) {
        const sg = occ.sourceGroup ?? w.sourceGroup ?? 'other';
        wordSgs.add(sg);
        if (activeSourceGroup === 'all' || sg === activeSourceGroup) {
          const ss = occ.sourceSub ?? w.sourceSub;
          if (ss) wordSss.add(ss);
          wordLevels.add(occ.level ?? inferLevel(w));
          wordPos.add(occ.posGroup ?? w.posGroup ?? inferPosGroup(occ.pos ?? w.pos, w.term));
          wordRarity.add(occ.rarity ?? inferRarity(w));
          for (const t of occ.tags ?? w.tags ?? []) wordTags.add(t);
        }
      }

      for (const sg of wordSgs) sgMap.set(sg, (sgMap.get(sg) ?? 0) + 1);
      for (const ss of wordSss) ssMap.set(ss, (ssMap.get(ss) ?? 0) + 1);
      for (const lv of wordLevels) levelMap.set(lv, (levelMap.get(lv) ?? 0) + 1);
      for (const pg of wordPos) posMap.set(pg, (posMap.get(pg) ?? 0) + 1);
      for (const rr of wordRarity) rarityMap.set(rr, (rarityMap.get(rr) ?? 0) + 1);
      for (const t of wordTags) tagMap.set(t, (tagMap.get(t) ?? 0) + 1);
      continue;
    }

    const sgs = w.sourceGroups ?? (w.sourceGroup ? [w.sourceGroup] : ['other']);
    for (const sg of sgs) {
      sgMap.set(sg, (sgMap.get(sg) ?? 0) + 1);
    }
    const matchesActiveSg = activeSourceGroup === 'all' || sgs.includes(activeSourceGroup);
    if (matchesActiveSg) {
      const sss = w.sourceSubs ?? (w.sourceSub ? [w.sourceSub] : []);
      for (const ss of sss) {
        ssMap.set(ss, (ssMap.get(ss) ?? 0) + 1);
      }
      const lv = inferLevel(w);
      levelMap.set(lv, (levelMap.get(lv) ?? 0) + 1);
      const pg = w.posGroup ?? inferPosGroup(w.pos, w.term);
      posMap.set(pg, (posMap.get(pg) ?? 0) + 1);
      const rr = inferRarity(w);
      rarityMap.set(rr, (rarityMap.get(rr) ?? 0) + 1);
      if (w.tags) {
        for (const t of w.tags) {
          tagMap.set(t, (tagMap.get(t) ?? 0) + 1);
        }
      }
    }
  }

  const sourceGroups = Array.from(sgMap.entries())
    .sort((a, b) => {
      const ia = SOURCE_GROUP_ORDER.indexOf(a[0]);
      const ib = SOURCE_GROUP_ORDER.indexOf(b[0]);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    })
    .map(([key, count]) => ({ key, label: labelForSourceGroup(key), count }));

  const sourceSubs = Array.from(ssMap.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([key, count]) => ({ key, label: key, count }));

  const levelOrder = ['cet4', 'cet6', 'kaoyan', 'ielts', 'gre', 'beyond'];
  const levels = Array.from(levelMap.entries())
    .sort((a, b) => {
      const ia = levelOrder.indexOf(a[0]);
      const ib = levelOrder.indexOf(b[0]);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    })
    .map(([key, count]) => ({ key, label: LEVEL_LABELS[key] ?? key, count }));

  const posOrder: PosGroup[] = ['n.', 'v.', 'adj.', 'adv.', 'phrase', 'other'];
  const posGroups = posOrder
    .filter((k) => posMap.has(k))
    .map((key) => ({ key, label: POS_LABELS[key], count: posMap.get(key) ?? 0 }));

  const rarityOrder: WordRarity[] = ['common', 'academic', 'rare'];
  const rarities = rarityOrder
    .filter((k) => rarityMap.has(k))
    .map((key) => ({ key, label: RARITY_LABELS[key], count: rarityMap.get(key) ?? 0 }));

  const tags = Array.from(tagMap.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 18)
    .map(([key, count]) => ({ key, count }));

  return { sourceGroups, sourceSubs, levels, posGroups, rarities, tags };
}

export interface DeckSourceBucket {
  group: SourceGroup;
  label: string;
  decks: PassageDeck[];
  uniqueWordCount: number;
}

export function groupDecksBySource(decks: PassageDeck[]): DeckSourceBucket[] {
  const map = new Map<string, PassageDeck[]>();
  for (const d of decks) {
    const sg = inferDeckSourceGroup(d);
    const list = map.get(sg) ?? [];
    list.push(d);
    map.set(sg, list);
  }
  return Array.from(map.entries())
    .sort((a, b) => {
      const ia = SOURCE_GROUP_ORDER.indexOf(a[0]);
      const ib = SOURCE_GROUP_ORDER.indexOf(b[0]);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    })
    .map(([group, list]) => {
      const unique = new Set<string>();
      for (const d of list) {
        for (const w of d.words) unique.add(w.term.trim().toLowerCase());
      }
      return {
        group,
        label: labelForSourceGroup(group),
        decks: list,
        uniqueWordCount: unique.size,
      };
    });
}
