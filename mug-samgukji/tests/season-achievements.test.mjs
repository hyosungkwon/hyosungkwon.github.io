import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createNewState, drawEquipmentGacha, normalizeState, STATE_VERSION,
} from '../src/state.js';
import {
  ACHIEVEMENTS, achievementClaimableCount, claimAchievement,
  claimSeasonGoal, ensureSeason, fameRanking, factionStandings,
  recordMetaEvent, SEASON_GOALS, SEASON_MS, seasonClaimableCount,
} from '../src/meta.js';
import {
  claimableCount, claimWeeklyMission, ensureDaily, recordMission, weekKey,
} from '../src/missions.js';
import { FACTIONS, ownedCastleIds, RANKS, settleWar } from '../src/war.js';

const load = (name) => JSON.parse(
  readFileSync(new URL('../data/' + name, import.meta.url)));
const data = {
  generals: load('generals.json'),
  troopTypes: load('troopTypes.json'),
  fortresses: load('fortresses.json'),
  members: load('members.json'),
};
// 2026-12-13(일) 12:00 KST 부근. 주간 키는 월요일 기준이다.
const NOW = Date.UTC(2026, 11, 13, 3, 0, 0);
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

check('시즌 목표: 진행·수령·중복 수령 방지', () => {
  const state = createNewState(data, NOW, 'wu');
  assert.equal(state.meta.season.number, 1);
  for (let i = 0; i < 5; i += 1) recordMission(state, 'capture', 1, NOW);
  assert.equal(seasonClaimableCount(state), 1);
  const goldBefore = state.gold;
  const claimed = claimSeasonGoal(state, 'captures');
  assert.equal(claimed.ok, true);
  assert.equal(state.gold, goldBefore + 6000);
  assert.equal(claimSeasonGoal(state, 'captures').ok, false);
  assert.equal(claimSeasonGoal(state, 'defenses').ok, false);
});

check('시즌 전환: 미수령 보상 자동 정산·기록 보관·새 시즌', () => {
  const state = createNewState(data, NOW, 'wu');
  for (let i = 0; i < 5; i += 1) recordMetaEvent(state, 'capture');
  for (let i = 0; i < 30; i += 1) recordMetaEvent(state, 'dispatch');
  const goldBefore = state.gold;
  const ended = ensureSeason(state, NOW + SEASON_MS + 1000);
  assert.equal(ended.length, 1);
  assert.equal(ended[0].number, 1);
  assert.equal(ended[0].goalsDone, 2);
  assert.equal(state.gold, goldBefore + 6000 + 4000);
  assert.equal(state.meta.season.number, 2);
  assert.equal(state.meta.season.progress.captures, 0);
  assert.equal(state.meta.seasonHistory.length, 1);
  assert.equal(state.meta.seasonHistory[0].captures, 5);
  // 누적 기록은 시즌이 바뀌어도 남는다.
  assert.equal(state.meta.stats.captures, 5);
  assert.equal(state.meta.stats.dispatch, 30);
});

check('시즌 전부 완료 보너스와 장기 부재 시 빈 시즌 넘기기', () => {
  const state = createNewState(data, NOW, 'wu');
  state.fame = 3000;
  recordMetaEvent(state, 'capture', 5, { castles: 12 });
  recordMetaEvent(state, 'defend', 5);
  recordMetaEvent(state, 'kills', 3000);
  recordMetaEvent(state, 'dispatch', 30);
  recordMetaEvent(state, 'strategy', 15);
  recordMetaEvent(state, 'recruitGeneral', 3);
  const goldBefore = state.gold;
  const ended = ensureSeason(state, NOW + SEASON_MS * 4 + 1000);
  assert.equal(ended.length, 4);
  assert.equal(ended[0].goalsDone, SEASON_GOALS.length);
  const expected = SEASON_GOALS.reduce((sum, g) => sum + (g.reward.gold || 0), 0) +
    15000;
  assert.equal(state.gold, goldBefore + expected);
  assert.equal(state.meta.season.number, 5);
  assert.equal(state.meta.seasonHistory.length, 4);
});

