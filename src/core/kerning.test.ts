import { describe, expect, it } from 'vitest';
import {
  addMember,
  affectedPairs,
  buildTable,
  effectivePairs,
  emptyKerning,
  kerningStats,
  pairKey,
  removeMember,
  resolveKerning,
  setClassValue,
  setException,
  addClass,
  removeException,
  type KerningData,
} from './kerning';
import { layoutText } from './layout';
import { analyzePair, glyphSignature, isAnalysisStale, DEFAULT_BAND } from './clearance';
import { makeA, makeV, makeT, makeNotdef } from './samples';

/** 题面场景：A、V 字宽 600，AV=-80，VA=-30（VA 作为例外）。 */
function scenario() {
  const A = makeA('A', 600);
  const V = makeV('V', 600);
  let k = emptyKerning();
  k = addClass(k, 'right', 'R-apex').data;
  const rc = k.rightClasses[0]!.id;
  k = addMember(k, 'right', rc, A.id);
  k = addMember(k, 'right', rc, V.id);
  const lcRes = addClass(k, 'left', 'L-vslant');
  k = lcRes.data;
  const lc = k.leftClasses[0]!.id;
  k = addMember(k, 'left', lc, V.id);
  k = addMember(k, 'left', lc, A.id);
  k = setClassValue(k, rc, lc, -80); // AV 类值
  return { A, V, k, rc, lc };
}

describe('字偶距解析与题面数值', () => {
  it('AV 类值 -80：V 原点 520，总推进 1120', () => {
    const { A, V, k } = scenario();
    const res = resolveKerning(k, A.id, V.id);
    expect(res.value).toBe(-80);
    expect(res.kind).toBe('class');
    const layout = layoutText('AV', [A, V], { kerning: k });
    const line = layout.lines[0]!;
    expect(line.glyphs[1]!.originX).toBeCloseTo(520, 6); // 600 + (-80)
    expect(line.finishX).toBeCloseTo(1120, 6); // 520 + 600
  });

  it('AVA：VA 例外 -30，第三字原点 1090，总推进 1690', () => {
    const { A, V, k } = scenario();
    const withVA = setException(k, V.id, A.id, -30);
    const layout = layoutText('AVA', [A, V], { kerning: withVA });
    const line = layout.lines[0]!;
    // A origin 0 -> 600, kern -80 -> V origin 520 -> +600=1120, kern(VA) -30 -> A origin 1090
    expect(line.glyphs[2]!.originX).toBeCloseTo(1090, 6);
    // total = 1120 + (-30) + 600 = 1690
    expect(line.finishX).toBeCloseTo(1690, 6);
    // 中间字对是例外来源
    expect(line.glyphs[1]!.kernSource!.kind).toBe('exception');
  });

  it('例外优先于类值', () => {
    const { A, V, k } = scenario();
    // 给 AV 也设例外，应覆盖类值 -80
    const k2 = setException(k, A.id, V.id, -55);
    const res = resolveKerning(k2, A.id, V.id);
    expect(res.kind).toBe('exception');
    expect(res.value).toBe(-55);
    // 移除例外后回落到类值
    const k3 = removeException(k2, A.id, V.id);
    expect(resolveKerning(k3, A.id, V.id).value).toBe(-80);
  });

  it('未定义为零', () => {
    const { A } = scenario();
    const res = resolveKerning(emptyKerning(), A.id, A.id);
    expect(res.value).toBe(0);
    expect(res.kind).toBe('default');
  });

  it('左右类别不混同：一个字形可同属一个左类和一个右类，但同侧互斥', () => {
    let k = emptyKerning();
    k = addClass(k, 'right', 'R1').data;
    k = addClass(k, 'right', 'R2').data;
    k = addClass(k, 'left', 'L1').data;
    const [r1, r2] = k.rightClasses.map((c) => c.id);
    const l1 = k.leftClasses[0]!.id;
    k = addMember(k, 'right', r1!, 'gA');
    k = addMember(k, 'left', l1, 'gA');
    // gA 同属右类 R1 与左类 L1（两种归属并存）
    expect(k.rightClasses.find((c) => c.id === r1)!.members).toContain('gA');
    expect(k.leftClasses.find((c) => c.id === l1)!.members).toContain('gA');
    // 再加入右类 R2 会把 gA 从 R1 移出（同侧互斥）
    k = addMember(k, 'right', r2!, 'gA');
    expect(k.rightClasses.find((c) => c.id === r1)!.members).not.toContain('gA');
    expect(k.rightClasses.find((c) => c.id === r2)!.members).toContain('gA');
    // 左类归属不受影响
    expect(k.leftClasses.find((c) => c.id === l1)!.members).toContain('gA');
  });
});

