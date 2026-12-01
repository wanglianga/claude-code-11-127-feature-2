/**
 * KerningPanel.tsx —— 字偶距编辑台。
 *
 * 覆盖题面的可观察结论：
 *  - 作者维护左右边类与单对例外；前字用右类、后字用左类查类值；
 *    例外优先于类值、未定义为零；同一字形同侧至多一个类，左右不混同。
 *  - 点中任一字对即可看见实际值、来源（例外/类值/未定义），并可设该对例外。
 *  - 编辑台同步显示字形原点、实际轮廓、净空和文本推进框；
 *    负间距不只靠包围盒——锁定高度带内按真实轮廓判相交，相交仅提示。
 *  - 修改轮廓/字宽后旧净空分析失效（签名对照）；未确认建议不覆盖手调值。
 *  - 三个共用右形 + 两左形：批量调整、单对例外、移出类别的规则条数与受影响词组对比。
 *  - 发布样句冻结字形与间距；保存重开、撤销类改动、替换缺字都能解释每次推进量。
 */

import { useMemo, useState } from 'react';
import type { Workbench } from '../hooks/useWorkbench';
import { layoutText } from '../core/layout';
import {
  addClass,
  addMember,
  affectedPairs,
  kerningStats,
  removeClass,
  removeClassValue,
  removeException,
  removeMember,
  renameClass,
  resolveKerning,
  setClassValue,
  setException,
  type KernResolution,
  type KerningData,
} from '../core/kerning';
import { analyzePair, DEFAULT_BAND, glyphSignature, isAnalysisStale, suggestKern, type Band, type PairAnalysis } from '../core/clearance';
import { NOTDEF_NAME } from '../core/samples';
import { glyphPathData, downloadText, exportLaidLinesSvg } from '../core/svg';
import type { Glyph } from '../core/geometry';

function fmt(n: number): string {
  return Number(n.toFixed(2)).toString();
}

function kindLabel(k: KernResolution['kind']): { text: string; pill: string } {
  if (k === 'exception') return { text: '单对例外', pill: 'warn' };
  if (k === 'class') return { text: '类值', pill: 'ok' };
  return { text: '未定义', pill: '' };
}

/** 小巧的字形缩略（真实 Q 曲线），可选显示推进框与原点 */
function GlyphThumb({ glyph, size = 64, highlight }: { glyph: Glyph; size?: number; highlight?: boolean }) {
  const vb = glyphBoundsOr(glyph);
  const adv = glyph.advance || 600;
  const designW = Math.max(adv, vb.maxX) - Math.min(0, vb.minX) || 600;
  const designH = vb.maxY - vb.minY || 700;
  const pad = 4;
  const scale = (size - pad * 2) / Math.max(designW, designH);
  const ox = pad - Math.min(0, vb.minX) * scale;
  const oy = pad + vb.maxY * scale;
  return (
    <svg width={size} height={size} style={{ background: '#0b1220', borderRadius: 4, outline: highlight ? '1px solid #2563eb' : 'none' }}>
      <g transform={`matrix(${scale} 0 0 ${-scale} ${ox} ${oy})`}>
        <path d={glyphPathData(glyph)} fill="#e2e8f0" fillRule="nonzero" />
      </g>
      <line x1={ox + adv * scale} y1={1} x2={ox + adv * scale} y2={size - 1} stroke="#f59e0b" strokeWidth={1} strokeDasharray="3 2" />
    </svg>
  );
}

function glyphBoundsOr(g: Glyph) {
  if (!g.contours.length) return { minX: 0, maxX: g.advance, minY: 0, maxY: 700 };
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  for (const c of g.contours)
    for (const s of c.segments) {
      const a = g.points[s.aId]!;
      const b = g.points[s.bId]!;
      minX = Math.min(minX, a.x, b.x, s.c.x);
      maxX = Math.max(maxX, a.x, b.x, s.c.x);
      minY = Math.min(minY, a.y, b.y, s.c.y);
      maxY = Math.max(maxY, a.y, b.y, s.c.y);
    }
  return { minX, maxX, minY, maxY };
}

