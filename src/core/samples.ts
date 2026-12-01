/**
 * samples.ts —— 自带几何字样。
 *
 * 设计空间：1000 单位字身，y 向上，基线 y=0。
 * 圆/弧用 4 段二次贝塞尔近似，控制系数 q = √2 − 0.5 ≈ 0.9142，
 * 使每段中点精确落在圆弧上。
 * 环形字样：外框逆时针（CCW，正面积），内框顺时针（CW，负面积），
 * 非零绕数填充后内框自然形成孔洞；反转内框则孔洞填实。
 */

import type { Contour, Glyph, Pt, QuadSeg } from './geometry';
import { mid } from './geometry';
import { seededId } from './ids';

export const UPM = 1000;
const Q = Math.SQRT2 - 0.5; // 二次贝塞尔圆弧控制系数

interface LoopSpec {
  /** 轮廓起点（on-curve） */
  start: Pt;
  /** 按顺序的段：控制点 + 终点 */
  segs: { c: Pt; b: Pt }[];
  /** 期望绕向，仅用于构造后自检注释 */
  orientation: 'ccw' | 'cw';
}

let idCounter = 0;
function nextId(prefix: string): string {
  idCounter += 1;
  return seededId(prefix, idCounter);
}

/** 由环规格构造字形（点表去重、相邻段共用点 id） */
function buildGlyph(name: string, loops: LoopSpec[], advance: number): Glyph {
  const points: Record<string, Pt> = {};
  const contours: Contour[] = [];

  for (const loop of loops) {
    const startId = nextId('pt');
    points[startId] = loop.start;
    const segments: QuadSeg[] = [];
    let prevId = startId;
    loop.segs.forEach((s, i) => {
      const isLast = i === loop.segs.length - 1;
      const endId = isLast ? startId : nextId('pt');
      if (!isLast) points[endId] = s.b;
      const chordMid = mid(points[prevId]!, points[endId]!);
      const isLine = Math.hypot(s.c.x - chordMid.x, s.c.y - chordMid.y) < 1e-9;
      segments.push({
        id: nextId('seg'),
        aId: prevId,
        bId: endId,
        c: isLine ? chordMid : s.c,
        kind: isLine ? 'line' : 'curve',
      });
      prevId = endId;
    });
    contours.push({ id: nextId('ct'), startId, segments });
  }

  return { id: nextId('g'), name, points, contours, advance, version: 1 };
}

/** 圆环（环形字样）：外 CCW + 内 CW，默认中心 (500,520) */
export function makeRing(name = 'O', rOuter = 380, rInner = 205, advance = 900): Glyph {
  const cx = 500;
  const cy = 520;
  const outer: LoopSpec = {
    orientation: 'ccw',
    start: { x: cx + rOuter, y: cy },
    segs: [
      { c: { x: cx + Q * rOuter, y: cy + Q * rOuter }, b: { x: cx, y: cy + rOuter } },
      { c: { x: cx - Q * rOuter, y: cy + Q * rOuter }, b: { x: cx - rOuter, y: cy } },
      { c: { x: cx - Q * rOuter, y: cy - Q * rOuter }, b: { x: cx, y: cy - rOuter } },
      { c: { x: cx + Q * rOuter, y: cy - Q * rOuter }, b: { x: cx + rOuter, y: cy } },
    ],
  };
  const ri = rInner;
  const inner: LoopSpec = {
    orientation: 'cw',
    start: { x: cx + ri, y: cy },
    segs: [
      { c: { x: cx + Q * ri, y: cy - Q * ri }, b: { x: cx, y: cy - ri } },
      { c: { x: cx - Q * ri, y: cy - Q * ri }, b: { x: cx - ri, y: cy } },
      { c: { x: cx - Q * ri, y: cy + Q * ri }, b: { x: cx, y: cy + ri } },
      { c: { x: cx + Q * ri, y: cy + Q * ri }, b: { x: cx + ri, y: cy } },
    ],
  };
  return buildGlyph(name, [outer, inner], advance);
}

/** 实心方框（单 CCW 直线环） */
export function makeSquare(name = '■', half = 360, advance = 880): Glyph {
  const cx = 500;
  const cy = 500;
  const x0 = cx - half;
  const x1 = cx + half;
  const y0 = cy - half;
  const y1 = cy + half;
  const loop: LoopSpec = {
    orientation: 'ccw',
    start: { x: x0, y: y0 },
    segs: [
      { c: mid({ x: x0, y: y0 }, { x: x0, y: y1 }), b: { x: x0, y: y1 } },
      { c: mid({ x: x0, y: y1 }, { x: x1, y: y1 }), b: { x: x1, y: y1 } },
      { c: mid({ x: x1, y: y1 }, { x: x1, y: y0 }), b: { x: x1, y: y0 } },
      { c: mid({ x: x1, y: y0 }, { x: x0, y: y0 }), b: { x: x0, y: y0 } },
    ],
  };
  return buildGlyph(name, [loop], advance);
}

