/**
 * layout.ts —— 连续文本排版（含字偶距）。
 *
 * 规则（对应题面）：
 *  - 推进 = 前字字宽 + 字偶距；字偶距加在“前字字宽之后、后字原点之前”，可为负；
 *  - 连续文本只对相邻【已映射】字形对求字偶距；换行重置（行首不接上一行），
 *    不跨行补间距；
 *  - 缺字先替换为明确的缺字字形（.notdef），再参与配对——因此缺字也会有
 *    推进量，并且与相邻字之间按 notdef 的类/例外解析。
 *
 * 坐标：设计空间 y 向上；每行原点 x 从 0 开始（行即重置）。
 */

import type { Glyph } from './geometry';
import { kernSourceLabel, resolveKerning, type KerningData, type KernResolution } from './kerning';

export interface LaidGlyph {
  /** 原始字符（含换行之外的任意字符） */
  char: string;
  /** 实际使用字形 id（缺字时是 notdef 的 id） */
  glyphId: string;
  glyph: Glyph;
  /** 该字是否为缺字替换 */
  wasMissing: boolean;
  /** 字形原点 x（设计空间） */
  originX: number;
  /** 字宽 advance */
  advance: number;
  /** 本字与其后一字之间的字偶距（行末为 0，不计入跨行） */
  kernAfter: number;
  /** 字偶距来源（行末为 undefined） */
  kernSource?: KernResolution;
  /** 来源的人类可读说明（推进量解释） */
  explanation: string;
}

export interface LaidLine {
  glyphs: LaidGlyph[];
  /** 行推进总量 = 末字 originX + 末字 advance */
  finishX: number;
}

export interface LayoutResult {
  lines: LaidLine[];
  /** 所有行推进量的最大值（用于预览宽度） */
  maxFinishX: number;
  /** 累计替换的缺字数量 */
  missingCount: number;
}

export interface LayoutOptions {
  /** 缺字字形（明确替代）；为空时缺字被跳过 */
  notdef?: Glyph | null;
  /** 字偶距数据；为空视作未定义（全部 0） */
  kerning?: KerningData;
}

export const EMPTY_KERNING_DATA: KerningData = { rightClasses: [], leftClasses: [], classValues: [], exceptions: [] };

/**
 * 按行排版文本。glyphs 通过 name 映射到字形；同名时取第一个。
 */
export function layoutText(text: string, glyphs: Glyph[], opts: LayoutOptions = {}): LayoutResult {
  const kerning = opts.kerning ?? EMPTY_KERNING_DATA;
  const byName = new Map<string, Glyph>();
  for (const g of glyphs) if (!byName.has(g.name)) byName.set(g.name, g);
  const notdef = opts.notdef ?? null;

  const lines: LaidLine[] = [];
  let maxFinishX = 0;
  let missingCount = 0;

  for (const rawLine of text.split('\n')) {
    const resolved: { char: string; glyphId: string; glyph: Glyph; wasMissing: boolean }[] = [];
    for (const ch of [...rawLine]) {
      const mapped = byName.get(ch);
      if (mapped) {
        resolved.push({ char: ch, glyphId: mapped.id, glyph: mapped, wasMissing: false });
      } else if (notdef) {
        resolved.push({ char: ch, glyphId: notdef.id, glyph: notdef, wasMissing: true });
      }
      // 既无映射又无 notdef：跳过
    }

    let pen = 0;
    const laid: LaidGlyph[] = [];
    for (let i = 0; i < resolved.length; i++) {
      const cur = resolved[i]!;
      const originX = pen;
      pen += cur.glyph.advance;
      let kernAfter = 0;
      let kernSource: KernResolution | undefined;
      let explanation = `${cur.glyph.name} 原点 ${fmt(originX)}，字宽 ${fmt(cur.glyph.advance)}`;
      const nxt = resolved[i + 1];
      if (nxt) {
        const res = resolveKerning(kerning, cur.glyphId, nxt.glyphId);
        kernAfter = res.value;
        kernSource = res;
        pen += res.value;
        const leftName = cur.wasMissing ? `缺字(${cur.char})` : cur.glyph.name;
        const rightName = nxt.wasMissing ? `缺字(${nxt.char})` : nxt.glyph.name;
        explanation += ` + 字偶距 ${fmt(res.value)}（${kernSourceLabel(res, leftName, rightName)}）`;
      } else {
        explanation += '（行末，无字偶距）';
      }
      if (cur.wasMissing) explanation = `缺字『${cur.char}』→ .notdef：` + explanation;
      laid.push({
        char: cur.char,
        glyphId: cur.glyphId,
        glyph: cur.glyph,
        wasMissing: cur.wasMissing,
        originX,
        advance: cur.glyph.advance,
        kernAfter,
        kernSource,
        explanation,
      });
      if (cur.wasMissing) missingCount++;
    }
    lines.push({ glyphs: laid, finishX: pen });
    if (pen > maxFinishX) maxFinishX = pen;
  }

  return { lines, maxFinishX, missingCount };
}

/** 相邻字对的实际字偶距（供排版/检查复用） */
export function pairKerning(kerning: KerningData, leftGlyphId: string, rightGlyphId: string): KernResolution {
  return resolveKerning(kerning, leftGlyphId, rightGlyphId);
}

function fmt(n: number): string {
  return Number(n.toFixed(3)).toString();
}
