'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { scenarios, ALL } = require('./scenarios.js');

// --- 从 index.html 抽取引擎脚本并在沙箱中执行（引擎不碰 DOM，可在 Node 运行） ---
const htmlPath = path.join(__dirname, '..', 'index.html');
const html = fs.readFileSync(htmlPath, 'utf8');
const m = html.match(/<script id="fz-engine">([\s\S]*?)<\/script>/);
assert.ok(m, 'index.html 中应有 <script id="fz-engine">');
const sandbox = { console, module: { exports: {} } };
vm.runInNewContext(m[1], sandbox, { filename: 'fz-engine.js' });
const FZ = sandbox.module.exports;
// 引擎在 vm 沙箱 realm 里运行，其数组与主 realm 不同源；JSON 往返后再做深度比较
const J = (x) => JSON.parse(JSON.stringify(x));

test('引擎导出完整', () => {
  for (const k of ['CARDS', 'makeState', 'recommend', 'applyPick', 'markDefeated', 'undo']) {
    assert.ok(typeof FZ[k] !== 'undefined', '缺少导出: ' + k);
  }
});

test('锦囊名单 35 张，与场景表一致', () => {
  assert.strictEqual(Object.keys(FZ.CARDS).length, 35);
  assert.deepStrictEqual(Object.keys(FZ.CARDS).sort(), [...ALL].sort());
});

for (const sc of scenarios) {
  test(sc.name, () => {
    const state = FZ.makeState(sc.state || {});
    const res = FZ.recommend(state, sc.offered);
    assert.strictEqual(res.ranked.length, sc.offered.length, 'ranked 应覆盖全部选项');
    assert.deepStrictEqual(
      res.ranked.map(r => r.card).sort(),
      [...sc.offered].sort(),
      'ranked 应是选项的排列'
    );
    assert.strictEqual(
      res.ranked[0].card, sc.expectTop,
      `top 期望 ${sc.expectTop}，实际 ${res.ranked[0].card}（全序: ${res.ranked.map(r => r.card + ':' + r.verdict).join(' > ')}）`
    );
    assert.ok(['pick', 'ban'].includes(res.ranked[0].verdict), 'top 的 verdict 应为 pick 或 ban');
    if (sc.expectVerdict) {
      for (const [card, v] of Object.entries(sc.expectVerdict)) {
        const r = res.ranked.find(x => x.card === card);
        assert.ok(r, `ranked 里应有 ${card}`);
        assert.strictEqual(r.verdict, v, `${card} 的 verdict 期望 ${v}，实际 ${r.verdict}`);
      }
    }
  });
}

test('6 个选项给出全序', () => {
  const offered = ['攀亲带故', '暗箭伤人', '打情骂俏', '以逸待劳', '一丝不挂', '无中生有'];
  const res = FZ.recommend(FZ.makeState({}), offered);
  assert.strictEqual(res.ranked.length, 6);
  assert.deepStrictEqual(res.ranked.map(r => r.card).sort(), [...offered].sort());
  assert.strictEqual(res.ranked[0].card, '攀亲带故');
});

test('撤销恢复到操作前状态', () => {
  const s0 = FZ.makeState({});
  let s = FZ.applyPick(s0, '攀亲带故').state;
  s = FZ.applyPick(s, '暗箭伤人').state;
  const sBeforeDefeat = s;
  s = FZ.markDefeated(s).state;
  const back1 = FZ.undo(s);
  assert.deepStrictEqual(J(back1), J(sBeforeDefeat), '撤销「被打败」应回到它之前');
  const back2 = FZ.undo(back1);
  assert.deepStrictEqual(J(back2), J(FZ.applyPick(s0, '攀亲带故').state), '撤销「暗箭伤人」应回到只用过攀亲带故');
  assert.deepStrictEqual(J(FZ.undo(back2)), J(s0), '撤销到底应回到初始状态');
  assert.strictEqual(FZ.undo(FZ.makeState({})), null, '无历史时 undo 返回 null');
});

test('手动开关可撤销', () => {
  const s0 = FZ.makeState({});
  const s1 = FZ.setEmptyHp(s0, true);
  assert.strictEqual(s1.emptyHp, true);
  const s2 = FZ.setReviveUsed(s1, true);
  assert.strictEqual(s2.reviveUsed, true);
  const s3 = FZ.setRound(s2, 25);
  assert.strictEqual(s3.round, 25);
  assert.deepStrictEqual(J(FZ.undo(s3)), J(s2));
});