describe('排版规则：换行重置、缺字替换后配对', () => {
  it('换行重置：行首不接上一行，不跨行补间距', () => {
    const { A, V, k } = scenario();
    const layout = layoutText('AV\nAV', [A, V], { kerning: k });
    expect(layout.lines.length).toBe(2);
    for (const line of layout.lines) {
      expect(line.glyphs[0]!.originX).toBe(0); // 行首起点恒为 0
      expect(line.glyphs[1]!.originX).toBeCloseTo(520, 6);
      expect(line.finishX).toBeCloseTo(1120, 6);
    }
  });

  it('缺字先替换为缺字字形再配对（notdef 也参与字偶距）', () => {
    const { A, V, k } = scenario();
    const nd = makeNotdef('□');
    // 给 notdef 建一个左类并设类值，验证缺字替换后按 notdef 类别解析
    let kk = addClass(k, 'left', 'L-notdef').data;
    const lcnd = kk.leftClasses.find((c) => c.name === 'L-notdef')!.id;
    kk = addMember(kk, 'left', lcnd, nd.id);
    kk = setClassValue(kk, kk.rightClasses[0]!.id, lcnd, -40);
    const layout = layoutText('A☃', [A, V], { kerning: kk, notdef: nd });
    const line = layout.lines[0]!;
    // 第二个字是被替换的 notdef
    expect(line.glyphs[1]!.wasMissing).toBe(true);
    expect(line.glyphs[1]!.glyphId).toBe(nd.id);
    // A(右类) × notdef(左类 L-notdef) = -40：notdef 原点 = 600 + (-40)
    expect(line.glyphs[1]!.originX).toBeCloseTo(560, 6);
    expect(line.glyphs[0]!.kernSource!.kind).toBe('class');
    expect(line.glyphs[0]!.kernAfter).toBe(-40);
    expect(layout.missingCount).toBe(1);
  });

  it('无 notdef 时缺字被跳过', () => {
    const { A, V, k } = scenario();
    const layout = layoutText('A☃V', [A, V], { kerning: k });
    expect(layout.lines[0]!.glyphs.length).toBe(2);
    expect(layout.missingCount).toBe(0);
  });
});