/**
 * 曲线菱形（4 个轴向端点 + 外凸二次弧，单 CCW 环）。
 * 用于“控制点拉出端点包围盒，真实曲线极值决定边界”的检验：
 * 控制点沿对角线外推到系数 k>1，超出四个尖点构成的端点包围盒，
 * 真实曲线的内部极值因此比任何端点都更靠外。
 */
export function makeCurvedDiamond(name = '◇', r = 360, k = 1.15, advance = 900): Glyph {
  const cx = 500;
  const cy = 500;
  const east = { x: cx + r, y: cy };
  const north = { x: cx, y: cy + r };
  const west = { x: cx - r, y: cy };
  const south = { x: cx, y: cy - r };
  const e = k * r;
  // 每段控制点沿该象限对角线外推到端点包围盒之外
  const loop: LoopSpec = {
    orientation: 'ccw',
    start: east,
    segs: [
      { c: { x: cx + e, y: cy + e }, b: north },
      { c: { x: cx - e, y: cy + e }, b: west },
      { c: { x: cx - e, y: cy - e }, b: south },
      { c: { x: cx + e, y: cy - e }, b: east },
    ],
  };
  return buildGlyph(name, [loop], advance);
}

/** 双环相叠字样：两个部分重叠的 CCW 圆，检验重叠区域非零绕数仍填充 */
export function makeOverlap(name = '8', advance = 980): Glyph {
  const left = makeCircleLoop(380, 560, 240);
  const right = makeCircleLoop(640, 460, 240);
  return buildGlyph(name, [left, right], advance);
}

function makeCircleLoop(cx: number, cy: number, r: number): LoopSpec {
  return {
    orientation: 'ccw',
    start: { x: cx + r, y: cy },
    segs: [
      { c: { x: cx + Q * r, y: cy + Q * r }, b: { x: cx, y: cy + r } },
      { c: { x: cx - Q * r, y: cy + Q * r }, b: { x: cx - r, y: cy } },
      { c: { x: cx - Q * r, y: cy - Q * r }, b: { x: cx, y: cy - r } },
      { c: { x: cx + Q * r, y: cy - Q * r }, b: { x: cx + r, y: cy } },
    ],
  };
}

/** 缺字字形（.notdef）：明确的方框+叉，作为缺字替换使用 */
export function makeNotdef(name = '□'): Glyph {
  // 外框 CCW 实心，内框 CW 挖空，再叠一条对角“叉”示意缺字
  const outer: LoopSpec = rectLoop(120, 0, 480, 700, 'ccw');
  const inner: LoopSpec = rectLoop(200, 80, 400, 620, 'cw');
  // 对角叉：两条细矩形，叠在外框内（CCW，non-zero 下加粗为实心）
  return buildGlyph(name, [outer, inner, barLoop(140, 40, 460, 660, 34), barLoop(140, 660, 460, 40, 34)], 600);
}

function rectLoop(x0: number, y0: number, x1: number, y1: number, _o: 'ccw' | 'cw'): LoopSpec {
  const c = mid({ x: x0, y: y0 }, { x: x0, y: y1 });
  return {
    orientation: _o,
    start: { x: x0, y: y0 },
    segs: [
      { c, b: { x: x0, y: y1 } },
      { c: mid({ x: x0, y: y1 }, { x: x1, y: y1 }), b: { x: x1, y: y1 } },
      { c: mid({ x: x1, y: y1 }, { x: x1, y: y0 }), b: { x: x1, y: y0 } },
      { c: mid({ x: x1, y: y0 }, { x: x0, y: y0 }), b: { x: x0, y: y0 } },
    ],
  };
}

/** 一条沿 (x0,y0)->(x1,y1) 的细长矩形（对角“叉”用），CCW */
function barLoop(x0: number, y0: number, x1: number, y1: number, w: number): LoopSpec {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  const nx = (-dy / len) * (w / 2);
  const ny = (dx / len) * (w / 2);
  const a = { x: x0 + nx, y: y0 + ny };
  const b = { x: x1 + nx, y: y1 + ny };
  const c = { x: x1 - nx, y: y1 - ny };
  const d = { x: x0 - nx, y: y0 - ny };
  return {
    orientation: 'ccw',
    start: a,
    segs: [
      { c: mid(a, b), b },
      { c: mid(b, c), b: c },
      { c: mid(c, d), b: d },
      { c: mid(d, a), b: a },
    ],
  };
}

/** 中心线 a->b、宽度 w 的细长矩形轮廓（CCW） */
function thinDiag(a: Pt, b: Pt, w: number): LoopSpec {
  return barLoop(a.x, a.y, b.x, b.y, w);
}