/** 画一对的预览：左字原点 0，右字原点 = 左 advance + kern，叠加推进框与高度带 */
function PairPreview({
  left,
  right,
  kern,
  band,
  bandActive,
}: {
  left: Glyph;
  right: Glyph;
  kern: number;
  band: Band;
  bandActive: boolean;
}) {
  const rightX = left.advance + kern;
  const W = 420;
  const H = 170;
  const lb = glyphBoundsOr(left);
  const rb = glyphBoundsOr(right);
  const totalW = rightX + right.advance;
  const minX = Math.min(0, lb.minX, rightX + rb.minX) - 40;
  const maxX = Math.max(totalW, lb.maxX, rightX + rb.maxX) + 40;
  const minY = Math.min(0, lb.minY, rb.minY) - 40;
  const maxY = Math.max(720, lb.maxY, rb.maxY) + 40;
  const scale = Math.min((W - 20) / (maxX - minX), (H - 20) / (maxY - minY));
  const ox = 10 - minX * scale;
  const oy = 10 + maxY * scale;
  const bandTop = oy - band.y1 * scale;
  const bandBot = oy - band.y0 * scale;
  return (
    <svg width={W} height={H} style={{ background: '#0b1220', borderRadius: 4 }}>
      <g transform={`matrix(${scale} 0 0 ${-scale} ${ox} ${oy})`}>
        {bandActive && (
          <rect x={minX} y={band.y0} width={maxX - minX} height={band.y1 - band.y0} fill="rgba(37,99,235,0.10)" stroke="rgba(37,99,235,0.5)" strokeDasharray={`${4 / scale} ${4 / scale}`} strokeWidth={1 / scale} />
        )}
        <g>
          <path d={glyphPathData(left)} fill="#93c5fd" fillRule="nonzero" />
        </g>
        <g transform={`translate(${rightX} 0)`}>
          <path d={glyphPathData(right)} fill="#fca5a5" fillRule="nonzero" />
        </g>
        {/* 推进框：左字 0..adv，右字右侧 */}
        {[
          [0, 'L0'],
          [left.advance, 'Ladv'],
          [rightX, 'R0'],
          [rightX + right.advance, 'Radv'],
        ].map(([x], i) => (
          <line key={i} x1={x as number} y1={-20} x2={x as number} y2={720} stroke="#64748b" strokeWidth={1 / scale} strokeDasharray={`${3 / scale} ${3 / scale}`} />
        ))}
      </g>
      {bandActive && (
        <text x={6} y={Math.max(12, (bandTop + bandBot) / 2)} fill="#93c5fd" fontSize={10}>
          锁定带 y∈[{band.y0},{band.y1}]
        </text>
      )}
      <text x={6} y={H - 6} fill="#94a3b8" fontSize={10}>
        左原点 0 · 右原点 {fmt(rightX)} (= 字宽 {fmt(left.advance)} + 字偶距 {fmt(kern)})
      </text>
    </svg>
  );
}

