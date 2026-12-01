/**
 * clearance.ts —— 设计空间轮廓净空与“锁定高度带”相交分析。
 *
 * 题面要求：
 *  - 编辑台同步显示字形原点、实际轮廓、净空与文本推进框；
 *  - 负间距不等于允许直接用包围盒判碰撞——碰撞必须按真实轮廓判定；
 *  - 作者可锁定某段高度，只检查该高度带内两轮廓是否相交；
 *  - 相交仅提示，不擅自改已确认间距；
 *  - 修改轮廓或字宽后旧净空分析失效（签名不匹配）；
 *  - 未确认的自动建议不能覆盖手调值（建议与手调值分离，由作者决定是否应用）。
 */

import type { Glyph, Pt } from './geometry';

export interface Band {
  /** 设计空间 y 下限（含） */
  y0: number;
  /** 设计空间 y 上限（含） */
  y1: number;
}

export const DEFAULT_BAND: Band = { y0: -100, y1: 800 };

export interface DesignPolyline {
  contourId: string;
  pts: Pt[];
}

/** 设计空间自适应折线（容差单位=设计单位）。二次段到弦偏差 0.5·|C−M|。 */
export function designFlatten(glyph: Glyph, tolerance = 1.5): DesignPolyline[] {
  const out: DesignPolyline[] = [];
  for (const contour of glyph.contours) {
    const pts: Pt[] = [];
    const start = glyph.points[contour.startId]!;
    pts.push(start);
    for (const seg of contour.segments) {
      const p0 = glyph.points[seg.aId]!;
      const p2 = glyph.points[seg.bId]!;
      flattenSeg(p0, seg.c, p2, tolerance, 0, 18, pts);
    }
    const last = pts[pts.length - 1]!;
    if (last && Math.hypot(last.x - start.x, last.y - start.y) < 1e-9) pts.pop();
    out.push({ contourId: contour.id, pts });
  }
  return out;
}

function flattenSeg(p0: Pt, c: Pt, p2: Pt, tol: number, depth: number, maxDepth: number, out: Pt[]): void {
  const mx = (p0.x + p2.x) / 2;
  const my = (p0.y + p2.y) / 2;
  const dev = 0.5 * Math.hypot(c.x - mx, c.y - my);
  if (dev <= tol || depth >= maxDepth) {
    out.push(p2);
    return;
  }
  // de Casteljau 中点切分
  const p01 = { x: (p0.x + c.x) / 2, y: (p0.y + c.y) / 2 };
  const p12 = { x: (c.x + p2.x) / 2, y: (c.y + p2.y) / 2 };
  const m = { x: (p01.x + p12.x) / 2, y: (p01.y + p12.y) / 2 };
  flattenSeg(p0, p01, m, tol, depth + 1, maxDepth, out);
  flattenSeg(m, p12, p2, tol, depth + 1, maxDepth, out);
}

/** 平移折线（按原点位移）；返回绝对设计坐标点集 */
function translate(polys: DesignPolyline[], dx: number): Pt[][] {
  return polys.map((p) => p.pts.map((q) => ({ x: q.x + dx, y: q.y })));
}

interface Seg {
  a: Pt;
  b: Pt;
}

function polyEdges(polys: Pt[][]): Seg[] {
  const segs: Seg[] = [];
  for (const pts of polys) {
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % n]!;
      segs.push({ a, b });
    }
  }
  return segs;
}

/** 线段是否与高度带 [y0,y1] 有交叠 */
function segInBand(s: Seg, band: Band): boolean {
  const lo = Math.min(s.a.y, s.b.y);
  const hi = Math.max(s.a.y, s.b.y);
  return hi >= band.y0 && lo <= band.y1;
}

function orient(a: Pt, b: Pt, c: Pt): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

/** 两线段是否真相交（含端点触碰/共线重叠） */
function segIntersect(s: Seg, t: Seg): boolean {
  const d1 = orient(t.a, t.b, s.a);
  const d2 = orient(t.a, t.b, s.b);
  const d3 = orient(s.a, s.b, t.a);
  const d4 = orient(s.a, s.b, t.b);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  const onSeg = (p: Pt, q: Pt, r: Pt) =>
    Math.min(p.x, q.x) - 1e-9 <= r.x &&
    r.x <= Math.max(p.x, q.x) + 1e-9 &&
    Math.min(p.y, q.y) - 1e-9 <= r.y &&
    r.y <= Math.max(p.y, q.y) + 1e-9;
  if (Math.abs(d1) < 1e-9 && onSeg(t.a, t.b, s.a)) return true;
  if (Math.abs(d2) < 1e-9 && onSeg(t.a, t.b, s.b)) return true;
  if (Math.abs(d3) < 1e-9 && onSeg(s.a, s.b, t.a)) return true;
  if (Math.abs(d4) < 1e-9 && onSeg(s.a, s.b, t.b)) return true;
  return false;
}

function pointSegDist(p: Pt, s: Seg): number {
  const dx = s.b.x - s.a.x;
  const dy = s.b.y - s.a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-12) return Math.hypot(p.x - s.a.x, p.y - s.a.y);
  let u = ((p.x - s.a.x) * dx + (p.y - s.a.y) * dy) / len2;
  u = u < 0 ? 0 : u > 1 ? 1 : u;
  return Math.hypot(p.x - (s.a.x + u * dx), p.y - (s.a.y + u * dy));
}

