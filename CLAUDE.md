# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目概览

《放置江湖》"论剑"玩法的实时选牌助手：单文件、零依赖、无构建的 H5 页面。全部代码在 `index.html` 里，另有 `README.md` 和 `test/`。

- 没有 `package.json`、构建、lint、格式化；改完 `index.html` 刷新浏览器即生效。
- 部署就是推送 `main`：GitHub Pages 以 `main` 分支根目录为源直接发布（https://oblivionde.github.io/fzjh-lunjian/），没有 CI。

## 常用命令

```bash
node --test test/engine.test.js                               # 全部测试（Node 内置 runner，无需安装）
node --test --test-name-pattern="空血" test/engine.test.js    # 只跑名称匹配的测试
open index.html                                               # 本地打开页面
```

- 测试名就是 `test/scenarios.js` 里场景的 `name`；`--test-name-pattern` 按正则匹配，写子串即可。
- 命令里要带文件路径：裸 `node --test` 会把 `test/scenarios.js` 也当成测试文件跑。
- 只有引擎有自动化测试，界面层（`fz-app`）没有。

## 架构

`index.html` 必须保持自包含：用户通过 `file://`、AirDrop 或静态网址直接打开它，所以不能引入外部文件、CDN 或依赖。

文件里有两段脚本，职责严格分开。

### `<script id="fz-engine">`：策略引擎

纯函数、不碰 DOM，唯一目标是人气最高（不建模血量和胜率；危险判断只针对可能送命的求助师门、饮鸩止渴）。同一段代码在浏览器里挂到 `window.FZ`，在 Node 里走 `module.exports`。

- **状态**：`history`（`{card, round}`，`round === 0` 表示通过图鉴补录）、`reviveUsed`、`emptyHp`、`over`、`endBy`（结束方式：`defeat` / `finish` / `null`）、`round`、`offered`（本轮已点选的牌）、`day`、`pop`（手填的最终人气，仅随记录导出）、`log`（操作日志，不设上限）。所有函数都返回新 state，不做原地修改。
- **`derive(state)`**：从 `history` 推出全部中间量（剩余牌、阶段、`afterQingkong`、禁选判断等）。最后一条非刷新、非补录的记录被当作"上一轮用的牌"。
- **阶段**：A 清减人气（还剩 ≥2 张减人气）→ B 只剩最后 1 张减人气 → C 找绿锦囊（绿还在）→ D 收尾。`recommend` 按阶段走不同分支。
- **末盘续命链**（`derive` 产出，2026-12-06 实战教训）：`yinZhenSafe` = 饮鸩止渴的"续命必出"窗口（剩 ≤4 张有 ≥1 张硬续命，或剩 5 张有 2 张——依据是剩 ≤3 张游戏把剩余牌全摆出）；`yinZhenGamble` = 剩 5 张只剩 1 张续命的 75% 赌档（用户已同意）；`reservedCure` = 最后一张硬续命（灵丹妙药/九转大还），不当填充；`reviveSpare` = 复活可用且求助师门已用，此时危险牌放宽到 slot 460。`banned()` **没有"末盘解禁"**——对局打到第 49 轮，末盘被打败代价最大。
- **垫刀预留**（BWIKI 攻略时序"20+轮全力找清空类"）：`reservedQk` = 最后一张清空类，阶段 A 里降级到填充之后（slot 405、avoid、标签"留作垫刀"），不再当填充烧掉；进到阶段 B 后仍走垫刀逻辑（slot 100）。金蝉脱壳的补复活/空血续命分支优先级更高，不受预留影响。
- **`recommend(state, offered)`**：给每个选项打 `(slot, sub)`，按 slot → sub → `CARDS` 声明顺序排成全序 `ranked`，每项带 `verdict`（`pick` / `ok` / `avoid` / `invalid` / `ban`）和 `reason`。排第一的若是 `ok` / `avoid` 会升级为 `pick`。界面直接渲染这个全序。
- **撤销 = 日志重放**：每次变更往 `state.log` 追加一条操作（`pick` / `defeat` / `pass` / `finish` / `emptyHp` / `revive` / `round` / `used`），`undo` 去掉最后一条后从头重放（经 `replay(log, base)`，`base` 里带上 `day` 和 `pop`）。现有操作都是"`withLog` 记日志 → `xxxCore` 纯转移"，并在 `applyOp` 里有对应分支；新的状态变更要沿用这个模式，否则一撤销它就会丢。`offered`、`day`、`pop` 是例外，界面层直接改、不进日志。
- **对局记录 = 重放日志**：`record(src)` / `recordText(src)` 是纯函数，`src` 可以是当前 state 也可以是留档条目（`{ log, day, pop, endBy }`）。`pick` 操作里带 `offered`（当时点选）和 `rec`（当时首选）仅供记录，重放时忽略。导出文本格式由测试逐字锁定，改格式必须连测试一起改。