export default function KerningPanel({ wb }: { wb: Workbench }) {
  const glyphs = wb.project.glyphs;
  const kerning = wb.project.kerning;
  const byId = useMemo(() => new Map(glyphs.map((g) => [g.id, g])), [glyphs]);
  const nameOf = (id: string) => byId.get(id)?.name ?? id;

  // 配对选择
  const [leftId, setLeftId] = useState(glyphs[0]?.id ?? '');
  const [rightId, setRightId] = useState(glyphs[1]?.id ?? '');
  const ensureLeft = byId.has(leftId) ? leftId : glyphs[0]?.id ?? '';
  const ensureRight = byId.has(rightId) ? rightId : glyphs[1]?.id ?? glyphs[0]?.id ?? '';

  const [band, setBand] = useState<Band>(DEFAULT_BAND);
  const [bandActive, setBandActive] = useState(true);
  const [analysis, setAnalysis] = useState<PairAnalysis | null>(null);
  const [exceptionInput, setExceptionInput] = useState('');

  const leftG = byId.get(ensureLeft)!;
  const rightG = byId.get(ensureRight)!;
  const resolution = resolveKerning(kerning, ensureLeft, ensureRight);

  const stale = analysis ? isAnalysisStale(analysis, leftG, rightG, resolution.value) : false;

  const runAnalysis = () => {
    if (!leftG || !rightG) return;
    const rightOrigin = leftG.advance + resolution.value;
    const res = analyzePair(leftG, 0, rightG, rightOrigin, band);
    setAnalysis({
      leftId: leftG.id,
      rightId: rightG.id,
      band,
      leftSignature: glyphSignature(leftG),
      rightSignature: glyphSignature(rightG),
      kernValue: resolution.value,
      result: res,
      rightOrigin,
    });
  };

  const suggestion = analysis && !stale ? suggestKern(analysis) : null;

  const setPairException = (value: number) => {
    const affected = wb.applyKerning(setException(kerning, leftG.id, rightG.id, value), `设例外 ${leftG.name}→${rightG.name}=${value}`);
    wb.showToast(`已在 ${leftG.name}→${rightG.name} 设例外 ${value}（优先于类值），影响 ${affected.length} 对`);
    setAnalysis(null); // 间距已变，旧分析失效
  };

  const clearPairException = () => {
    wb.applyKerning(removeException(kerning, leftG.id, rightG.id), `清除例外 ${leftG.name}→${rightG.name}`);
    setAnalysis(null);
  };

  // 类操作
  const classValueFor = (rcId: string, lcId: string) =>
    kerning.classValues.find((v) => v.rightClassId === rcId && v.leftClassId === lcId)?.value;

  const stats = kerningStats(kerning, glyphs.map((g) => g.id));

  // 批量调整后的受影响词组
  const [lastAffected, setLastAffected] = useState<{ label: string; deltas: { left: string; right: string; before: number; after: number }[] } | null>(null);
  const recordApply = (next: KerningData, label: string) => {
    const before = kerning;
    const deltas = affectedPairs(before, next, glyphs.map((g) => g.id));
    wb.applyKerning(next, label);
    setLastAffected({
      label,
      deltas: deltas.map((d) => ({ left: nameOf(d.left), right: nameOf(d.right), before: d.before, after: d.after })),
    });
    setAnalysis(null);
  };

  // 样句排版
  const notdef = glyphs.find((g) => g.name === NOTDEF_NAME) ?? null;
  const layout = useMemo(
    () => layoutText(wb.sampleText, glyphs, { kerning, notdef }),
    [wb.sampleText, glyphs, kerning, notdef],
  );

  return (
    <div>
      <div className="section-title">类别与成员（前字用右类、后字用左类）</div>
      <div className="check-card">
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          {(['right', 'left'] as const).map((side) => (
            <div key={side}>
              <div style={{ color: 'var(--muted)', marginBottom: 4 }}>{side === 'right' ? '右边形类别' : '左边形类别'}</div>
              {(side === 'right' ? kerning.rightClasses : kerning.leftClasses).map((c) => (
                <div key={c.id} style={{ border: '1px solid var(--border)', borderRadius: 6, padding: 6, marginBottom: 6 }}>
                  <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                    <input
                      value={c.name}
                      onChange={(e) => wb.applyKerning(renameClass(kerning, side, c.id, e.target.value), '重命名类别')}
                      style={{ flex: 1 }}
                    />
                    <button className="danger" title="删除类别" onClick={() => recordApply(removeClass(kerning, side, c.id), `删除${side === 'right' ? '右' : '左'}类 ${c.name}`)}>
                      ✕
                    </button>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--muted)', margin: '4px 0' }}>
                    成员：
                    {c.members.length === 0 ? '（空）' : c.members.map((m) => `${nameOf(m)}`).join(' ')}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3 }}>
                    {glyphs.map((g) => {
                      const inThis = c.members.includes(g.id);
                      const otherClass = (side === 'right' ? kerning.rightClasses : kerning.leftClasses).find(
                        (x) => x.id !== c.id && x.members.includes(g.id),
                      );
                      return (
                        <button
                          key={g.id}
                          className={inThis ? 'toggled' : ''}
                          style={{ padding: '2px 5px', fontSize: 11 }}
                          title={otherClass ? `加入会从『${otherClass.name}』移出（同侧互斥）` : `加入 ${c.name}`}
                          onClick={() =>
                            recordApply(
                              inThis ? removeMember(kerning, side, c.id, g.id) : addMember(kerning, side, c.id, g.id),
                              `${inThis ? '移出' : '加入'} ${g.name} ${inThis ? '从' : '到'}『${c.name}』`,
                            )
                          }
                        >
                          {g.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
              <button
                style={{ width: '100%' }}
                onClick={() => {
                  const { data } = addClass(kerning, side, side === 'right' ? '新右类' : '新左类');
                  wb.applyKerning(data, '新建类别');
                }}
              >
                + 新建{side === 'right' ? '右' : '左'}类
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="section-title">类值（右类 × 左类）</div>
      <div className="check-card">
        {kerning.rightClasses.length === 0 || kerning.leftClasses.length === 0 ? (
          <div style={{ color: 'var(--muted)', fontSize: 12 }}>需至少各有一个右类与左类才能设类值。</div>
        ) : (
          <table className="stat-table">
            <tbody>
              <tr>
                <th>右类＼左类</th>
                {kerning.leftClasses.map((lc) => (
                  <th key={lc.id}>{lc.name}</th>
                ))}
              </tr>
              {kerning.rightClasses.map((rc) => (
                <tr key={rc.id}>
                  <th style={{ textAlign: 'left' }}>{rc.name}</th>
                  {kerning.leftClasses.map((lc) => {
                    const v = classValueFor(rc.id, lc.id);
                    return (
                      <td key={lc.id}>
                        <input
                          type="number"
                          value={v ?? ''}
                          placeholder="—"
                          style={{ width: 56, textAlign: 'right' }}
                          onChange={(e) =>
                            recordApply(setClassValue(kerning, rc.id, lc.id, Number(e.target.value)), `类值 ${rc.name}×${lc.name}`)
                          }
                        />
                        {v !== undefined && (
                          <button
                            style={{ marginLeft: 2, padding: '1px 4px' }}
                            title="移除类值"
                            onClick={() => recordApply(removeClassValue(kerning, rc.id, lc.id), `移除类值 ${rc.name}×${lc.name}`)}
                          >
                            ✕
                          </button>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div style={{ color: 'var(--muted)', fontSize: 11, marginTop: 6 }}>
          实际规则条数 = 类值 {stats.classValueRules} + 例外 {stats.exceptionRules} = <b>{stats.totalRules}</b>，
          覆盖非零字对 <b>{stats.coveredPairs}</b> 个（展开后逐对查询）。
        </div>
      </div>

      <div className="section-title">字对检查器：点中一对看实际值、来源</div>
      <div className="check-card">
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 8 }}>
          <span>前字</span>
          <select value={ensureLeft} onChange={(e) => { setLeftId(e.target.value); setAnalysis(null); }}>
            {glyphs.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
          <span>后字</span>
          <select value={ensureRight} onChange={(e) => { setRightId(e.target.value); setAnalysis(null); }}>
            {glyphs.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <GlyphThumb glyph={leftG} highlight />
          <div style={{ color: 'var(--muted)' }}>→ 字宽 {fmt(leftG.advance)} → 字偶距</div>
          <GlyphThumb glyph={rightG} highlight />
        </div>

        <table className="stat-table" style={{ marginTop: 8 }}>
          <tbody>
            <tr>
              <th>实际值</th>
              <td>
                <b className="ok">{fmt(resolution.value)}</b>
              </td>
              <th>来源</th>
              <td>
                <span className={`pill ${kindLabel(resolution.kind).pill}`}>{kindLabel(resolution.kind).text}</span>
                {resolution.kind === 'class' && (
                  <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                    {' '}
                    右类『{resolution.rightClassName}』×左类『{resolution.leftClassName}』
                  </span>
                )}
                {resolution.kind === 'exception' && <span style={{ fontSize: 11, color: 'var(--muted)' }}> 显式覆盖类值</span>}
              </td>
            </tr>
            <tr>
              <th>后字原点</th>
              <td>{fmt(leftG.advance + resolution.value)}</td>
              <th>推进</th>
              <td>{fmt(leftG.advance + resolution.value + rightG.advance)}</td>
            </tr>
          </tbody>
        </table>

        <div style={{ display: 'flex', gap: 6, marginTop: 8, alignItems: 'center' }}>
          <input
            type="number"
            placeholder="例外值"
            value={exceptionInput}
            onChange={(e) => setExceptionInput(e.target.value)}
            style={{ width: 90 }}
          />
          <button
            onClick={() => {
              const v = Number(exceptionInput);
              if (Number.isFinite(v)) setPairException(v);
            }}
          >
            设该对例外
          </button>
          {resolution.kind === 'exception' && (
            <button className="danger" onClick={clearPairException}>
              清除例外
            </button>
          )}
        </div>
      </div>

      <div className="section-title">净空与锁定高度带（真实轮廓，非包围盒）</div>
      <div className="check-card">
        <PairPreview left={leftG} right={rightG} kern={resolution.value} band={band} bandActive={bandActive} />
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 8, flexWrap: 'wrap' }}>
          <label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
            <input type="checkbox" checked={bandActive} style={{ width: 'auto' }} onChange={(e) => setBandActive(e.target.checked)} />
            锁定高度带
          </label>
          <span>y0</span>
          <input type="number" value={band.y0} style={{ width: 70 }} onChange={(e) => setBand({ ...band, y0: Number(e.target.value) })} />
          <span>y1</span>
          <input type="number" value={band.y1} style={{ width: 70 }} onChange={(e) => setBand({ ...band, y1: Number(e.target.value) })} />
          <button onClick={runAnalysis}>按真实轮廓分析</button>
        </div>

        {analysis && (
          <div style={{ marginTop: 8, fontSize: 12 }}>
            {stale ? (
              <span className="pill err">旧净空分析已失效（轮廓/字宽或间距已变，请重新分析）</span>
            ) : (
              <>
                <div>
                  高度带 [{analysis.band.y0},{analysis.band.y1}] 内：
                  {analysis.result.intersect ? (
                    <span className="pill err">轮廓相交（仅提示，未改动已确认间距）</span>
                  ) : (
                    <span className="pill ok">不相交，最小净空 {fmt(analysis.result.minGap)}</span>
                  )}
                </div>
                <div style={{ color: 'var(--muted)', fontSize: 11 }}>
                  有向水平净空（右字最左 − 左字最右）= {fmt(analysis.result.horizontalGap)}；带内边配对 {analysis.result.edgePairs}。
                  {analysis.result.intersect ? ' 负间距不等于允许直接用包围盒判碰撞——此处按真实轮廓判定。' : ''}
                </div>
                {suggestion && (
                  <div style={{ marginTop: 6, display: 'flex', gap: 6, alignItems: 'center' }}>
                    <span className="pill warn">未确认建议 {fmt(suggestion.suggested)}</span>
                    <span style={{ fontSize: 11, color: 'var(--muted)' }}>{suggestion.reason}</span>
                    <button onClick={() => setPairException(suggestion.suggested)}>应用为手调例外</button>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      <div className="section-title">批量调整对比（三个共用右形 + 两左形）</div>
      <div className="check-card">
        <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 6 }}>
          当前右类成员：
          {kerning.rightClasses.map((c) => `${c.name}=[${c.members.map(nameOf).join(',')}]`).join('；') || '—'}
          <br />
          当前左类成员：
          {kerning.leftClasses.map((c) => `${c.name}=[${c.members.map(nameOf).join(',')}]`).join('；') || '—'}
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button
            onClick={() => {
              if (kerning.rightClasses[0] && kerning.leftClasses[0])
                recordApply(setClassValue(kerning, kerning.rightClasses[0].id, kerning.leftClasses[0].id, -90), '批量：类值右0×左0 → -90');
            }}
          >
            批量：右0×左0 → -90
          </button>
          <button
            onClick={() => {
              const g = glyphs.find((x) => x.name === 'Δ');
              const rc = kerning.rightClasses[0];
              if (g && rc) recordApply(removeMember(kerning, 'right', rc.id, g.id), '把 Δ 移出右类');
            }}
          >
            把 Δ 移出右类
          </button>
          <button
            onClick={() => {
              const g = glyphs.find((x) => x.name === 'T' && x.id !== ensureRight) ?? glyphs.find((x) => x.name === 'T');
              if (g) recordApply(setException(kerning, ensureLeft, g.id, -25), `单对例外 ${nameOf(ensureLeft)}→T=-25`);
            }}
          >
            单对例外 前字→T = -25
          </button>
        </div>
        {lastAffected && (
          <div style={{ marginTop: 8, fontSize: 11 }}>
            <b>「{lastAffected.label}」</b> 影响 <b>{lastAffected.deltas.length}</b> 对：
            {lastAffected.deltas.length === 0 ? (
              <span style={{ color: 'var(--muted)' }}>（无有效值变化）</span>
            ) : (
              <span>
                {lastAffected.deltas.slice(0, 12).map((d, i) => (
                  <span key={i} style={{ marginRight: 8, whiteSpace: 'nowrap' }}>
                    {d.left}→{d.right} {fmt(d.before)}→{fmt(d.after)}
                  </span>
                ))}
                {lastAffected.deltas.length > 12 && `…（共 ${lastAffected.deltas.length} 对）`}
              </span>
            )}
          </div>
        )}
        <div style={{ color: 'var(--muted)', fontSize: 11, marginTop: 6 }}>
          规则条数（类值+例外）={stats.totalRules}，覆盖非零字对 {stats.coveredPairs}。类值/成员一变，受影响字对即刻重算。
          撤销：<button style={{ padding: '1px 6px' }} disabled={wb.kerningHistory.length === 0} onClick={wb.undoKerning}>↶ 撤销字偶距改动</button>
          （栈内 {wb.kerningHistory.length} 条）
        </div>
      </div>

      <div className="section-title">样句排版（相邻已映射字对，换行重置，缺字先替换）</div>
      <div className="check-card">
        <div className="field">
          <label>样句（支持换行；未映射字符先替换为缺字 {NOTDEF_NAME} 再配对）</label>
          <textarea
            value={wb.sampleText}
            onChange={(e) => wb.setSampleText(e.target.value)}
            rows={3}
            style={{ width: '100%', background: 'var(--bg)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 5, padding: 6, fontFamily: 'monospace' }}
          />
        </div>
        {layout.lines.map((line, li) => (
          <div key={li} style={{ marginBottom: 6 }}>
            <svg width="100%" viewBox={`0 0 ${Math.max(600, line.finishX + 40)} 760`} preserveAspectRatio="xMinYMid meet" style={{ background: '#0b1220', borderRadius: 4 }}>
              <g transform="matrix(1 0 0 -1 20 720)">
                {line.glyphs.map((lg, i) => (
                  <g key={i} transform={`translate(${lg.originX} 0)`}>
                    <path d={glyphPathData(lg.glyph)} fill={lg.wasMissing ? '#fca5a5' : '#e2e8f0'} fillRule="nonzero" />
                    <line x1={0} y1={-30} x2={0} y2={720} stroke="rgba(100,116,139,0.5)" strokeWidth={1} strokeDasharray="4 4" />
                  </g>
                ))}
              </g>
            </svg>
            <div style={{ fontSize: 11, color: 'var(--muted)' }}>
              第 {li + 1} 行推进 = <b>{fmt(line.finishX)}</b>
              {line.glyphs.map((lg, i) => (
                <span key={i} style={{ marginLeft: 8, whiteSpace: 'nowrap' }}>
                  {lg.wasMissing ? `[缺字${lg.char}→□]` : lg.char}@{fmt(lg.originX)}
                  {lg.kernAfter !== 0 ? ` 字偶距${fmt(lg.kernAfter)}` : ''}
                </span>
              ))}
            </div>
          </div>
        ))}
        <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
          <button className="primary" onClick={() => wb.freezeSample(wb.sampleText)}>
            冻结当前样句（发布）
          </button>
          <button onClick={() => downloadText('line-kerning.svg', exportLaidLinesSvg(layout.lines, { scale: 1 }), 'image/svg+xml')}>
            导出样句 SVG（含字偶距）
          </button>
        </div>
      </div>

      <div className="section-title">已冻结样句（发布时冻结字形与间距）</div>
      <div className="check-card">
        {wb.project.frozenSamples.length === 0 ? (
          <div style={{ color: 'var(--muted)', fontSize: 12 }}>尚无冻结样句。发布前冻结可保证重开后推进量可解释。</div>
        ) : (
          wb.project.frozenSamples.map((f) => (
            <div key={f.id} style={{ borderTop: '1px solid var(--border)', paddingTop: 6, marginTop: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <b>
                  {f.text.replace(/\n/g, '⏎')} · {f.glyphs.length} 字形
                </b>
                <button className="danger" style={{ padding: '1px 6px' }} onClick={() => wb.deleteFrozenSample(f.id)}>
                  删除
                </button>
              </div>
              <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                冻结推进：{f.lineProgress.map(fmt).join(' / ')}；字偶距规则 {f.kerning.classValues.length} 类值 + {f.kerning.exceptions.length} 例外；
                {new Date(f.createdAt).toLocaleString()}
              </div>
            </div>
          ))
        )}
      </div>

      {/* 键盘可达的隐藏测试提示 */}
      <div style={{ color: 'var(--muted)', fontSize: 11, marginTop: 10, lineHeight: 1.7 }}>
        规则回顾：例外 &gt; 类值 &gt; 0；前字查右类、后字查左类；同一字形同侧至多一类、左右不混同。
        负间距只按真实轮廓在锁定高度带内判定相交，相交仅提示，不擅自改已确认间距；轮廓/字宽改动使旧分析失效，
        未确认建议不覆盖手调值。
      </div>
    </div>
  );
}
