import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { contingentsPower, effectivePower } from '../src/combat.js';
import {
  poolRegenPerMinute, recruitPerSecond, recruitQueuePerTick, troopCap,
} from '../src/economy.js';
import { fameGain, rulerEffects } from '../src/hero.js';
import { claimMission, emptyDaily } from '../src/missions.js';
import {
  createCharacter, createNewState, normalizeState, STATE_VERSION, unitGenerals,
} from '../src/state.js';
import {
  dispatchPlayer, isPlayerContingent, marchPlan, rulerPowerMultiplierFor,
  settleWar,
} from '../src/war.js';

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
  state.gold = 100000;
  state.grain = 100000;
  state.troops = 1000;
  state.rank = 7;
  state.equipment = [];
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

function makeRuler(state, alloc = { force: 10, wits: 10, leadership: 10 }) {
  const result = createCharacter(state, { name: '청운', alloc }, NOW);
  assert.equal(result.ok, true);
  return result.character;
}

function setStats(state, force, wits, leadership) {
  state.character.stats = { force, wits, leadership };
}

function playerTotal(state) {
  let total = state.troops;
  total += (state.war.marches || []).reduce((sum, m) => sum + m.troops, 0);
  for (const castle of Object.values(state.war.castles)) {
    total += castle.attackers.concat(castle.defenders)
      .filter(isPlayerContingent)
      .reduce((sum, c) => sum + c.troops, 0);
  }
  return total;
}

function ticks(state, count) {
  for (let i = 0; i < count; i += 1) {
    state.war.lastTickAt -= 5000;
    settleWar(state, data, state.war.lastTickAt + 5000, 5);
  }
}

check('군주 생성은 부대를 만들지 않고 부대장 후보에서도 제외된다', () => {
  const state = freshState();
  const beforeUnits = state.units.map((u) => u.id);
  const character = makeRuler(state);
  assert.equal(character.role, 'ruler');
  assert.deepEqual(state.units.map((u) => u.id), beforeUnits);
  assert.equal(state.units.some((u) => u.generalKey === 'character'), false);
  assert.equal(unitGenerals(state).some((g) => g.key === 'character'), false);
});

check('통솔이 병력 상한·징병 충원·도시 풀 회복을 높인다', () => {
  const state = freshState();
  assert.equal(troopCap(state), 1000);
  assert.equal(recruitQueuePerTick(state), 25);
  makeRuler(state, { force: 0, wits: 10, leadership: 20 });
  // 통솔 70: 상한 +280, 충원 25*1.14=28.5→28/틱, 풀 회복 +14%.
  assert.equal(rulerEffects(state).stats.leadership, 70);
  assert.equal(troopCap(state), 1280);
  assert.equal(recruitQueuePerTick(state), 28);
  assert.equal(recruitPerSecond(state), 5.6);
  const home = data.fortresses.find((f) => f.id === 'geoneop');
  assert.equal(poolRegenPerMinute(home, 1), 67);
  assert.equal(
    poolRegenPerMinute(home, rulerEffects(state).poolRegenMultiplier), 77);

  // 거점(건업)은 대기열 충원 +25% 보너스가 붙는다: floor(28 * 1.25) = 35.
  // 일반 아군 성(회계)은 보너스 없이 28/틱이다.
  state.troops = 0;
  state.war.castles.geoneop.recruitQueue = 100;
  state.war.castles.geoneop.recruitPool = 0;
  ticks(state, 1);
  assert.equal(state.troops, 35);
  assert.equal(state.war.castles.geoneop.recruitQueue, 65);
  assert.ok(state.war.castles.geoneop.recruitPool > 0);

  state.troops = 0;
  state.war.castles.geoneop.recruitQueue = 0;
  state.war.castles.hoegye.recruitQueue = 100;
  ticks(state, 1);
  assert.equal(state.troops, 28);
  assert.equal(state.war.castles.hoegye.recruitQueue, 72);
});

check('무력 전역 배율이 예상 전투력과 실제 피해 계산에 함께 쓰인다', () => {
  const state = freshState();
  makeRuler(state, { force: 20, wits: 0, leadership: 10 });
  const contingent = {
    memberId: 'unit:unit-1', name: '1부대', faction: 'wu', troops: 1000,
    troopType: 'infantry', buff: 0, skill: null,
  };
  const ally = { ...contingent, memberId: 'gamnyeong', name: '감녕' };
  // 무력 70 → +5.6%.
  assert.equal(rulerEffects(state).powerMultiplier, 1.056);
  assert.equal(rulerPowerMultiplierFor(state, contingent), 1.056);
  assert.equal(rulerPowerMultiplierFor(state, ally), 1);
  const expected = contingentsPower([contingent], 0, null, null, {
    powerMultiplierFor: (c) => rulerPowerMultiplierFor(state, c),
  });
  assert.equal(expected, effectivePower(1000, 'infantry', 0, null, null) * 1.056);

  // 실제 결산: 수비대만 있는 성을 공격하면 한 틱 피해가 배율만큼 커진다.
  const battleState = freshState();
  makeRuler(battleState, { force: 20, wits: 0, leadership: 10 });
  const castle = battleState.war.castles.suchun;
  castle.garrison = 1000;
  castle.defenders = [];
  castle.attackers = [{ ...contingent, memberId: 'unit:isolated-test' }];
  ticks(battleState, 1);
  // 1000*0.035*1.056*0.65(성벽)=24.024 → 24 피해.
  assert.equal(castle.garrison, 976);
});

