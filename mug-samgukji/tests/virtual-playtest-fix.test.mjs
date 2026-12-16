import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createNewState, normalizeState } from '../src/state.js';
import {
  activePactWith, diplomacySummonWaitMs, DIPLOMACY_INTERVAL_MS,
  executeBattleTactic, maybeCreateDiplomacyOffer, respondDiplomacyOffer,
} from '../src/strategy.js';
import {
  chooseEndgame, dispatchPlayer, marchPlan, movePlayerBase,
  playerTroopTotals, restUnit, settleWar, trainUnit, updateEndgame,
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

check('외교 파밍 차단: 소환(force)도 6분 간격을 우회하지 못한다', () => {
  const state = createNewState(data, NOW, 'wu');
  const offer = maybeCreateDiplomacyOffer(state, data, NOW, () => 0.1, true);
  assert.ok(offer);
  const rejected = respondDiplomacyOffer(state, 'reject', NOW + 1000, data);
  assert.equal(rejected.ok, true);
  // 거절 직후 소환해도 새 제안이 오지 않는다 (명성 파밍 차단).
  assert.equal(
    maybeCreateDiplomacyOffer(state, data, NOW + 2000, () => 0.1, true), null);
  assert.ok(diplomacySummonWaitMs(state, NOW + 2000) > 0);
  const later = maybeCreateDiplomacyOffer(
    state, data, NOW + DIPLOMACY_INTERVAL_MS, () => 0.1, true);
  assert.ok(later, '6분이 지나면 다시 제안이 온다');
});

check('협정 체결 시 상대 AI 행군·공격 부대가 철수하고 병력이 풀로 돌아간다', () => {
  const state = createNewState(data, NOW, 'wu');
  quietAi(state);
  const offer = maybeCreateDiplomacyOffer(state, data, NOW, () => 0.9, true);
  assert.ok(offer);
  const enemy = data.members.find((m) => m.faction === offer.faction);
  const home = state.units[0].station;
  state.war.aiMarches.push({
    id: 'ai-1', kind: 'march', ai: true, unitId: null, memberId: enemy.id,
    name: enemy.name + ' 부대', faction: offer.faction, troops: 200,
    troopType: enemy.troopType, buff: 0, from: home, to: home,
    path: [home, home], mode: 'express', phase: 'march', leg: 2,
    legPath: [home, home], legStartTick: 0, legEndTick: 9,
    departAtTick: 0, rallyDepartAtTick: 0, arriveAtTick: 9,
  });
  state.war.castles[home].attackers.push({
    memberId: enemy.id, name: enemy.name + ' 부대', faction: offer.faction,
    troops: 150, troopType: enemy.troopType, buff: 0,
  });
  const accepted = respondDiplomacyOffer(state, 'accept', NOW + 1000, data);
  assert.equal(accepted.ok, true);
  assert.equal(accepted.withdrawn, 350);
  assert.equal(state.war.aiMarches.length, 0);
  assert.equal(state.war.castles[home].attackers.length, 0);
  assert.equal(state.war.members[enemy.id].pool, 350);
  assert.ok(activePactWith(state, offer.faction));
});

check('협정 상대 성 파견은 배신 처리(협정 파기·패널티·배너)된다', () => {
  const state = createNewState(data, NOW, 'gongsun');
  quietAi(state);
  state.troops = 1000;
  state.grain = 5000;
  state.fame = 100;
  // 북평(공손찬)에서 행군 가능한 남피(원소)와 휴전 체결.
  state.war.diplomacy.relations.yuan = { status: 'truce', untilTick: 9999, acceptedTick: -100, goldBonus: 0 };
  const goldBefore = state.gold;
  const result = dispatchPlayer(state, data, 'nampi', 300, 0, {
    memberId: 'unit:unit-1', unitId: 'unit-1',
    station: state.units[0].station, name: '1부대',
    troopType: state.units[0].troopType, skill: null, stars: 1,
    leadership: 70,
  }, { mode: 'express', targetSize: 300 });
  assert.equal(result.ok, true);
  assert.ok(result.betrayal && result.betrayal.ok);
  assert.equal(activePactWith(state, 'yuan'), null, '협정이 파기된다');
  assert.equal(state.fame, 60, '명성 -40');
  assert.equal(state.gold, goldBefore + 450, '배신 금 +450');
  assert.ok(result.events.some((e) => e.type === 'banner' &&
    e.text.includes('협정 파기')));
});

check('기습은 교전 중일 때만 발동하고 자원을 소모하지 않는다', () => {
  const state = createNewState(data, NOW, 'wu');
  state.gold = 2000;
  state.grain = 2000;
  const home = state.units[0].station;
  state.war.castles[home].defenders.push({
    memberId: 'unit:unit-1', name: '1부대', faction: 'wu', troops: 300,
    troopType: 'infantry', buff: 0,
  });
  const blocked = executeBattleTactic(state, data, home, 'ambush');
  assert.equal(blocked.ok, false);
  assert.match(blocked.error, /매복할 적 공격군/);
  assert.equal(state.gold, 2000);
  assert.equal(state.grain, 2000);
  // 적이 오면 발동한다.
  state.war.castles[home].attackers.push({
    memberId: 'enemy-1', name: '적 부대', faction: 'wei', troops: 200,
    troopType: 'infantry', buff: 0,
  });
  assert.equal(executeBattleTactic(state, data, home, 'ambush').ok, true);
});

check('새 판 쿨다운: 거점 이동·훈련·휴식이 영구 잠기지 않는다', () => {
  const state = createNewState(data, NOW, 'wu');
  quietAi(state);
  setOwners(state, 'wu', 43);
  updateEndgame(state, data, [], true);
  state.war.tickCount = 5000;
  state.baseMoveCooldownUntilTick = 5120;
  state.units[0].nextTrainTick = 5060;
  state.units[0].nextRestTick = 5060;
  state.units[0].restingUntilTick = 5036;
  const result = chooseEndgame(state, data, 'new-campaign', NOW + 1000);
  assert.equal(result.ok, true);
  assert.equal(state.war.tickCount, 0);
  assert.equal(state.baseMoveCooldownUntilTick, 0);
  assert.equal(state.baseMoveCooldownUntil, undefined);
  assert.equal(state.units[0].nextTrainTick, 0);
  assert.equal(state.units[0].nextRestTick, 0);
  assert.equal(state.baseCastleId, 'geoneop');
  // 실제로 거점 이동·훈련·휴식이 가능하다.
  state.gold = 10000;
  assert.equal(movePlayerBase(state, data, 'hapbi').ok, true);
  assert.equal(trainUnit(state, data, 'unit-1').ok, true);
  assert.equal(restUnit(state, data, 'unit-1').ok, true);
});

check('normalizeState가 비정상 쿨다운을 잘라낸다', () => {
  const state = createNewState(data, NOW, 'wu');
  const raw = JSON.parse(JSON.stringify(state));
  raw.war.tickCount = 10;
  raw.baseMoveCooldownUntilTick = 999999;
  raw.units[0].nextTrainTick = 999999;
  raw.units[0].nextRestTick = 999999;
  raw.war.supportCooldownUntilTick = 999999;
  const loaded = normalizeState(raw, data, NOW + 1000);
  assert.ok(loaded.baseMoveCooldownUntilTick <= 10 + 120);
  assert.ok(loaded.units[0].nextTrainTick <= 10 + 60);
  assert.ok(loaded.units[0].nextRestTick <= 10 + 60);
  assert.ok(loaded.war.supportCooldownUntilTick <= 10 + 72);
});

check('천하통일 보상은 캠페인당 1회만 지급된다', () => {
  const state = createNewState(data, NOW, 'wu');
  quietAi(state);
  setOwners(state, 'wu', 43);
  updateEndgame(state, data, [], true);
  const goldAfterFirst = state.gold;
  const gemsAfterFirst = state.gems;
  assert.equal(state.meta.unificationHistory.length, 1);
  // 성 1개를 잃었다가 재통일해도 보상이 다시 나오지 않는다.
  state.war.castles[data.fortresses[0].id].owner = 'wei';
  updateEndgame(state, data, [], true);
  assert.equal(state.war.endgame.status, 'none');
  state.war.castles[data.fortresses[0].id].owner = 'wu';
  updateEndgame(state, data, [], true);
  assert.equal(state.war.endgame.status, 'pending');
  assert.equal(state.gold, goldAfterFirst);
  assert.equal(state.gems, gemsAfterFirst);
  assert.equal(state.meta.unificationHistory.length, 1, '기록도 중복되지 않는다');
  // 새 판에서는 다시 받을 수 있다.
  chooseEndgame(state, data, 'new-campaign', NOW + 1000);
  setOwners(state, 'wu', 43);
  const goldBefore = state.gold;
  updateEndgame(state, data, [], true);
  assert.equal(state.gold, goldBefore + 50000);
});

check('연합 견제 보상은 캠페인당 3회 상한·체감 지급된다', () => {
  // 실제 점령 경로로 회차별 보석 지급(20 → 12 → 상한 후 0)을 확인한다.
  const gemsFor = (claims) => {
    const state = createNewState(data, NOW, 'wu');
    quietAi(state);
    data.fortresses.forEach((f, i) => {
      state.war.castles[f.id].owner = i < 35 ? 'wei' : 'wu';
    });
    updateEndgame(state, data, [], true);
    assert.equal(state.war.endgame.pressureFaction, 'wei');
    state.war.endgame.pressureRewardClaims = claims;
    const target = data.fortresses[0];
    const castle = state.war.castles[target.id];
    castle.garrison = 1;
    castle.attackers = [{
      memberId: 'unit:unit-1', name: '1부대', faction: 'wu', troops: 5000,
      troopType: 'cavalry', buff: 1, baseBuff: 1, conditionFactor: 0,
      skill: null, stars: 1, formation: 'assault',
    }];
    const gems = state.gems;
    settleWar(state, data, state.war.lastTickAt + 5000, 8 * 3600, () => 0.5);
    assert.equal(castle.owner, 'wu');
    return state.gems - gems;
  };
  assert.equal(gemsFor(0), 20);
  assert.equal(gemsFor(1), 12);
  assert.equal(gemsFor(3), 0, '상한 3회 이후에는 지급되지 않는다');
});

check('추천 성은 선택 부대 출발지에서 행군 가능한 성만 고른다', () => {
  const state = createNewState(data, NOW, 'gongsun');
  // 북평 출발: 복양은 고립 영지(평원) 이웃이라 닿을 수 없고 남피는 닿는다.
  assert.equal(marchPlan(state, data, 'gongsun', 'bukpyeong', 'bokyang',
    state.units[0].troopType), null);
  assert.ok(marchPlan(state, data, 'gongsun', 'bukpyeong', 'nampi',
    state.units[0].troopType));
  const ui = readFileSync(new URL('../src/ui.js', import.meta.url), 'utf8');
  assert.match(ui, /function canMarchFromStation/);
  assert.match(ui, /if \(!canMarchFromStation\(id\)\) continue;/);
  // "먼저 칠 성" 안내가 자기 자신을 가리키지 않는다.
  assert.match(ui, /firstEnemy !== targetId \? firstEnemy : null/);
});

check('일괄철수는 부대 바·성 패널 2곳만, 문구는 머물던 성 대기', () => {
  const ui = readFileSync(new URL('../src/ui.js', import.meta.url), 'utf8');
  const calls = ui.match(/withdrawAllButtonHtml\(\)/g) || [];
  assert.equal(calls.length, 3, '정의 1곳 + 호출 2곳');
  assert.match(ui, /머물던 성에 대기/);
  assert.doesNotMatch(ui, /거점 ' \+\s*\n?\s*homeName/);
  // 보상 모두 받기는 메뉴·다음 목표 줄 2곳만.
  const claimCalls = ui.match(/data-action="claim-all-rewards"/g) || [];
  assert.equal(claimCalls.length, 2);
  // 부대 칩 선택/위치 분리, 확정 등용·랜덤 뽑기 표기, 상성 한글 병기.
  assert.match(ui, /unit-chip-main" data-action="select-unit"/);
  assert.match(ui, /unit-chip-locate" data-action="locate-unit"/);
  assert.match(ui, /장수 확정 등용/);
  assert.match(ui, /장수 랜덤 뽑기/);
  assert.doesNotMatch(ui, /장수 등용 \(뽑기\)/);
  assert.match(ui, /馬 기병 ▶ 弓 궁병 ▶ 扇 책사 ▶ 劍 보병 ▶ 馬 기병/);
  assert.doesNotMatch(ui, /馬▶弓▶扇▶劍▶馬/);
});

check('빈 상태 걸어보기: 징병 대기열·파견까지 병력 불변식 유지', () => {
  const state = createNewState(data, NOW, 'gongsun');
  quietAi(state);
  state.troops = 0;
  state.reserveTroops = 0;
  const before = playerTroopTotals(state, data).total;
  assert.equal(before, 0);
  state.troops = 300;
  const result = dispatchPlayer(state, data, 'nampi', 300, 0, {
    memberId: 'unit:unit-1', unitId: 'unit-1',
    station: state.units[0].station, name: '1부대',
    troopType: state.units[0].troopType, skill: null, stars: 1,
    leadership: 70,
  }, { mode: 'express', targetSize: 300 });
  assert.equal(result.ok, true);
  assert.equal(playerTroopTotals(state, data).total, 300);
});

console.log('virtual-playtest-fix: ' + passed + ' checks passed');
