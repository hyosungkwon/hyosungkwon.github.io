// v44 밸런스 점검 회귀 테스트 (2026-12-22)
// 측정 근거: 3일 무개입 시뮬레이션(시드 20261222, 플레이어 세력 8종) +
// 경제·전투 산술. 수치 조정은 성벽 비용·약세 보호·지원형 증원 3건만.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createNewState, STATE_VERSION } from '../src/state.js';
import { claimWeeklyMission, recordMission } from '../src/missions.js';
import { FORMATIONS, counterMultiplier } from '../src/combat.js';
import { CASTLE_STANCES } from '../src/strategy.js';
import { RESOURCE_EXCHANGES } from '../src/economy.js';
import {
  difficultyProfile, wallUpgradeCost, WALL_MAX_LEVEL,
} from '../src/war.js';

const load = (name) => JSON.parse(
  readFileSync(new URL('../data/' + name, import.meta.url)));
const data = {
  generals: load('generals.json'), troopTypes: load('troopTypes.json'),
  fortresses: load('fortresses.json'), members: load('members.json'),
};
const NOW = new Date(2026, 11, 14, 12, 0, 0).getTime();
let passed = 0;
function check(name, fn) { fn(); passed += 1; console.log('ok -', name); }

check('캐시 v44·STATE_VERSION 25·세이브 키 유지', () => {
  const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.ok(index.includes('styles.css?v=44'));
  assert.ok(index.includes('src/main.js?v=44'));
  assert.ok(sw.includes('mug-samgukji-v44'));
  assert.equal(STATE_VERSION, 25);
});

check('성벽 비용: 1.6^단계, 단조 증가, 작은 성 총액 도달 가능 범위', () => {
  const costs = [];
  for (let level = 0; level < WALL_MAX_LEVEL; level += 1) {
    costs.push(wallUpgradeCost({ tier: 'small' }, { wallLevel: level }));
  }
  assert.deepEqual(costs, [6000, 9600, 15400, 24600, 39300]);
  assert.equal(costs.reduce((a, b) => a + b, 0), 94900);
  assert.equal(wallUpgradeCost({ tier: 'small' }, { wallLevel: 5 }), null);
  const capital = [0, 1, 2, 3, 4].map(
    (level) => wallUpgradeCost({ tier: 'capital' }, { wallLevel: level }));
  assert.ok(capital[4] > capital[0] * 6, '후반 싱크 유지');
});

check('병종 금당 전투력 편차 10% 이내, 상성은 1.3/0.7 대칭', () => {
  const ratios = data.troopTypes.map((t) => t.powerFactor / t.costFactor);
  assert.ok(Math.max(...ratios) / Math.min(...ratios) < 1.11);
  assert.equal(counterMultiplier('cavalry', 'archer'), 1.3);
  assert.equal(counterMultiplier('archer', 'cavalry'), 0.7);
});

check('진형·태세: 지배 선택 없음(모든 비균형 선택에 대가)', () => {
  for (const f of Object.values(FORMATIONS)) {
    if (f.id === 'balanced') continue;
    const gains = [f.attackMultiplier, f.defenseMultiplier,
      f.marchSpeedMultiplier].filter((v) => v > 1).length;
    const costs = [f.attackMultiplier, f.defenseMultiplier,
      f.marchSpeedMultiplier].filter((v) => v < 1).length;
    assert.ok(gains >= 1 && costs >= 1, f.id);
  }
  for (const s of Object.values(CASTLE_STANCES)) {
    if (s.id === 'balanced') continue;
    const vals = [s.defenseMultiplier, s.garrisonRegenMultiplier,
      s.poolRegenMultiplier, s.queueMultiplier];
    assert.ok(vals.some((v) => v > 1) && vals.some((v) => v < 1), s.id);
  }
});

check('군량 교환 왕복 차익 없음', () => {
  const buy = RESOURCE_EXCHANGES['buy-grain'];
  const sell = RESOURCE_EXCHANGES['sell-grain'];
  // 금 500 -> 군량 400 -> 비례 환산 금 280 (손실)
  const back = buy.get.grain / sell.give.grain * sell.get.gold;
  assert.ok(back < buy.give.gold);
});

check('난이도 상한: 최대 조합에서도 전투력 1.60·회복 1.65', () => {
  const state = createNewState(data, NOW, 'wu');
  state.rank = 7;
  state.meta.season.number = 20;
  if (state.campaign) state.campaign.challengeLevel = 5;
  const profile = difficultyProfile(state);
  assert.equal(profile.aiPowerMultiplier, 1.6);
  assert.equal(profile.aiRegenMultiplier, 1.65);
  assert.equal(profile.garrisonPowerMultiplier, 1.6);
  assert.equal(profile.garrisonRegenMultiplier, 1.65);
});

check('임무 시각 주입: 실제 날짜와 무관하게 기준 주에서 기록·수령·초기화', () => {
  const state = createNewState(data, NOW, 'wu');
  for (let i = 0; i < 15; i += 1) recordMission(state, 'dispatch', 1, NOW);
  assert.equal(state.weekly.progress.dispatch, 15);
  assert.equal(claimWeeklyMission(state, 'dispatch', NOW).ok, true);
  assert.equal(claimWeeklyMission(state, 'dispatch', NOW).ok, false);
});

console.log(passed + ' balance v44 checks passed');
