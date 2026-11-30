'use strict';

// 场景表：局面（makeState 的 overrides）+ 本轮选项 → 期望 top / verdict。
// history 只需说明"已用过哪些锦囊"，round 由 makeState 按 history 长度自动推。

const RED = ['顺手牵羊', '趁火打劫', '浑水摸鱼', '摇尾乞怜', '借刀杀人', '釜底抽薪', '暗中下毒', '暗箭伤人', '笑里藏刀', '求助师门'];
const JIAN = [...RED, '攀亲带故'];            // 减人气类（11）
const GREEN = ['一丝不挂', '让你三招'];        // 加人气类（2）
const QINGKONG = ['巧舌如簧', '打赏换人', '金蝉脱壳']; // 清空类（3）
const REROLL = ['无中生有', '灵机一动'];       // 刷新（2）
const FILLER = ['乾坤一掷', '打情骂俏', '以彼之矛', '垂死挣扎', '贴身肉搏',
  '护心铜镜', '神兵利器', '刀刀入肉', '背水一战', '指桑骂槐', '饮鸩止渴',
  '以逸待劳', '步步高升', '打草惊蛇', '瞒天过海', '九转大还', '灵丹妙药']; // 普通填充（17）
const ALL = [...JIAN, ...GREEN, ...QINGKONG, ...REROLL, ...FILLER];

function usedExcept(...keep) {
  const keepSet = new Set(keep);
  return ALL.filter(n => !keepSet.has(n)).map((n, i) => ({ card: n, round: i + 1 }));
}

// 阶段 B：只剩浑水摸鱼一个减人气，绿/清空/刷新/填充都还在
const keepForB = ['浑水摸鱼', ...GREEN, ...QINGKONG, ...REROLL, ...FILLER];
// 阶段 C：减人气全部用完
const keepForC = [...GREEN, ...QINGKONG, ...REROLL, ...FILLER];
// 阶段 C 且上一轮垫了打赏换人（把打赏换人挪到 history 末尾，模拟刚用过）
const keepForCCleared = [...GREEN, ...QINGKONG.filter(n => n !== '打赏换人'), ...REROLL, ...FILLER];

const scenarios = [
  {
    name: '第1回合：攀亲带故最先用',
    state: {}, offered: ['攀亲带故', '暗箭伤人', '护心铜镜'], expectTop: '攀亲带故',
  },
  {
    name: '第1回合：浑水摸鱼留到最后',
    state: {}, offered: ['浑水摸鱼', '趁火打劫', '乾坤一掷'], expectTop: '趁火打劫',
    expectVerdict: { '浑水摸鱼': 'avoid' },
  },
  {
    name: '复活可用：求助师门趁早用',
    state: {}, offered: ['求助师门', '打情骂俏', '无中生有'], expectTop: '求助师门',
  },
  {
    name: '复活已用：暂缓求助师门，先刷新',
    state: { reviveUsed: true }, offered: ['求助师门', '打情骂俏', '无中生有'], expectTop: '无中生有',
  },
  {
    name: '复活已用：金蝉脱壳补回复活排最前',
    state: { reviveUsed: true }, offered: ['金蝉脱壳', '求助师门', '打情骂俏'], expectTop: '金蝉脱壳',
  },
  {
    name: '复活与金蝉都已用：求助师门禁选，绿照常可用',
    state: { reviveUsed: true, history: usedExcept('求助师门', '打情骂俏', '一丝不挂') },
    offered: ['求助师门', '打情骂俏', '一丝不挂'], expectTop: '一丝不挂',
    expectVerdict: { '求助师门': 'ban' },
  },
  {
    name: '清红期：绿和刷新都不急着用',
    state: {}, offered: ['一丝不挂', '乾坤一掷', '灵机一动'], expectTop: '灵机一动',
    expectVerdict: { '一丝不挂': 'avoid' },
  },
  {
    name: '清红期：刷新优先于填充与留最后',
    state: {}, offered: ['浑水摸鱼', '灵机一动', '贴身肉搏'], expectTop: '灵机一动',
  },
  {
    name: '只剩浑水摸鱼：出现就用',
    state: { history: usedExcept(...keepForB) }, offered: ['浑水摸鱼', '步步高升'], expectTop: '浑水摸鱼',
  },
  {
    name: '只剩浑水摸鱼：红没出就垫清空类',
    state: { history: usedExcept(...keepForB) }, offered: ['打赏换人', '步步高升'], expectTop: '打赏换人',
  },
  {
    name: '垫完清空类的下一轮：红出现即用',
    state: { history: usedExcept('浑水摸鱼', '打赏换人', ...GREEN, ...QINGKONG.filter(n => n !== '打赏换人'), ...REROLL, ...FILLER) },
    offered: ['浑水摸鱼', '贴身肉搏'], expectTop: '浑水摸鱼',
  },
  {
    name: '找绿期：没绿就刷',
    state: { history: usedExcept(...keepForC) }, offered: ['灵机一动', '刀刀入肉', '乾坤一掷'], expectTop: '灵机一动',
  },
  {
    name: '找绿期：绿出现立刻用',
    state: { history: usedExcept(...keepForC) }, offered: ['让你三招', '刀刀入肉'], expectTop: '让你三招',
  },
  {
    name: '清空类之后：绿无效，先用填充',
    state: { history: usedExcept(...keepForCCleared) }, offered: ['一丝不挂', '以逸待劳'], expectTop: '以逸待劳',
    expectVerdict: { '一丝不挂': 'invalid' },
  },
  {
    name: '空血：灵丹妙药最优先',
    state: { emptyHp: true }, offered: ['灵丹妙药', '九转大还', '瞒天过海'], expectTop: '灵丹妙药',
  },
  {
    name: '空血：瞒天过海优先于打草惊蛇',
    state: { emptyHp: true }, offered: ['瞒天过海', '打草惊蛇', '护心铜镜'], expectTop: '瞒天过海',
  },
  {
    name: '空血：没续命就刷新',
    state: { emptyHp: true }, offered: ['护心铜镜', '灵机一动', '刀刀入肉'], expectTop: '灵机一动',
  },
  {
    name: '饮鸩止渴安全时先于实用填充',
    state: {}, offered: ['饮鸩止渴', '灵丹妙药'], expectTop: '饮鸩止渴',
  },
  {
    name: '饮鸩止渴后的空血轮：先续命',
    state: { emptyHp: true }, offered: ['灵丹妙药', '暗箭伤人'], expectTop: '灵丹妙药',
  },
  {
    name: '收尾期：绿之后清空类避免',
    state: { history: usedExcept('打赏换人', '以逸待劳') },
    offered: ['打赏换人', '以逸待劳'], expectTop: '以逸待劳',
    expectVerdict: { '打赏换人': 'avoid' },
  },
  {
    name: '末盘解禁：禁选的求助师门只剩两张时可直接用',
    state: { reviveUsed: true, history: usedExcept('求助师门', '打情骂俏') },
    offered: ['打情骂俏', '求助师门'], expectTop: '求助师门',
  },
];

module.exports = { RED, JIAN, GREEN, QINGKONG, REROLL, FILLER, ALL, usedExcept, scenarios };
