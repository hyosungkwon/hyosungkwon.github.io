// 가상 플레이어 5종 점검(2026-12-16) 반영분 회귀 테스트.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  EQUIPMENT_POOL, addGeneralCopy, collectedGeneral, createNewState,
  generalEffectiveStats, normalizeState, settleOffline, starUpGeneral,
} from '../src/state.js';
import { betrayDiplomacy, betrayalWaitTicks } from '../src/strategy.js';
import { traitEffects } from '../src/traits.js';
import {
  dispatchPlayer, ensureResistanceAid, planBulkDispatch, playerTroopTotals,
  setUnitFormation, trainUnit, unitBusyReason,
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
function quietAi(state) {
  for (const member of Object.values(state.war.members)) {
    member.pool = 0;
    member.nextDecisionTick = 999999999;
  }
  for (const castle of Object.values(state.war.castles)) {
    castle.attackers = [];
    castle.defenders = [];
    castle.recruitQueue = 0;
  }
}

check('전략: 증원 행군만 남은 부대는 편성 변경이 막힌다', () => {
  const state = createNewState(data, NOW, 'wu');
  quietAi(state);
  const unit = state.units[0];
  state.war.marches.push({
    id: 'reinforce-test', kind: 'reinforce', unitId: unit.id,
    memberId: 'unit:' + unit.id, faction: 'wu', troops: 120,
    troopType: unit.troopType, from: unit.station, to: unit.station,
  });
  assert.match(unitBusyReason(state, data, unit.id), /증원 120명 이동 중/);
  assert.equal(setUnitFormation(state, data, unit.id, 'charge').ok, false);
  assert.equal(trainUnit(state, data, unit.id).ok, false);
});

check('전략: 협정 직후 배신·단일/일괄 파견이 막히고 2분 뒤 예물 반환', () => {
  const state = createNewState(data, NOW, 'gongsun');
  quietAi(state);
  state.troops = 1000;
  state.grain = 5000;
  state.fame = 10;
  state.war.diplomacy.relations.yuan = {
    status: 'truce', untilTick: 9999,
    acceptedTick: state.war.tickCount, goldBonus: 180,
  };
  assert.equal(betrayalWaitTicks(state, 'yuan'), 24);
  assert.equal(betrayDiplomacy(state, 'yuan').ok, false);
  const before = playerTroopTotals(state, data).total;
  const blocked = dispatchPlayer(state, data, 'nampi', 300, 0, {
    memberId: 'unit:unit-1', unitId: 'unit-1',
    station: state.units[0].station, name: '1부대',
    troopType: state.units[0].troopType, skill: null, stars: 1,
    leadership: 70,
  }, { mode: 'express', targetSize: 300 });
  assert.equal(blocked.ok, false);
  assert.equal(playerTroopTotals(state, data).total, before);
  const unit = state.units[0];
  const plan = planBulkDispatch(state, data, 'nampi', [{
    unitId: unit.id, name: '1부대', troopType: unit.troopType, skill: null,
    station: unit.station, size: 300, buff: 0, selected: true, leadership: 70,
  }], 'express');
  assert.equal(plan.betrayalWaitTicks, 24);
  assert.ok(plan.rows.every((row) => !row.ok));

  state.war.tickCount += 24;
  const goldBefore = state.gold;
  const betrayed = betrayDiplomacy(state, 'yuan');
  assert.equal(betrayed.ok, true);
  assert.equal(state.gold, goldBefore + 450 - 180);
  assert.ok(state.fame < 0, '명성 부채가 남아 패널티가 사라지지 않는다');
});

check('후반: 계속 저항 중 성·병력이 없으면 의병이 채워지고 반복 지급은 제한된다', () => {
  const state = createNewState(data, NOW, 'wu');
  quietAi(state);
  for (const castle of Object.values(state.war.castles)) {
    castle.owner = 'wei';
  }
  state.troops = 0;
  state.reserveTroops = 0;
  state.war.endgame.status = 'resistance';
  state.war.endgame.winner = 'wei';
  const aid = ensureResistanceAid(state, data, [], true);
  assert.equal(aid, 800);
  assert.equal(playerTroopTotals(state, data).total, 800);
  state.troops = 0;
  state.reserveTroops = 0;
  assert.equal(ensureResistanceAid(state, data, [], true), 0);
  state.war.tickCount += 360;
  assert.equal(ensureResistanceAid(state, data, [], true), 800);
});

check('수집: 도감 장수 별 올리기와 복귀 복사본 표시가 구분된다', () => {
  const state = createNewState(data, NOW, 'wu');
  const g = data.generals.find((x) => x.faction === 'wu' && x.unlock === 'recruit');
  const first = addGeneralCopy(state, g);
  assert.equal(first.duplicate, false);
  assert.equal(first.collectedBefore, false);
  assert.equal(collectedGeneral(state, g.id), true);
  // 새 판처럼 이번 판 기록만 비우면 도감은 남는다.
  state.roster = state.roster.filter((r) => r.id !== g.id);
  const returned = addGeneralCopy(state, g);
  assert.equal(returned.duplicate, false);
  assert.equal(returned.collectedBefore, true);
  assert.equal(returned.copies, 2);
  const starred = starUpGeneral(state, data, 'account:' + g.id);
  assert.equal(starred.ok, true);
  assert.equal(starred.stars, 2);
  const stats = generalEffectiveStats(state, 'account:' + g.id);
  assert.equal(stats.force, g.stats.force + 2);
});

check('수집: 철검 포함 장비 25종이라 돌파 복사본 경로가 있다', () => {
  assert.equal(EQUIPMENT_POOL.length, 25);
  assert.ok(EQUIPMENT_POOL.some((item) => item.id === 'eq-iron-sword'));
  assert.equal(EQUIPMENT_POOL.filter((item) => item.rarity === 'common').length, 7);
});

check('군주 특성: 계승 선택은 관직에 다시 올라야 활성화된다', () => {
  const state = createNewState(data, NOW, 'wu');
  state.rulerTraits.selected = ['swift-march'];
  state.rank = 0;
  let effects = traitEffects(state);
  assert.equal(effects.selectedCount, 1);
  assert.equal(effects.activeCount, 0);
  assert.equal(effects.marchSpeedMultiplier, 1);
  state.rank = 7;
  effects = traitEffects(state);
  assert.equal(effects.activeCount, 1);
  assert.ok(effects.marchSpeedMultiplier > 1);
});

check('방치: 오프라인 소수점이 이월되고 정규화가 새 필드를 보존한다', () => {
  const state = createNewState(data, NOW, 'wu');
  state.lastSeen = NOW;
  state.clockMaxSeen = NOW;
  state.offlineCarry = { gold: 0.9, grain: 0.9 };
  const summary = settleOffline(state, NOW + 1000);
  assert.ok(summary === null || summary.gold >= 0);
  assert.ok(state.offlineCarry.gold >= 0 && state.offlineCarry.gold < 1);
  assert.ok(state.offlineCarry.grain >= 0 && state.offlineCarry.grain < 1);
  const normalized = normalizeState(JSON.parse(JSON.stringify(state)), data, NOW + 2000);
  assert.ok(normalized.offlineCarry);
  assert.ok(normalized.clockMaxSeen >= NOW);
  assert.equal(typeof normalized.uxProgress.targetSelected, 'boolean');
});

check('UI 문구: 도감·개별 확률·협정 대기·부분 징병 안내가 있다', () => {
  const ui = readFileSync(new URL('../src/ui.js', import.meta.url), 'utf8');
  assert.ok(ui.includes('장수 도감'));
  assert.ok(ui.includes('개별 확률'));
  assert.ok(ui.includes('건업 해금 장수가 풀에 들어와'));
  assert.ok(ui.includes('betrayalWaitTicks'));
  assert.ok(ui.includes('금·군량만큼'));
  assert.ok(ui.includes("recordStrategyAction('free')"));
  const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const cacheVersion = index.match(/styles\.css\?v=(\d+)/)[1];
  assert.ok(Number(cacheVersion) >= 37);
  assert.ok(index.includes('src/main.js?v=' + cacheVersion));
  assert.ok(sw.includes('mug-samgukji-v' + cacheVersion));
});

console.log('virtual-players: ' + passed + ' checks passed');