check('지력이 행군 시간·집결 대기·명성 획득을 바꾼다', () => {
  const state = freshState();
  const basePlan = marchPlan(state, data, 'wu', 'geoneop', 'suchun', 'cavalry');
  assert.equal(basePlan.expressTicks, 4);
  assert.equal(basePlan.rallyTicks, 7);
  makeRuler(state, { force: 0, wits: 20, leadership: 10 });
  // 지력 70: 행군 +14%, 집결 대기 2틱. 기병 2칸은 4/1.14=3.51→4틱,
  // 집결은 2(1구간)+2(대기)+2(2구간)=6틱.
  const plan = marchPlan(state, data, 'wu', 'geoneop', 'suchun', 'cavalry');
  assert.equal(plan.rallyWaitTicks, 2);
  assert.equal(plan.rallyTicks, 6);
  assert.equal(fameGain(state, 100), 114);

  setStats(state, 50, 100, 50);
  assert.equal(rulerEffects(state).rallyWaitTicks, 1);
  assert.equal(fameGain(state, 100), 120);
  const fastPlan = marchPlan(state, data, 'wu', 'geoneop', 'gangha', 'infantry');
  // 보병 3칸 기본 9틱, 지력 100(+20%)이면 7.5→8틱.
  assert.equal(fastPlan.steps, 3);
  assert.equal(fastPlan.expressTicks, 8);

  const unit = state.units[0];
  const result = dispatchPlayer(state, data, 'suchun', 300, 0, {
    memberId: 'unit:' + unit.id, unitId: unit.id, station: unit.station,
    name: unit.id, troopType: 'cavalry', skill: null,
  }, { mode: 'rally' });
  assert.equal(result.ok, true);
  assert.equal(result.march.rallyWaitTicks, 1);
  assert.equal(result.arriveTicks, result.march.arriveAtTick - state.war.tickCount);
});

check('일일 임무 명성도 군주 지력 보정을 받아 실제값으로 표시된다', () => {
  const state = freshState();
  makeRuler(state, { force: 0, wits: 20, leadership: 10 });
  state.daily = emptyDaily(Date.now());
  state.daily.progress.capture = 1;
  const before = state.fame;
  const result = claimMission(state, 'capture');
  assert.equal(result.ok, true);
  assert.equal(result.reward.fame, 114);
  assert.equal(state.fame - before, 114);
});

check('전역 효과는 120 캡 + 초과분 전환 효과로 계산된다', () => {
  const state = freshState();
  makeRuler(state);
  setStats(state, 100, 100, 100);
  state.equipment = [{
    id: 'eq-test', name: '시험 장비', slot: '무기', rarity: 'legend',
    bonus: { force: 50, wits: 50, leadership: 50 },
    equipped: true, level: 10, proficiency: 0,
  }];
  const effects = rulerEffects(state);
  assert.deepEqual(effects.stats, { force: 120, wits: 120, leadership: 120 });
  assert.equal(effects.troopCapBonus, 480);
  // 원스탯 250(기본 100 + 장비 50×3.0), 초과 130이 전환 효과로 바뀐다.
  assert.deepEqual(effects.overflow, { force: 130, wits: 130, leadership: 130 });
  assert.equal(Math.round(effects.powerBonusPct * 10) / 10, 14.8);
  assert.equal(Math.round(effects.recruitBonusPct * 10) / 10, 37);
  assert.equal(effects.rallyWaitTicks, 1);
});

check('기존 세이브의 캐릭터 부대는 비어 있는 장수에게 넘기고 병력을 유지한다', () => {
  const state = freshState();
  makeRuler(state);
  state.units = [{
    ...state.units[0], id: 'unit-character', generalKey: 'character',
    troopType: 'infantry', size: 300, station: 'geoneop',
  }];
  state.troops = 700;
  state.war.castles.hapbi.defenders.push({
    memberId: 'unit:unit-character', name: '청운', faction: 'wu', troops: 300,
    troopType: 'infantry', buff: 0.1, baseBuff: 0.1, conditionFactor: 0,
    skill: 'valor',
  });
  const before = playerTotal(state);
  const loaded = normalizeState(JSON.parse(JSON.stringify(state)), data, NOW);
  assert.equal(loaded.version, STATE_VERSION);
  assert.equal(loaded.units.length, 1);
  assert.equal(loaded.units[0].id, 'unit-character');
  assert.equal(loaded.units[0].generalKey, 'main');
  assert.equal(playerTotal(loaded), before);
  const contingent = loaded.war.castles.hapbi.defenders
    .find((c) => c.memberId === 'unit:unit-character');
  assert.equal(contingent.troops, 300);
  assert.notEqual(contingent.name, '청운');
});