function segSegDist(s: Seg, t: Seg): number {
  return Math.min(pointSegDist(s.a, t), pointSegDist(s.b, t), pointSegDist(t.a, s), pointSegDist(t.b, s));
}

export interface ClearanceResult {
  /** 高度带内两轮廓是否相交（按真实轮廓，不是包围盒） */
  intersect: boolean;
  /** 高度带内两轮廓最小净空（设计单位）；相交时为 0 */
  minGap: number;
  /** 高度带内有向水平净空 = 右字最左 x − 左字最右 x（负值表示水平重叠） */
  horizontalGap: number;
  /** 参与判定的边数（工作量指标） */
  edgePairs: number;
  band: Band;
}

/**
 * 分析相邻两字形在给定高度带内的净空。
 * leftDx / rightDx 为各自原点 x；只在两轮廓真实几何之间判定相交与最小距离。
 */
export function analyzePair(
  left: Glyph,
  leftDx: number,
  right: Glyph,
  rightDx: number,
  band: Band,
  tolerance = 1.5,
): ClearanceResult {
  const leftEdges = polyEdges(translate(designFlatten(left, tolerance), leftDx));
  const rightEdges = polyEdges(translate(designFlatten(right, tolerance), rightDx));
  const lInBand = leftEdges.filter((s) => segInBand(s, band));
  const rInBand = rightEdges.filter((s) => segInBand(s, band));

  let intersect = false;
  let minGap = Infinity;
  let edgePairs = 0;
  for (const ls of lInBand) {
    for (const rs of rInBand) {
      edgePairs++;
      if (segIntersect(ls, rs)) {
        intersect = true;
        minGap = 0;
        break;
      }
    }
    if (intersect) break;
  }
  if (!intersect) {
    for (const ls of lInBand) {
      for (const rs of rInBand) {
        const d = segSegDist(ls, rs);
        if (d < minGap) minGap = d;
      }
    }
    if (!isFinite(minGap)) minGap = 0;
  }

  const lMaxX = lInBand.length ? Math.max(...lInBand.map((s) => Math.max(s.a.x, s.b.x))) : 0;
  const rMinX = rInBand.length ? Math.min(...rInBand.map((s) => Math.min(s.a.x, s.b.x))) : 0;
  const horizontalGap = rMinX - lMaxX;

  return { intersect, minGap, horizontalGap, edgePairs, band };
}

/**
 * 字形签名：轮廓点表 + 控制点 + 段结构 + 字宽（仅几何与结构，不含随机 id，
 * 这样同一几何的两次构造得到相同签名）。任一轮廓或字宽改动都会导致签名变化，
 * 使旧净空分析失效。
 */
export function glyphSignature(g: Glyph): string {
  const parts: string[] = [`adv=${round(g.advance)}`];
  for (const c of g.contours) {
    parts.push(`ct:${c.segments.length}`);
    for (const s of c.segments) {
      parts.push(
        `s:${s.kind}:${round(s.c.x)},${round(s.c.y)}:${round(g.points[s.aId]!.x)},${round(g.points[s.aId]!.y)}:${round(g.points[s.bId]!.x)},${round(g.points[s.bId]!.y)}`,
      );
    }
  }
  return parts.join(';');
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export interface PairAnalysis {
  leftId: string;
  rightId: string;
  band: Band;
  /** 分析时两字形签名 */
  leftSignature: string;
  rightSignature: string;
  /** 分析时生效的字偶距 */
  kernValue: number;
  result: ClearanceResult;
  /** 分析时右字原点（相对左字原点=0 的推进），用于解释 */
  rightOrigin: number;
}

/** 旧净空分析是否已失效（轮廓/字宽变化，或字偶距已变） */
export function isAnalysisStale(a: PairAnalysis, left: Glyph, right: Glyph, currentKern: number): boolean {
  return (
    a.leftSignature !== glyphSignature(left) ||
    a.rightSignature !== glyphSignature(right) ||
    Math.abs(a.kernValue - currentKern) > 1e-9
  );
}

/**
 * 由净空分析给出的“未确认建议值”。
 * 只是建议：调用方必须显式应用，绝不自动写入手调值。
 */
export function suggestKern(analysis: PairAnalysis, targetGap = 20): { suggested: number; reason: string } {
  const { result, kernValue } = analysis;
  if (result.intersect) {
    // 相交：用有向水平净空（负值）估算需要推开的量
    const delta = targetGap - result.horizontalGap;
    return { suggested: round(kernValue + delta), reason: `带内相交；按水平重叠 ${round(result.horizontalGap)} 推开到 ≥${targetGap}` };
  }
  if (result.minGap < targetGap) {
    const delta = targetGap - result.minGap;
    return { suggested: round(kernValue + delta), reason: `带内净空 ${round(result.minGap)} < ${targetGap}，加大到 ${targetGap}` };
  }
  return { suggested: round(kernValue), reason: `带内净空 ${round(result.minGap)} 已足够` };
}

/** 供显示：推进量解释字符串 */
export function clearanceLabel(r: ClearanceResult): string {
  if (r.intersect) return `高度带 [${r.band.y0}, ${r.band.y1}] 内待检轮廓相交`;
  return `高度带 [${r.band.y0}, ${r.band.y1}] 内最小净空 ${r.minGap.toFixed(1)}`;
}
