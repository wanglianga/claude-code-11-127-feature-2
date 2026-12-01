/**
 * kerning.ts —— 字偶距（kerning）数据模型、解析与统计。
 *
 * 设计要点（对应题面）：
 *  - 字偶距加在“前字字宽之后、后字原点之前”，可以为负；
 *  - 作者维护左右边形类别（SideClass）与单对例外（PairException）；
 *    前字用其【右类】、后字用其【左类】查询类值——左/右是两种不同的归属，
 *    一个字形至多属于一个左类和一个右类，二者互不混同；
 *  - 解析优先级：显式例外 > 类值 > 未定义(=0)；
 *  - 内部既可展开成逐字对有效值表（长样句查询直接，但类值/成员一变须重建），
 *    也可在排版时按类别与例外按需解析（少维护派生值，但重复字对会反复查）。
 *    本模块同时提供 buildTable（展开）与 resolveKerning（按需）两种入口。
 *
 * 本模块为纯函数；所有编辑均返回新对象，便于撤销/重做与结构化克隆持久化。
 */

export type Side = 'left' | 'right';

/** 单侧类别：仅承载同一侧的成员。左右类别分别存放在 KerningData 的两张表里。 */
export interface SideClass {
  id: string;
  name: string;
  /** 成员字形 id；同一字形在【同一侧】至多隶属一个类别 */
  members: string[];
}

/** 类值：前字右类 × 后字左类 */
export interface ClassValue {
  rightClassId: string;
  leftClassId: string;
  value: number;
}

/** 单对例外：直接指定某前字 -> 后字的字偶距，优先于类值 */
export interface PairException {
  /** 前字（其字宽之后加该值） */
  left: string;
  /** 后字（其原点之前加该值） */
  right: string;
  value: number;
}

export interface KerningData {
  /** 前字查询的右边形类别 */
  rightClasses: SideClass[];
  /** 后字查询的左边形类别 */
  leftClasses: SideClass[];
  classValues: ClassValue[];
  exceptions: PairException[];
}

export const EMPTY_KERNING: KerningData = { rightClasses: [], leftClasses: [], classValues: [], exceptions: [] };

export function emptyKerning(): KerningData {
  return { rightClasses: [], leftClasses: [], classValues: [], exceptions: [] };
}

export function cloneKerning(k: KerningData): KerningData {
  return structuredClone(k);
}

export type KernKind = 'exception' | 'class' | 'default';

/** 解析结果：既给出数值，也给出“来源”，供编辑台显示与推进量解释 */
export interface KernResolution {
  value: number;
  kind: KernKind;
  rightClassId?: string;
  leftClassId?: string;
  rightClassName?: string;
  leftClassName?: string;
  exception?: PairException;
}

function findRightClassOf(k: KerningData, glyphId: string): SideClass | undefined {
  return k.rightClasses.find((c) => c.members.includes(glyphId));
}

function findLeftClassOf(k: KerningData, glyphId: string): SideClass | undefined {
  return k.leftClasses.find((c) => c.members.includes(glyphId));
}

/**
 * 解析某相邻字对的实际字偶距。前字用右类、后字用左类。
 * 例外优先于类值；二者都未命中则为 0。
 */
export function resolveKerning(k: KerningData, leftGlyphId: string, rightGlyphId: string): KernResolution {
  const ex = k.exceptions.find((e) => e.left === leftGlyphId && e.right === rightGlyphId);
  if (ex) {
    return { value: ex.value, kind: 'exception', exception: ex };
  }
  const rc = findRightClassOf(k, leftGlyphId);
  const lc = findLeftClassOf(k, rightGlyphId);
  if (rc && lc) {
    const cv = k.classValues.find((v) => v.rightClassId === rc.id && v.leftClassId === lc.id);
    if (cv) {
      return {
        value: cv.value,
        kind: 'class',
        rightClassId: rc.id,
        leftClassId: lc.id,
        rightClassName: rc.name,
        leftClassName: lc.name,
      };
    }
  }
  return { value: 0, kind: 'default' };
}

/** 人类可读的来源说明（推进量解释用） */
export function kernSourceLabel(res: KernResolution, leftName: string, rightName: string): string {
  if (res.kind === 'exception') return `单对例外 ${leftName}→${rightName} = ${fmt(res.value)}`;
  if (res.kind === 'class') {
    return `类值 右类『${res.rightClassName ?? res.rightClassId}』×左类『${res.leftClassName ?? res.leftClassId}』= ${fmt(res.value)}`;
  }
  return '未定义 = 0';
}

function fmt(n: number): string {
  return Number(n.toFixed(3)).toString();
}

export function pairKey(leftId: string, rightId: string): string {
  return `${leftId}|${rightId}`;
}

/**
 * 展开为逐字对有效值表（只对给定字形集合展开）。
 * 展开后长样句查询为 O(1)，但类值或成员变化必须重建——见 affectedPairs。
 */
export function buildTable(k: KerningData, glyphIds: string[]): Map<string, number> {
  const table = new Map<string, number>();
  for (const l of glyphIds) {
    for (const r of glyphIds) {
      table.set(pairKey(l, r), resolveKerning(k, l, r).value);
    }
  }
  return table;
}

/** 在该侧把所有类别中的该字形移除（保证“同侧至多一个类”） */
function detachFromSide(k: KerningData, side: Side, glyphId: string): KerningData {
  const next = cloneKerning(k);
  const list = side === 'right' ? next.rightClasses : next.leftClasses;
  for (const c of list) c.members = c.members.filter((m) => m !== glyphId);
  return next;
}