test('刷新牌不推进回合', () => {
  const s0 = FZ.makeState({});
  const r = FZ.applyPick(s0, '无中生有');
  assert.strictEqual(r.state.round, s0.round, '回合数不变');
  assert.strictEqual(r.state.history.length, 1, '仍记入历史');
  assert.deepStrictEqual(J(r.state.offered), [], '清空本轮选项');
});

test('饮鸩止渴置空血，灵丹/九转解除', () => {
  let s = FZ.applyPick(FZ.makeState({}), '饮鸩止渴').state;
  assert.strictEqual(s.emptyHp, true);
  s = FZ.applyPick(s, '灵丹妙药').state;
  assert.strictEqual(s.emptyHp, false);
});

test('被打败触发复活后不再空血', () => {
  // 已实测：复活后本轮血量恢复一半、下一轮回满，空血自动解除
  const s = FZ.applyPick(FZ.makeState({}), '饮鸩止渴').state;   // 第 2 轮，空血
  assert.strictEqual(s.emptyHp, true);
  const r = FZ.markDefeated(s);
  assert.strictEqual(r.state.reviveUsed, true);
  assert.strictEqual(r.state.emptyHp, false, '复活后应解除空血');
});

test('金蝉脱壳用掉后解除空血', () => {
  // 已实测：金蝉脱壳用掉后当轮回满血
  const s = FZ.applyPick(FZ.makeState({}), '饮鸩止渴').state;   // 第 2 轮，空血
  assert.strictEqual(s.emptyHp, true);
  const next = FZ.applyPick(s, '金蝉脱壳').state;
  assert.strictEqual(next.emptyHp, false, '金蝉脱壳后应解除空血');
});

// --- 随机对局不变量 ---
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('随机对局不变量（2000 局）', () => {
  const rand = mulberry32(20261129);
  const sample = (arr, n) => {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a.slice(0, n);
  };
  for (let g = 0; g < 2000; g++) {
    let state = FZ.makeState({});
    const usedNames = new Set();
    let lastClear = false;
    let guard = 0;
    while (!state.over && usedNames.size < ALL.length && guard++ < 80) {
      const remaining = ALL.filter(n => !usedNames.has(n));
      const offered = sample(remaining, rand() < 0.12 ? 6 : 3);
      const res = FZ.recommend(state, offered);
      assert.strictEqual(res.ranked.length, offered.length, `局${g}: 全序覆盖`);
      assert.deepStrictEqual(res.ranked.map(r => r.card).sort(), [...offered].sort(), `局${g}: 排列`);
      const top = res.ranked[0];
      const hasBetter = res.ranked.some(r => r.verdict !== 'ban' && r.verdict !== 'invalid');
      if (hasBetter && top.verdict === 'ban') {
        assert.fail(`局${g} 轮${state.round}: 有更好选择却推荐禁选牌 ${top.card}（${res.ranked.map(r => r.card + ':' + r.verdict)}）`);
      }
      if (lastClear && FZ.CARDS[top.card].cls === 'jia' && top.verdict !== 'invalid') {
        assert.fail(`局${g} 轮${state.round}: 清空类之后推荐了绿 ${top.card}（verdict=${top.verdict}）`);
      }
      assert.ok(!usedNames.has(top.card), `局${g}: ${top.card} 已用过`);
      const r = FZ.applyPick(state, top.card);
      usedNames.add(top.card);
      const names = r.state.history.map(h => h.card);
      assert.strictEqual(new Set(names).size, names.length, `局${g}: 历史无重复`);
      if (names[names.length - 1] === '饮鸩止渴') {
        assert.strictEqual(r.state.emptyHp, true, `局${g}: 饮鸩止渴后应置空血`);
      }
      // 刷新牌不算一轮：上一轮的"清空类"状态保持不变
      if (!(FZ.CARDS[top.card].tags || []).includes('reroll')) {
        lastClear = FZ.CARDS[top.card].cls === 'qingkong';
      }
      state = r.state;
      if (rand() < 0.04) state = FZ.markDefeated(state).state;
    }
  }
});
