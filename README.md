# 字形工作台 Glyph Workbench

浏览器端的招牌字形设计工作台：把手绘风格的几何字形做成**可反复改笔画、排成词组、交给印刷方的矢量稿**。
纯前端应用（React + TypeScript + Canvas + SVG + IndexedDB），不生成系统字体、无后端、无登录账号。

- 设计空间 **y 轴向上为正**；每个轮廓 = 显式起点 + 首尾相接的**二次贝塞尔段**，直线用“控制点=两端中点”表示。
- 允许多轮廓重叠/嵌套，填充统一按 **非零绕数（non-zero winding）**；反向内轮廓形成孔洞。
- 相邻段**共用同一个端点 id**，移动端点不会留细缝；拆分/删除保持闭合与**稳定段身份**；零面积轮廓不能发布。
- 两种光栅化策略共用同一轮廓与 non-zero 规则：**直接法**（逐行对二次曲线求根）与**折线法**（受误差约束的自适应细分）。
- 导出保留**真实二次曲线（SVG `Q` 指令）**，不是放大的截图；工程可存 IndexedDB、可导出/导入 JSON。
- **字偶距编辑台**：左右边类 + 单对例外，前字用右类、后字用左类查类值（例外 > 类值 > 0）；
  连续文本按相邻已映射字对推进、换行重置、缺字先替换为 `.notdef` 再配对；锁定高度带内按真实轮廓判相交。
  题面数值：A、V 字宽 600，AV=-80 → V 原点 520、总推进 1120；再排 AVA（VA=-30）→ 第三字原点 1090、总推进 1690。

## 技术栈

| 关注点 | 选型 |
| --- | --- |
| 框架/语言 | React 18 + TypeScript 5（strict） |
| 构建/开发 | Vite 5 |
| 画布 | Canvas 2D（`quadraticCurveTo` + ImageData 扫描线掩码） |
| 矢量 | 内联 SVG 与 `.svg` 文件导出（真实 Q 曲线 + `fill-rule="nonzero"`） |
| 持久化 | IndexedDB（库 `glyph-workbench`，对象库 `projects`） |
| 测试 | Vitest（几何/光栅化/模型/字偶距/排版/净空 41 例 + React SSR 4 例） |

## 本地启动

需要 Node 22（容器内固定 `/opt/node-22/bin/node`）。依赖走 npmmirror 镜像。

```bash
# 1. 安装依赖（若默认 npm 缓存目录无写权限，可指定临时缓存，见下）
npm install
#   备用：npm_config_cache=/tmp/npm-cache npm install

# 2. 开发服务器（默认 http://localhost:8000 ，监听 0.0.0.0）
npm run dev

# 3. 生产构建（先 tsc 类型检查，再 vite 打包到 dist/）
npm run build

# 4. 本地预览生产产物
npm run preview          # http://localhost:8000

# 5. 单元测试
npm test
```

### Docker / Compose 一键启动

交付物包含可一键启动的 `Dockerfile`（多阶段：Node 构建 → nginx 托管静态文件）与 `docker-compose.yml`。

```bash
docker compose up --build
# 打开 http://localhost:8000
```

> 当前隔离容器内没有 Docker 守护进程，无法在此执行 `docker build`；
> 但容器内等价的构建步骤 `npm run build` 已实际通过（见“验证记录”）。Dockerfile 仅用标准 `node:22-alpine` 与 `nginx:alpine` 镜像。

## 测试账号

本应用是**纯本地前端工具，没有账号/鉴权系统**，打开即用，数据保存在浏览器自身的 IndexedDB 中，不涉及服务端账号。

## 本题验证方式（字偶距）

打开应用 → 右侧标签页「**字偶距**」，按以下步骤可逐条核对题面结论：

1. **题面数值**：默认工程含 A、V（字宽各 600），「尖顶右形」右类含 A/Λ/Δ，「V 左斜肩」「T 竖直左肩」为两种左类；类值 尖顶右形×V 左斜肩 = **-80**，单对例外 V→A = **-30**。
   在「样句」输入 `AVAVA`：AV→V 原点 **520**、总推进 **1120**；再排 AVA 第三字原点 **1090**、总推进 **1690**（行下方逐字标注 `字符@原点 字偶距`）。