/** 把字形加入某类别（同侧互斥：先移出其它类） */
export function addMember(k: KerningData, side: Side, classId: string, glyphId: string): KerningData {
  const next = detachFromSide(k, side, glyphId);
  const list = side === 'right' ? next.rightClasses : next.leftClasses;
  const cls = list.find((c) => c.id === classId);
  if (cls && !cls.members.includes(glyphId)) cls.members.push(glyphId);
  return next;
}

/** 从某类别移出字形（不影响另一侧归属） */
export function removeMember(k: KerningData, side: Side, classId: string, glyphId: string): KerningData {
  const next = cloneKerning(k);
  const list = side === 'right' ? next.rightClasses : next.leftClasses;
  const cls = list.find((c) => c.id === classId);
  if (cls) cls.members = cls.members.filter((m) => m !== glyphId);
  return next;
}

/** 设置/更新类值（右类 × 左类）。value 为 0 也保留为“已定义”规则，便于显式归零。 */
export function setClassValue(k: KerningData, rightClassId: string, leftClassId: string, value: number): KerningData {
  const next = cloneKerning(k);
  const existing = next.classValues.find((v) => v.rightClassId === rightClassId && v.leftClassId === leftClassId);
  if (existing) existing.value = value;
  else next.classValues.push({ rightClassId, leftClassId, value });
  return next;
}

export function removeClassValue(k: KerningData, rightClassId: string, leftClassId: string): KerningData {
  const next = cloneKerning(k);
  next.classValues = next.classValues.filter((v) => !(v.rightClassId === rightClassId && v.leftClassId === leftClassId));
  return next;
}

/** 设置单对例外（覆盖类值） */
export function setException(k: KerningData, leftId: string, rightId: string, value: number): KerningData {
  const next = cloneKerning(k);
  const existing = next.exceptions.find((e) => e.left === leftId && e.right === rightId);
  if (existing) existing.value = value;
  else next.exceptions.push({ left: leftId, right: rightId, value });
  return next;
}

export function removeException(k: KerningData, leftId: string, rightId: string): KerningData {
  const next = cloneKerning(k);
  next.exceptions = next.exceptions.filter((e) => !(e.left === leftId && e.right === rightId));
  return next;
}

/** 新建空类别（用于作者扩展） */
export function addClass(k: KerningData, side: Side, name: string): { data: KerningData; id: string } {
  const id = `${side === 'right' ? 'rc' : 'lc'}_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`;
  const next = cloneKerning(k);
  const cls: SideClass = { id, name: name.trim() || (side === 'right' ? '新右类' : '新左类'), members: [] };
  if (side === 'right') next.rightClasses.push(cls);
  else next.leftClasses.push(cls);
  return { data: next, id };
}

export function renameClass(k: KerningData, side: Side, classId: string, name: string): KerningData {
  const next = cloneKerning(k);
  const list = side === 'right' ? next.rightClasses : next.leftClasses;
  const cls = list.find((c) => c.id === classId);
  if (cls) cls.name = name;
  return next;
}

/** 删除类别并清理其成员与相关类值 */
export function removeClass(k: KerningData, side: Side, classId: string): KerningData {
  const next = cloneKerning(k);
  if (side === 'right') {
    next.rightClasses = next.rightClasses.filter((c) => c.id !== classId);
    next.classValues = next.classValues.filter((v) => v.rightClassId !== classId);
  } else {
    next.leftClasses = next.leftClasses.filter((c) => c.id !== classId);
    next.classValues = next.classValues.filter((v) => v.leftClassId !== classId);
  }
  return next;
}

export interface EffectivePair {
  left: string;
  right: string;
  value: number;
  kind: KernKind;
}

/** 当前所有非零有效字对（给定字形集合内），附带来源 */
export function effectivePairs(k: KerningData, glyphIds: string[]): EffectivePair[] {
  const out: EffectivePair[] = [];
  for (const l of glyphIds) {
    for (const r of glyphIds) {
      const res = resolveKerning(k, l, r);
      if (res.value !== 0) out.push({ left: l, right: r, value: res.value, kind: res.kind });
    }
  }
  return out;
}

export interface KerningStats {
  rightClasses: number;
  leftClasses: number;
  /** 已定义的类值规则条数（右类 × 左类） */
  classValueRules: number;
  /** 已定义的单对例外条数 */
  exceptionRules: number;
  /** 实际规则条数 = 类值规则 + 例外规则 */
  totalRules: number;
  /** 展开后实际受到非零字偶距影响的字对数 */
  coveredPairs: number;
}

/** 统计“实际规则条数”与覆盖的字对数（用于与展开表对照） */
export function kerningStats(k: KerningData, glyphIds: string[]): KerningStats {
  const classValueRules = k.classValues.length;
  const exceptionRules = k.exceptions.length;
  return {
    rightClasses: k.rightClasses.length,
    leftClasses: k.leftClasses.length,
    classValueRules,
    exceptionRules,
    totalRules: classValueRules + exceptionRules,
    coveredPairs: effectivePairs(k, glyphIds).length,
  };
}

/** 比较两次字偶距配置：返回有效值发生变化的字对（受影响词组） */
export interface PairDelta {
  left: string;
  right: string;
  before: number;
  after: number;
  beforeKind: KernKind;
  afterKind: KernKind;
}

export function affectedPairs(before: KerningData, after: KerningData, glyphIds: string[]): PairDelta[] {
  const out: PairDelta[] = [];
  for (const l of glyphIds) {
    for (const r of glyphIds) {
      const b = resolveKerning(before, l, r);
      const a = resolveKerning(after, l, r);
      if (b.value !== a.value) {
        out.push({ left: l, right: r, before: b.value, after: a.value, beforeKind: b.kind, afterKind: a.kind });
      }
    }
  }
  return out;
}
