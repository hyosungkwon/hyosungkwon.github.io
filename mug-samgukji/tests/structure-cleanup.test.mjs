// v37 구조 정리 6개: 오프라인 구간 귀속·보상 참여 비율·초과 복사본
// 전환·성벽 업그레이드·주간 이벤트 보정·임무 로테이션 검증.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  accountShards, buyTraitPointWithShards, convertAllOverflow,
  convertEquipmentOverflow, convertGeneralOverflow, createNewState,
  enhanceEquipment, equipmentOverflowCopies, generalOverflowCopies,
  normalizeState, settleOffline, STATE_VERSION,
} from '../src/state.js';
import {
  contributionShareFactor, garrisonMaxFor, settleWar, upgradeCastleWall,
  wallFactorFor, wallUpgradeCost, weeklyEventForecast,
} from '../src/war.js';
import {
  dailyMissionIdsFor, dailyMissions, ensureDaily, MISSIONS,
  weeklyMissionIdsFor, weeklyMissions, WEEKLY_MISSIONS,
} from '../src/missions.js';
import { TRAIT_TIERS } from '../src/traits.js';

const load = (name) => JSON.parse(
  readFileSync(new URL('../data/' + name, import.meta.url)));
const data = {
  generals: load('generals.json'),
  troopTypes: load('troopTypes.json'),
  fortresses: load('fortresses.json'),
  members: load('members.json'),
};
let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log('ok -', name);
}

check('구간 귀속: 자정 넘긴 오프라인 점령이 지난 날짜 임무에 쌓인다', () => {
  // 23:59:55에 마지막 결산, 자정 직후 틱에서 점령이 일어나게 한다.
  const before = new Date(2026, 11, 16, 23, 59, 55).getTime();
  const state = createNewState(data, before, 'wu');
  state.war.lastTickAt = before;
  state.daily.progress.capture = 0;
  const castle = state.war.castles.suchun;
  castle.garrison = 0;
  castle.defenders = [];
  castle.attackers = [{
    memberId: 'unit:unit-1', name: '1부대', faction: 'wu', troops: 300,
    troopType: 'infantry', buff: 0, baseBuff: 0, conditionFactor: 0,
    skill: null, stars: 1, formation: 'balanced',
  }];
  // 자정 전 틱(23:59:55→자정)에서는 아직 점령 전 상태로 두고,
  // 다음 틱에서 점령이 확정되도록 수비대를 조금 남긴다.
  castle.garrison = 1;
  // 복귀 정산이 clockMaxSeen을 복귀 시각으로 올려 둔 상태에서도
  // 과거 틱 구간 귀속이 막히면 안 된다.
  state.clockMaxSeen = before + 10000;
  settleWar(state, data, before + 10000, 60);
  assert.equal(castle.owner, 'wu');
  // 점령은 12-17 구간에서 일어났으므로 12-17 일일 임무에 기록된다.
  assert.equal(state.daily.date, '2026-12-17');
  assert.ok((state.daily.progress.capture || 0) >= 1);
});

check('구간 귀속: 지난 날짜 완료 임무는 자동 정산되고 중복 지급되지 않는다', () => {
  const day1 = new Date(2026, 11, 16, 12, 0, 0).getTime();
  const state = createNewState(data, day1, 'wu');
  const mission = dailyMissions(state)[0];
  state.daily.progress[mission.id] = mission.goal;
  const goldBefore = state.gold;
  ensureDaily(state, day1 + 24 * 3600 * 1000);
  const gained = state.gold - goldBefore;
  assert.equal(gained, mission.reward.gold || 0);
  ensureDaily(state, day1 + 24 * 3600 * 1000 + 1000);
  assert.equal(state.gold - goldBefore, gained, '같은 경계를 두 번 정산하면 안 된다');
});

check('구간 귀속: 수련 완료는 종료 시각 날짜에 기록된다', () => {
  const before = new Date(2026, 11, 16, 23, 59, 0).getTime();
  const state = createNewState(data, before, 'shu');
  state.lastSeen = before;
  state.training = {
    stat: 'force', generalId: 'main', endsAt: before + 30000, queue: 0,
  };
  settleOffline(state, before + 2 * 3600 * 1000);
  // 종료는 12-16 23:59:30이므로 그 날짜 임무에 쌓이고, 복귀 시점
  // ensureDaily가 지난 날짜를 넘기며 자동 정산한다.
  assert.equal(state.daily.date, '2026-12-16');
  assert.equal(state.daily.progress.train, 1);
});

