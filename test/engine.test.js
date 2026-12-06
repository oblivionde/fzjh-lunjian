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
  for (const k of ['CARDS', 'makeState', 'recommend', 'applyPick', 'markDefeated', 'undo',
    'passRound', 'finishRun', 'record', 'recordText']) {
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

// --- 对局记录（2026-12-01） ---
test('日志不再截断：超过 120 步仍能完整撤销', () => {
  let s = FZ.applyPick(FZ.makeState({}), '攀亲带故').state;
  for (let i = 1; i <= 130; i++) s = FZ.setRound(s, i);
  assert.strictEqual(s.round, 130);
  assert.strictEqual(s.log.length, 131, '日志不应被截断');
  const back = FZ.undo(s);
  assert.strictEqual(back.log.length, 130);
  assert.strictEqual(back.history.length, 1, '最早的出牌不应因截断丢失');
  assert.strictEqual(back.round, 129);
});

test('旧存档补默认字段 endBy/pop', () => {
  const oldSave = { v: 1, round: 12, history: [{ card: '攀亲带故', round: 1 }],
    reviveUsed: false, emptyHp: false, over: true, offered: [], day: '2026-11-30',
    log: [{ t: 'pick', card: '攀亲带故' }] };
  const s = FZ.makeState(oldSave);
  assert.strictEqual(s.endBy, null);
  assert.strictEqual(s.pop, '');
  assert.strictEqual(s.round, 12, '已填的回合数不被覆盖');
  assert.strictEqual(s.over, true);
});

test('第二次被打败记 endBy=defeat，第一次不变', () => {
  let r = FZ.markDefeated(FZ.makeState({}));
  assert.strictEqual(r.state.reviveUsed, true);
  assert.strictEqual(r.state.endBy, null, '第一次被打败不算结束');
  r = FZ.markDefeated(r.state);
  assert.strictEqual(r.state.over, true);
  assert.strictEqual(r.state.endBy, 'defeat');
});

test('applyPick 把本轮候选与推荐写进日志', () => {
  const s0 = FZ.makeState({});
  const last = (s) => s.log[s.log.length - 1];
  const r1 = FZ.applyPick(s0, '攀亲带故', ['攀亲带故', '暗箭伤人', '护心铜镜']);
  assert.deepStrictEqual(J(last(r1.state)),
    { t: 'pick', card: '攀亲带故', offered: ['攀亲带故', '暗箭伤人', '护心铜镜'], rec: '攀亲带故' });
  const mid = Object.assign(FZ.makeState({}), { offered: ['浑水摸鱼', '趁火打劫'] });
  const r2 = FZ.applyPick(mid, '趁火打劫');
  assert.deepStrictEqual(J(last(r2.state).offered), ['浑水摸鱼', '趁火打劫'], '省略 offered 时取 state.offered');
  assert.strictEqual(last(r2.state).rec, '趁火打劫');
  const r3 = FZ.applyPick(s0, '护心铜镜', []);
  assert.deepStrictEqual(J(last(r3.state).offered), []);
  assert.strictEqual(last(r3.state).rec, null, '未点选时 rec 为 null');
  const r4 = FZ.applyPick(s0, '护心铜镜', ['护心铜镜', '不存在的牌']);
  assert.deepStrictEqual(J(last(r4.state).offered), ['护心铜镜'], '未知牌名应被过滤');
});

test('空过一轮：推进回合、不动历史、可撤销', () => {
  const s0 = FZ.makeState({});
  const r = FZ.passRound(s0);
  assert.strictEqual(r.state.round, 2);
  assert.strictEqual(r.state.history.length, 0);
  assert.deepStrictEqual(J(FZ.undo(r.state)), J(s0));
  assert.throws(() => FZ.passRound(Object.assign(FZ.makeState({}), { over: true })), /本场已结束/);
});

test('收工：over 且 endBy=finish，可撤销', () => {
  const r = FZ.finishRun(FZ.makeState({}));
  assert.strictEqual(r.state.over, true);
  assert.strictEqual(r.state.endBy, 'finish');
  assert.throws(() => FZ.applyPick(r.state, '攀亲带故'), /本场已结束/);
  assert.throws(() => FZ.passRound(r.state), /本场已结束/);
  assert.throws(() => FZ.finishRun(r.state), /本场已结束/);
  const back = FZ.undo(r.state);
  assert.strictEqual(back.over, false);
  assert.strictEqual(back.endBy, null);
});

test('撤销保留最终人气 pop', () => {
  let s = FZ.makeState({ pop: '1234' });
  s = FZ.applyPick(s, '攀亲带故').state;
  assert.strictEqual(FZ.undo(s).pop, '1234');
  const fin = FZ.finishRun(s);
  assert.strictEqual(FZ.undo(fin.state).pop, '1234', '收工后撤销也不能丢人气');
});

function scriptedGame() {
  let s = FZ.makeState({ day: '2026-11-30', pop: '900' });
  s = FZ.applyPick(s, '攀亲带故', ['攀亲带故', '暗箭伤人', '护心铜镜']).state;   // 第1轮
  s = FZ.applyPick(s, '无中生有', ['无中生有', '趁火打劫', '以逸待劳']).state;    // 第2轮 刷新
  s = FZ.applyPick(s, '乾坤一掷', ['浑水摸鱼', '趁火打劫', '乾坤一掷']).state;    // 第2轮 偏离推荐
  s = FZ.markDefeated(s).state;                                                  // 第3轮 用掉复活
  s = FZ.setEmptyHp(s, true);                                                    // 手动标记空血
  s = FZ.setRound(s, 4);                                                         // 手动校正回合
  s = FZ.markUsed(s, '金蝉脱壳');                                                // 补录
  s = FZ.passRound(s).state;                                                     // 第4轮 空过
  s = FZ.passRound(s).state;                                                     // 第5轮 空过
  return FZ.finishRun(s).state;                                                  // 第6轮收工
}

test('record 把日志重放成带轮次的事件', () => {
  const { meta, events } = FZ.record(scriptedGame());
  assert.strictEqual(meta.day, '2026-11-30');
  assert.strictEqual(meta.pop, '900');
  assert.strictEqual(meta.over, true);
  assert.strictEqual(meta.endBy, 'finish');
  assert.strictEqual(meta.picks, 3);
  assert.strictEqual(meta.rerolls, 1);
  assert.strictEqual(meta.passes, 2);
  assert.strictEqual(meta.played, 4);
  assert.strictEqual(meta.maxRound, 5);
  assert.strictEqual(meta.truncated, false);
  assert.strictEqual(events.length, 10);
  assert.deepStrictEqual(J(events[0]),
    { t: 'pick', round: 1, card: '攀亲带故', offered: ['攀亲带故', '暗箭伤人', '护心铜镜'], rec: '攀亲带故', reroll: false });
  assert.strictEqual(events[1].round, 2);
  assert.strictEqual(events[1].card, '无中生有');
  assert.strictEqual(events[1].reroll, true);
  assert.strictEqual(events[2].card, '乾坤一掷');
  assert.strictEqual(events[2].rec, '趁火打劫', '偏离推荐要能看出来');
  assert.deepStrictEqual(J(events[3]), { t: 'defeat', round: 3, final: false });
  assert.deepStrictEqual(J(events[4]), { t: 'fix', round: 3, what: '空血', from: false, to: true });
  assert.deepStrictEqual(J(events[5]), { t: 'fix', round: 3, what: '回合', from: 3, to: 4 });
  assert.deepStrictEqual(J(events[6]), { t: 'used', round: 4, card: '金蝉脱壳' });
  assert.deepStrictEqual(J(events[7]), { t: 'pass', round: 4 });
  assert.deepStrictEqual(J(events[8]), { t: 'pass', round: 5 });
  assert.deepStrictEqual(J(events[9]), { t: 'finish', round: 6 });
});

test('record 对旧日志（无候选）标未记录', () => {
  const src = { v: 1, log: [{ t: 'pick', card: '攀亲带故' }], day: '2026-11-30' };
  const { events, meta } = FZ.record(src);
  assert.strictEqual(events[0].offered, null);
  assert.strictEqual(events[0].rec, null);
  const text = FZ.recordText(src);
  assert.ok(text.includes('出：未记录'));
  assert.ok(text.includes('荐：未记录'));
  assert.ok(text.startsWith('论剑记录 2026-11-30｜进行到第2轮'), text.split('\n')[0]);
  assert.strictEqual(meta.played, 1);
});

test('record 识别被旧版截断的日志', () => {
  let s = FZ.applyPick(FZ.makeState({}), '攀亲带故').state;
  for (let i = 1; i <= 130; i++) s = FZ.setRound(s, i);
  const truncatedSrc = Object.assign({}, s, { log: s.log.slice(-120) });
  assert.strictEqual(FZ.record(truncatedSrc).meta.truncated, true);
  assert.strictEqual(FZ.record(s).meta.truncated, false);
});

test('recordText 导出格式', () => {
  const expected = [
    '论剑记录 2026-11-30｜打完4轮后收工｜锦囊3张（刷新1）｜最终人气900',
    '第1轮｜出：攀亲带故、暗箭伤人、护心铜镜｜用：攀亲带故｜荐：攀亲带故',
    '第2轮｜出：无中生有、趁火打劫、以逸待劳｜用：无中生有｜荐：趁火打劫｜刷新｜未按推荐',
    '第2轮｜出：浑水摸鱼、趁火打劫、乾坤一掷｜用：乾坤一掷｜荐：趁火打劫｜未按推荐',
    '第3轮｜被打败（用掉复活）',
    '第3轮｜手动标记：空血 开',
    '第3轮｜手动校正：回合 3→4',
    '第4轮｜补录：金蝉脱壳',
    '第4～5轮｜无锦囊，直接打过（2轮）',
    '第6轮｜收工',
  ].join('\n');
  assert.strictEqual(FZ.recordText(scriptedGame()), expected);
  assert.ok(FZ.recordText({ log: [{ t: 'pass' }] }).includes('第1轮｜无锦囊，直接打过'), '单轮空过不合并');
  assert.strictEqual(
    FZ.recordText({ log: [{ t: 'pass' }, { t: 'pass' }], endBy: 'reset' }).split('\n')[0],
    '论剑记录｜打完2轮后重开｜锦囊0张', '中途重开的表头');
  const lost = FZ.markDefeated(FZ.markDefeated(FZ.makeState({})).state).state;
  assert.strictEqual(FZ.recordText(lost).split('\n')[0], '论剑记录｜打到第1轮被打败｜锦囊0张', '被打败的表头');
});

test('锦囊用完：空过到第 49 轮后收工', () => {
  let state = FZ.makeState({});
  let guard = 0;
  while (FZ.derive(state).remaining.length > 0 && guard++ < 60) {
    const offered = FZ.derive(state).remaining.slice(0, 3);
    const top = FZ.recommend(state, offered).ranked[0].card;
    state = FZ.applyPick(state, top, offered).state;
  }
  assert.strictEqual(state.round, 34, '35 张里 2 张刷新不推进回合');
  while (state.round <= 49) state = FZ.passRound(state).state;
  assert.strictEqual(state.round, 50);
  const fin = FZ.finishRun(state).state;
  assert.deepStrictEqual(J(FZ.undo(fin)), J(state), '收工可撤销');
  const meta = FZ.record(fin).meta;
  assert.strictEqual(meta.played, 49);
  assert.strictEqual(meta.picks, 35);
  assert.strictEqual(meta.rerolls, 2);
  assert.strictEqual(meta.passes, 16);
  assert.strictEqual(meta.maxRound, 49);
  assert.strictEqual(meta.endBy, 'finish');
  const text = FZ.recordText(fin);
  assert.ok(text.includes('第34～49轮｜无锦囊，直接打过（16轮）'), '空过要合并：' + text.split('\n').slice(-2).join(' / '));
  assert.ok(text.includes('第50轮｜收工'));
  assert.ok(text.includes('打完49轮后收工'));
});

// --- 2026-12-06 实战教训的回放回归（打到第34轮被打败：第25/28轮烧掉续命、第33轮被迫裸用饮鸩止渴） ---
test('实战局面回放：第28轮不再烧掉最后一张续命', () => {
  // 该局打到第 28 轮前的真实用牌顺序（含 2 张刷新）
  const used28 = ['暗箭伤人', '无中生有', '借刀杀人', '趁火打劫', '以彼之矛', '釜底抽薪', '贴身肉搏',
    '神兵利器', '暗中下毒', '巧舌如簧', '笑里藏刀', '灵机一动', '打赏换人', '垂死挣扎', '打情骂俏',
    '攀亲带故', '顺手牵羊', '金蝉脱壳', '护心铜镜', '刀刀入肉', '步步高升', '指桑骂槐', '瞒天过海',
    '背水一战', '求助师门', '九转大还', '乾坤一掷', '摇尾乞怜', '打草惊蛇'];
  const state = FZ.makeState({ reviveUsed: true, history: used28.map((c, i) => ({ card: c, round: i + 1 })) });
  const d = FZ.derive(state);
  assert.strictEqual(d.remaining.length, 6);
  assert.strictEqual(d.reservedCure, '灵丹妙药', '最后一张硬续命应被预留');
  assert.strictEqual(d.yinZhenSafe, false, '剩6张还没到续命必出的窗口');
  const res = FZ.recommend(state, ['饮鸩止渴', '让你三招', '灵丹妙药']);
  assert.strictEqual(res.ranked[0].card, '让你三招', '第28轮应提前用绿而不是烧续命');
  assert.strictEqual(res.ranked.find(r => r.card === '灵丹妙药').verdict, 'ban');

  // 从该局面出发，枚举第28轮出现的每种 3 张组合，按推荐打完剩下的牌：
  // 饮鸩止渴只允许在剩 ≤5 张时被推荐（>5 张绝不裸用），最终必须接上灵丹妙药解除空血
  const rest = ['浑水摸鱼', '一丝不挂', '让你三招', '饮鸩止渴', '以逸待劳', '灵丹妙药'];
  for (let i = 0; i < rest.length; i++) for (let j = i + 1; j < rest.length; j++) for (let k = j + 1; k < rest.length; k++) {
    let s = state;
    let pool = rest.slice();
    let offer = [rest[i], rest[j], rest[k]];
    const seq = [];
    let guard = 0, gambled = false;
    while (pool.length > 0 && guard++ < 20) {
      const dd = FZ.derive(s);
      const rr = FZ.recommend(s, offer);
      const top = rr.ranked[0];
      if (top.card === '饮鸩止渴') {
        assert.ok(dd.remaining.length <= 5, '饮鸩止渴不该在剩>5张时被推荐');
        if (dd.remaining.length === 5) {
          assert.ok(top.gamble === true, '剩5张时必须是带标记的赌: ' + top.card);
          gambled = true;
        }
      }
      seq.push(top.card);
      s = FZ.applyPick(s, top.card, offer).state;
      pool = pool.filter(c => c !== top.card);
      offer = pool.slice(0, 3);
    }
    assert.strictEqual(s.emptyHp, false, '空血必须被灵丹妙药解除');
    assert.ok(seq.indexOf('灵丹妙药') > seq.indexOf('饮鸩止渴'), '灵丹妙药应在饮鸩止渴之后: ' + seq.join('>'));
    if (!gambled) assert.ok(seq.indexOf('灵丹妙药') - 1 === seq.indexOf('饮鸩止渴'), '不走赌档时饮鸩止渴后紧跟灵丹妙药: ' + seq.join('>'));
  }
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
    while (!state.over && state.endBy === null && guard++ < 90) {
      const remaining = ALL.filter(n => !usedNames.has(n));
      let prevState = state;
      if (remaining.length > 0) {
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
        // 五：复活已用时饮鸩止渴排第一 ⇒ 续命必出窗口 / 剩5张的赌 / 其余选项全是禁选或无效
        if (top.card === '饮鸩止渴' && state.reviveUsed && !FZ.derive(state).yinZhenSafe) {
          const othersBad = res.ranked.slice(1).every(r => r.verdict === 'ban' || r.verdict === 'invalid');
          assert.ok(top.gamble === true || othersBad,
            `局${g} 轮${state.round}: 复活已用却推荐窗口外的饮鸩止渴（${res.ranked.map(r => r.card + ':' + r.verdict)}）`);
        }
        assert.ok(!usedNames.has(top.card), `局${g}: ${top.card} 已用过`);
        state = FZ.applyPick(state, top.card).state;
        usedNames.add(top.card);
        const names = state.history.map(h => h.card);
        assert.strictEqual(new Set(names).size, names.length, `局${g}: 历史无重复`);
        if (names[names.length - 1] === '饮鸩止渴') {
          assert.strictEqual(state.emptyHp, true, `局${g}: 饮鸩止渴后应置空血`);
        }
        // 刷新牌不算一轮：上一轮的"清空类"状态保持不变
        if (!(FZ.CARDS[top.card].tags || []).includes('reroll')) {
          lastClear = FZ.CARDS[top.card].cls === 'qingkong';
        }
      } else if (state.round >= 50) {
        state = FZ.finishRun(state).state;
      } else {
        state = FZ.passRound(state).state;
      }
      // 抽查：撤销必须精确回到上一步（日志重放的完整性）
      if (rand() < 0.05) {
        assert.deepStrictEqual(J(FZ.undo(state)), J(prevState), `局${g} 轮${state.round}: 撤销应回到上一步`);
      }
      if (!state.over && state.endBy === null && rand() < 0.04) {
        prevState = state;
        state = FZ.markDefeated(state).state;
        if (rand() < 0.3) {
          assert.deepStrictEqual(J(FZ.undo(state)), J(prevState), `局${g}: 撤销应回到上一步(被打败)`);
        }
      }
    }
    const meta = FZ.record(state).meta;
    assert.strictEqual(meta.played, state.round - 1, `局${g}: 记录的打完轮数应等于 round-1`);
    assert.strictEqual(meta.picks, usedNames.size, `局${g}: 记录张数应等于用牌数`);
    assert.ok(meta.endBy === 'defeat' || meta.endBy === 'finish', `局${g}: 结局应明确（${meta.endBy}）`);
  }
});
