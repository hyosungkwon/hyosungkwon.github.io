import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createNewState, normalizeState } from '../src/state.js';
import {
  dispatchBulk, dispatchPlayer, isPlayerContingent, settleWar,
  unitCastleId, unitMarch, withdrawPlayerUnit,
} from '../src/war.js';

const load = (name) => JSON.parse(readFileSync(new URL('../data/' + name, import.meta.url)));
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
  // AI·전투·징병 대기열을 멈춰 플레이어 병력 이동만 관찰한다.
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

function playerTotal(state) {
  let total = state.troops + (state.reserveTroops || 0);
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

function dispatch(state, unit, castleId, amount, mode = 'express') {
  return dispatchPlayer(state, data, castleId, amount, 0, {
    memberId: 'unit:' + unit.id,
    unitId: unit.id,
    station: unit.station,
    name: unit.id,
    troopType: unit.troopType,
    skill: null,
  }, { mode });
}

check('즉시 급행 왕복 후 총병력 불변', () => {
  const state = freshState();
  const before = playerTotal(state);
  const unit = state.units[0];
  assert.equal(dispatch(state, unit, 'hapbi', 300).ok, true);
  assert.equal(playerTotal(state), before);
  ticks(state, 3);
  assert.equal(unitCastleId(state, data, unit.id), 'hapbi');
  assert.equal(playerTotal(state), before);
  assert.equal(withdrawPlayerUnit(state, data, 'hapbi', unit.id).ok, true);
  assert.equal(state.troops, before);
  assert.equal(playerTotal(state), before);
  assert.equal(unit.station, 'hapbi');
});

check('집결 진격 왕복과 집결 대기 표시 상태', () => {
  const state = freshState();
  const before = playerTotal(state);
  const unit = state.units[0];
  const suchun = data.fortresses.find((f) => f.id === 'suchun');
  const oldGarrisonMax = suchun.garrisonMax;
  suchun.garrisonMax = 0;
  state.war.castles.suchun.garrison = 0;
  state.war.castles.suchun.recruitPool = 0;
  state.war.castles.suchun.defenders = [];
  assert.equal(dispatch(state, unit, 'suchun', 300, 'rally').ok, true);
  ticks(state, 2); // 건업→합비 도착, 집결 대기 시작
  const march = unitMarch(state, unit.id);
  assert.equal(march.phase, 'rally-wait');
  assert.equal(march.rally, 'hapbi');
  assert.equal(playerTotal(state), before);
  ticks(state, 5); // 15초 대기 + 합비→수춘 10초
  assert.equal(unitCastleId(state, data, unit.id), 'suchun');
  assert.equal(withdrawPlayerUnit(state, data, 'suchun', unit.id).ok, true);
  assert.equal(playerTotal(state), before);
  suchun.garrisonMax = oldGarrisonMax;
});

check('행군 중 회군 후 총병력과 station 복구', () => {
  const state = freshState();
  const before = playerTotal(state);
  const unit = state.units[0];
  assert.equal(dispatch(state, unit, 'sisang', 300).ok, true);
  ticks(state, 1);
  assert.equal(withdrawPlayerUnit(state, data, 'sisang', unit.id).ok, true);
  assert.equal(state.troops, before);
  assert.equal(unit.station, 'geoneop');
  assert.equal(unitMarch(state, unit.id), null);
});

check('일괄 파견 왕복 후 총병력 불변', () => {
  const state = freshState();
  const before = playerTotal(state);
  state.units.push({
    ...state.units[0], id: 'unit-2', generalKey: 'main', station: 'geoneop',
  });
  const entries = state.units.map((unit) => ({
    unitId: unit.id, name: unit.id, troopType: unit.troopType, skill: null,
    station: unit.station, size: 300, buff: 0, selected: true,
  }));
  const result = dispatchBulk(state, data, 'hapbi', entries, 'express');
  assert.equal(result.ok, true);
  assert.equal(result.totalTroops, 600);
  assert.equal(playerTotal(state), before);
  ticks(state, 3);
  assert.equal(withdrawPlayerUnit(state, data, 'hapbi', 'unit-1').ok, true);
  assert.equal(withdrawPlayerUnit(state, data, 'hapbi', 'unit-2').ok, true);
  assert.equal(state.troops, before);
});

check('보유 상한을 넘겨 돌아오면 예비 병력으로 분리되고 사라지지 않음', () => {
  const state = freshState();
  const unit = state.units[0];
  assert.equal(dispatch(state, unit, 'hapbi', 300).ok, true);
  ticks(state, 3);
  state.troops = 1000; // 부재 중 징병으로 상한까지 찬 상황
  const beforeReturn = playerTotal(state);
  assert.ok(beforeReturn > 1000);
  assert.equal(withdrawPlayerUnit(state, data, 'hapbi', unit.id).ok, true);
  assert.equal(state.troops, 1000, '대기 병력은 상한까지만 담긴다');
  assert.equal(state.reserveTroops, beforeReturn - 1000);
  assert.equal(playerTotal(state), beforeReturn);
  const loaded = normalizeState(JSON.parse(JSON.stringify(state)), data, NOW);
  assert.equal(loaded.troops, 1000);
  assert.equal(loaded.reserveTroops, beforeReturn - 1000,
    '세이브를 다시 읽어도 예비 병력이 유지돼야 한다');
  // 옛 세이브처럼 대기 병력이 상한을 넘겨 저장돼 있어도 예비로 정리된다.
  const legacy = JSON.parse(JSON.stringify(state));
  legacy.troops = beforeReturn;
  legacy.reserveTroops = 0;
  const migrated = normalizeState(legacy, data, NOW);
  assert.equal(migrated.troops, 1000);
  assert.equal(migrated.reserveTroops, beforeReturn - 1000);
});

check('적 성 철수 후 station이 아군 성으로 복구돼 다음 이동 가능', () => {
  const state = freshState();
  const unit = state.units[0];
  assert.equal(dispatch(state, unit, 'suchun', 300).ok, true);
  ticks(state, 6);
  assert.equal(unitCastleId(state, data, unit.id), 'suchun');
  // 전투 손실을 제거해 회계만 본다.
  state.war.castles.suchun.attackers = state.war.castles.suchun.attackers
    .filter((c) => !isPlayerContingent(c));
  state.war.castles.suchun.attackers.push({
    memberId: 'unit:' + unit.id, name: unit.id, faction: 'wu', troops: 300,
    troopType: unit.troopType, buff: 0, baseBuff: 0, conditionFactor: 0, skill: null,
  });
  assert.equal(withdrawPlayerUnit(state, data, 'suchun', unit.id).ok, true);
  assert.equal(state.war.castles[unit.station].owner, 'wu');
  assert.equal(dispatch(state, unit, 'hapbi', 300).ok, true);
});

check('비전투 방어군 잔여 병력까지 전부 귀환하고 부대가 풀림', () => {
  const state = freshState();
  const unit = state.units[0];
  state.troops = 988;
  state.war.castles.hapbi.defenders.push({
    memberId: 'unit:' + unit.id, name: unit.id, faction: 'wu', troops: 12,
    troopType: unit.troopType, buff: 0, baseBuff: 0, conditionFactor: 0, skill: null,
  });
  unit.station = 'hapbi';
  ticks(state, 1);
  assert.equal(state.troops, 1000);
  assert.equal(unitCastleId(state, data, unit.id), null);
  assert.equal(unit.station, 'hapbi');
});

check('점령 후 station이 점령 성으로 이동하고 다음 행군 가능', () => {
  const state = freshState();
  const unit = state.units[0];
  state.war.castles.suchun.garrison = 0;
  state.war.castles.suchun.defenders = [];
  assert.equal(dispatch(state, unit, 'suchun', 300).ok, true);
  ticks(state, 7);
  assert.equal(state.war.castles.suchun.owner, 'wu');
  assert.equal(unit.station, 'suchun');
  assert.equal(unitCastleId(state, data, unit.id), 'suchun');
});

check('행군 중 길이 끊기면 이유와 함께 대기하고 열리면 재개', () => {
  const state = freshState();
  const before = playerTotal(state);
  const unit = state.units[0];
  assert.equal(dispatch(state, unit, 'sisang', 300).ok, true);
  state.war.castles.hapbi.owner = 'wei';
  ticks(state, 1);
  let march = unitMarch(state, unit.id);
  assert.equal(march.phase, 'blocked');
  assert.match(march.blockedReason, /합비 길이 끊겨 대기 중/);
  assert.equal(playerTotal(state), before);
  state.war.castles.hapbi.owner = 'wu';
  ticks(state, 1);
  march = unitMarch(state, unit.id);
  assert.equal(march.phase, 'march');
  assert.equal(march.blockedReason, '');
  assert.equal(withdrawPlayerUnit(state, data, 'sisang', unit.id).ok, true);
  assert.equal(state.troops, before);
});

check('행군 중 길이 끊기면 우회로가 있을 때 우회', () => {
  const state = freshState();
  const unit = state.units[0];
  for (const id of ['suchun', 'cho', 'yeonam', 'gangha']) {
    state.war.castles[id].owner = 'wu';
  }
  assert.equal(dispatch(state, unit, 'gangha', 300).ok, true);
  assert.deepEqual(unitMarch(state, unit.id).path, ['geoneop', 'hapbi', 'sisang', 'gangha']);
  state.war.castles.sisang.owner = 'wei';
  ticks(state, 3);
  const march = unitMarch(state, unit.id);
  assert.equal(march.phase, 'march');
  assert.ok(march.path.includes('suchun'));
  assert.equal(playerTotal(state), 1000);
});

check('전투 손실이 있으면 손실만큼만 총병력 감소', () => {
  const state = freshState();
  const before = playerTotal(state);
  const unit = state.units[0];
  state.war.castles.suchun.garrison = 5000;
  assert.equal(dispatch(state, unit, 'suchun', 300).ok, true);
  ticks(state, 4);
  const afterBattle = playerTotal(state);
  assert.ok(afterBattle < before);
  assert.equal(withdrawPlayerUnit(state, data, 'suchun', unit.id).ok, true);
  assert.equal(state.troops, afterBattle);
  assert.equal(state.war.castles[unit.station].owner, 'wu');
});

console.log(passed + ' invariant checks passed');