check('참여 비율: 하한 20% 비례식', () => {
  assert.equal(contributionShareFactor(0), 0);
  assert.ok(Math.abs(contributionShareFactor(0.02) - 0.216) < 1e-9);
  assert.equal(contributionShareFactor(1), 1);
  assert.equal(contributionShareFactor(2), 1);
});

check('참여 비율: 막차 태그 점령 보상이 전액보다 적다', () => {
  const now = new Date(2026, 11, 16, 12, 0, 0).getTime();
  const run = (playerTroops, allyTroops) => {
    const state = createNewState(data, now, 'wu');
    state.war.lastTickAt = now;
    const castle = state.war.castles.suchun;
    castle.garrison = 50;
    castle.defenders = [];
    castle.attackers = [
      {
        memberId: 'unit:unit-1', name: '1부대', faction: 'wu',
        troops: playerTroops, troopType: 'infantry', buff: 0, baseBuff: 0,
        conditionFactor: 0, skill: null, stars: 1, formation: 'balanced',
      },
      {
        memberId: 'ally-1', name: '아군', faction: 'wu', troops: allyTroops,
        troopType: 'infantry', buff: 0, baseBuff: 0, conditionFactor: 0,
        skill: null, stars: 1, formation: 'balanced',
      },
    ];
    const goldBefore = state.gold;
    for (let i = 0; i < 40 && castle.owner !== 'wu'; i += 1) {
      settleWar(state, data, state.war.lastTickAt + 5000, 5);
    }
    assert.equal(castle.owner, 'wu');
    return state.gold - goldBefore;
  };
  const solo = run(2000, 1);
  const tagAlong = run(50, 3000);
  assert.ok(tagAlong < solo * 0.6,
    '막차 태그(' + tagAlong + ')가 단독 점령(' + solo + ')보다 충분히 적어야 한다');
  assert.ok(tagAlong > 0, '하한 몫은 받아야 한다');
});

check('초과 복사본: 별 경로 재료를 남기고 초과분만 전환', () => {
  const now = Date.now();
  const state = createNewState(data, now, 'shu');
  const record = state.account.generals[state.general.id];
  record.stars = 4;
  record.copies = 10;
  state.general.stars = 4;
  state.general.copies = 10;
  // ★4→★5에 3개 필요, 본체 1개 제외 여분 9개 중 초과는 6개.
  assert.equal(generalOverflowCopies(record), 6);
  const result = convertGeneralOverflow(state, data, 'account:' + record.id);
  assert.ok(result.ok);
  assert.equal(result.converted, 6);
  assert.equal(record.copies, 4, '본체+별 재료 3개가 남아야 한다');
  assert.ok(accountShards(state) >= 6);
  assert.equal(convertGeneralOverflow(state, data, 'account:' + record.id).ok,
    false);
});

check('초과 복사본: 장비 전환·조각 강화·특성 포인트 게이트', () => {
  const now = Date.now();
  const state = createNewState(data, now, 'wu');
  const item = state.equipment[0];
  item.breakthrough = 5;
  item.copies = 9;
  assert.equal(equipmentOverflowCopies(item), 8);
  const converted = convertEquipmentOverflow(state, item.id);
  assert.ok(converted.ok);
  assert.equal(item.copies, 1);
  const goldBefore = state.gold;
  const enhanced = enhanceEquipment(state, item.id, 'shards');
  assert.ok(enhanced.ok);
  assert.equal(state.gold, goldBefore, '조각 강화는 금을 쓰지 않는다');
  // 특성 포인트: 반대편 자리가 없으면 구매 거부.
  state.account.shards = 1000;
  assert.equal(buyTraitPointWithShards(state).ok, false);
  state.rulerTraits.selected = [TRAIT_TIERS[0].choices[0].id];
  const bought = buyTraitPointWithShards(state);
  assert.ok(bought.ok, '반대편 자리가 있으면 조각으로 포인트를 산다');
  assert.equal(state.rulerTraits.seasonPoints, 1);
});

