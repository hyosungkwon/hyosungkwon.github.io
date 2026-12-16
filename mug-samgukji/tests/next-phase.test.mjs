import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createNewState, generalGachaPool, isFortressGeneralUnlocked,
  recruitCostFor, recruitGeneral,
} from '../src/state.js';
import {
  convertUnitTroopType, recruitCostGold, troopConversionPlan,
} from '../src/economy.js';
import { ACHIEVEMENTS, recordMetaEvent, SEASON_GOALS } from '../src/meta.js';
import { difficultyProfile, WEEKLY_EVENTS } from '../src/war.js';

const load = (name) => JSON.parse(
  readFileSync(new URL('../data/' + name, import.meta.url)));
const data = {
  generals: load('generals.json'),
  troopTypes: load('troopTypes.json'),
  fortresses: load('fortresses.json'),
  members: load('members.json'),
};
const NOW = new Date(2026, 11, 14, 12, 0, 0).getTime();
let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log('ok -', name);
}

check('성 해금 장수: 건업 보유 시 엄백호·장영 등용·뽑기 풀 진입', () => {
  const state = createNewState(data, NOW, 'wu');
  const eom = data.generals.find((g) => g.id === 'eombaekho');
  const jang = data.generals.find((g) => g.id === 'jangyeong');
  assert.equal(isFortressGeneralUnlocked(state, eom), true);
  const poolIds = generalGachaPool(state, data).map((g) => g.id);
  assert.ok(poolIds.includes('eombaekho') && poolIds.includes('jangyeong'));
  assert.equal(poolIds.length, 10);
  state.gold = 5000;
  const result = recruitGeneral(state, data, 'eombaekho');
  assert.equal(result.ok, true);
  assert.equal(result.cost.gold, 900);
  // 건업을 잃으면 아직 수집하지 못한 장영은 다시 잠긴다.
  state.war.castles.geoneop.owner = 'wei';
  assert.equal(isFortressGeneralUnlocked(state, jang), false);
  assert.equal(recruitGeneral(state, data, 'jangyeong').ok, false);
  assert.ok(!generalGachaPool(state, data).some((g) => g.id === 'jangyeong'));
});

check('병종 전환: 목표를 줄여도 상한 기준 비용이라 우회 불가', () => {
  const state = createNewState(data, NOW, 'wu');
  state.gold = 100000;
  const unit = state.units[0];
  unit.troopType = 'infantry';
  unit.size = 100; // 목표를 최소로 줄인 상태
  const plan = troopConversionPlan(state, unit, 'cavalry', 1000);
  assert.equal(plan.costSize, 1000);
  assert.equal(plan.cost,
    recruitCostGold(1000, 'cavalry') - recruitCostGold(1000, 'infantry'));
  const result = convertUnitTroopType(
    state, unit, 'cavalry', state.war.tickCount, 1000);
  assert.equal(result.ok, true);
  assert.equal(result.cost, plan.cost);
  // 재훈련 시간도 상한 기준이라 목표를 줄여 우회할 수 없다.
  assert.equal(result.retrainTicks, 20);
});

check('난이도: 도전 회복 완화와 관직·시즌·도전 중첩 상한', () => {
  const state = createNewState(data, NOW, 'wu');
  state.campaign.challengeLevel = 5;
  let profile = difficultyProfile(state);
  assert.ok(Math.abs(profile.aiPowerMultiplier - 1.45) < 1e-9);
  assert.ok(Math.abs(profile.aiRegenMultiplier - 1.4) < 1e-9);
  state.rank = 7;
  state.meta.season.number = 7;
  profile = difficultyProfile(state);
  assert.equal(profile.aiPowerMultiplier, 1.6);
  assert.equal(profile.garrisonPowerMultiplier, 1.6);
  assert.equal(profile.aiRegenMultiplier, 1.65);
  assert.equal(profile.garrisonRegenMultiplier, 1.65);
});

check('콘텐츠: 이벤트 8종·시즌 목표 8종·업적 36종과 등용 시즌 진행', () => {
  assert.equal(WEEKLY_EVENTS.length, 8);
  assert.equal(SEASON_GOALS.length, 8);
  assert.equal(ACHIEVEMENTS.length, 36);
  const state = createNewState(data, NOW, 'shu');
  recordMetaEvent(state, 'recruitGeneral', 3);
  assert.equal(state.meta.season.progress.recruitGenerals, 3);
  assert.equal(state.meta.stats.recruitGenerals, 3);
});

check('재등용 비용 내역: 기본 비용과 별 배율을 함께 반환', () => {
  const state = createNewState(data, NOW, 'wu');
  const macho = data.generals.find((g) => g.id === 'macho');
  state.account.generals.macho = {
    id: 'macho', stats: { ...macho.stats },
    proficiency: { force: 0, wits: 0, leadership: 0 },
    troopType: macho.troopType, copies: 4, stars: 3,
  };
  const cost = recruitCostFor(state, macho);
  assert.equal(cost.rejoin, true);
  assert.equal(cost.baseGold, 3600);
  assert.equal(cost.mult, 2.5);
  assert.equal(cost.gold, 9000);
});

check('UI 문구: 계승 요약·등용 필터·장비 대상·재훈련 상태가 있다', () => {
  const ui = readFileSync(new URL('../src/ui.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  for (const text of [
    '새 판 준비:', '후보 접기', 'recruit-filter', '지금 가능',
    '재등용 비용: 기본 금', 'equip-owner-summary', '에게서 옮겨 장착',
    '병종 재훈련', '현재 병종',
  ]) {
    assert.ok(ui.includes(text) || css.includes(text), text + ' 누락');
  }
  assert.ok(css.includes('grid-template-columns: minmax(160px, 1fr) auto'));
});

console.log('next-phase: ' + passed + ' checks passed');
