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
    name: '续命必出窗口（剩4张有续命）：饮鸩止渴先于实用填充',
    state: { reviveUsed: true, history: usedExcept('饮鸩止渴', '灵丹妙药', '以逸待劳', '步步高升') },
    offered: ['饮鸩止渴', '以逸待劳'], expectTop: '饮鸩止渴',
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
    name: '末盘不再解禁：求助师门排在填充之后',
    state: { reviveUsed: true, history: usedExcept('求助师门', '打情骂俏') },
    offered: ['打情骂俏', '求助师门'], expectTop: '打情骂俏',
    expectVerdict: { '求助师门': 'ban' },
  },
  // ---- 末盘续命链（2026-12-06 实战第 24～34 轮被打败的教训）----
  {
    name: '末盘续命：复活已用剩6张，宁可提前用绿也不烧续命',
    state: { reviveUsed: true, history: usedExcept('浑水摸鱼', '一丝不挂', '让你三招', '饮鸩止渴', '以逸待劳', '灵丹妙药') },
    offered: ['饮鸩止渴', '让你三招', '灵丹妙药'], expectTop: '让你三招',
    expectVerdict: { '饮鸩止渴': 'avoid', '灵丹妙药': 'ban' },
  },
  {
    name: '末盘续命：剩5张单张续命，有填充先垫填充不赌',
    state: { reviveUsed: true, history: usedExcept('饮鸩止渴', '灵丹妙药', '一丝不挂', '浑水摸鱼', '以逸待劳') },
    offered: ['饮鸩止渴', '以逸待劳', '灵丹妙药'], expectTop: '以逸待劳',
    expectVerdict: { '饮鸩止渴': 'avoid', '灵丹妙药': 'ban' },
  },
  {
    name: '末盘续命：剩5张单张续命被逼，赌（压过提前用绿）',
    state: { reviveUsed: true, history: usedExcept('饮鸩止渴', '灵丹妙药', '一丝不挂', '浑水摸鱼', '以逸待劳') },
    offered: ['饮鸩止渴', '一丝不挂', '灵丹妙药'], expectTop: '饮鸩止渴',
    expectVerdict: { '一丝不挂': 'avoid', '灵丹妙药': 'ban' },
  },
  {
    name: '末盘续命：剩5张有两张续命，必出一张，饮鸩止渴照常填充',
    state: { reviveUsed: true, history: usedExcept('饮鸩止渴', '灵丹妙药', '九转大还', '以逸待劳', '乾坤一掷') },
    offered: ['饮鸩止渴', '以逸待劳', '乾坤一掷'], expectTop: '乾坤一掷',
    expectVerdict: { '饮鸩止渴': 'ok' },
  },
  {
    name: '末盘续命：复活已用，最后一张续命不当填充（第25轮局面）',
    state: { reviveUsed: true, history: usedExcept('浑水摸鱼', '摇尾乞怜', '一丝不挂', '让你三招', '乾坤一掷', '饮鸩止渴', '以逸待劳', '打草惊蛇', '灵丹妙药') },
    offered: ['灵丹妙药', '以逸待劳', '乾坤一掷'], expectTop: '乾坤一掷',
    expectVerdict: { '灵丹妙药': 'ban' },
  },
  {
    name: '末盘续命：两张续命时多余的一张照常垫刀（第24轮局面）',
    state: { reviveUsed: true, history: usedExcept('浑水摸鱼', '摇尾乞怜', '一丝不挂', '让你三招', '乾坤一掷', '饮鸩止渴', '以逸待劳', '打草惊蛇', '九转大还', '灵丹妙药') },
    offered: ['浑水摸鱼', '九转大还', '灵丹妙药'], expectTop: '九转大还',
    expectVerdict: { '浑水摸鱼': 'avoid', '灵丹妙药': 'ok' },
  },
  {
    name: '末盘续命：空血轮剩3张全出，续命排第一',
    state: { reviveUsed: true, emptyHp: true, history: usedExcept('以逸待劳', '灵丹妙药', '打草惊蛇') },
    offered: ['以逸待劳', '灵丹妙药', '打草惊蛇'], expectTop: '灵丹妙药',
  },
  {
    name: '末盘续命：复活已用只剩饮鸩止渴，禁选（第33轮局面不再送命）',
    state: { reviveUsed: true, history: usedExcept('饮鸩止渴') },
    offered: ['饮鸩止渴'], expectTop: '饮鸩止渴',
    expectVerdict: { '饮鸩止渴': 'ban' },
  },
  {
    name: '第1轮饮鸩止渴也要等窗口：先垫填充',
    state: {}, offered: ['饮鸩止渴', '灵丹妙药', '以逸待劳'], expectTop: '以逸待劳',
    expectVerdict: { '饮鸩止渴': 'avoid', '灵丹妙药': 'ok' },
  },
  {
    name: '复活可用且求助师门已用：复活兜底，饮鸩止渴可先出',
    state: { history: usedExcept('饮鸩止渴', '一丝不挂', '浑水摸鱼', '摇尾乞怜', '灵丹妙药') },
    offered: ['饮鸩止渴', '一丝不挂'], expectTop: '饮鸩止渴',
    expectVerdict: { '一丝不挂': 'avoid' },
  },
  {
    name: '复活可用但求助师门没用：复活留给师傅，先提前用绿',
    state: { history: usedExcept('求助师门', '饮鸩止渴', '一丝不挂', '浑水摸鱼', '摇尾乞怜', '灵丹妙药') },
    offered: ['饮鸩止渴', '一丝不挂'], expectTop: '一丝不挂',
    expectVerdict: { '饮鸩止渴': 'avoid' },
  },
  // ---- 垫清空类的时序（BWIKI：留最后一张清空类给最后一个红垫刀）----
  {
    name: '清红期还剩两张清空类：照常当填充',
    state: { history: usedExcept('巧舌如簧', '打赏换人', '暗箭伤人', '顺手牵羊', '以逸待劳', '乾坤一掷') },
    offered: ['巧舌如簧', '以逸待劳', '乾坤一掷'], expectTop: '巧舌如簧',
  },
  {
    name: '只剩最后一张清空类：留作垫刀，填充优先',
    state: { history: usedExcept('金蝉脱壳', '暗箭伤人', '浑水摸鱼', '以逸待劳', '乾坤一掷', '神兵利器') },
    offered: ['金蝉脱壳', '以逸待劳', '乾坤一掷'], expectTop: '乾坤一掷',
    expectVerdict: { '金蝉脱壳': 'avoid' },
  },
  {
    name: '阶段B：预留的垫刀照常垫，红没出就垫它',
    state: { history: usedExcept('浑水摸鱼', '让你三招', '一丝不挂', '金蝉脱壳', '无中生有', '灵机一动', '乾坤一掷', '打情骂俏') },
    offered: ['金蝉脱壳', '打情骂俏', '乾坤一掷'], expectTop: '金蝉脱壳',
  },
];

module.exports = { RED, JIAN, GREEN, QINGKONG, REROLL, FILLER, ALL, usedExcept, scenarios };
