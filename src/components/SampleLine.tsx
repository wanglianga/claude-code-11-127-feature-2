/**
 * SampleLine.tsx —— 样句排版。
 *
 * 严格按每个字形的 advance（字宽）推进，而不是按图形包围盒紧拼；
 * 负边距允许笔画伸出自己的推进框并与相邻字视觉交叠。
 * 使用已确认版本（project.glyphs），草稿未确认不会影响样句。
 * 提供小号与放大两档，检查孔洞是否在不同字号下都保留。
 */

import { useMemo } from 'react';
import type { Glyph } from '../core/geometry';
import { glyphBounds } from '../core/geometry';
import { glyphPathData } from '../core/svg';
import { svgMatrix } from '../core/transform';
import { layoutText } from '../core/layout';
import type { KerningData } from '../core/kerning';

export default function SampleLine({
  glyphs,
  text,
  height,
  kerning,
}: {
  glyphs: Glyph[];
  text: string;
  height: number;
  /** 字偶距；给出后按“字宽 + 字偶距”推进，缺字替换为 notdef */
  kerning?: KerningData;
}) {
  const { width, paths, minY, maxY } = useMemo(() => {
    // 单行预览：取排版结果的第一行（按字宽+字偶距推进；含 notdef 替换）
    const notdef = glyphs.find((g) => g.name === '□') ?? null;
    const layout = layoutText(text, glyphs, { kerning, notdef });
    const line = layout.lines[0];
    let lo = Infinity;
    let hi = -Infinity;
    const laid = (line?.glyphs ?? []).map((lg) => {
      const b = glyphBounds(lg.glyph);
      if (b) {
        lo = Math.min(lo, b.minY);
        hi = Math.max(hi, b.maxY);
      }
      return { g: lg.glyph, x: lg.originX, missing: lg.wasMissing };
    });
    if (!isFinite(lo)) {
      lo = 0;
      hi = 1000;
    }
    return { width: line?.finishX ?? 0, paths: laid, minY: lo, maxY: hi };
  }, [glyphs, text, kerning]);

  const pad = 6;
  const scale = (height - pad * 2) / Math.max(1, maxY - minY);
  const w = Math.ceil(width * scale + pad * 2);
  const originY = pad + maxY * scale;

  return (
    <svg width={w} height={height} viewBox={`0 0 ${w} ${height}`} style={{ background: '#0b1220', borderRadius: 4 }}>
      <g transform={svgMatrix({ scale, originX: pad, originY })}>
        {paths.map(({ g, x, missing }, i) => (
          <g key={`${g.id}-${i}`} transform={`translate(${x} 0)`}>
            <path d={glyphPathData(g)} fill={missing ? '#fca5a5' : '#e2e8f0'} fillRule="nonzero" />
          </g>
        ))}
      </g>
    </svg>
  );
}