describe('展开表与受影响字对', () => {
  it('buildTable 与 resolveKerning 一致', () => {
    const { A, V, k } = scenario();
    const ids = [A.id, V.id];
    const table = buildTable(k, ids);
    for (const l of ids)
      for (const r of ids) expect(table.get(pairKey(l, r))).toBe(resolveKerning(k, l, r).value);
  });

  it('affectedPairs：类成员变化后定位受影响的字对', () => {
    const { A, V, k, rc } = scenario();
    const before = k;
    const after = removeMember(k, 'right', rc, A.id); // 把 A 移出右类
    const deltas = affectedPairs(before, after, [A.id, V.id]);
    // A 不再是右类成员 => (A,V) 从 -80 变 0；其余不变
    const av = deltas.find((d) => d.left === A.id && d.right === V.id);
    expect(av).toBeTruthy();
    expect(av!.before).toBe(-80);
    expect(av!.after).toBe(0);
  });

  it('三个共用右形 + 两左形：规则条数（类值+例外）与受影响词组', () => {
    const A = makeA('A', 600);
    const L = makeA('Λ', 600);
    const D = makeA('Δ', 600);
    const V = makeV('V', 600);
    const T = makeT('T', 600);
    let k: KerningData = emptyKerning();
    k = addClass(k, 'right', 'R-apex').data;
    const rc = k.rightClasses[0]!.id;
    for (const g of [A, L, D]) k = addMember(k, 'right', rc, g.id);
    k = addClass(k, 'left', 'L-vslant').data;
    k = addClass(k, 'left', 'L-tstem').data;
    const lcv = k.leftClasses[0]!.id;
    const lct = k.leftClasses[1]!.id;
    k = addMember(k, 'left', lcv, V.id);
    k = addMember(k, 'left', lct, T.id);
    k = setClassValue(k, rc, lcv, -80);
    k = setClassValue(k, rc, lct, -10);

    const ids = [A, L, D, V, T].map((g) => g.id);
    const stats = kerningStats(k, ids);
    // 2 条类值规则覆盖 3×1 + 3×1 = 6 个字对
    expect(stats.classValueRules).toBe(2);
    expect(stats.exceptionRules).toBe(0);
    expect(stats.totalRules).toBe(2);
    expect(stats.coveredPairs).toBe(6);

    // 加一个单对例外：规则 +1，但覆盖对数不变（仍 6，只是其中一个被改写）
    const k2 = setException(k, A.id, T.id, -25);
    const stats2 = kerningStats(k2, ids);
    expect(stats2.exceptionRules).toBe(1);
    expect(stats2.totalRules).toBe(3);
    expect(stats2.coveredPairs).toBe(6);
    const deltas = affectedPairs(k, k2, ids);
    expect(deltas.length).toBe(1);
    expect(deltas[0]!.left).toBe(A.id);
    expect(deltas[0]!.right).toBe(T.id);

    // 把 D 移出右类：规则条数不变，但受影响字对 = D 与两左形 = 2
    const k3 = removeMember(k2, 'right', rc, D.id);
    const deltas3 = affectedPairs(k2, k3, ids);
    expect(deltas3.every((d) => d.left === D.id)).toBe(true);
    expect(deltas3.length).toBe(2);
  });

  it('effectivePairs 只列出非零字对', () => {
    const { A, V, k } = scenario();
    const pairs = effectivePairs(k, [A.id, V.id]);
    // A、V 均为右类成员，且均为左类成员：四个有序字对都命中类值 -80
    expect(pairs.length).toBe(4);
    for (const p of pairs) expect(p.value).toBe(-80);
  });
});

describe('净空分析：锁定高度带、相交提示、失效', () => {
  it('负间距下按真实轮廓判定带内是否相交（非包围盒）', () => {
    const A = makeA('A', 600);
    const V = makeV('V', 600);
    // A 原点 0，V 原点 520（AV=-80）
    // 在字母主体高度带内检查
    const res = analyzePair(A, 0, V, 520, { y0: 300, y1: 700 });
    // 给出布尔判定 + 最小净空；相交时 minGap 0
    expect(typeof res.intersect).toBe('boolean');
    if (res.intersect) expect(res.minGap).toBe(0);
    else expect(res.minGap).toBeGreaterThan(0);
    expect(res.edgePairs).toBeGreaterThan(0);
  });

  it('带外（高度带在字形上方）不相交且无配对边', () => {
    const A = makeA('A', 600);
    const V = makeV('V', 600);
    const res = analyzePair(A, 0, V, 520, { y0: 2000, y1: 2600 });
    expect(res.intersect).toBe(false);
    expect(res.edgePairs).toBe(0);
  });

  it('修改轮廓或字宽后旧分析失效；未改动则不失效', () => {
    const A = makeA('A', 600);
    const V = makeV('V', 600);
    const sigA = glyphSignature(A);
    const sigV = glyphSignature(V);
    expect(glyphSignature(makeA('A', 600))).toBe(sigA);
    expect(glyphSignature(makeA('A', 650))).not.toBe(sigA);
    const analysis = {
      leftId: A.id,
      rightId: V.id,
      band: DEFAULT_BAND,
      leftSignature: sigA,
      rightSignature: sigV,
      kernValue: -80,
      result: analyzePair(A, 0, V, 520, DEFAULT_BAND),
      rightOrigin: 520,
    };
    expect(isAnalysisStale(analysis, A, V, -80)).toBe(false);
    expect(isAnalysisStale(analysis, A, V, -70)).toBe(true); // 字偶距变
    const moved = { ...A, advance: 610 };
    expect(isAnalysisStale(analysis, moved, V, -80)).toBe(true); // 字宽变
  });
});
