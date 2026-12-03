export type WordKind = 'syllabus' | 'abstract' | 'polysemy' | 'beyond';

export type WordLevel = 'cet4' | 'cet6' | 'kaoyan' | 'ielts' | 'gre' | 'beyond';

export type PosGroup = 'n.' | 'v.' | 'adj.' | 'adv.' | 'phrase' | 'other';

export type WordRarity = 'common' | 'academic' | 'rare';

export type SourceGroup = 'cet6-real' | 'cet6-practice' | 'social' | 'web' | 'book' | (string & {});

export type GlossMode = 'near' | 'show' | 'hide';

export interface PassageSentence {
  en: string;
  zh: string;
}

export interface PassageParagraph {
  index: number;
  label: string;
  theme: string;
  sentences: PassageSentence[];
}

export interface WordOccurrence {
  deckId: string;
  deckTitle: string;
  sourceGroup?: SourceGroup;
  sourceSub?: string;
  paragraph: number;
  sentence: string;
  translation: string;
  matchInText?: string;
  pos?: string;
  posGroup?: PosGroup;
  kind?: WordKind;
  level?: WordLevel | string;
  rarity?: WordRarity;
  gloss?: string;
  meaning?: string;
  tags?: string[];
}

export interface VocabWord {
  id: string;
  term: string;
  matchInText: string;
  phonetic: string;
  pos: string;
  gloss: string;
  meaning: string;
  paragraph: number;
  kind: WordKind;
  ledger?: boolean;
  tier: 1 | 2 | 3;
  sentence: string;
  translation: string;
  twist?: string;
  root?: string;
  confusable?: string;
  paraphrase?: string;
  note?: string;
  // Orthogonal faceted cloud metadata (optional & backward-compatible)
  level?: WordLevel | string;
  posGroup?: PosGroup;
  rarity?: WordRarity;
  sourceGroup?: SourceGroup;
  sourceGroups?: SourceGroup[];
  sourceSub?: string;
  sourceSubs?: string[];
  tags?: string[];
  docFreq?: number;
  occurrences?: WordOccurrence[];
}

export interface FloatingLayoutItem {
  word: VocabWord;
  x: number;
  y: number;
  w: number;
  h: number;
  fontSize: number;
  scaleStep: number;
  anchorX: number;
  anchorY: number;
  depth: number;
  driftDurX: number;
  driftDurY: number;
  driftDelay: number;
  driftAmpX: number;
  driftAmpY: number;
}

export interface PassageDeck {
  id: string;
  title: string;
  subtitle: string;
  source?: string;
  sourceGroup?: SourceGroup;
  sourceSub?: string;
  paragraphs: PassageParagraph[];
  words: VocabWord[];
}