/**
 * A 形：两条斜腿汇于顶部尖 + 一条横梁，字宽 600（题面示例）。
 * 右边是自顶部尖向下右张开的斜腿，右上方较“空”，适合与前字做负字偶距。
 */
export function makeA(name = 'A', advance = 600): Glyph {
  const apex = { x: 300, y: 700 };
  const leftLeg = thinDiag(apex, { x: 70, y: 0 }, 76);
  const rightLeg = thinDiag(apex, { x: 530, y: 0 }, 76);
  const cross = rectLoop(160, 250, 440, 325, 'ccw');
  return buildGlyph(name, [leftLeg, rightLeg, cross], advance);
}

/**
 * V 形：两条斜臂汇于底部尖。字宽 600。左上是张开的斜臂，
 * 与前字做负字偶距时典型（左上方较空）。
 */
export function makeV(name = 'V', advance = 600): Glyph {
  const foot = { x: 300, y: 0 };
  const leftArm = thinDiag({ x: 70, y: 700 }, foot, 76);
  const rightArm = thinDiag({ x: 530, y: 700 }, foot, 76);
  // 右下小衬脚：这对与邻字搭配时有明显可观察的接触点
  return buildGlyph(name, [leftArm, rightArm], advance);
}

/**
 * Λ 形：与 A 相近但无横梁，右边形更空——用于“三个共用右边形类别”的示例。
 */
export function makeLambda(name = 'Λ', advance = 600): Glyph {
  const apexY = 720;
  const botY = 0;
  const l1 = thinDiag({ x: 300, y: apexY }, { x: 120, y: botY }, 56);
  const l2 = thinDiag({ x: 300, y: apexY }, { x: 480, y: botY }, 56);
  return buildGlyph(name, [l1, l2], advance);
}

/**
 * Δ：三角形，同样是“尖顶”，右边形与 A/Λ 同类——第三个共用右边形的字形示例。
 */
export function makeDelta(name = 'Δ', advance = 600): Glyph {
  const apex = { x: 300, y: 700 };
  const bl = { x: 70, y: 0 };
  const br = { x: 530, y: 0 };
  return buildGlyph(
    name,
    [
      {
        orientation: 'ccw',
        start: apex,
        segs: [
          { c: mid(apex, br), b: br },
          { c: mid(br, bl), b: bl },
          { c: mid(bl, apex), b: apex },
        ],
      },
    ],
    advance,
  );
}

/**
 * T 形：顶横 + 中竖。左边形为竖直肩、右边形为竖直尾——可与 V/A 构成两种左边形。
 */
export function makeT(name = 'T', advance = 600): Glyph {
  const top = rectLoop(60, 620, 540, 700, 'ccw');
  const stem = rectLoop(270, 0, 330, 620, 'ccw');
  return buildGlyph(name, [top, stem], advance);
}

/** 内置字样工程的初始字形集（含字偶距演示所需字形与缺字） */
export function builtinGlyphs(): Glyph[] {
  return [makeRing(), makeSquare(), makeCurvedDiamond(), makeOverlap(), makeA(), makeV(), makeLambda(), makeDelta(), makeT(), makeNotdef()];
}

/** 缺字字形的默认字符名（样句里未映射字符先替换为它） */
export const NOTDEF_NAME = '□';

/**
 * 默认字偶距。构造示例（对应题面）：
 *  - 三个共用右边形的字形：A / Λ / Δ（同为尖顶右边形）；
 *  - 两种左边形：V（左斜肩，尖左）与 T（竖直左肩）；
 *  - AV 类值 = -80（题面示例），VA 用单对例外 = -30（题面示例）；
 *  - 再给出一对“例外优先于类值”的演示与少量其它类值，便于编辑台观察。
 */
export function builtinKerning(glyphs: Glyph[]): import('./kerning').KerningData {
  const by = (n: string) => glyphs.find((g) => g.name === n)!.id;
  const A = by('A');
  const V = by('V');
  const L = by('Λ');
  const D = by('Δ');
  const T = by('T');
  return {
    rightClasses: [
      { id: 'rc_apex', name: '尖顶右形 (A/Λ/Δ)', members: [A, L, D] },
    ],
    leftClasses: [
      { id: 'lc_vslant', name: 'V 左斜肩', members: [V] },
      { id: 'lc_tstem', name: 'T 竖直左肩', members: [T] },
    ],
    classValues: [
      { rightClassId: 'rc_apex', leftClassId: 'lc_vslant', value: -80 },
      { rightClassId: 'rc_apex', leftClassId: 'lc_tstem', value: -10 },
    ],
    exceptions: [
      // 单对例外：AV 之外的 VA 用 -30（题面示例）；且它优先于类值（若 V 同时在某右类）
      { left: V, right: A, value: -30 },
    ],
  };
}

/** 默认样句（展示负字偶距、正字偶距与缺字替换） */
export const DEFAULT_SAMPLE_TEXT = 'AVAVA\nATΛ□';

