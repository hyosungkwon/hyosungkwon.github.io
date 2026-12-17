import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createNewState, drawEquipmentGacha, EQUIPMENT_POOL,
  generalGachaPool, grantEventGeneralReward, normalizeState, STATE_VERSION,
} from '../src/state.js';
import { GENERAL_PORTRAITS } from '../src/portraits.js';
import {
  difficultyProfile, ensureWeeklyEvent, FACTIONS, ownedCastleIds,
  reachableCastleIds, settleWar, WEEKLY_EVENTS, weeklyEventReward,
} from '../src/war.js';

const load = (name) => JSON.parse(
  readFileSync(new URL('../data/' + name, import.meta.url)));
const data = {
  generals: load('generals.json'),
  troopTypes: load('troopTypes.json'),
  fortresses: load('fortresses.json'),
  members: load('members.json'),
};
// 2026-12-14 월요일 낮. 주간 이벤트는 월요일 기준으로 순환한다.
const NOW = new Date(2026, 11, 14, 12, 0, 0).getTime();
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
let passed = 0;


// 장기 시뮬레이션 시드 고정: 무작위 흔들림으로 CI가 간헐 실패하지 않게
// 생성부터 결산까지 같은 난수열을 쓴다. 끝나면 원래 Math.random으로 돌린다.
function withSeed(seed, fn) {
  const original = Math.random;
  let a = seed >>> 0;
  Math.random = () => {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
  try { return fn(Math.random); } finally { Math.random = original; }
}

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

check('장수 66명: 전설·궁병 추가·뽑기 풀·초상화 반영', () => {
  assert.equal(data.generals.length, 66);
  const counts = {};
  for (const general of data.generals) {
    counts[general.faction] = (counts[general.faction] || 0) + 1;
    assert.ok(GENERAL_PORTRAITS[general.id], general.name + ' 초상화 누락');
  }
  assert.deepEqual(counts, {
    wei: 8, shu: 8, wu: 10, yuan: 8,
    gongsun: 8, mateng: 8, dong: 8, tao: 8,
  });
  // 전설 세력별 1명, 궁병 세력별 1명 이상
  for (const faction of FACTIONS) {
    assert.equal(data.generals.filter(
      (g) => g.faction === faction && g.rarity === 'legend').length, 1);
    assert.ok(data.generals.some(
      (g) => g.faction === faction && g.troopType === 'archer'));
  }
  const names = data.generals.map((g) => g.name);
  for (const name of ['하후연', '곽가', '조운', '마초', '감녕', '육손',
    '안량', '문추', '공손월', '전예', '방덕', '마휴', '서영', '이숙',
    '미축', '조표']) {
    assert.ok(names.includes(name), name + ' 누락');
  }
  for (const faction of FACTIONS) {
    const state = createNewState(data, NOW, faction);
    const pool = generalGachaPool(state, data);
    assert.ok(pool.length >= 6, faction + ' 뽑기 풀 부족');
    assert.ok(pool.every((g) => g.faction === faction));
  }
});

check('장비 25종: 일반 7종·나머지 등급 6종과 뽑기 풀 반영', () => {
  assert.equal(EQUIPMENT_POOL.length, 25);
  const counts = {};
  for (const item of EQUIPMENT_POOL) {
    counts[item.rarity] = (counts[item.rarity] || 0) + 1;
  }
  assert.deepEqual(counts, { common: 7, rare: 6, epic: 6, legend: 6 });
  for (const id of ['eq-bamboo-bow', 'eq-hemp-cloak', 'eq-iron-fan',
    'eq-war-drum', 'eq-tiger-seal', 'eq-black-iron-spear',
    'eq-jade-seal', 'eq-sky-piercer']) {
    assert.ok(EQUIPMENT_POOL.some((item) => item.id === id), id + ' 누락');
  }
  const state = createNewState(data, NOW, 'wu');
  state.gold = 100000;
  const result = drawEquipmentGacha(state, 10, () => 0.99);
  assert.equal(result.ok, true);
  assert.equal(result.results.length, 10);
});

check('난이도 곡선: 초반은 기존과 같고 관직·시즌 따라 완만히 상승', () => {
  const early = createNewState(data, NOW, 'wu');
  assert.deepEqual(difficultyProfile(early), {
    rank: 0,
    season: 1,
    challengeLevel: 0,
    aiPowerMultiplier: 1,
    aiRegenMultiplier: 1,
    garrisonPowerMultiplier: 1,
    garrisonRegenMultiplier: 1,
    warRewardMultiplier: 1,
  });
  const middle = createNewState(data, NOW, 'wu');
  middle.rank = 4;
  middle.meta.season.number = 4;
  const late = createNewState(data, NOW, 'wu');
  late.rank = 7;
  late.meta.season.number = 7;
  const middleProfile = difficultyProfile(middle);
  const lateProfile = difficultyProfile(late);
  assert.ok(middleProfile.aiPowerMultiplier > 1);
  assert.ok(lateProfile.aiPowerMultiplier > middleProfile.aiPowerMultiplier);
  assert.ok(lateProfile.aiPowerMultiplier < 1.35);
  assert.ok(lateProfile.garrisonPowerMultiplier < 1.3);
  assert.ok(lateProfile.aiRegenMultiplier < 1.5);
});

check('주간 이벤트: 월요일 순환·도달 가능한 성·남은 기간', () => {
  const state = createNewState(data, NOW, 'wu');
  const first = ensureWeeklyEvent(state, data, NOW);
  assert.equal(first.changed, true);
  assert.equal(first.event.week, '2026-12-14');
  assert.equal(first.event.endsAt - first.event.startedAt, WEEK_MS);
  assert.ok(reachableCastleIds(state, data, 'wu').includes(first.event.castleId));
  assert.notEqual(state.war.castles[first.event.castleId].owner, 'wu');
  const second = ensureWeeklyEvent(state, data, NOW + WEEK_MS);
  assert.equal(second.changed, true);
  assert.notEqual(second.event.id, first.event.id);
  assert.ok(WEEKLY_EVENTS.some((event) => event.id === second.event.id));
});

check('이벤트 전투: 내 부대 없이는 진행되지 않고 토벌하면 보상 지급', () => {
  const state = createNewState(data, NOW, 'wu');
  ensureWeeklyEvent(state, data, NOW);
  quietAi(state);
  const event = state.war.event;
  const castle = state.war.castles[event.castleId];
  castle.garrison = 10000;
  const troopsBefore = event.troops;
  settleWar(state, data, NOW + 5000, 5);
  assert.equal(event.troops, troopsBefore, 'AI만으로 이벤트가 진행되면 안 된다');

  event.troops = 10;
  event.maxTroops = 10;
  castle.attackers.push({
    memberId: 'unit:unit-1', name: '1부대 (태사자)', faction: 'wu',
    troops: 500, troopType: 'cavalry', buff: 0.2, baseBuff: 0.2,
    conditionFactor: 0, skill: 'charge', stars: 1,
  });
  const reward = weeklyEventReward(state, event);
  const goldBefore = state.gold;
  const grainBefore = state.grain;
  const fameBefore = state.fame;
  const result = settleWar(state, data, NOW + 10000, 5);
  assert.equal(event.completed, true);
  assert.equal(event.rewarded, true);
  assert.ok(state.gold >= goldBefore + reward.gold);
  assert.equal(state.grain, grainBefore + reward.grain);
  assert.ok(state.fame >= fameBefore + reward.fame);
  assert.equal(state.meta.stats.eventWins, 1);
  assert.ok(result.events.some((e) => e.type === 'equipment-drop'));
  assert.ok(result.events.some((e) => e.type === 'general-copy'));
});

check('이벤트 장수 보상: 자기 세력 복사본이 쌓인다', () => {
  const state = createNewState(data, NOW, 'shu');
  const reward = grantEventGeneralReward(state, data, () => 0);
  assert.ok(reward);
  assert.equal(reward.general.faction, 'shu');
  assert.equal(reward.duplicate, true, '시작 장수 복사본이 쌓여야 한다');
  assert.equal(reward.copies, 2);
});

check('마이그레이션: v15 세이브에 이벤트와 토벌 기록 기본값 추가', () => {
  const old = createNewState(data, NOW, 'tao');
  old.version = 15;
  delete old.war.event;
  delete old.meta.stats.eventWins;
  const migrated = normalizeState(JSON.parse(JSON.stringify(old)), data, NOW);
  assert.equal(migrated.version, STATE_VERSION);
  assert.equal(STATE_VERSION, 25);
  assert.ok(migrated.war.event);
  assert.equal(migrated.war.event.week, '2026-12-14');
  assert.equal(migrated.meta.stats.eventWins, 0);
});

check('무개입 장기 시뮬레이션: 기본·고난이도 모두 전멸 없이 유지', () => {
  for (const [rank, season] of [[0, 1], [7, 7]]) {
    const { state, result } = withSeed(20261215 + rank, (rng) => {
      const state = createNewState(data, NOW, 'wu');
      state.rank = rank;
      state.meta.season.number = season;
      ensureWeeklyEvent(state, data, NOW);
      const result = settleWar(state, data, NOW + 3 * 24 * 60 * 60 * 1000,
        3 * 24 * 60 * 60, rng);
      return { state, result };
    });
    assert.ok(result.ticks > 0);
    for (const faction of FACTIONS) {
      assert.ok(ownedCastleIds(state, data, faction).length > 0,
        'rank ' + rank + ' season ' + season + ' ' + faction + ' 전멸');
    }
    assert.ok(state.gold >= 0 && state.grain >= 0 && state.fame >= 0);
  }
});

console.log(passed + ' content/balance checks passed');