2. **点中一对看来源**：在「字对检查器」选 A→V，显示实际值 -80、来源「类值」、后字原点与推进；
   点 V→A 显示 -30、来源「单对例外」，并可「清除例外」回落到类值。
3. **例外优先 / 未定义为零 / 左右不混同**：给任意一对设例外即覆盖类值；未设置即为 0；
   同一字形可同时属于一个左类与一个右类，但同侧加入另一类会自动从原类移出。
4. **负间距与真实轮廓**：A→V 在 AV=-80 时包围盒水平重叠（有向水平净空为负），但「按真实轮廓分析」在锁定高度带内显示**不相交**的真实净空——
   证明负间距不等于碰撞；相交时只提示，不改已确认间距。
5. **失效与建议**：改字形轮廓/字宽后再点分析，旧结果标「已失效」；分析给出的「未确认建议」需手动「应用为手调例外」，不会覆盖手调值。
6. **批量对比**：「批量调整对比」里把 Δ 移出右类 / 改类值 / 加单对例外，实时显示**实际规则条数（类值+例外）**、覆盖字对数与**受影响字对**。
7. **发布冻结与可解释推进**：「冻结当前样句」会把当前字形与字偶距深拷贝进工程并记录每行推进；保存重开后冻结推进量不变。
   撤销：字偶距编辑独立撤销栈，「↶ 撤销字偶距改动」记录每次改动影响的对。
8. **缺字替换**：样句里输入未映射字符（如 `☃`），先替换为缺字字形 `□` 再参与配对，缺字以红色显示，推进量按 notdef 的类/例外计算。

## 功能与需求对照

| 需求 | 实现位置 |
| --- | --- |
| y 向上设计空间、显式起点、首尾相接二次段、直线中点控制 | `src/core/geometry.ts` |
| 多轮廓重叠/嵌套、non-zero 填充、反向内轮廓成孔 | `src/core/rasterize.ts` |
| 共用端点、移动无细缝、拆分/删除保持闭合与段身份 | `src/core/model.ts` |
| 零面积/未闭合轮廓不能发布 | `model.validateForPublish` |
| 直接法逐采样位置求根；折线法自适应细分 | `rasterizeDirect` / `flattenGlyph` |
| 细分偏差 ≤ 当前显示坐标 0.25px、多点采样（非只查两端） | `src/core/flatten.ts` |
| 放大后重新细分；保持孔洞/相交，窄孔消失则继续细分，否则标未完成 | `flattenGlyph` + `checkTopology`（`CheckPanel` 自适应收紧 0.25→0.03） |
| 两策略同一 non-zero 规则；半开区间；切触不额外改绕数 | `halfOpenHit` / `splitAtYExtrema` + 切触专项测试 |
| Canvas 与 SVG 轴向变换一致 | `src/core/transform.ts`（`matrix(s 0 0 -s ox oy)`） |
| 外 CCW 内 CW 环形字样；反转内框孔填实 | `samples.makeRing` + `CheckPanel`③ |
| 控制点拉出端点包围盒，真实曲线极值定边界 | `geometry.segBounds/glyphBounds` + `samples.makeCurvedDiamond` + `CheckPanel`④ |
| 样句按字宽推进、非包围盒紧拼；负边距笔画伸出推进框 | `SampleLine.tsx`、`svg.exportLineSvg` |
| 左边距=minX（改则整体平移、字宽不变）；右边距=advance−maxX（仅改字宽） | `model.setLeftSideBearing/setRightSideBearing` |
| 编辑/缩放/样句/导出共用已确认版本；撤销恢复段身份与边距 | `src/core/project.ts`、`useWorkbench.ts` |
| 小字号与放大预览的孔/边缘/求值工作量可检查 | `SamplePanel` + `CheckPanel`①② |
| 保存再开不改变填充或曲线 | IndexedDB 结构化克隆（真实曲线原样落盘） |
| 导出 SVG 真实曲线 + 工程文件 | `src/core/svg.ts`、`src/core/storage.ts` |
| 字偶距加在前字字宽之后、后字原点之前，可为负 | `src/core/layout.ts`（`originX = 前字 advance + kern`） |
| 连续文本只用相邻已映射字对、换行重置、不跨行补间距 | `layoutText`（按 `\n` 分行，行首原点恒 0） |
| 缺字先替换为缺字字形再配对 | `layoutText` 的 `notdef` 替换，`samples.makeNotdef` |
| 前字用右类、后字用左类查类值；例外>类值>未定义=0 | `src/core/kerning.ts` `resolveKerning` |
| 每字形至多一个左类 + 一个右类，左右不混同 | `addMember` 同侧互斥、左右分表 |
| 展开成逐字对有效值表 / 按需解析（两种入口） | `buildTable` / `resolveKerning` |
| 点中一对看实际值、来源并设该对例外 | `KerningPanel`「字对检查器」 |
| 类值/成员变化重建相关字对、显示受影响词组 | `affectedPairs`、`kerningStats` |
| 字形原点、实际轮廓、净空、推进框同步显示 | `KerningPanel` `PairPreview` |
| 负间距不直接用包围盒判碰撞；锁定高度带内真实轮廓判相交 | `src/core/clearance.ts` `analyzePair` |
| 相交仅提示、不擅改已确认间距 | `KerningPanel` 相交只显示提示 |
| 三共用右形 + 两左形：批量/例外/移出类别的规则条数与受影响词组 | 「批量调整对比」+ `kerningStats`/`affectedPairs` |
| 轮廓/字宽改动使旧净空分析失效；建议不覆盖手调值 | `glyphSignature`/`isAnalysisStale`、`suggestKern` 仅“应用”才写入 |
| 发布样句冻结字形与间距，重开/撤销/替换缺字可解释推进量 | `FrozenSample`、字偶距撤销栈、`layoutText` 逐字解释 |

