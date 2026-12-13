import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createNewState, normalizeState, STATE_VERSION } from '../src/state.js';
import {
  dispatchBulk, dispatchPlayer, isPlayerContingent, planBulkDispatch,
  playerHomeCastleId, playerTroopTotals, reinforcementPlan, settleWar,
  unitCurrentTroops, unitDeployment, unitMarch, unitReinforcements,
  unitTroopCap, withdrawPlayerUnit,
} from '../src/war.js';
import { troopCap } from '../src/economy.js';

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

function freshState(rank = 4) {
  const state = createNewState(data, NOW, 'shu');
  state.gold = 100000;
  state.grain = 100000;
  state.troops = 1740;
  state.reserveTroops = 0;
  state.facilities.barracks = 2; // 상한 1500 + 군주 없음
  state.rank = rank;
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
  return playerTroopTotals(state, data).total;
}

function ticks(state, count) {
  for (let i = 0; i < count; i += 1) {
    state.war.lastTickAt -= 5000;
    settleWar(state, data, state.war.lastTickAt + 5000, 5);
  }
}

function dispatch(state, unit, castleId, amount, leadership = 66, mode = 'express') {
  return dispatchPlayer(state, data, castleId, amount, 0, {
    memberId: 'unit:' + unit.id,
    unitId: unit.id,
    station: unit.station,
    name: unit.id,
    troopType: unit.troopType,
    skill: null,
    leadership,
  }, { mode, targetSize: unit.size });
}

check('부대 상한은 관직과 장수 통솔로 늘어난다', () => {
  const state = freshState(0);
  assert.equal(unitTroopCap(state, 70), 480); // 종사·통솔 70
  state.rank = 4;
  assert.equal(unitTroopCap(state, 66), 860); // 자사·황충
  state.rank = 7;
  assert.equal(unitTroopCap(state, 82), 1230); // 주군·순욱
});

check('편성·파견이 부대 상한을 넘지 않는다', () => {
  const state = freshState(4);
  const unit = state.units[0];
  unit.station = 'yangyang';
  unit.size = 5000;
  const before = playerTotal(state);
  const result = dispatch(state, unit, 'wan', 5000, 66);
  assert.equal(result.ok, true);
  assert.equal(result.troops, 860, '상한까지만 나간다');
  assert.equal(playerTotal(state), before);
  const again = dispatch(state, unit, 'wan', 100, 66);
  assert.equal(again.ok, false, '행군 중에는 추가 파견 불가');
});

check('집결한 부대 충원은 이동 시간 뒤에 합류하고 도착 전 전투력 제외', () => {
  const state = freshState(4);
  const unit = state.units[0];
  unit.station = 'yangyang';
  unit.size = 600;
  state.war.castles.wan.garrison = 200;
  assert.equal(dispatch(state, unit, 'wan', 300, 66).ok, true);
  ticks(state, 3); // 양양→완 궁병 15초
  const deployedBefore = unitCurrentTroops(state, data, unit.id).deployed;
  assert.ok(deployedBefore > 0 && deployedBefore <= 300);
  const totalBefore = playerTotal(state);
  const plan = reinforcementPlan(state, data, 'shu', 'wan', unit.troopType);
  assert.ok(plan.ticks >= 2, '충원은 최소 1칸 이동 시간이 걸린다');
  const result = dispatch(state, unit, 'wan', 300, 66);
  assert.equal(result.ok, true);
  assert.equal(result.reinforce, true);
  assert.equal(result.arriveTicks, plan.ticks);
  // 도착 전: 집결 병력은 그대로, 충원은 행군으로만 잡힌다.
  const current = unitCurrentTroops(state, data, unit.id);
  assert.equal(current.deployed, deployedBefore);
  assert.equal(current.reinforcing, 300);
  assert.equal(unitMarch(state, unit.id), null, '본대 행군이 아니다');
  assert.equal(unitReinforcements(state, unit.id).length, 1);
  const deployment = unitDeployment(state, data, unit.id);
  assert.equal(deployment.kind, 'attacking');
  assert.equal(deployment.reinforcing, 300);
  assert.equal(playerTotal(state), totalBefore);
  ticks(state, plan.ticks);
  const after = unitCurrentTroops(state, data, unit.id);
  assert.equal(after.reinforcing, 0);
  assert.ok(after.deployed > deployedBefore, '도착 뒤에야 집결 병력이 는다');
  assert.ok(after.deployed <= 860, '부대 상한을 넘지 않는다');
});

