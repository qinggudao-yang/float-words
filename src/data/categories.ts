import type { WordKind } from '../types';

export interface CategoryMeta {
  key: WordKind;
  label: string;
  shortLabel: string;
  orderIndex: number;
  swatchLabel: string;
}

export const CATEGORY_META: Record<WordKind, CategoryMeta> = {
  syllabus: {
    key: 'syllabus',
    label: '大纲核心词',
    shortLabel: '大纲',
    orderIndex: 1,
    swatchLabel: '实重宋体 · 正体黑墨',
  },
  abstract: {
    key: 'abstract',
    label: '阅读高频抽象词',
    shortLabel: '抽象',
    orderIndex: 2,
    swatchLabel: '常规衬线 · 中性灰墨',
  },
  polysemy: {
    key: 'polysemy',
    label: '熟词僻义与搭配',
    shortLabel: '僻义',
    orderIndex: 3,
    swatchLabel: '手工斜体 · 温暖赭褐',
  },
  beyond: {
    key: 'beyond',
    label: '超纲进阶词',
    shortLabel: '超纲',
    orderIndex: 4,
    swatchLabel: '轻盈宽距 · 冷静岩青',
  },
};

export const CATEGORY_ORDER: WordKind[] = ['syllabus', 'abstract', 'polysemy', 'beyond'];
