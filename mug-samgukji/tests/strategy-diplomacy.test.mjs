import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createNewState, normalizeState } from '../src/state.js';
import {
  activePactWith, ambushPowerMultiplier, betrayDiplomacy, castleTerrain,
  cleanupDiplomacy, DIPLOMACY_OFFER_MS, diplomacyAttackMultiplier,
  executeBattleTactic, isNonAggressionActive, maybeCreateDiplomacyOffer,
  respondDiplomacyOffer, tacticCooldownRemaining, terrainTroopMultiplier,
  terrainWallMultiplier,
} from '../src/strategy.js';
import { playerTroopTotals, settleWar } from '../src/war.js';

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

check('성 특성(관문·수로·산성·평원)이 지형별 보정을 반환한다', () => {
  assert.equal(castleTerrain('hapbi').id, 'gate');
  assert.ok(terrainWallMultiplier('hapbi') < 1);
  assert.equal(castleTerrain('geoneop').id, 'river');
  assert.ok(terrainTroopMultiplier('geoneop', 'archer') > 1);
  assert.ok(terrainTroopMultiplier('geoneop', 'cavalry') < 1);
  assert.equal(castleTerrain('seongdo').id, 'mountain');
  assert.ok(terrainTroopMultiplier('seongdo', 'infantry') > 1);
  assert.equal(castleTerrain('suchun').id, 'plain');
  assert.ok(terrainTroopMultiplier('suchun', 'cavalry') > 1);
  assert.equal(terrainTroopMultiplier('suchun', 'infantry'), 1);
});

check('외교 30초 제안: 수락·거절·만료·배신이 정상 동작한다', () => {
  const state = createNewState(data, NOW, 'wu');
  const offer = maybeCreateDiplomacyOffer(state, data, NOW, () => 0.1, true);
  assert.ok(offer);
  assert.equal(offer.kind, 'truce');
  assert.equal(offer.expiresAt, NOW + DIPLOMACY_OFFER_MS);

  // 30초 지나면 자동 만료
  cleanupDiplomacy(state, NOW + DIPLOMACY_OFFER_MS + 1);
  assert.equal(state.war.diplomacy.offer, null);

  // 동맹 제안 수락
  const allyOffer = maybeCreateDiplomacyOffer(state, data, NOW + 360000, () => 0.9, true);
  assert.ok(allyOffer);
  assert.equal(allyOffer.kind, 'ally');
  const accepted = respondDiplomacyOffer(state, 'accept', NOW + 365000, data);
  assert.equal(accepted.ok, true);
  assert.equal(isNonAggressionActive(state, allyOffer.faction), true);
  assert.ok(activePactWith(state, allyOffer.faction));
  assert.ok(diplomacyAttackMultiplier(state, 'wei') >= 1);

  // 수락 직후 배신은 2분 유지 규칙으로 막힌다.
  assert.equal(betrayDiplomacy(state, allyOffer.faction).ok, false);
  state.war.tickCount += 24;
  // 배신 시 협정 파기 + 금/사기 획득 + 명성 감소
  const goldBefore = state.gold;
  const betrayed = betrayDiplomacy(state, allyOffer.faction);
  assert.equal(betrayed.ok, true);
  assert.equal(isNonAggressionActive(state, allyOffer.faction), false);
  assert.ok(state.gold > goldBefore);

  // 거절 시 명성 획득
  const offer2 = maybeCreateDiplomacyOffer(state, data, NOW + 720000, () => 0.1, true);
  assert.ok(offer2);
  const fameBefore = state.fame;
  const rejected = respondDiplomacyOffer(state, 'reject', NOW + 721000, data);
  assert.equal(rejected.ok, true);
  assert.ok(state.fame > fameBefore);
});

check('야습·기습 매복 전술과 쿨다운이 병력 회계를 깨지 않고 동작한다', () => {
  const state = createNewState(data, NOW, 'wu');
  state.gold = 2000;
  state.grain = 2000;
  const castle = state.war.castles.suchun;
  castle.garrison = 1000;
  castle.attackers = [{
    memberId: 'unit:unit-1', name: '1부대', faction: 'wu', troops: 300,
    troopType: 'infantry', buff: 0, baseBuff: 0, conditionFactor: 0, skill: null,
  }];
  const totalBefore = playerTroopTotals(state, data).total;
  const raid = executeBattleTactic(state, data, 'suchun', 'night-raid', () => 0.8);
  assert.equal(raid.ok, true);
  assert.equal(raid.success, true);
  assert.ok(raid.inflicted > 0);
  assert.equal(castle.garrison, 1000 - raid.inflicted);
  assert.equal(playerTroopTotals(state, data).total, totalBefore);
  assert.ok(tacticCooldownRemaining(state, 'suchun') > 0);
  assert.equal(executeBattleTactic(state, data, 'suchun', 'ambush').ok, false);

  // 쿨다운 경과 후에도 공격 중에는 기습 매복(수비 전용)을 쓸 수 없다.
  state.war.tickCount += 30;
  const ambushAttack = executeBattleTactic(state, data, 'suchun', 'ambush');
  assert.equal(ambushAttack.ok, false);
  assert.match(ambushAttack.error, /수비 중일 때만/);
  // 수비로 전환하면 기습 매복 발동, 야습(공격 전용)은 막힌다.
  castle.defenders = castle.attackers;
  castle.attackers = [{
    memberId: 'enemy-1', name: '적 부대', faction: 'wei', troops: 200,
    troopType: 'infantry', buff: 0, baseBuff: 0, conditionFactor: 0, skill: null,
  }];
  assert.equal(executeBattleTactic(state, data, 'suchun', 'night-raid').ok, false);
  const ambush = executeBattleTactic(state, data, 'suchun', 'ambush');
  assert.equal(ambush.ok, true);
  assert.ok(ambushPowerMultiplier(state, 'suchun') > 1);
  assert.equal(playerTroopTotals(state, data).total, totalBefore);
});

check('외교·전술 상태가 세이브 정규화를 거쳐 보존되고 장기 결산도 안전하다', () => {
  const state = createNewState(data, NOW, 'shu');
  const offer = maybeCreateDiplomacyOffer(state, data, NOW, () => 0.2, true);
  assert.ok(offer);
  respondDiplomacyOffer(state, 'accept', NOW + 1000);
  const reloaded = normalizeState(JSON.parse(JSON.stringify(state)), data, NOW + 2000);
  assert.equal(isNonAggressionActive(reloaded, offer.faction), true);
  const res = settleWar(reloaded, data, NOW + 60 * 1000, 60);
  assert.ok(res.ticks > 0);
});

console.log(passed + ' strategy/diplomacy checks passed');
