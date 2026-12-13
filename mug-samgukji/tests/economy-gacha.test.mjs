import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  accrualFor, farmRatePerHour, marketRatePerHour, recruitCostGold,
} from '../src/economy.js';
import { GENERAL_PORTRAITS } from '../src/portraits.js';
import {
  createNewState, drawEquipmentGacha, generalCopies, normalizeState,
  recruitGeneral, rollEquipmentDrop, STATE_VERSION,
} from '../src/state.js';
import { settleWar, warRewardMultiplier } from '../src/war.js';

const load = (name) => JSON.parse(
  readFileSync(new URL('../data/' + name, import.meta.url)));
const data = {
  generals: load('generals.json'),
  troopTypes: load('troopTypes.json'),
  fortresses: load('fortresses.json'),
  members: load('members.json'),
};
const NOW = 1_700_000_000_000;
let passed = 0;

function check(name, fn) {
  fn();
  passed += 1;
  console.log('ok -', name);
}

function freshState() {
  const state = createNewState(data, NOW, 'wu');
  for (const member of Object.values(state.war.members)) {
    member.pool = 0;
    member.nextDecisionTick = 999999;
  }
  for (const faction of Object.keys(state.war.factionTargets)) {
    state.war.factionTargets[faction] = null;
  }
  for (const castle of Object.values(state.war.castles)) {
    castle.attackers = [];
    castle.defenders = [];
    castle.recruitQueue = 0;
  }
  return state;
}

function tick(state) {
  state.war.lastTickAt -= 5000;
  return settleWar(state, data, state.war.lastTickAt + 5000, 5);
}

function playerContingent(troops) {
  return {
    memberId: 'unit:unit-1', name: '1부대 · 태사자', faction: 'wu',
    troops, troopType: 'infantry', buff: 0, baseBuff: 0,
    conditionFactor: 0, skill: null,
  };
}

check('금 수급과 시작 자금이 등용·뽑기·징병을 감당한다', () => {
  const state = freshState();
  assert.equal(state.gold, 6000);
  assert.equal(state.grain, 1800);
  assert.equal(marketRatePerHour(state), 150);
  assert.equal(farmRatePerHour(state), 60);
  const day = accrualFor(state, 24 * 3600, 24 * 3600);
  assert.equal(day.gold, 3600);
  assert.equal(day.grain, 1440);
  // 시작 금 + 하루 시장 수입이면 10회 뽑기(7,200)와 300명 징병(900)을
  // 하고도 남는다. 징병 자체는 풀·틱 상한이 계속 막는다.
  assert.ok(state.gold + day.gold > 7200 + recruitCostGold(300, 'infantry'));
  state.facilities.market = 5;
  assert.equal(marketRatePerHour(state), 498);
});

check('장비 뽑기 확률 경로·비용·중복 쌓기', () => {
  const state = freshState();
  state.gold = 10000;
  const one = drawEquipmentGacha(state, 1, () => 0);
  assert.equal(one.ok, true);
  assert.equal(one.cost, 800);
  assert.equal(one.results[0].item.rarity, 'common');
  assert.equal(one.results[0].item.id, 'eq-bronze-sword');
  const again = drawEquipmentGacha(state, 1, () => 0);
  assert.equal(again.results[0].duplicate, true);
  assert.equal(again.results[0].copies, 2);
  assert.equal(state.equipment.filter((e) => e.id === 'eq-bronze-sword').length, 1);
  assert.equal(state.gold, 8400);
});

check('장비 뽑기 천장과 10회 희귀 보장', () => {
  const epicState = freshState();
  epicState.gold = 10000;
  epicState.gacha.pityEpic = 29;
  const epic = drawEquipmentGacha(epicState, 1, () => 0);
  assert.equal(epic.results[0].item.rarity, 'epic');
  assert.equal(epic.results[0].pity, 'epic');
  assert.equal(epicState.gacha.pityEpic, 0);

  const legendState = freshState();
  legendState.gold = 10000;
  legendState.gacha.pityLegend = 79;
  const legend = drawEquipmentGacha(legendState, 1, () => 0);
  assert.equal(legend.results[0].item.rarity, 'legend');
  assert.equal(legend.results[0].pity, 'legend');
  assert.equal(legendState.gacha.pityLegend, 0);

  const tenState = freshState();
  tenState.gold = 10000;
  const ten = drawEquipmentGacha(tenState, 10, () => 0);
  assert.equal(ten.cost, 7200);
  assert.equal(ten.results.length, 10);
  assert.equal(ten.results[9].item.rarity, 'rare');
  assert.equal(ten.results[9].pity, 'rare');
});

check('장수 중복 등용과 장비 드롭 중복이 쌓인다', () => {
  const state = freshState();
  state.gold = 100000;
  state.fame = 10000;
  const first = recruitGeneral(state, data, 'hwanggae');
  const second = recruitGeneral(state, data, 'hwanggae');
  assert.equal(first.duplicate, false);
  assert.equal(second.duplicate, true);
  assert.equal(second.copies, 2);
  assert.equal(generalCopies(state, 'hwanggae'), 2);
  assert.equal(state.roster.filter((r) => r.id === 'hwanggae').length, 1);

  const drop1 = rollEquipmentDrop(state, () => 0);
  const drop2 = rollEquipmentDrop(state, () => 0);
  assert.equal(drop1.item.id, drop2.item.id);
  assert.equal(drop2.duplicate, true);
  assert.equal(drop2.copies, 2);
});

