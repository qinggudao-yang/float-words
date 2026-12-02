import { describe, expect, it } from 'vitest';
import { DECKS, DEFAULT_DECK } from '../src/data/decks';
import {
  EMPTY_FACET_FILTER,
  applyFacetFilter,
  buildCombinedCloudPool,
  enrichWordFacets,
  groupDecksBySource,
  sliceWordWindow,
  summarizeFacets,
} from '../src/data/facets';
import { findScatterOverlaps, generateOrganicScatter } from '../src/engine/scatter';
import { renderAnnotatedSentence } from '../src/ui/annotate';
import type { PassageDeck, VocabWord } from '../src/types';

describe('float-words core vocabulary, source hierarchy & scatter invariants', () => {
  it('validates built-in public-domain demo decks have exact passage grounding and multi-source grouping', () => {
    expect(DECKS.length).toBe(4);
    const groups = groupDecksBySource(DECKS);
    expect(groups.map((g) => g.group)).toEqual(['web', 'social', 'book']);

    for (const deck of DECKS) {
      const seenIds = new Set<string>();
      for (const w of deck.words) {
        expect(seenIds.has(w.id)).toBe(false);
        seenIds.add(w.id);
        expect(w.sentence.toLowerCase()).toContain(w.matchInText.toLowerCase());
        const para = deck.paragraphs.find((p) => p.index === w.paragraph);
        expect(para).toBeDefined();
        const paraText = para!.sentences.map((s) => s.en).join(' ');
        expect(paraText.toLowerCase()).toContain(w.matchInText.toLowerCase());
      }
    }
  });

  it('produces zero-overlap bounded gallery scatters across seeds for built-in decks and combined library', () => {
    const combined = buildCombinedCloudPool(DECKS);
    // Shared lemmas (`deliberately`, `discourse`) deduplicate cleanly and elevate docFreq=2
    const delib = combined.find((w) => w.term === 'deliberately')!;
    expect(delib.docFreq).toBe(2);
    expect(delib.occurrences).toHaveLength(2);

    for (const seed of [20261129, 20261202, 777, 1337]) {
      const { items, worldWidth, worldHeight } = generateOrganicScatter(combined, seed);
      expect(items).toHaveLength(combined.length);
      expect(findScatterOverlaps(items, 1.0, worldWidth, worldHeight)).toEqual([]);
    }
  });

  it('prevents cross-source facet bleed, preserves per-occurrence POS/inflections, avoids ID collisions, and handles extreme phrases', () => {
    const sampleW = DEFAULT_DECK.words[0];
    const webDeck: PassageDeck = {
      id: 'deck-web',
      title: 'Web Article',
      subtitle: 'Tech',
      sourceGroup: 'web',
      sourceSub: 'Tech',
      paragraphs: [],
      words: [
        {
          ...sampleW,
          id: 'w-record-n',
          term: 'record',
          matchInText: 'records',
          pos: 'n.',
          posGroup: 'n.',
          paragraph: 1,
          sentence: 'These records prove the trend.',
          translation: '这些记录证明了趋势。',
        },
        {
          ...sampleW,
          id: 'w-record-n2',
          term: 'record',
          matchInText: 'record',
          pos: 'n.',
          posGroup: 'n.',
          paragraph: 2,
          sentence: 'A single record suffices.',
          translation: '单条记录就够了。',
        },
        { ...sampleW, id: 'w-cpp', term: 'C++', matchInText: 'C++', pos: 'n.', posGroup: 'n.' },
      ],
    };
    const bookDeck: PassageDeck = {
      id: 'deck-book',
      title: 'Book Excerpt',
      subtitle: 'Chapter 1',
      sourceGroup: 'book',
      sourceSub: 'Chapter 1',
      paragraphs: [],
      words: [
        {
          ...sampleW,
          id: 'b-record-v',
          term: 'record',
          matchInText: 'recorded',
          pos: 'v.',
          posGroup: 'v.',
          paragraph: 1,
          sentence: 'She recorded the entire dialogue.',
          translation: '她录下了整段对话。',
        },
        { ...sampleW, id: 'b-csharp', term: 'C#', matchInText: 'C#', pos: 'n.', posGroup: 'n.' },
      ],
    };

    const combined = buildCombinedCloudPool([webDeck, bookDeck]);
    expect(new Set(combined.map((w) => w.id)).size).toBe(combined.length);

    const rec = combined.find((w) => w.term === 'record')!;
    expect(rec.docFreq).toBe(2);
    expect(rec.occurrences).toHaveLength(3);

    expect(
      applyFacetFilter(combined, { ...EMPTY_FACET_FILTER, sourceGroup: 'web', sourceSub: 'Chapter 1' }),
    ).toHaveLength(0);

    const webSummary = summarizeFacets(combined, 'web');
    expect(webSummary.sourceSubs.map((s) => s.key)).toEqual(['Tech']);

    expect(
      applyFacetFilter(combined, { ...EMPTY_FACET_FILTER, sourceGroup: 'book', posGroup: 'v.' }).map((w) => w.term),
    ).toEqual(['record']);

    const longSingle: VocabWord[] = [{ ...sampleW, id: 'long-1', term: 'a '.repeat(46).trim() }];
    const ls = generateOrganicScatter(longSingle, 20261129);
    expect(findScatterOverlaps(ls.items, 1.0, ls.worldWidth, ls.worldHeight)).toEqual([]);

    const longBatch: VocabWord[] = Array.from({ length: 24 }, (_, i) => ({
      ...sampleW,
      id: `lp-${i}`,
      term: `idiomatic multi word academic expression sample ${i}`,
      tier: 1,
    }));
    const lb = generateOrganicScatter(longBatch, 20261129);
    expect(findScatterOverlaps(lb.items, 1.0, lb.worldWidth, lb.worldHeight)).toEqual([]);
  });

  it('handles 100-article faceted cloud deduplication and 80-word windowed zero-overlap scatter cleanly', () => {
    const sampleW = DEFAULT_DECK.words[0];
    const syntheticDecks: PassageDeck[] = Array.from({ length: 100 }, (_, d) => ({
      id: `deck-${d}`,
      title: `Article ${d + 1}`,
      subtitle: 'Scale Stress Deck',
      sourceGroup: d % 2 === 0 ? 'web' : 'book',
      sourceSub: d % 2 === 0 ? 'Web Editorial' : 'Classic Book',
      paragraphs: [],
      words: Array.from({ length: 25 }, (_, wi) => ({
        ...sampleW,
        id: `d${d}-w${wi}`,
        term: wi < 5 ? `shared${wi}` : `term_${d}_${wi}`,
        matchInText: wi < 5 ? `shared${wi}` : `term_${d}_${wi}`,
        kind: wi % 4 === 0 ? 'beyond' : 'syllabus',
        tier: wi < 5 ? 1 : 2,
        level: wi % 3 === 0 ? 'beyond' : 'cet6',
        posGroup: wi % 2 === 0 ? 'n.' : 'v.',
        rarity: wi % 3 === 0 ? 'rare' : 'academic',
        tags: [d % 2 === 0 ? 'Tech' : 'Classic'],
      })),
    }));

    const t0 = performance.now();
    const combined = buildCombinedCloudPool(syntheticDecks);
    expect(combined.length).toBe(2005);
    expect(combined[0].docFreq).toBe(100);

    const filtered = applyFacetFilter(combined, {
      ...EMPTY_FACET_FILTER,
      sourceGroup: 'web',
      level: 'beyond',
      rarity: 'rare',
    });
    expect(filtered.length).toBeGreaterThan(80);

    const slice = sliceWordWindow(filtered, 0, 80);
    expect(slice.words).toHaveLength(80);
    expect(slice.pageCount).toBeGreaterThanOrEqual(2);

    const { items, worldWidth, worldHeight } = generateOrganicScatter(slice.words, 20261129);
    const elapsedMs = performance.now() - t0;
    expect(items).toHaveLength(80);
    expect(findScatterOverlaps(items, 1.0, worldWidth, worldHeight)).toEqual([]);
    expect(elapsedMs).toBeLessThan(2000);
  });

  it('safely normalizes minimal schema words, escapes HTML attributes in word IDs, and counts duplicate deck IDs accurately', () => {
    const minimalRaw = {
      id: '" onclick="alert(1)',
      term: 'resilience',
      matchInText: 'resilience',
      gloss: '韧性',
      paragraph: 5,
      sentence: 'Cognitive resilience matters.',
      translation: '认知韧性很重要。',
    } as unknown as VocabWord;

    const enriched = enrichWordFacets(minimalRaw, 'web', 'Tech');
    expect(enriched.kind).toBe('syllabus');
    expect(enriched.tier).toBe(2);
    expect(enriched.phonetic).toBe('');
    expect(enriched.meaning).toBe('韧性');

    const html = renderAnnotatedSentence('Cognitive resilience matters.', [enriched], {
      buttonClass: 'ps-word',
    });
    expect(html).not.toContain('onclick="alert(1)"');
    expect(html).toContain('data-word-id="&quot; onclick=&quot;alert(1)"');
    expect(html).toContain('kind-syllabus');

    const dup1: PassageDeck = { ...DEFAULT_DECK, id: 'dup-id', words: [enriched] };
    const dup2: PassageDeck = { ...DEFAULT_DECK, id: 'dup-id', words: [enriched] };
    const merged = buildCombinedCloudPool([dup1, dup2]);
    expect(merged[0].docFreq).toBe(2);
  });
});