### `<script id="fz-app">`：界面与持久化

- 每次变更都是 `state = FZ.xxx(state, …); saveState(); render();`。`render()` 用字符串模板整页重绘 `innerHTML`，没有框架，也没有局部更新。
- 主要交互靠 `data-*` 委托到 `document`：`data-card`（点选候选牌）、`data-use`（用它）、`data-act`（撤销 / 被打败 / 空过 `pass` / 收工 `finish` / 复制记录 / 重选）。`data-use` 和 `pass` / `finish` / `defeated` 有 350ms 防连点（`tooFast`）——这些按钮原地重绘，连点会落到别的按钮上。
- 整个 state 以 JSON 存在 `localStorage` 的 `fzjh-lunjian-v1`；加载时 `state.v !== 1` 的存档直接丢弃，所以 `v` 和 `LS_KEY` 就是存档格式版本号。历史对局留档在 `fzjh-lunjian-history-v1`（`resetGame` 时写入，保留最近 30 场），无版本号，靠"必须是含 `log` 数组的对象"过滤。
- 复制走 `copyText`：先同步 `textarea + execCommand('copy')`（iOS 的 file:// 和主屏模式下 `navigator.clipboard` 常不可用），失败再试 clipboard API，都失败就把 `#copyFallback` 文本框全选留着让用户长按复制（`body` 是 `user-select: none`，文本框必须显式 `user-select: text`）。
- 界面层自己维护了一组牌名列表（`JIAN_RED`、`GREENS`、`QKS`、`RRS`）用于分组展示，和引擎 `CARDS` 的 `cls` / `color` 是两套数据。

### 测试怎么跑到引擎

`test/engine.test.js` 用正则从 `index.html` 里抠出 `<script id="fz-engine">` 的内容，放进 `vm.runInNewContext` 沙箱执行（沙箱里只有 `console` 和 `module`）。因此：

- 引擎必须留在 id 为 `fz-engine` 的单个 `<script>` 块里，块内不能出现 `</script>` 字样。
- 引擎不能引用 `window` / `document`（末尾的 `typeof window` 判断除外），否则测试直接崩。
- 沙箱是另一个 realm，引擎返回的数组与主进程不同源；深度比较前先用测试文件里的 `J()` 做 JSON 往返。

## 改策略规则

- 推荐行为由 `test/scenarios.js` 的 `scenarios` 表锁定：`state`（`makeState` 的 overrides）+ `offered` + `expectTop`，可选 `expectVerdict`。场景只断言第一名和指定牌的 verdict，不锁定完整排序。
- 构造场景时 history 的顺序有意义：`usedExcept(...)` 按 `ALL` 的顺序生成 history，"上一轮用的牌"就是其中在 `ALL` 里最靠后的一张；要精确控制得手写 history。
- 随机对局测试（固定种子，2000 局）守住五条不变量：`ranked` 是 `offered` 的排列、有更好选择时第一名不是 `ban`、清空类之后不推荐绿、不推荐已用过的牌、复活已用时推荐饮鸩止渴 ⇒ 窗口内 / 剩 5 张的赌（带 `gamble` 标记）/ 其余选项全是禁选或无效。
- 新增锦囊要同步改：引擎的 `CARDS` 和各顺序表（`RED_TIE`、`HOLD`、`QK_ORDER` 等）、`test/scenarios.js` 的分类列表（`ALL` 的来源）、测试里的 35 张数量断言、界面层的分组列表。
- 改饮鸩止渴的窗口/赌档规则要三处联动：场景表的「末盘续命」系列、随机测试的第五条不变量、实战回放回归（`实战局面回放：第28轮不再烧掉最后一张续命`）。
- 规则依据在 README：BWIKI 攻略 + 「已实测的规则」+「规则中未经证实的假设」。后者还没在游戏里实测，靠页面上的手动开关（回合数）兜底：不要当成已证实的机制，也不要去掉这些开关。用户给出新的实测结果时，同步改这两节、依赖它的引擎逻辑和页面文案。人气数值刻意不计算、不展示（各资料的公式对不上）；结束面板的「最终人气」是用户手填、只随记录导出的数，不参与任何推荐计算。