### 内置几何字样

启动即载入 10 个字样（`src/core/samples.ts`，1000 单位字身、基线 y=0）：

- `O` 圆环：外框逆时针 CCW + 内框顺时针 CW，默认带孔；
- `■` 实心方框：单 CCW 直线环（直线段控制点为中点）；
- `◇` 曲线菱形：控制点外推到端点包围盒之外，用于验证真实极值决定边界；
- `8` 双环相叠：两个部分重叠的 CCW 圆，验证重叠区 non-zero 仍填充；
- `A` / `Λ` / `Δ`：三个共用**右边形**（尖顶右形）的字形，字宽各 600；
- `V`（左斜肩）/ `T`（竖直左肩）：两种**左边形**，字宽各 600；
- `□`：缺字字形（方框+叉），样句未映射字符先替换为它再配对。

圆弧用 4 段二次贝塞尔近似，控制系数 q = √2 − 0.5 ≈ 0.9142，使每段中点精确落在圆弧上。

## 两种光栅化策略

- **直接法 `direct`**：帧首把每条二次段在 y 极值处切成 y 单调片（切触一分为二），每个像素行对命中的单调片解 `B(t).y = y` 的二次方程。求根每行重复进行，不缓存跨字号几何。工作量指标 = 求根调用次数。
- **折线法 `flat`**：de Casteljau 递归细分，二次曲线到弦的最大偏差有解析值 `0.5·|C−M|`（恰在 t=0.5），并额外采样 t=0.25/0.5/0.75 复核；偏差 ≤0.25px 才停止。折线几何只在当前字号有效，**放大后以新缩放重新细分**。工作量指标 = 边区间判定次数。

两者都用同一套半开区间扫描线：有向边仅在 `min(y) ≤ 扫描y < max(y)` 命中，端点/极值行不重复计数；切触点两片贡献一正一负互相抵消。`CheckPanel` 并排放出两套掩码与工作量，并断言差异（若有）只出现在轮廓边缘像素。

### 拓扑保持与“未完成”标记

`checkTopology` 用**对原始曲线直接求根**作为真值，校验折线的：① 每轮廓面积符号与面积比（窄孔塌缩会被抓住）；② 轮廓间嵌套关系。
`CheckPanel` 在 0.25px 不满足时自动收紧到 0.125/0.0625/0.03 继续细分；深度上限（24）耗尽仍不达标则明确显示“未完成”，不会静默通过。

## 验证记录（实际执行过的验证）

以下命令均在本容器内实际执行：

