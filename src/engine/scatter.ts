import type { FloatingLayoutItem, VocabWord } from '../types';

export const SCALE = [36, 44, 56, 70, 88, 112] as const;

export function worldSize(count: number): { width: number; height: number } {
  const safeCount = Math.max(count, 16);
  const areaPerWord = safeCount <= 30 ? 132000 : safeCount <= 55 ? 122000 : 108000;
  const width = Math.round(Math.max(1920, Math.sqrt(safeCount * areaPerWord * 1.62)) / 20) * 20;
  const height = Math.round(width / 1.63 / 20) * 20;
  return { width, height };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const COPRIME_X = [17, 19, 23, 29, 31, 37];
const COPRIME_Y = [23, 29, 31, 37, 41, 43];

function assignScaleStep(word: VocabWord, index: number, rand: () => number): number {
  const len = word.term.length;
  const r = rand();

  // 长短语（>=15字符）控制上限，让单字核心词撑起大尺幅视觉锚点
  if (len >= 15) {
    return word.tier === 1 && r < 0.45 ? 2 : 1;
  }

  if (word.tier === 1) {
    // 112px 仅授予短中单字核心词，撑起策展主视觉而不压迫邻词
    if (len <= 11 && !word.term.includes(' ') && index % 4 === 0) return 5;
    if (len <= 14 && (index % 3 === 1 || r < 0.42)) return 4;
    return r < 0.55 ? 3 : 2;
  }

  if (word.tier === 2) {
    if (len <= 10 && r < 0.14) return 4;
    if (len <= 14 && r < 0.46) return 3;
    if (r < 0.8) return 2;
    return 1;
  }

  // tier 3：细腻背景纹理字与部分中等尺度变化
  if (r < 0.16 && len <= 10) return 2;
  if (r < 0.58) return 1;
  return 0;
}

function estimateWordBox(word: VocabWord, fontSize: number): { w: number; h: number } {
  const chars = word.term.length;
  const spaces = (word.term.match(/ /g) || []).length;
  const wideChars = (word.term.match(/[mwMW]/g) || []).length;
  const narrowChars = (word.term.match(/[ijlftI']/g) || []).length;

  let widthFactor = 0.525;
  if (word.kind === 'polysemy') widthFactor = 0.505;
  if (word.kind === 'beyond') widthFactor = 0.565;

  const effectiveChars =
    chars - spaces * 0.25 + wideChars * 0.18 - narrowChars * 0.16;

  const textWidth = Math.max(effectiveChars * fontSize * widthFactor, fontSize * 2.1);
  const w = Math.ceil(textWidth + fontSize * 0.56 + 24);
  const h = Math.ceil(fontSize * 1.36 + 32);
  return { w, h };
}

interface BlankIsland {
  x: number;
  y: number;
  rx: number;
  ry: number;
}

const HERO_ANCHORS: Array<[number, number]> = [
  [0.44, 0.46],
  [0.57, 0.53],
  [0.36, 0.38],
  [0.64, 0.41],
  [0.49, 0.63],
  [0.24, 0.29],
  [0.76, 0.68],
  [0.21, 0.64],
  [0.79, 0.29],
  [0.52, 0.24],
];

export function generateOrganicScatter(
  words: VocabWord[],
  seed = 20261129,
  extraScale = 1.0,
): { items: FloatingLayoutItem[]; worldWidth: number; worldHeight: number } {
  const rand = mulberry32(seed);
  const baseSize = worldSize(words.length);
  let worldWidth = Math.round((baseSize.width * extraScale) / 20) * 20;
  let worldHeight = Math.round((baseSize.height * extraScale) / 20) * 20;

  // 先为每个词确定尺度，再按实际盒面积与最长词宽校验画布是否足够呼吸
  const specs = words.map((word, index) => {
    const scaleStep = assignScaleStep(word, index, rand);
    const fontSize = SCALE[scaleStep];
    const { w, h } = estimateWordBox(word, fontSize);
    return { word, index, scaleStep, fontSize, w, h };
  });

  // 确保任意规模词集（含 23–25 词单类精选）至少拥有 3 个以上主视觉大字，同时限制 112px 上限
  let heroCount = specs.filter((s) => s.scaleStep >= 4).length;
  if (heroCount < 3) {
    for (const s of specs) {
      if (s.scaleStep < 4 && s.word.term.length <= 14) {
        s.scaleStep = heroCount === 0 && s.word.term.length <= 10 ? 5 : 4;
        s.fontSize = SCALE[s.scaleStep];
        const box = estimateWordBox(s.word, s.fontSize);
        s.w = box.w;
        s.h = box.h;
        heroCount++;
        if (heroCount >= 4) break;
      }
    }
  }

  let giantCount = 0;
  let hero88Count = 0;
  let mid70Count = 0;
  const maxGiant = Math.min(7, Math.max(2, Math.round(words.length * 0.08)));
  const maxHero88 = Math.max(4, Math.round(words.length * 0.14));
  const maxMid70 = Math.max(6, Math.round(words.length * 0.24));

  for (const s of specs) {
    if (s.scaleStep === 5) {
      giantCount++;
      if (giantCount > maxGiant) {
        s.scaleStep = 4;
      }
    }
    if (s.scaleStep === 4) {
      hero88Count++;
      if (hero88Count > maxHero88) {
        s.scaleStep = 3;
      }
    }
    if (s.scaleStep === 3) {
      mid70Count++;
      if (mid70Count > maxMid70) {
        s.scaleStep = mid70Count % 2 === 0 ? 2 : 1;
      }
    }
    const nextFs = SCALE[s.scaleStep];
    if (nextFs !== s.fontSize) {
      s.fontSize = nextFs;
      const box = estimateWordBox(s.word, s.fontSize);
      s.w = box.w;
      s.h = box.h;
    }
  }

  // 保证最长单个短语/句块绝不越界
  const maxSpecW = specs.reduce((m, s) => Math.max(m, s.w), 0);
  const maxSpecH = specs.reduce((m, s) => Math.max(m, s.h), 0);
  const minSafeW = Math.ceil((maxSpecW + 320) / 20) * 20;
  const minSafeH = Math.ceil((maxSpecH + 260) / 20) * 20;
  if (worldWidth < minSafeW) {
    worldWidth = minSafeW;
    worldHeight = Math.max(worldHeight, Math.round(worldWidth / 1.63 / 20) * 20);
  }
  if (worldHeight < minSafeH) {
    worldHeight = minSafeH;
  }

  const totalSpecArea = specs.reduce((acc, s) => acc + (s.w + 26) * (s.h + 22), 0);
  const areaFactor = words.length > 30 ? 2.9 : 2.05;
  if (totalSpecArea * areaFactor > worldWidth * worldHeight) {
    const scaleUp = Math.sqrt((totalSpecArea * (areaFactor + 0.12)) / (worldWidth * worldHeight));
    worldWidth = Math.round((worldWidth * scaleUp) / 20) * 20;
    worldHeight = Math.round((worldHeight * scaleUp) / 20) * 20;
  }

  const marginX = Math.round(Math.min(130, worldWidth * 0.06));
  const marginY = Math.round(Math.min(110, worldHeight * 0.075));

  // 两座静态留白呼吸岛（按画布尺幅等比缩放）
  const islandRx = Math.round(Math.min(210, worldWidth * 0.055));
  const islandRy = Math.round(Math.min(145, worldHeight * 0.06));
  const islands: BlankIsland[] = [
    {
      x: worldWidth * (0.28 + (rand() - 0.5) * 0.04),
      y: worldHeight * (0.69 + (rand() - 0.5) * 0.04),
      rx: islandRx,
      ry: islandRy,
    },
    {
      x: worldWidth * (0.74 + (rand() - 0.5) * 0.04),
      y: worldHeight * (0.31 + (rand() - 0.5) * 0.04),
      rx: islandRx,
      ry: islandRy,
    },
  ];

  const ordered = [...specs].sort((a, b) => {
    if (b.scaleStep !== a.scaleStep) return b.scaleStep - a.scaleStep;
    return b.w - a.w;
  });

  const placed: Array<{
    spec: (typeof specs)[number];
    x: number;
    y: number;
  }> = [];

  const inIsland = (px: number, py: number, w: number, h: number): boolean => {
    for (const isl of islands) {
      const dx = Math.abs(px - isl.x);
      const dy = Math.abs(py - isl.y);
      if (dx < isl.rx + w * 0.35 && dy < isl.ry + h * 0.35) {
        const norm = (dx / (isl.rx + w * 0.35)) ** 2 + (dy / (isl.ry + h * 0.35)) ** 2;
        if (norm < 1) return true;
      }
    }
    return false;
  };

  for (let i = 0; i < ordered.length; i++) {
    const spec = ordered[i];
    const halfW = spec.w * 0.5;
    const halfH = spec.h * 0.5;
    const minX = marginX + halfW;
    const maxX = worldWidth - marginX - halfW;
    const minY = marginY + halfH;
    const maxY = worldHeight - marginY - halfH;

    let bestX = worldWidth * 0.5;
    let bestY = worldHeight * 0.5;
    let bestScore = -Infinity;

    const candidates = i < 10 ? 36 : 28;
    for (let c = 0; c < candidates; c++) {
      let cx: number;
      let cy: number;

      if (i < HERO_ANCHORS.length && c < 8) {
        const [ax, ay] = HERO_ANCHORS[i];
        cx = worldWidth * ax + (rand() - 0.5) * worldWidth * 0.07;
        cy = worldHeight * ay + (rand() - 0.5) * worldHeight * 0.08;
      } else {
        cx = minX + rand() * Math.max(40, maxX - minX);
        cy = minY + rand() * Math.max(40, maxY - minY);
      }

      cx = Math.max(minX, Math.min(maxX, cx));
      cy = Math.max(minY, Math.min(maxY, cy));

      if (inIsland(cx, cy, spec.w, spec.h) && c < candidates - 2) {
        continue;
      }

      let minClearance = Infinity;
      for (const p of placed) {
        const needX = (spec.w + p.spec.w) * 0.5 + 24;
        const needY = (spec.h + p.spec.h) * 0.5 + 22;
        const dx = Math.abs(cx - p.x);
        const dy = Math.abs(cy - p.y);
        const normDist = Math.hypot(dx / needX, dy / needY);
        if (normDist < minClearance) minClearance = normDist;
      }

      const islandPenalty = inIsland(cx, cy, spec.w, spec.h) ? -2.0 : 0;
      const centerBias =
        i < 16 ? -Math.hypot((cx - worldWidth * 0.5) / worldWidth, (cy - worldHeight * 0.5) / worldHeight) * 0.25 : 0;
      const score = (placed.length === 0 ? 10 : minClearance) + islandPenalty + centerBias;

      if (score > bestScore) {
        bestScore = score;
        bestX = cx;
        bestY = cy;
      }
    }

    placed.push({ spec, x: bestX, y: bestY });
  }

  // 各向异性 AABB 推斥松弛，确保全字号、任意 seed 零碰撞并保留干净留白
  const padX = 22;
  const padY = 18;
  for (let pass = 0; pass < 360; pass++) {
    let moved = false;
    for (let i = 0; i < placed.length; i++) {
      const a = placed[i];
      for (let j = i + 1; j < placed.length; j++) {
        const b = placed[j];
        const minW = (a.spec.w + b.spec.w) * 0.5 + padX;
        const minH = (a.spec.h + b.spec.h) * 0.5 + padY;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const overlapX = minW - Math.abs(dx);
        const overlapY = minH - Math.abs(dy);

        if (overlapX > 0 && overlapY > 0) {
          moved = true;
          const totalWeight = a.spec.fontSize + b.spec.fontSize;
          const shareA = b.spec.fontSize / totalWeight;
          const shareB = a.spec.fontSize / totalWeight;

          const prevAy = a.y;
          const prevBy = b.y;
          const minAy = marginY + a.spec.h * 0.5;
          const maxAy = worldHeight - marginY - a.spec.h * 0.5;
          const minBy = marginY + b.spec.h * 0.5;
          const maxBy = worldHeight - marginY - b.spec.h * 0.5;

          if (overlapY * 1.5 < overlapX) {
            const dirY = dy === 0 ? (i % 2 === 0 ? 1 : -1) : Math.sign(dy);
            const push = overlapY + 3;
            a.y -= dirY * push * shareA;
            b.y += dirY * push * shareB;
            if (a.y < minAy || a.y > maxAy || b.y < minBy || b.y > maxBy) {
              a.y = prevAy;
              b.y = prevBy;
              const dirX = dx === 0 ? (j % 2 === 0 ? 1 : -1) : Math.sign(dx);
              const pushX = overlapX + 3;
              a.x -= dirX * pushX * shareA;
              b.x += dirX * pushX * shareB;
            }
          } else {
            const dirX = dx === 0 ? (j % 2 === 0 ? 1 : -1) : Math.sign(dx);
            const push = overlapX + 3;
            a.x -= dirX * push * shareA;
            b.x += dirX * push * shareB;
          }
        }
      }

      // 保持远离安全边界
      const minX = marginX + a.spec.w * 0.5;
      const maxX = worldWidth - marginX - a.spec.w * 0.5;
      const minY = marginY + a.spec.h * 0.5;
      const maxY = worldHeight - marginY - a.spec.h * 0.5;
      a.x = Math.max(minX, Math.min(maxX, a.x));
      a.y = Math.max(minY, Math.min(maxY, a.y));
    }
    if (!moved && pass > 12) break;
  }

  // 兜底消解任何残留角落碰撞：将较小词重新安置到全域空旷采样点
  for (let round = 0; round < 3; round++) {
    let fixedAny = false;
    for (let i = 0; i < placed.length; i++) {
      const a = placed[i];
      let hasHit = false;
      for (let j = 0; j < placed.length; j++) {
        if (i === j) continue;
        const b = placed[j];
        if (
          Math.abs(a.x - b.x) < (a.spec.w + b.spec.w) * 0.5 + 8 &&
          Math.abs(a.y - b.y) < (a.spec.h + b.spec.h) * 0.5 + 8
        ) {
          hasHit = true;
          break;
        }
      }
      if (!hasHit) continue;

      const minX = marginX + a.spec.w * 0.5;
      const maxX = worldWidth - marginX - a.spec.w * 0.5;
      const minY = marginY + a.spec.h * 0.5;
      const maxY = worldHeight - marginY - a.spec.h * 0.5;

      let bestCandX = a.x;
      let bestCandY = a.y;
      let bestMinDist = -1;
      for (let k = 0; k < 220; k++) {
        const cx = minX + rand() * (maxX - minX);
        const cy = minY + rand() * (maxY - minY);
        let minDist = Infinity;
        for (let j = 0; j < placed.length; j++) {
          if (i === j) continue;
          const b = placed[j];
          const nx = Math.abs(cx - b.x) / ((a.spec.w + b.spec.w) * 0.5 + 10);
          const ny = Math.abs(cy - b.y) / ((a.spec.h + b.spec.h) * 0.5 + 10);
          const d = Math.max(nx, ny);
          if (d < minDist) minDist = d;
        }
        if (minDist > bestMinDist) {
          bestMinDist = minDist;
          bestCandX = cx;
          bestCandY = cy;
        }
        if (minDist > 1.2) break;
      }
      if (bestMinDist <= 1.0) {
        // 确定性网格补漏搜索
        for (let gy = minY; gy <= maxY; gy += 44) {
          for (let gx = minX; gx <= maxX; gx += 64) {
            let minDist = Infinity;
            for (let j = 0; j < placed.length; j++) {
              if (i === j) continue;
              const b = placed[j];
              const nx = Math.abs(gx - b.x) / ((a.spec.w + b.spec.w) * 0.5 + 8);
              const ny = Math.abs(gy - b.y) / ((a.spec.h + b.spec.h) * 0.5 + 8);
              const d = Math.max(nx, ny);
              if (d < minDist) minDist = d;
            }
            if (minDist > bestMinDist) {
              bestMinDist = minDist;
              bestCandX = gx;
              bestCandY = gy;
            }
            if (minDist > 1.08) break;
          }
          if (bestMinDist > 1.08) break;
        }
      }
      if (bestMinDist > 1.0) {
        a.x = bestCandX;
        a.y = bestCandY;
        fixedAny = true;
      }
    }
    if (!fixedAny) break;
  }

  // 还原与 words 对应的原始索引排序（或保留渲染顺序），组装微漂浮参数
  const byIndex = new Array<FloatingLayoutItem>(words.length);
  for (let i = 0; i < placed.length; i++) {
    const p = placed[i];
    const r1 = rand();
    const r2 = rand();
    const depthFactor = 0.72 + (p.spec.scaleStep / 5) * 0.45;
    const durX = COPRIME_X[p.spec.index % COPRIME_X.length] + (p.spec.index % 3) * 0.7;
    const durY = COPRIME_Y[(p.spec.index + 2) % COPRIME_Y.length] + (p.spec.index % 4) * 0.6;

    byIndex[p.spec.index] = {
      word: p.spec.word,
      x: Math.round(p.x * 10) / 10,
      y: Math.round(p.y * 10) / 10,
      w: p.spec.w,
      h: p.spec.h,
      fontSize: p.spec.fontSize,
      scaleStep: p.spec.scaleStep,
      anchorX: Math.round(p.x * 10) / 10,
      anchorY: Math.round(p.y * 10) / 10,
      depth: Math.round(depthFactor * 100) / 100,
      driftDurX: durX,
      driftDurY: durY,
      driftDelay: -Math.round((r1 * 28 + 1) * 10) / 10,
      driftAmpX: Math.round((3.5 + r1 * 5.5) * depthFactor * 10) / 10,
      driftAmpY: Math.round((3.0 + r2 * 4.5) * depthFactor * 10) / 10,
    };
  }

  if (extraScale < 2.2 && findScatterOverlaps(byIndex, 1.0, worldWidth, worldHeight).length > 0) {
    return generateOrganicScatter(words, seed + 13, extraScale * 1.28);
  }

  return { items: byIndex, worldWidth, worldHeight };
}

export function findScatterOverlaps(
  items: FloatingLayoutItem[],
  padFactor = 1.0,
  worldW?: number,
  worldH?: number,
): Array<[string, string]> {
  const hits: Array<[string, string]> = [];
  for (let i = 0; i < items.length; i++) {
    const a = items[i];
    if (worldW !== undefined && worldH !== undefined) {
      if (
        a.x - a.w * 0.5 < 0 ||
        a.x + a.w * 0.5 > worldW ||
        a.y - a.h * 0.5 < 0 ||
        a.y + a.h * 0.5 > worldH
      ) {
        hits.push([a.word.id, '__out_of_bounds__']);
      }
    }
    for (let j = i + 1; j < items.length; j++) {
      const b = items[j];
      const needW = (a.w + b.w) * 0.5 * padFactor;
      const needH = (a.h + b.h) * 0.5 * padFactor;
      if (Math.abs(a.x - b.x) < needW && Math.abs(a.y - b.y) < needH) {
        hits.push([a.word.id, b.word.id]);
      }
    }
  }
  return hits;
}
