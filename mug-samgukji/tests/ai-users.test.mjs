import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createNewState, normalizeState, SAVE_KEY, STATE_VERSION,
} from '../src/state.js';
import {
  aiDeployment, aiDispatch, aiUserRoster, aiWithdraw, FACTIONS, RANKS,
  requestSupport, setFactionTarget, settleWar,
} from '../src/war.js';
import { AI_PERSONALITIES } from '../src/ai-users.js';
import { fameRanking } from '../src/meta.js';
import { weeklyLeaderboard } from '../src/retention.js';
import { weekKey } from '../src/missions.js';

const load = (name) => JSON.parse(
  readFileSync(new URL('../data/' + name, import.meta.url)));
const data = {
  generals: load('generals.json'),
  troopTypes: load('troopTypes.json'),
  fortresses: load('fortresses.json'),
  members: load('members.json'),
};
const NOW = new Date(2026, 11, 14, 9, 0, 0).getTime();
let passed = 0;

function check(name, fn) {
  fn();
  passed += 1;
  console.log('ok -', name);
}

function seededRng(seed) {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

check('구성: 8세력 × AI 유저 5명, 성향 5종이 세력마다 하나씩 있다', () => {
  assert.equal(data.members.length, 40);
  assert.equal(FACTIONS.length, 8);
  for (const faction of FACTIONS) {
    const members = data.members.filter((m) => m.faction === faction);
    assert.equal(members.length, 5, faction);
    assert.deepEqual(
      members.map((m) => m.personality).sort(),
      Object.keys(AI_PERSONALITIES).sort(),
      faction + ' 성향 분포');
  }
  const state = createNewState(data, NOW, 'wu');
  const roster = aiUserRoster(state, data);
  assert.equal(roster.length, 40);
  for (const row of roster) {
    assert.ok(row.member.name);
    assert.ok(row.rankName);
    assert.ok(row.personality.name);
    assert.ok(row.totalTroops >= row.pool);
    assert.ok(row.status);
    assert.ok(row.stats);
    assert.ok(row.weekly);
  }
});

check('마이그레이션: 옛 AI 세력원 풀을 보존하고 개인 기록을 채운다', () => {
  const state = createNewState(data, NOW, 'wu');
  const raw = JSON.parse(JSON.stringify(state));
  raw.version = 24;
  const sample = data.members[0];
  for (const member of data.members) {
    raw.war.members[member.id] = {
      pool: member.id === sample.id ? member.poolMax + 123 : 777,
      nextDecisionTick: 42,
    };
  }
  const loaded = normalizeState(raw, data, NOW);
  assert.equal(SAVE_KEY, 'mug_samgukji_v1');
  assert.equal(STATE_VERSION, 25);
  assert.equal(loaded.version, 25);
  assert.equal(loaded.war.members[sample.id].pool, sample.poolMax + 123);
  assert.equal(loaded.war.members[sample.id].nextDecisionTick, 42);
  assert.ok(loaded.war.members[sample.id].fame > 0);
  assert.equal(loaded.war.members[sample.id].stats.dispatches, 0);
  assert.equal(loaded.war.members[sample.id].weekly.score, 0);
});

check('파견·증원·철수: 한 성만 맡고 병력 회계와 개인 기록이 맞는다', () => {
  const state = createNewState(data, NOW, 'wu');
  const member = data.members.find(
    (m) => m.faction === 'wu' && m.personality === 'aggressive');
  const saved = state.war.members[member.id];
  saved.pool = 2000;
  saved.nextDecisionTick = 999999;
  const events = [];
  const dispatched = aiDispatch(
    state, data, member, 'gangneung', 0.4, events, false,
    { rng: () => 0, tickTime: NOW });
  assert.equal(dispatched.troops, 800);
  assert.equal(saved.pool, 1200);
  assert.equal(aiDeployment(state, data, member.id).total, 800);
  assert.equal(saved.stats.dispatches, 1);
  assert.equal(saved.weekly.score, 25);

  const split = aiDispatch(
    state, data, member, 'suchun', 0.4, events, false,
    { rng: () => 0, tickTime: NOW });
  assert.equal(split, null, '다른 성으로 쪼개 파견하면 안 된다');
  assert.equal(saved.pool, 1200);

  const reinforced = aiDispatch(
    state, data, member, 'gangneung', 0.25, events, false,
    { rng: () => 0, tickTime: NOW });
  assert.equal(reinforced.troops, 300);
  assert.equal(reinforced.reinforcement, true);
  assert.equal(saved.pool, 900);
  assert.equal(aiDeployment(state, data, member.id).total, 1100);
  assert.equal(saved.stats.reinforcements, 1);

  const withdrawn = aiWithdraw(
    state, data, member, 'gangneung', events, false,
    { rng: () => 0, tickTime: NOW, reason: '테스트 철수' });
  assert.equal(withdrawn.returned, 1100);
  assert.equal(saved.pool, 2000);
  assert.equal(aiDeployment(state, data, member.id).total, 0);
  assert.equal(saved.stats.withdrawals, 1);
  assert.ok(state.war.chatLog.some((row) => row.who.includes('공격형')));
});

check('타겟·지원 요청: 아군 AI 5명이 반응하고 플레이어 타겟은 유지된다', () => {
  const targetState = createNewState(data, NOW, 'wu');
  targetState.rank = 7;
  for (const member of data.members.filter((m) => m.faction === 'wu')) {
    targetState.war.members[member.id].nextDecisionTick = 999999;
  }
  const targetResult = setFactionTarget(targetState, data, 'gangneung');
  assert.equal(targetResult.ok, true);
  assert.equal(targetState.war.factionTargets.wu, 'gangneung');
  assert.equal(targetState.war.playerSetTarget, true);
  for (const member of data.members.filter((m) => m.faction === 'wu')) {
    assert.ok(targetState.war.members[member.id].nextDecisionTick <=
      targetState.war.tickCount + 14, member.name + ' 반응 예약');
  }
  assert.ok(targetState.war.chatLog.some(
    (row) => row.who.includes('지원형')));
  settleWar(targetState, data, NOW + 5000, 5, () => 0.99);
  assert.equal(targetState.war.factionTargets.wu, 'gangneung');

  const supportState = createNewState(data, NOW, 'wu');
  supportState.rank = 7;
  const supportResult = requestSupport(supportState, data, 'gangneung');
  assert.equal(supportResult.ok, true);
  const supportRequest = supportResult.request;
  settleWar(supportState, data, NOW + 60 * 1000, 60, () => 0);
  assert.equal(supportRequest.joinedMemberIds.length, 5);
  assert.equal(supportState.war.supportRequest, null,
    '전원 참여하면 지원 요청은 마감된다');
  for (const member of data.members.filter((m) => m.faction === 'wu')) {
    assert.ok(supportState.war.members[member.id].stats.dispatches >= 1,
      member.name + ' 지원 기록');
  }
  assert.ok(supportState.war.chatLog.some(
    (row) => row.who.includes('형')));
});

check('순위: 누적 명성과 주간 리더보드에 실제 AI 유저 40명이 들어간다', () => {
  const state = createNewState(data, NOW, 'wu');
  const sample = data.members.find((m) => m.faction === 'wei');
  const saved = state.war.members[sample.id];
  saved.weekly.week = weekKey(NOW);
  saved.weekly.score = 9999;
  saved.fame += 1234;

  const ranking = fameRanking(state, data, RANKS, '테스터');
  assert.equal(ranking.length, 41);
  assert.equal(ranking.filter((row) => row.isAi).length, 40);
  assert.ok(ranking.every((row) => row.isPlayer || row.personalityName));

  const board = weeklyLeaderboard(state, NOW, null, data);
  assert.equal(board.entries.length, 41);
  assert.equal(board.entries.filter((row) => row.isAi).length, 40);
  assert.equal(board.entries[0].id, sample.id);
  assert.equal(board.entries[0].score, 9999);
  assert.ok(board.myPosition >= 1 && board.myPosition <= 41);
  for (let i = 1; i < board.entries.length; i += 1) {
    assert.ok(board.entries[i - 1].score >= board.entries[i].score);
  }
});

check('자율 동작: 짧은 결산에서도 파견·증원/철수가 쌓이고 한 성만 맡는다', () => {
  const state = createNewState(data, NOW, 'wu');
  for (const saved of Object.values(state.war.members)) {
    saved.nextDecisionTick = 0;
  }
  settleWar(state, data, NOW + 240 * 5000, 240 * 5, seededRng(20261217));
  const roster = aiUserRoster(state, data);
  const dispatches = roster.reduce(
    (sum, row) => sum + row.stats.dispatches, 0);
  const reinforcements = roster.reduce(
    (sum, row) => sum + row.stats.reinforcements, 0);
  const withdrawals = roster.reduce(
    (sum, row) => sum + row.stats.withdrawals, 0);
  assert.ok(dispatches >= 20, '파견 기록 ' + dispatches);
  assert.ok(reinforcements + withdrawals > 0,
    '증원 ' + reinforcements + ' 철수 ' + withdrawals);
  for (const row of roster) {
    const deployment = aiDeployment(state, data, row.member.id);
    const castles = new Set([
      ...deployment.contingents.map((item) => item.castleId),
      ...deployment.marches.map((march) => march.to),
    ]);
    assert.ok(castles.size <= 1, row.member.name + ' 배치 성 ' + castles.size);
    assert.ok(row.totalTroops >= 0);
  }
});

check('화면·캐시: AI 명단과 실제 리더보드가 연결돼 있다', () => {
  const ui = readFileSync(new URL('../src/ui.js', import.meta.url), 'utf8');
  const features = readFileSync(
    new URL('../src/ui-features.js', import.meta.url), 'utf8');
  const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.ok(ui.includes('AI 유저 40명'));
  assert.ok(ui.includes('aiUserRoster(state, data)'));
  assert.ok(ui.includes('leaderboardCardHtml(state, Date.now(), data)'));
  assert.ok(features.includes('실제 AI 유저 40명'));
  assert.ok(index.includes('styles.css?v=43'));
  assert.ok(index.includes('src/main.js?v=43'));
  assert.ok(sw.includes('mug-samgukji-v43'));
  assert.ok(sw.includes("'./src/ai-users.js'"));
});

console.log('ai-users: ' + passed + ' checks passed');