check('초과 복사본: 일괄 전환과 옛 세이브 조각 기본값', () => {
  const now = Date.now();
  const state = createNewState(data, now, 'wu');
  state.equipment[0].breakthrough = 5;
  state.equipment[0].copies = 5;
  const result = convertAllOverflow(state, data);
  assert.ok(result.ok && result.converted >= 4);
  const raw = JSON.parse(JSON.stringify(state));
  raw.version = 23;
  delete raw.account.shards;
  const loaded = normalizeState(raw, data, now + 1000);
  assert.equal(loaded.version, STATE_VERSION);
  assert.equal(loaded.account.shards, 0);
});

check('성벽: 비용·효과·적 성 거부·점령 시 절반', () => {
  const now = Date.now();
  const state = createNewState(data, now, 'wu');
  const fortress = data.fortresses.find((f) => f.id === 'geoneop');
  const castle = state.war.castles.geoneop;
  const cost = wallUpgradeCost(fortress, castle);
  assert.ok(cost > 0);
  state.gold = cost + 1000;
  const result = upgradeCastleWall(state, data, 'geoneop');
  assert.ok(result.ok);
  assert.equal(castle.wallLevel, 1);
  assert.ok(wallFactorFor(castle) < wallFactorFor({ wallLevel: 0 }));
  assert.ok(garrisonMaxFor(fortress, castle) > fortress.garrisonMax);
  assert.equal(upgradeCastleWall(state, data, 'nakyang').ok, false);
  state.gold = 0;
  assert.equal(upgradeCastleWall(state, data, 'geoneop').ok, false);
});

check('주간 이벤트: 예상 전투력이 실제 보정으로 계산된다', () => {
  const now = new Date(2026, 11, 16, 12, 0, 0).getTime();
  const state = createNewState(data, now, 'wu');
  settleWar(state, data, now + 5000, 5);
  const forecast = weeklyEventForecast(state, data);
  assert.ok(forecast);
  assert.ok(forecast.eventPower > 0);
  assert.equal(forecast.participants, 0);
  assert.equal(forecast.playerPower, 0);
});

check('임무 로테이션: 핵심 고정·방어 임무는 가끔만·옛 세이브 유지', () => {
  const ids = [];
  for (let d = 1; d <= 28; d += 1) {
    const key = '2026-12-' + String(d).padStart(2, '0');
    const daily = dailyMissionIdsFor(key);
    assert.equal(daily.length, 7);
    for (const core of ['dispatch', 'capture', 'train', 'recruit']) {
      assert.ok(daily.includes(core));
    }
    ids.push(daily.join(','));
  }
  assert.ok(new Set(ids).size > 1, '날짜마다 구성이 바뀌어야 한다');
  const defendDays = ids.filter((line) => line.includes('defend')).length;
  assert.ok(defendDays < 28, '방어 임무가 매일 나오면 안 된다');
  assert.equal(weeklyMissionIdsFor('2026-12-14').length, 7);
  assert.ok(MISSIONS.length >= 10 && WEEKLY_MISSIONS.length >= 10);
  const now = Date.now();
  const state = createNewState(data, now, 'wu');
  delete state.daily.missionIds;
  delete state.weekly.missionIds;
  assert.equal(dailyMissions(state).length, 7);
  assert.equal(weeklyMissions(state).length, 7);
  assert.ok(dailyMissions(state).some((m) => m.id === 'defend'),
    '옛 세이브는 기존 7종을 유지한다');
});

check('임무 로테이션: 세이브 왕복 후에도 missionIds 유지', () => {
  const now = Date.now();
  const state = createNewState(data, now, 'wu');
  const dailyIds = [...state.daily.missionIds];
  const weeklyIds = [...state.weekly.missionIds];
  const loaded = normalizeState(JSON.parse(JSON.stringify(state)), data, now);
  assert.deepEqual(loaded.daily.missionIds, dailyIds);
  assert.deepEqual(loaded.weekly.missionIds, weeklyIds);
});

console.log('structure-cleanup: ' + passed + ' checks passed');