check('행군 중인 캐릭터 부대도 장수 교체 후 행군 병력을 유지한다', () => {
  const state = freshState();
  makeRuler(state);
  state.units = [{
    ...state.units[0], id: 'unit-character', generalKey: 'character',
    troopType: 'cavalry', size: 300, station: 'geoneop',
  }];
  state.troops = 700;
  state.war.marches = [{
    id: 'march-1', unitId: 'unit-character', memberId: 'unit:unit-character',
    name: '청운', faction: 'wu', troops: 300, troopType: 'cavalry',
    buff: 0.1, baseBuff: 0.1, conditionFactor: 0, skill: 'valor',
    from: 'geoneop', rally: null, to: 'hapbi', path: ['geoneop', 'hapbi'],
    mode: 'express', phase: 'march', blockedReason: '', leg: 2,
    legPath: ['geoneop', 'hapbi'], legStartTick: 0, legEndTick: 2,
    departAtTick: 0, rallyDepartAtTick: 0, arriveAtTick: 2,
  }];
  const before = playerTotal(state);
  const loaded = normalizeState(JSON.parse(JSON.stringify(state)), data, NOW);
  assert.equal(loaded.units[0].generalKey, 'main');
  assert.equal(loaded.war.marches.length, 1);
  assert.equal(loaded.war.marches[0].troops, 300);
  assert.equal(playerTotal(loaded), before);
});

check('맡을 장수가 없으면 캐릭터 부대 병력을 영지로 돌리고 슬롯을 비운다', () => {
  const state = freshState();
  makeRuler(state);
  state.units = [
    { ...state.units[0], id: 'unit-1', generalKey: 'main', station: 'geoneop' },
    {
      ...state.units[0], id: 'unit-character', generalKey: 'character',
      troopType: 'infantry', size: 300, station: 'geoneop',
    },
  ];
  state.troops = 400;
  state.war.castles.hapbi.defenders.push({
    memberId: 'unit:unit-character', name: '청운', faction: 'wu', troops: 300,
    troopType: 'infantry', buff: 0.1, baseBuff: 0.1, conditionFactor: 0,
    skill: 'valor',
  });
  state.war.marches = [{
    id: 'march-1', unitId: 'unit-character', memberId: 'unit:unit-character',
    name: '청운', faction: 'wu', troops: 300, troopType: 'infantry',
    buff: 0.1, baseBuff: 0.1, conditionFactor: 0, skill: 'valor',
    from: 'geoneop', rally: 'hapbi', to: 'suchun',
    path: ['geoneop', 'hapbi', 'suchun'], mode: 'rally', phase: 'march',
    blockedReason: '', leg: 1, legPath: ['geoneop', 'hapbi'],
    legStartTick: 0, legEndTick: 3, departAtTick: 0,
    rallyDepartAtTick: 6, arriveAtTick: 9,
  }];
  const before = playerTotal(state);
  const loaded = normalizeState(JSON.parse(JSON.stringify(state)), data, NOW);
  assert.equal(loaded.units.length, 1);
  assert.equal(loaded.units[0].generalKey, 'main');
  assert.equal(loaded.war.marches.length, 0);
  assert.equal(loaded.war.castles.hapbi.defenders
    .some((c) => c.memberId === 'unit:unit-character'), false);
  assert.equal(loaded.troops, 1000);
  assert.equal(playerTotal(loaded), before);
});

check('내 부대가 점령·방어하면 출정하지 않은 군주가 공훈을 받는다', () => {
  const captureState = freshState();
  makeRuler(captureState);
  const castle = captureState.war.castles.suchun;
  castle.garrison = 0;
  castle.defenders = [];
  castle.attackers = [{
    memberId: 'unit:unit-1', name: '1부대', faction: 'wu', troops: 300,
    troopType: 'infantry', buff: 0, baseBuff: 0, conditionFactor: 0, skill: null,
  }];
  ticks(captureState, 1);
  assert.equal(castle.owner, 'wu');
  assert.ok(captureState.character.merit > 0);
  assert.equal(captureState.character.wins, 1);

  const defenseState = freshState();
  makeRuler(defenseState);
  const home = defenseState.war.castles.geoneop;
  home.garrison = 5000;
  home.defenders = [{
    memberId: 'unit:unit-1', name: '1부대', faction: 'wu', troops: 300,
    troopType: 'infantry', buff: 0, baseBuff: 0, conditionFactor: 0, skill: null,
  }];
  home.attackers = [{
    memberId: 'jojo', name: '조조', faction: 'wei', troops: 10,
    troopType: 'infantry', buff: 0, baseBuff: 0, conditionFactor: 0, skill: null,
  }];
  const fameBefore = defenseState.fame;
  ticks(defenseState, 1);
  assert.equal(home.attackers.length, 0);
  assert.equal(defenseState.character.merit, 25);
  assert.equal(defenseState.character.wins, 1);
  // 대성 방어 기본 명성 80에 1연승·승리 사기 배율과 군주 지력이 붙는다.
  assert.equal(defenseState.fame - fameBefore, 94);
});

console.log(passed + ' ruler character checks passed');