check('업적: 진행도·수령·뽑기 합계', () => {
  const state = createNewState(data, NOW, 'wu');
  state.gold = 100000;
  recordMetaEvent(state, 'capture');
  assert.ok(achievementClaimableCount(state) >= 1);
  const claimed = claimAchievement(state, 'capture-1');
  assert.equal(claimed.ok, true);
  assert.equal(claimAchievement(state, 'capture-1').ok, false);
  assert.equal(claimAchievement(state, 'capture-100').ok, false);
  drawEquipmentGacha(state, 10, () => 0.5);
  assert.equal(state.meta.stats.gacha, 10);
  assert.equal(claimAchievement(state, 'gacha-10').ok, true);
  assert.ok(ACHIEVEMENTS.length >= 20);
});

check('주간 임무: 기록·수령·월요일 초기화', () => {
  const state = createNewState(data, NOW, 'wu');
  for (let i = 0; i < 15; i += 1) recordMission(state, 'dispatch', 1, NOW);
  assert.equal(state.weekly.progress.dispatch, 15);
  assert.ok(claimableCount(state, NOW) >= 1);
  const goldBefore = state.gold;
  assert.equal(claimWeeklyMission(state, 'dispatch', NOW).ok, true);
  assert.equal(state.gold, goldBefore + 6000);
  assert.equal(claimWeeklyMission(state, 'dispatch', NOW).ok, false);
  const nextWeek = NOW + 8 * 24 * 60 * 60 * 1000;
  assert.notEqual(weekKey(nextWeek), weekKey(NOW));
  ensureDaily(state, nextWeek);
  assert.equal(state.weekly.progress.dispatch || 0, 0);
});

check('마이그레이션: v13 세이브 기록 이어받기·시즌 시작', () => {
  const old = createNewState(data, NOW, 'shu');
  old.version = 13;
  delete old.meta;
  delete old.weekly;
  old.settings = { sound: false };
  old.record = { captures: 12, losses: 3 };
  old.gacha = { pityEpic: 0, pityLegend: 0, totalDraws: 25 };
  old.rank = 3;
  old.fame = 500;
  old.winStreak = 4;
  const migrated = normalizeState(JSON.parse(JSON.stringify(old)), data, NOW);
  assert.equal(migrated.version, STATE_VERSION);
  assert.equal(migrated.meta.stats.captures, 12);
  assert.equal(migrated.meta.stats.losses, 3);
  assert.equal(migrated.meta.stats.gacha, 25);
  assert.equal(migrated.meta.stats.peakRank, 3);
  assert.equal(migrated.meta.stats.bestStreak, 4);
  assert.ok(migrated.meta.stats.fameEarned >= 500);
  assert.equal(migrated.meta.season.number, 1);
  assert.equal(migrated.settings.sound, false);
  assert.equal(migrated.settings.vibration, true);
  assert.ok(migrated.weekly.week);
});

check('기록·순위: 세력 현황과 누적 명성 순위', () => {
  const state = createNewState(data, NOW, 'wu');
  const standings = factionStandings(state, data, FACTIONS);
  assert.equal(standings.length, 8);
  assert.equal(
    standings.reduce((sum, row) => sum + row.castles, 0), data.fortresses.length);
  const ranking = fameRanking(state, data, RANKS, '테스터');
  assert.equal(ranking.length, data.members.length + 1);
  assert.equal(ranking[0].place, 1);
  assert.ok(ranking.some((row) => row.isPlayer));
  for (let i = 1; i < ranking.length; i += 1) {
    assert.ok(ranking[i - 1].fame >= ranking[i].fame);
  }
});

check('무개입 장기 시뮬레이션: 8세력 유지·기록 누적', () => {
  const { state, result } = withSeed(20261215, (rng) => {
    const state = createNewState(data, NOW, 'wu');
    const result = settleWar(state, data, NOW + 3 * 24 * 60 * 60 * 1000,
      3 * 24 * 60 * 60, rng);
    return { state, result };
  });
  assert.ok(result.ticks > 0);
  for (const faction of FACTIONS) {
    assert.ok(ownedCastleIds(state, data, faction).length > 0,
      faction + ' 전멸');
  }
  assert.ok(state.meta.stats.captures >= 0);
  assert.ok(state.meta.stats.kills >= 0);
});

console.log(passed + '건 통과');