1. **类型检查**：`./node_modules/.bin/tsc -b` 通过，无错误（`strict` + `noUncheckedIndexedAccess`）。
2. **单元测试**：`npm test` → **3 个测试文件、42 个用例全部通过**。覆盖：
   - 环形外 CCW 内 CW、闭合性、圆弧中点落在半径上；
   - non-zero 孔洞、反转内框填实、双策略掩码（直线逐像素一致；曲线仅边缘亚像素差异且收紧公差后收敛）；
   - 切触行半开区间与逐点绕数求值**逐像素一致**；
   - 细分误差 ≤0.25px、放大重新细分顶点增加、拓扑/嵌套保持；
   - 移动端点无细缝、拆分保留原段 id、删除普通/起点顶点合并后仍闭合（含段数组旋转）、撤销恢复段身份与度量；
   - 左右边距/字宽规则、负边距、真实极值超出端点盒、零面积拦截发布、SVG 含 Q 与 nonzero；
   - **字偶距**：AV=-80 → V 原点 520 / 总推进 1120；AVA（VA=-30）→ 第三字原点 1090 / 总推进 1690；例外优先于类值、未定义=0；
     左右不混同且同侧互斥；换行重置（每行原点从 0）；缺字替换为 notdef 后再配对（notdef 原点按类值）；`buildTable` 与按需解析一致；
     三右形两左形的规则条数（2 条类值覆盖 6 对）与受影响字对、移出类别的受影响对；
   - **净空**：锁定高度带内按真实轮廓判相交、带外无配对边、轮廓/字宽/间距改动使分析失效、未改动不失效；
   - **导出**：含字偶距的样句 SVG 按 originX 平移、缺字红色、真实 Q 曲线。
3. **生产构建**：`npm run build` 成功，55 模块，产出 `dist/`（JS 213.5KB / gzip 71.6KB）。
4. **开发服务器冒烟**：`vite --host 0.0.0.0` 启动后，`/`、`/src/main.tsx`、`/src/App.tsx`、
   `/src/core/kerning.ts`、`/src/core/layout.ts`、`/src/core/clearance.ts`、`/src/components/KerningPanel.tsx` 经 Vite 按需编译均返回 HTTP 200。
5. **React 渲染冒烟**：用 `react-dom/server` 服务端渲染 `GlyphSvg`/`SampleLine`/含字偶距样句 SVG（4 例），
   断言真实 `Q` 路径、`fill-rule="nonzero"`、按字宽/字偶距 `translate` 推进、缺字红色。
6. **导出物人工核对**：实际打印导出 SVG，确认使用 `matrix(1 0 0 -1 …)` 与 Canvas 同向翻转、路径为真实 Q 曲线；曲线菱形真实包围盒（如 maxX≈866.23）确实超出端点包围盒（860）。

> 未执行：容器内无浏览器/Docker 守护进程，因此未做真实浏览器像素截图与 `docker build`；Canvas/IDB 相关逻辑由核心模块单测与 SSR 冒烟覆盖，Dockerfile 的构建步骤与已验证的 `npm run build` 完全一致。

## 目录结构

```
src/
  core/            纯逻辑层（无 React，可单测）
    geometry.ts    二次贝塞尔、包围盒、Green 面积、绕向、闭合、拆分/合并
    transform.ts   y 向上设计空间 → 屏幕/SVG 的统一轴向变换
    flatten.ts     0.25px 误差自适应折线细分
    rasterize.ts   non-zero 扫描线（直接法/折线法）、半开区间、拓扑校验
    model.ts       稳定 id 的编辑操作、度量、发布校验
    kerning.ts     左右边类/成员（同侧互斥）、类值、单对例外、解析与展开表、受影响字对
    layout.ts      连续文本排版：字宽+字偶距推进、换行重置、缺字替换后配对
    clearance.ts   设计空间折线、锁定高度带内真实轮廓相交/净空、签名失效、未确认建议
    samples.ts     内置几何字样与字偶距（A/Λ/Δ 共用右形，V/T 两左形）
    project.ts     工程、草稿/已确认版本、撤销重做、冻结样句
    storage.ts     IndexedDB 与工程 JSON 导入导出
    svg.ts         真实曲线 SVG 导出（含字偶距样句）
    canvasRender.ts Canvas 矢量/折线/掩码/控制柄绘制
  components/       React UI（编辑画布、字形列表、度量、字偶距、样句、自检、导出）
  hooks/useWorkbench.ts  全局状态与动作（含字偶距撤销栈、冻结样句）
```
