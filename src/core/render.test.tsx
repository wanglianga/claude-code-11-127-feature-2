/**
 * render.test.tsx —— 无浏览器的 React 服务端渲染冒烟。
 * 渲染不依赖 Canvas/IndexedDB 的 SVG 组件，校验真实 Q 曲线路径与样句排版输出。
 */

import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import GlyphSvg from '../components/GlyphSvg';
import SampleLine from '../components/SampleLine';
import { makeA, makeNotdef, makeRing, makeSquare, makeV } from './samples';
import { glyphPathData, exportLaidLinesSvg } from './svg';
import { layoutText } from './layout';
import { addClass, addMember, emptyKerning, setClassValue } from './kerning';

describe('React 组件服务端渲染', () => {
  it('GlyphSvg 输出含 quadratic 路径与 nonzero 规则', () => {
    const ring = makeRing();
    const html = renderToStaticMarkup(<GlyphSvg glyph={ring} size={96} />);
    expect(html).toContain('<svg');
    expect(html).toContain('fill-rule="nonzero"');
    expect(html).toContain('Q ');
    // 与直接生成的路径数据一致（真实曲线，非折线）
    expect(html).toContain(glyphPathData(ring).slice(0, 20));
  });

  it('SampleLine 按字宽推进渲染多个字形', () => {
    const glyphs = [makeRing('O'), makeSquare('S')];
    const html = renderToStaticMarkup(<SampleLine glyphs={glyphs} text="OS" height={80} />);
    expect(html).toContain('<svg');
    // 两个字形各一条 path
    expect(html.match(/<path/g)?.length).toBe(2);
    // 第二个字形带 translate 推进
    expect(html).toContain('translate(');
  });

  it('环形渲染为两个子路径（外框+内孔）', () => {
    const ring = makeRing();
    const html = renderToStaticMarkup(<GlyphSvg glyph={ring} />);
    // 两个 M（moveto）对应两个独立轮廓
    expect((html.match(/M /g) ?? []).length).toBe(2);
  });
});

describe('字偶距样句导出', () => {
  it('exportLaidLinesSvg 按 originX 平移，缺字红色，含真实 Q 曲线', () => {
    const A = makeA('A', 600);
    const V = makeV('V', 600);
    const nd = makeNotdef('□');
    let k = emptyKerning();
    k = addClass(k, 'right', 'R').data;
    const rc = k.rightClasses[0]!.id;
    k = addMember(k, 'right', rc, A.id);
    k = addMember(k, 'right', rc, V.id);
    k = addClass(k, 'left', 'L').data;
    const lc = k.leftClasses[0]!.id;
    k = addMember(k, 'left', lc, A.id);
    k = addMember(k, 'left', lc, V.id);
    k = setClassValue(k, rc, lc, -80);
    const layout = layoutText('AV☃', [A, V], { kerning: k, notdef: nd });
    const svg = exportLaidLinesSvg(layout.lines, { scale: 1 });
    expect(svg).toContain('Q ');
    expect(svg).toContain('fill-rule="nonzero"');
    // V 原点 520：应出现 translate(520 ...)
    expect(svg).toContain('translate(520');
    // 缺字用红色填充
    expect(svg).toContain('#b91c1c');
    // 3 个字形各一条 path
    expect((svg.match(/<path/g) ?? []).length).toBe(3);
  });
});
