// v33: 연속 수련·시설 일괄 레벨업·군량 시장 배수·토벌 8종·업적 36종 검증.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  completeTraining, createNewState, normalizeState, settleOffline,
} from '../src/state.js';
import {
  applyFacilityBulk, exchangeResources, facilityBulkPlan,
  facilityUpgradeCost, TRAIN_COST_GOLD, TRAIN_SECONDS,
} from '../src/economy.js';
import { ACHIEVEMENTS } from '../src/meta.js';
import { WEEKLY_EVENTS } from '../src/war.js';

const load = (name) => JSON.parse(
  readFileSync(new URL('../data/' + name, import.meta.url)));
const data = {
  generals: load('generals.json'),
  troopTypes: load('troopTypes.json'),
  fortresses: load('fortresses.json'),
  members: load('members.json'),
};
const NOW = new Date(2026, 11, 16, 21, 50, 0).getTime();
let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log('ok -', name);
}

check('연속 수련: 예약이 이어지고 숙련도 100에서 +1', () => {
  const state = createNewState(data, NOW, 'shu');
  const before = state.general.stats.force;
  state.training = {
    stat: 'force', generalId: 'main', endsAt: NOW, queue: 3,
  };
  for (let i = 0; i < 3; i++) {
    const done = completeTraining(state);
    assert.equal(done.value, null);
    assert.ok(state.training, '다음 회차가 이어져야 한다');
    assert.equal(state.training.endsAt, NOW + TRAIN_SECONDS * 1000 * (i + 1));
  }
  const last = completeTraining(state);
  assert.equal(last.value, before + 1);
  assert.equal(state.training, null);
  assert.equal(state.general.proficiency.force, 0);
});

check('연속 수련 오프라인: 자리 비운 사이 4회 연쇄 완료', () => {
  const state = createNewState(data, NOW, 'shu');
  const before = state.general.stats.wits;
  state.lastSeen = NOW;
  state.training = {
    stat: 'wits', generalId: 'main', endsAt: NOW + TRAIN_SECONDS * 1000,
    queue: 3,
  };
  const summary = settleOffline(state, NOW + 10 * 60 * 1000);
  assert.ok(summary && summary.trainingCompleted);
  assert.equal(summary.trainingCompleted.count, 4);
  assert.equal(state.general.stats.wits, before + 1);
  assert.equal(state.training, null);
});

check('연속 수련 상한: 군주 캡 도달 시 남은 예약 환불', () => {
  const state = createNewState(data, NOW, 'shu');
  state.character = {
    name: '테스트군주', level: 1, merit: 0,
    stats: { force: 99, wits: 70, leadership: 70 },
    proficiency: { force: 75, wits: 0, leadership: 0 },
    troopType: 'infantry', skill: null,
  };
  const gold0 = state.gold;
  state.training = {
    stat: 'force', generalId: 'character', endsAt: NOW, queue: 3,
  };
  const done = completeTraining(state);
  assert.equal(done.value, 100);
  assert.equal(done.refunded, 3 * TRAIN_COST_GOLD);
  assert.equal(state.gold, gold0 + 3 * TRAIN_COST_GOLD);
  assert.equal(state.training, null, '캡 이후 예약은 멈춰야 한다');
});

check('연속 수련 정규화: 옛 세이브 queue 없음·과대값 클램프', () => {
  const state = createNewState(data, NOW, 'shu');
  const raw = JSON.parse(JSON.stringify(state));
  raw.training = { stat: 'force', generalId: 'main', endsAt: NOW + 1000 };
  assert.equal(normalizeState(raw, data, NOW).training.queue, 0);
  raw.training.queue = 99;
  assert.equal(normalizeState(raw, data, NOW).training.queue, 3);
});