check('충원 합계가 부대 상한에 닿으면 더 보낼 수 없다', () => {
  const state = freshState(4);
  const unit = state.units[0];
  unit.station = 'yangyang';
  unit.size = 860;
  state.war.castles.wan.garrison = 5000;
  assert.equal(dispatch(state, unit, 'wan', 800, 66).ok, true);
  ticks(state, 3);
  const current = unitCurrentTroops(state, data, unit.id);
  const room = 860 - current.total;
  const fill = dispatch(state, unit, 'wan', 300, 66);
  assert.equal(fill.ok, true);
  assert.equal(fill.troops, room, '상한까지만 충원된다');
  const over = dispatch(state, unit, 'wan', 100, 66);
  assert.equal(over.ok, false);
  assert.match(over.error, /편성 목표 860명/);
});

check('철수하면 오던 충원도 함께 돌아오고 총병력 불변', () => {
  const state = freshState(4);
  const unit = state.units[0];
  unit.station = 'yangyang';
  unit.size = 500;
  state.war.castles.wan.garrison = 5000;
  const before = playerTotal(state);
  assert.equal(dispatch(state, unit, 'wan', 300, 66).ok, true);
  ticks(state, 3);
  // 전투 손실을 제거해 회계만 본다.
  const castle = state.war.castles.wan;
  castle.attackers = castle.attackers.filter((c) => !isPlayerContingent(c));
  castle.attackers.push({
    memberId: 'unit:' + unit.id, name: unit.id, faction: 'shu', troops: 300,
    troopType: unit.troopType, buff: 0, baseBuff: 0, conditionFactor: 0,
    skill: null, stars: 1,
  });
  const restoredTotal = playerTotal(state);
  assert.equal(dispatch(state, unit, 'wan', 200, 66).ok, true);
  assert.equal(playerTotal(state), restoredTotal);
  const result = withdrawPlayerUnit(state, data, 'wan', unit.id);
  assert.equal(result.ok, true);
  assert.equal(result.returned, 500, '집결 300 + 충원 200이 함께 돌아온다');
  assert.equal(unitReinforcements(state, unit.id).length, 0);
  assert.equal(playerTotal(state), restoredTotal);
  assert.ok(state.troops <= troopCap(state), '대기 병력은 상한을 넘지 않는다');
});

check('상한 초과 복귀는 예비 병력이 되고 파견하면 자동 충원된다', () => {
  const state = freshState(4);
  const unit = state.units[0];
  unit.station = 'seongdo';
  unit.size = 300;
  state.troops = troopCap(state);
  const before = playerTotal(state);
  const first = dispatch(state, unit, 'seongdo', 300, 66);
  assert.equal(first.ok, true);
  assert.equal(first.reinforce, true, '머문 성도 증원 행군이다');
  assert.equal(unitCurrentTroops(state, data, unit.id).deployed, 0,
    '도착 전에는 집결 병력이 아니다');
  ticks(state, first.arriveTicks);
  const deployed = unitCurrentTroops(state, data, unit.id).deployed;
  assert.ok(deployed > 0 && deployed <= 300, '도착 뒤에야 집결한다');
  // 비전투 귀환분을 되돌려 예비 병력 회계만 본다.
  const castle = state.war.castles.seongdo;
  castle.defenders = castle.defenders.filter((c) => !isPlayerContingent(c));
  castle.defenders.push({
    memberId: 'unit:' + unit.id, name: unit.id, faction: 'shu', troops: 300,
    troopType: unit.troopType, buff: 0, baseBuff: 0, conditionFactor: 0,
    skill: null, stars: 1,
  });
  state.troops = troopCap(state); // 부재 중 징병으로 다시 찬 상황
  const totalWithRecruits = playerTotal(state);
  assert.equal(withdrawPlayerUnit(state, data, 'seongdo', unit.id).ok, true);
  assert.equal(state.troops, troopCap(state));
  assert.equal(state.reserveTroops, 300);
  assert.equal(playerTotal(state), totalWithRecruits);
  // 예비 병력이 있어도 파견은 가능하고, 빠진 대기 병력이 예비로 채워진다.
  const again = dispatch(state, unit, 'seongdo', 300, 66);
  assert.equal(again.ok, true);
  assert.equal(state.troops, troopCap(state));
  assert.equal(state.reserveTroops, 0);
  assert.ok(before > 0);
});