check('옛 세이브 중복 장수·장비가 copies로 합쳐지고 새 필드가 채워진다', () => {
  const state = freshState();
  const raw = JSON.parse(JSON.stringify(state));
  raw.version = 11;
  delete raw.gacha;
  delete raw.winStreak;
  raw.roster = [
    { id: 'hwanggae', stats: { force: 80, wits: 50, leadership: 72 },
      proficiency: { force: 10, wits: 0, leadership: 0 },
      troopType: 'infantry', copies: 2 },
    { id: 'hwanggae', stats: { force: 78, wits: 55, leadership: 72 },
      proficiency: { force: 0, wits: 20, leadership: 0 },
      troopType: 'infantry', copies: 3 },
    { id: state.general.id, stats: state.general.stats,
      proficiency: state.general.proficiency,
      troopType: state.general.troopType, copies: 4 },
  ];
  raw.equipment = [
    { id: 'eq-long-spear', name: '장창', slot: '무기', rarity: 'rare',
      bonus: { force: 7 }, equipped: true, level: 2, proficiency: 25, copies: 2 },
    { id: 'eq-long-spear', name: '장창', slot: '무기', rarity: 'rare',
      bonus: { force: 7 }, equipped: false, level: 1, proficiency: 75, copies: 3 },
  ];
  const loaded = normalizeState(raw, data, NOW);
  assert.equal(loaded.version, STATE_VERSION);
  assert.equal(STATE_VERSION, 17);
  assert.deepEqual(loaded.gacha, { pityEpic: 0, pityLegend: 0, totalDraws: 0 });
  assert.equal(loaded.winStreak, 0);
  assert.equal(generalCopies(loaded, 'hwanggae'), 5);
  assert.equal(loaded.general.copies, 5);
  assert.equal(loaded.equipment.length, 1);
  assert.equal(loaded.equipment[0].copies, 5);
  assert.equal(loaded.equipment[0].level, 2);
  assert.equal(loaded.equipment[0].proficiency, 75);
  assert.equal(loaded.equipment[0].equipped, true);
});

check('점령 약탈에 타겟 보너스와 연승 배율이 붙는다', () => {
  const state = freshState();
  state.gold = 0;
  state.grain = 0;
  state.fame = 0;
  state.war.factionTargets.wu = 'suchun';
  const castle = state.war.castles.suchun;
  castle.garrison = 0;
  castle.defenders = [];
  castle.attackers = [playerContingent(300)];
  tick(state);
  assert.equal(castle.owner, 'wu');
  assert.equal(state.winStreak, 1);
  // 중성 금 2,500·군량 800·명성 250 × 1연승·승리 사기·타겟 보너스.
  assert.equal(state.gold, 3300);
  assert.equal(state.grain, 1056);
  assert.equal(state.fame, 330);
  assert.ok(state.war.warLog.some((line) => line.includes('점령 약탈')));
});

check('방어 성공 보상과 전공 보상이 지급된다', () => {
  const defense = freshState();
  defense.gold = 0;
  defense.grain = 0;
  defense.fame = 0;
  const home = defense.war.castles.hapbi;
  home.garrison = 0;
  home.defenders = [playerContingent(1000)];
  home.attackers = [{
    memberId: 'enemy', name: '적 부대', faction: 'wei', troops: 1,
    troopType: 'infantry', buff: 0, baseBuff: 0, conditionFactor: 0, skill: null,
  }];
  tick(defense);
  assert.equal(defense.winStreak, 1);
  assert.ok(defense.gold >= 420);
  assert.ok(defense.grain >= 262);
  assert.ok(defense.fame >= 42);
  assert.ok(defense.war.warLog.some((line) => line.includes('방어 보상')));

  const battle = freshState();
  battle.gold = 0;
  battle.fame = 0;
  const castle = battle.war.castles.suchun;
  castle.garrison = 1000;
  castle.defenders = [];
  castle.attackers = [playerContingent(1000)];
  tick(battle);
  assert.ok(battle.gold > 0, '전공 금 보상이 있어야 한다');
  assert.ok(battle.war.rewardLedger.pendingKills > 0);
  assert.ok(battle.war.rewardLedger.fameCarry > 0);
});

check('연승·사기 보상 배율 상한', () => {
  const state = freshState();
  state.winStreak = 20;
  state.units[0].morale = 100;
  assert.equal(
    warRewardMultiplier(state, [playerContingent(100)]), 1.54);
  state.units[0].morale = 0;
  assert.equal(
    warRewardMultiplier(state, [playerContingent(100)]), 1.47);
});

check('장수 50명 전원 초상화가 있다', () => {
  assert.equal(data.generals.length, 50);
  assert.equal(Object.keys(GENERAL_PORTRAITS).length, 50);
  for (const general of data.generals) {
    assert.ok(GENERAL_PORTRAITS[general.id]?.startsWith('data:image/webp;base64,'),
      general.name + ' 초상화 누락');
  }
});

console.log('\n' + passed + ' economy/gacha checks passed');