check('시설 일괄: 가장 싼 시설부터 최대 5회, 개별 비용 합과 동일', () => {
  const state = createNewState(data, NOW, 'shu');
  state.gold = 100000;
  const plan = facilityBulkPlan(state);
  assert.equal(plan.steps.length, 5);
  // 농지 80 → 시장 100 → 병영 120 → 농지 124 → 시장 155 순으로 싸다.
  assert.deepEqual(plan.steps.map((s) => s.kind),
    ['farm', 'market', 'barracks', 'farm', 'market']);
  const manual = plan.steps.reduce(
    (sum, s) => sum + facilityUpgradeCost(s.kind, s.from), 0);
  assert.equal(plan.totalCost, manual);
  const gold0 = state.gold;
  const result = applyFacilityBulk(state);
  assert.equal(result.ok, true);
  assert.equal(state.gold, gold0 - plan.totalCost);
  for (const kind of ['market', 'farm', 'barracks']) {
    assert.equal(state.facilities[kind], plan.levels[kind]);
  }
});

check('시설 일괄: 금 부족·전부 최대면 사유와 함께 실패, 상태 불변', () => {
  const state = createNewState(data, NOW, 'shu');
  state.gold = 50;
  const lack = applyFacilityBulk(state);
  assert.equal(lack.ok, false);
  assert.ok(lack.error.includes('부족'));
  assert.equal(state.gold, 50);
  assert.equal(state.facilities.market, 1);
  assert.equal(state.facilities.farm, 1);
  assert.equal(state.facilities.barracks, 1);
  state.gold = 1000000;
  state.facilities = { market: 15, farm: 15, barracks: 15 };
  const maxed = applyFacilityBulk(state);
  assert.equal(maxed.ok, false);
  assert.ok(maxed.error.includes('최대'));
  assert.equal(state.gold, 1000000);
});

check('군량 시장 배수: 5회분 교환·부족 사유·왕복 차익 없음', () => {
  const state = createNewState(data, NOW, 'shu');
  const gold0 = state.gold;
  const grain0 = state.grain;
  const buy = exchangeResources(state, 'buy-grain', 5);
  assert.equal(buy.ok, true);
  assert.equal(buy.times, 5);
  assert.equal(state.gold, gold0 - 2500);
  assert.equal(state.grain, grain0 + 2000);
  const sell = exchangeResources(state, 'sell-grain', 5);
  assert.equal(sell.ok, true);
  assert.equal(state.grain, grain0 - 500);
  assert.equal(state.gold, gold0 - 2500 + 1750);
  assert.ok(state.gold < gold0, '왕복 교환으로 금이 늘면 안 된다');
  state.gold = 1000;
  const lack = exchangeResources(state, 'buy-grain', 5);
  assert.equal(lack.ok, false);
  assert.ok(lack.error.includes('부족'));
  assert.equal(state.gold, 1000, '실패한 교환은 자원을 건드리지 않는다');
  // 배수 클램프: 99를 줘도 10회분까지만.
  state.gold = 100000;
  const clamped = exchangeResources(state, 'buy-grain', 99);
  assert.equal(clamped.times, 10);
});

check('콘텐츠·UI: 토벌 8종, 업적 36종, 일괄·연속 문구와 캐시 v37', () => {
  assert.equal(WEEKLY_EVENTS.length, 8);
  assert.ok(WEEKLY_EVENTS.some((e) => e.id === 'black-robe'));
  assert.equal(ACHIEVEMENTS.length, 36);
  assert.ok(ACHIEVEMENTS.some((a) => a.id === 'train-50' && a.key === 'train'));
  assert.ok(ACHIEVEMENTS.some(
    (a) => a.id === 'upgrade-30' && a.key === 'upgrade'));
  const ui = readFileSync(new URL('../src/ui.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  for (const text of [
    'upgrade-bulk', '시설 일괄 레벨업', '연속 수련', '연속 수련 예약',
    'data-times', '회분',
  ]) {
    assert.ok(ui.includes(text), text + ' 누락');
  }
  assert.ok(css.includes('.train-actions'));
  assert.ok(css.includes('.facility-bulk-btn'));
  const cacheVersion = index.match(/styles\.css\?v=(\d+)/)[1];
  assert.ok(Number(cacheVersion) >= 37);
  assert.ok(index.includes('src/main.js?v=' + cacheVersion));
  assert.ok(sw.includes('mug-samgukji-v' + cacheVersion));
});

console.log('next-phase-3: ' + passed + ' checks passed');
