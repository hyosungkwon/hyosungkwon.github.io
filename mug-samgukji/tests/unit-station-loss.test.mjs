// 오프라인·온라인 성 상실 뒤 부대가 상대 국가 도시에 남지 않는지 검증한다.
// 대기 부대는 가장 가까운 아군 성으로 옮겨 대기하고, 잘못된 편에 남은
// 집결 기록은 소유·협정 기준으로 바로잡히며, 병력은 사라지지 않는다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createNewState, normalizeState } from '../src/state.js';
import {
  dispatchPlayer, isPlayerContingent, normalizeUnitStations, settleWar,
  unitDeployment, withdrawAllPlayerUnits,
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

// 도겸군: 본거지 서주, 평원을 내 성으로 만든 상태에서 시작한다.
function freshState() {
  const state = createNewState(data, NOW, 'tao');
  state.gold = 100000;
  state.grain = 100000;
  state.troops = 1000;
  state.rank = 7;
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
  state.war.castles.pyeongwon.owner = 'tao';
  state.war.castles.pyeongwon.garrison = 50;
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

function enemyAttackers(troops) {
  return [{
    memberId: 'wonsul', name: '원술', faction: 'yuan',
    troopType: 'infantry', troops, buff: 0, skill: null,
    formation: 'balanced',
  }];
}

function assertWaitingAtOwned(state, unit) {
  const deployment = unitDeployment(state, data, unit.id);
  assert.equal(deployment.kind, 'station');
  assert.equal(state.war.castles[unit.station].owner, state.playerFaction,
    '대기 부대 station은 아군 성이어야 한다: ' + unit.station);
  assert.equal(deployment.station, unit.station);
  assert.equal(deployment.castleId, unit.station);
}

check('오프라인 정산 중 성을 빼앗기면 대기 부대는 아군 성으로 옮긴다', () => {
  const state = freshState();
  const unit = state.units[0];
  unit.station = 'pyeongwon'; // 평원에서 대기 중 (집결 병력 없음)
  state.war.castles.pyeongwon.attackers = enemyAttackers(5000);
  const before = playerTotal(state);
  state.war.lastTickAt = NOW - 3600_000; // 오프라인 1시간
  settleWar(state, data, NOW, 8 * 3600);
  assert.equal(state.war.castles.pyeongwon.owner, 'yuan');
  assert.notEqual(unit.station, 'pyeongwon');
  assertWaitingAtOwned(state, unit);
  assert.equal(playerTotal(state), before);
});

check('온라인 틱에서 성을 빼앗겨도 같은 규칙이다', () => {
  const state = freshState();
  const unit = state.units[0];
  unit.station = 'pyeongwon';
  state.war.castles.pyeongwon.attackers = enemyAttackers(5000);
  const before = playerTotal(state);
  state.war.lastTickAt = NOW - 5000;
  settleWar(state, data, NOW, 5);
  assert.equal(state.war.castles.pyeongwon.owner, 'yuan');
  assertWaitingAtOwned(state, unit);
  assert.equal(playerTotal(state), before);
});

check('수비 부대가 전멸하고 성까지 떨어지면 station이 적 성에 남지 않는다', () => {
  const state = freshState();
  const unit = state.units[0];
  unit.station = 'pyeongwon';
  state.war.castles.pyeongwon.defenders = [{
    memberId: 'unit:' + unit.id, name: '손건', faction: 'tao',
    troopType: unit.troopType, troops: 10, buff: 0, skill: null,
    formation: 'balanced',
  }];
  state.war.castles.pyeongwon.attackers = enemyAttackers(5000);
  state.war.lastTickAt = NOW - 3600_000;
  settleWar(state, data, NOW, 8 * 3600);
  assert.equal(state.war.castles.pyeongwon.owner, 'yuan');
  assertWaitingAtOwned(state, unit);
});

check('이미 깨진 세이브는 불러올 때 자동 복구된다', () => {
  const state = freshState();
  const unit = state.units[0];
  // 평원은 원래 공손찬 성. 대기 부대 station만 적 성에 남은 깨진 상태.
  state.war.castles.pyeongwon.owner = 'gongsun';
  unit.station = 'pyeongwon';
  const loaded = normalizeState(JSON.parse(JSON.stringify(state)), data, NOW);
  assertWaitingAtOwned(loaded, loaded.units[0]);
});

check('적 성 수비 편에 남은 집결 기록은 공격 편으로 바로잡고 병력을 지킨다', () => {
  const state = freshState();
  const unit = state.units[0];
  state.war.castles.pyeongwon.owner = 'gongsun';
  unit.station = 'pyeongwon';
  state.war.castles.pyeongwon.defenders = [{
    memberId: 'unit:' + unit.id, name: '손건', faction: 'tao',
    troopType: unit.troopType, troops: 300, buff: 0, skill: null,
    formation: 'balanced',
  }];
  const before = playerTotal(state);
  const loaded = normalizeState(JSON.parse(JSON.stringify(state)), data, NOW);
  const castle = loaded.war.castles.pyeongwon;
  assert.equal(castle.defenders.some((c) => c.memberId === 'unit:' + unit.id), false);
  assert.equal(castle.attackers.find((c) => c.memberId === 'unit:' + unit.id).troops, 300);
  assert.equal(playerTotal(loaded), before);
  const deployment = unitDeployment(loaded, data, unit.id);
  assert.equal(deployment.kind, 'attacking');
  assert.equal(deployment.castleId, 'pyeongwon');
});

check('내 성 공격 편에 남은 집결 기록은 수비 편으로 바로잡는다', () => {
  const state = freshState();
  const unit = state.units[0];
  unit.station = 'seoju';
  state.war.castles.seoju.attackers = [{
    memberId: 'unit:' + unit.id, name: '손건', faction: 'tao',
    troopType: unit.troopType, troops: 300, buff: 0, skill: null,
    formation: 'balanced',
  }];
  normalizeUnitStations(state, data);
  const castle = state.war.castles.seoju;
  assert.equal(castle.attackers.length, 0);
  assert.equal(castle.defenders[0].troops, 300);
  assert.equal(unitDeployment(state, data, unit.id).kind, 'defending');
});

check('행군 출발 성을 빼앗겨도 station은 아군 성이고 회군하면 병력이 돌아온다', () => {
  const state = freshState();
  const unit = state.units[0];
  unit.station = 'seoju';
  const before = playerTotal(state);
  const dispatched = dispatchPlayer(state, data, 'pyeongwon', 300, 0, {
    memberId: 'unit:' + unit.id, unitId: unit.id, station: unit.station,
    name: unit.id, troopType: unit.troopType, skill: null,
  }, { mode: 'express' });
  assert.equal(dispatched.ok, true);
  // 행군 중 출발지 서주를 빼앗긴 상황
  state.war.castles.seoju.owner = 'wei';
  state.war.lastTickAt = NOW - 5000;
  settleWar(state, data, NOW, 5);
  assert.equal(state.war.castles[unit.station].owner, 'tao',
    '행군 중 station은 아군 성이어야 한다: ' + unit.station);
  const withdrawn = withdrawAllPlayerUnits(state, data);
  assert.equal(withdrawn.ok, true);
  assertWaitingAtOwned(state, unit);
  assert.equal(playerTotal(state), before);
});

check('적 성 공격 부대 일괄철수는 가장 가까운 아군 성에 대기한다', () => {
  const state = freshState();
  const unit = state.units[0];
  state.war.castles.pyeongwon.owner = 'gongsun';
  unit.station = 'pyeongwon';
  state.war.castles.pyeongwon.attackers = [{
    memberId: 'unit:' + unit.id, name: '손건', faction: 'tao',
    troopType: unit.troopType, troops: 300, buff: 0, skill: null,
    formation: 'balanced',
  }];
  const before = playerTotal(state);
  const withdrawn = withdrawAllPlayerUnits(state, data);
  assert.equal(withdrawn.ok, true);
  assertWaitingAtOwned(state, unit);
  assert.equal(playerTotal(state), before);
});

check('전 성을 잃으면 본거지가 대기 위치로 남는다', () => {
  const state = freshState();
  const unit = state.units[0];
  for (const castle of Object.values(state.war.castles)) {
    if (castle.owner === 'tao') castle.owner = 'wei';
  }
  unit.station = 'pyeongwon';
  normalizeUnitStations(state, data);
  assert.equal(unit.station, 'seoju'); // 도겸 본거지
  assert.equal(unitDeployment(state, data, unit.id).station, 'seoju');
});

check('캐시 v44이 index와 서비스 워커에서 맞춰져 있다', () => {
  const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.ok(index.includes('styles.css?v=44'));
  assert.ok(index.includes('src/main.js?v=44'));
  assert.ok(sw.includes('mug-samgukji-v44'));
});

console.log(passed + ' passed');