check('일괄 파견도 부대 상한과 충원 도착 시간을 지킨다', () => {
  const state = freshState(4);
  const unit = state.units[0];
  unit.station = 'yangyang';
  unit.size = 860;
  state.war.castles.wan.garrison = 5000;
  assert.equal(dispatch(state, unit, 'wan', 800, 66).ok, true);
  ticks(state, 3);
  const entries = [{
    unitId: unit.id, name: unit.id, troopType: unit.troopType, skill: null,
    station: unit.station, size: 860, buff: 0, selected: true, leadership: 66,
  }];
  const plan = planBulkDispatch(state, data, 'wan', entries, 'rally');
  const row = plan.rows[0];
  assert.equal(row.reinforce, true);
  assert.equal(row.unitCap, 860);
  assert.ok(row.troops <= 860 - row.currentTroops);
  assert.ok(row.arriveTicks >= 2, '충원은 집결 진격이어도 이동 시간이 걸린다');
  const before = playerTotal(state);
  const result = dispatchBulk(state, data, 'wan', entries, 'rally');
  assert.equal(result.ok, true);
  assert.equal(playerTotal(state), before);
  assert.equal(unitReinforcements(state, unit.id).length, 1);
});

check('내 거점은 본거지가 내 성이면 그곳, 잃으면 가장 가까운 내 성', () => {
  const state = freshState(4);
  assert.equal(playerHomeCastleId(state, data), 'seongdo');
  state.war.castles.seongdo.owner = 'wei';
  const home = playerHomeCastleId(state, data);
  assert.notEqual(home, 'seongdo');
  assert.equal(state.war.castles[home].owner, 'shu');
});

check('마이그레이션: 상한 초과 보유와 편성 병력이 정리된다', () => {
  const state = freshState(4);
  state.troops = 2056;
  state.reserveTroops = 0;
  state.units[0].size = 4500;
  const loaded = normalizeState(JSON.parse(JSON.stringify(state)), data, NOW);
  assert.equal(loaded.version, STATE_VERSION);
  assert.equal(loaded.troops, troopCap(loaded));
  assert.equal(loaded.reserveTroops, 2056 - troopCap(loaded));
  assert.ok(loaded.units[0].size <= unitTroopCap(loaded, 66 + 0) + 200);
  assert.equal(loaded.troops + loaded.reserveTroops, 2056);
});

check('무개입 장기 시뮬레이션에서 병력 회계가 깨지지 않는다', () => {
  const state = createNewState(data, NOW, 'shu');
  state.troops = 700;
  for (let day = 0; day < 3; day += 1) {
    for (let i = 0; i < 17280; i += 1) {
      state.war.lastTickAt -= 5000;
      settleWar(state, data, state.war.lastTickAt + 5000, 5);
    }
    const totals = playerTroopTotals(state, data);
    assert.ok(state.troops <= troopCap(state),
      '대기 병력이 상한을 크게 넘지 않는다');
    assert.ok(totals.total >= 0 && Number.isFinite(totals.total));
    const owners = new Set(Object.values(state.war.castles).map((c) => c.owner));
    assert.ok(owners.size >= 2, '세력이 전멸하지 않는다');
  }
});

console.log(passed + ' unit cap/reinforcement checks passed');
