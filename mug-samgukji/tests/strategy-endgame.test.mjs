import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { formationMultiplier, FORMATIONS } from '../src/combat.js';
import { createNewState, normalizeState, STATE_VERSION } from '../src/state.js';
import {
  chooseEndgame, difficultyProfile, dispatchPlayer, endgameStatus,
  marchPlan, playerTroopTotals, setCastleStance, setUnitFormation,
  settleWar, updateEndgame,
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

function setOwners(state, faction, count) {
  data.fortresses.forEach((f, i) => {
    state.war.castles[f.id].owner = i < count ? faction : 'wei';
    if (faction === 'wei' && i >= count) state.war.castles[f.id].owner = 'shu';
  });
}

check('STATE_VERSION 23 마이그레이션: 태세·진형·캠페인 기본값', () => {
  assert.equal(STATE_VERSION, 23);
  const state = createNewState(data, NOW, 'wu');
  const raw = JSON.parse(JSON.stringify(state));
  raw.version = 20;
  delete raw.campaign;
  delete raw.units[0].formation;
  for (const castle of Object.values(raw.war.castles)) delete castle.stance;
  delete raw.war.endgame;
  const loaded = normalizeState(raw, data, NOW + 1000);
  assert.equal(loaded.version, 23);
  assert.deepEqual(loaded.campaign.number, 1);
  assert.equal(loaded.campaign.challengeLevel, 0);
  assert.equal(loaded.units[0].formation, 'balanced');
  assert.ok(loaded.war.castles.geoneop.stance);
  assert.equal(loaded.war.endgame.status, 'none');
});

check('성 운영 태세: 내 성만 변경하고 풀 회복·대기열에 반영된다', () => {
  const state = createNewState(data, NOW, 'wu');
  quietAi(state);
  const home = data.fortresses.find(
    (f) => state.war.castles[f.id].owner === 'wu');
  const enemy = data.fortresses.find(
    (f) => state.war.castles[f.id].owner !== 'wu');
  assert.equal(setCastleStance(state, data, enemy.id, 'fortress').ok, false);
  assert.equal(setCastleStance(state, data, home.id, 'recruit').ok, true);
  assert.equal(state.war.castles[home.id].stance, 'recruit');

  const castle = state.war.castles[home.id];
  castle.recruitPool = 0;
  state.troops = 0;
  castle.recruitQueue = 100;
  settleWar(state, data, state.war.lastTickAt + 5000, 8 * 3600, () => 0.5);
  assert.ok(castle.recruitPool > 0);
  assert.ok(state.troops >= 31, '징병 태세 대기열 +25% 반영');
});

check('부대 진형: 배율·행군 속도·파견 스냅샷·집결 중 변경 금지', () => {
  assert.equal(Object.keys(FORMATIONS).length, 4);
  assert.equal(formationMultiplier('assault', 'attack'), 1.10);
  assert.equal(formationMultiplier('assault', 'defense'), 0.92);
  assert.equal(formationMultiplier('shield', 'defense'), 1.10);
  const state = createNewState(data, NOW, 'wu');
  quietAi(state);
  state.troops = 1000;
  state.grain = 5000;
  assert.equal(setUnitFormation(state, data, 'unit-1', 'maneuver').ok, true);
  const target = data.fortresses.find((f) =>
    state.war.castles[f.id].owner !== 'wu' &&
    marchPlan(state, data, 'wu', state.units[0].station, f.id,
      state.units[0].troopType, 'maneuver'));
  assert.ok(target);
  const slow = marchPlan(state, data, 'wu', state.units[0].station, target.id,
    state.units[0].troopType, 'balanced');
  const fast = marchPlan(state, data, 'wu', state.units[0].station, target.id,
    state.units[0].troopType, 'maneuver');
  assert.ok(fast.expressTicks <= slow.expressTicks);
  const result = dispatchPlayer(state, data, target.id, 300, 0, {
    memberId: 'unit:unit-1', unitId: 'unit-1', station: state.units[0].station,
    name: '1부대', troopType: state.units[0].troopType,
    formation: 'maneuver', skill: null, stars: 1, leadership: 70,
  }, { mode: 'express', targetSize: 300 });
  assert.equal(result.ok, true);
  assert.equal(state.war.marches[0].formation, 'maneuver');
  assert.equal(setUnitFormation(state, data, 'unit-1', 'shield').ok, false);
});

check('연합 견제: 35성 선두를 표시하고 약한 성을 타겟으로 잡는다', () => {
  const state = createNewState(data, NOW, 'wu');
  quietAi(state);
  setOwners(state, 'wei', 35);
  const events = [];
  updateEndgame(state, data, events, false);
  const status = endgameStatus(state, data);
  assert.equal(status.pressureActive, true);
  assert.equal(status.endgame.pressureFaction, 'wei');
  assert.ok(events.some((e) => e.type === 'banner'));
  const targets = Object.values(state.war.factionTargets).filter(Boolean);
  assert.ok(targets.some((id) => state.war.castles[id].owner === 'wei'));
});

check('플레이어 천하통일: 보상·기록·계속 통치·배당', () => {
  const state = createNewState(data, NOW, 'wu');
  quietAi(state);
  setOwners(state, 'wu', 43);
  const gold = state.gold;
  const gems = state.gems;
  const events = [];
  updateEndgame(state, data, events, false);
  assert.equal(state.war.endgame.status, 'pending');
  assert.equal(state.war.unified, true);
  assert.equal(state.gold, gold + 50000);
  assert.equal(state.gems, gems + 100);
  assert.equal(state.meta.unificationHistory.length, 1);
  assert.equal(state.meta.stats.unifications, 1);
  assert.equal(chooseEndgame(state, data, 'continue', NOW).ok, true);
  assert.equal(state.war.endgame.status, 'ruling');
  state.war.tickCount += 1440;
  updateEndgame(state, data, [], true);
  assert.equal(state.gold, gold + 55000);
  assert.equal(state.gems, gems + 105);
});

check('새 판·도전 재시작: 판 성장 초기화·계정 유지·세이브 무결성', () => {
  const state = createNewState(data, NOW, 'wu');
  quietAi(state);
  setOwners(state, 'wu', 43);
  updateEndgame(state, data, [], true);
  chooseEndgame(state, data, 'continue', NOW);
  state.troops = 500;
  state.reserveTroops = 0;
  const home = state.units[0].station;
  state.war.castles[home].defenders.push({
    memberId: 'unit:unit-1', name: '1부대', faction: 'wu', troops: 250,
    troopType: 'infantry', buff: 0, formation: 'shield',
  });
  state.war.marches.push({
    id: 'm1', kind: 'reinforce', unitId: 'unit-1', troops: 50,
    to: home, arriveAtTick: state.war.tickCount + 10,
  });
  const result = chooseEndgame(state, data, 'challenge', NOW + 1000);
  assert.equal(result.ok, true);
  assert.equal(state.campaign.number, 2);
  assert.equal(state.campaign.challengeLevel, 1);
  // 판 성장 초기화: 병력 700·금 6,000·관직·명성 0부터 다시 시작한다.
  assert.equal(playerTroopTotals(state, data).total, 700);
  assert.equal(state.gold, 6000);
  assert.equal(state.rank, 0);
  assert.equal(state.fame, 0);
  assert.equal(state.war.endgame.status, 'none');
  assert.ok(Object.values(state.war.castles)
    .some((c) => c.owner !== 'wu'));
  assert.ok(difficultyProfile(state).warRewardMultiplier > 1);
  const loaded = normalizeState(
    JSON.parse(JSON.stringify(state)), data, NOW + 2000);
  assert.equal(loaded.campaign.challengeLevel, 1);
  assert.equal(loaded.meta.unificationHistory[0].choice, 'challenge');
});

check('AI 천하통일: 계속 저항과 난이도 낮춰 재도전', () => {
  const state = createNewState(data, NOW, 'wu');
  quietAi(state);
  state.campaign.challengeLevel = 2;
  setOwners(state, 'wei', 43);
  updateEndgame(state, data, [], false);
  assert.equal(state.war.endgame.status, 'pending');
  assert.equal(state.war.endgame.winner, 'wei');
  assert.equal(chooseEndgame(state, data, 'continue', NOW).ok, true);
  assert.equal(state.war.endgame.status, 'resistance');
  assert.equal(chooseEndgame(state, data, 'challenge', NOW).ok, true);
  assert.equal(state.campaign.challengeLevel, 1);
  assert.equal(state.campaign.number, 2);
});

check('통일 도달 가능성: 압도 병력으로 마지막 성 점령 후 선택지', () => {
  const state = createNewState(data, NOW, 'wu');
  quietAi(state);
  setOwners(state, 'wu', 42);
  const last = data.fortresses[42];
  const castle = state.war.castles[last.id];
  castle.owner = 'wei';
  castle.garrison = 1;
  castle.defenders = [];
  castle.attackers = [{
    memberId: 'unit:unit-1', name: '1부대', faction: 'wu', troops: 5000,
    troopType: 'cavalry', buff: 1, baseBuff: 1, conditionFactor: 0,
    skill: null, stars: 1, formation: 'assault',
  }];
  settleWar(state, data, state.war.lastTickAt + 5000, 8 * 3600, () => 0.5);
  assert.equal(castle.owner, 'wu');
  assert.equal(state.war.endgame.status, 'pending');
  assert.equal(chooseEndgame(state, data, 'new-campaign', NOW).ok, true);
  assert.equal(state.campaign.number, 2);
});

console.log('strategy-endgame: ' + passed + ' checks passed');
