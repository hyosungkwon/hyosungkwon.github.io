import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createNewState, normalizeState, STATE_VERSION } from '../src/state.js';
import {
  BASE_MOVE_COOLDOWN_TICKS, BASE_MOVE_COST_GOLD, movePlayerBase,
  playerHomeCastleId, playerTroopTotals, recruitCastleId,
  setRecruitCastle, withdrawAllPlayerUnits,
} from '../src/war.js';

// 거점·징병 도시 전용 테스트 (2026-12-15 복원).
// 거점 = 징병 기본 도시, 징병 도시 = 실제로 풀을
// 쓰는 성. 둘이 몰래 어긋나지 않고, 이동 비용·쿨다운·일괄철수 병력
// 보존이 지켜지는지 본다.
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
  const state = createNewState(data, NOW, 'shu');
  state.gold = 100000;
  state.grain = 100000;
  return state;
}

check('기본 거점은 본거지이고 징병 도시는 거점을 따른다', () => {
  const state = freshState();
  assert.equal(playerHomeCastleId(state, data), 'seongdo');
  assert.equal(recruitCastleId(state, data), 'seongdo');
});

check('징병 도시를 따로 고정하면 거점과 달라도 그 성을 쓴다', () => {
  const state = freshState();
  const result = setRecruitCastle(state, data, 'gangneung');
  assert.equal(result.ok, true);
  assert.equal(result.followsBase, false);
  assert.equal(recruitCastleId(state, data), 'gangneung');
  assert.equal(playerHomeCastleId(state, data), 'seongdo');
  // 고정을 풀면 다시 거점을 따른다.
  const cleared = setRecruitCastle(state, data, null);
  assert.equal(cleared.followsBase, true);
  assert.equal(recruitCastleId(state, data), 'seongdo');
});

check('적 성은 징병 도시로 정할 수 없다', () => {
  const state = freshState();
  const enemy = data.fortresses.find(
    (f) => state.war.castles[f.id].owner !== 'shu');
  const result = setRecruitCastle(state, data, enemy.id);
  assert.equal(result.ok, false);
  assert.equal(recruitCastleId(state, data), 'seongdo');
});

check('거점 이동: 금 비용과 쿨다운, 징병 도시도 따라간다', () => {
  const state = freshState();
  const goldBefore = state.gold;
  const result = movePlayerBase(state, data, 'gangneung');
  assert.equal(result.ok, true);
  assert.equal(state.gold, goldBefore - BASE_MOVE_COST_GOLD);
  assert.equal(playerHomeCastleId(state, data), 'gangneung');
  assert.equal(recruitCastleId(state, data), 'gangneung');
  // 쿨다운 중에는 다시 옮길 수 없다.
  const again = movePlayerBase(state, data, 'hanjung');
  assert.equal(again.ok, false);
  assert.match(again.error, /쿨다운/);
  state.war.tickCount += BASE_MOVE_COOLDOWN_TICKS;
  assert.equal(movePlayerBase(state, data, 'hanjung').ok, true);
  assert.equal(playerHomeCastleId(state, data), 'hanjung');
});

check('거점 이동: 금 부족·적 성·같은 성은 거부된다', () => {
  const state = freshState();
  assert.equal(movePlayerBase(state, data, 'seongdo').ok, false);
  const enemy = data.fortresses.find(
    (f) => state.war.castles[f.id].owner !== 'shu');
  assert.equal(movePlayerBase(state, data, enemy.id).ok, false);
  state.gold = BASE_MOVE_COST_GOLD - 1;
  const poor = movePlayerBase(state, data, 'gangneung');
  assert.equal(poor.ok, false);
  assert.match(poor.error, /부족/);
  assert.equal(playerHomeCastleId(state, data), 'seongdo');
});

check('징병 도시를 고정한 뒤 거점을 옮겨도 고정은 유지된다', () => {
  const state = freshState();
  setRecruitCastle(state, data, 'gangju');
  assert.equal(movePlayerBase(state, data, 'gangneung').ok, true);
  assert.equal(playerHomeCastleId(state, data), 'gangneung');
  assert.equal(recruitCastleId(state, data), 'gangju');
});

check('거점·징병 도시를 잃으면 가장 가까운 내 성으로 복구된다', () => {
  const state = freshState();
  movePlayerBase(state, data, 'gangneung');
  setRecruitCastle(state, data, 'gangju');
  state.war.castles.gangneung.owner = 'wu';
  state.war.castles.gangju.owner = 'wu';
  const home = playerHomeCastleId(state, data);
  assert.equal(state.war.castles[home].owner, 'shu');
  const recruit = recruitCastleId(state, data);
  assert.equal(state.war.castles[recruit].owner, 'shu');
});

check('일괄철수는 병력을 보존하고 부대를 머물던 성에 그대로 둔다', () => {
  const state = freshState();
  state.troops = 500;
  state.reserveTroops = 0;
  const unit = state.units[0];
  state.war.castles.hanjung.attackers.push({
    memberId: 'unit:' + unit.id, name: unit.id, faction: 'shu', troops: 300,
    troopType: unit.troopType, buff: 0, baseBuff: 0, conditionFactor: 0,
    skill: null, stars: 1,
  });
  const before = playerTroopTotals(state, data).total;
  const result = withdrawAllPlayerUnits(state, data);
  assert.equal(result.ok, true);
  assert.equal(result.returned, 300);
  assert.equal(playerTroopTotals(state, data).total, before);
  // 한중은 내 성이므로 거점(성도)으로 끌려가지 않고 한중에 대기한다.
  assert.equal(unit.station, 'hanjung');
  assert.notEqual(unit.station, playerHomeCastleId(state, data));
  // 철수할 부대가 없으면 실패를 알린다.
  assert.equal(withdrawAllPlayerUnits(state, data).ok, false);
});

check('일괄철수는 함락·수비 중인 성마다 부대를 그대로 둔다', () => {
  const state = freshState();
  state.troops = 500;
  state.reserveTroops = 0;
  const first = state.units[0];
  const second = { ...first, id: 'unit-2', station: 'gangneung' };
  state.units.push(second);
  // 양양 수비 중, 강릉 수비 중. 거점은 성도다.
  for (const [unit, castleId, troops] of [
    [first, 'yangyang', 250], [second, 'gangneung', 200],
  ]) {
    state.war.castles[castleId].defenders.push({
      memberId: 'unit:' + unit.id, name: unit.id, faction: 'shu', troops,
      troopType: unit.troopType, buff: 0, baseBuff: 0, conditionFactor: 0,
      skill: null, stars: 1,
    });
  }
  const before = playerTroopTotals(state, data).total;
  const result = withdrawAllPlayerUnits(state, data);
  assert.equal(result.ok, true);
  assert.equal(result.units, 2);
  assert.equal(result.returned, 450);
  assert.equal(playerTroopTotals(state, data).total, before);
  assert.equal(first.station, 'yangyang');
  assert.equal(second.station, 'gangneung');
});

check('옛 세이브 마이그레이션: 거점·징병 도시 기본값이 채워진다', () => {
  const state = freshState();
  const raw = JSON.parse(JSON.stringify(state));
  raw.version = 17;
  delete raw.baseCastleId;
  delete raw.recruitCastleId;
  delete raw.baseMoveCooldownUntilTick;
  const migrated = normalizeState(raw, data, NOW);
  assert.equal(migrated.version, STATE_VERSION);
  assert.equal(playerHomeCastleId(migrated, data), 'seongdo');
  assert.equal(recruitCastleId(migrated, data), 'seongdo');
});

console.log(passed + ' base/recruit-city checks passed');
