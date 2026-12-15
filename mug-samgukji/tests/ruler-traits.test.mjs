import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createNewState, enhanceCost, normalizeState, STATE_VERSION } from '../src/state.js';
import {
  availableRankTraitPicks, availableSeasonTraitPoints, selectRulerTrait,
  traitEffects, TRAIT_TIERS,
} from '../src/traits.js';
import { incomeMultiplier, recruitQueuePerTick, troopCap } from '../src/economy.js';
import { fameGain } from '../src/hero.js';
import { ensureSeason, SEASON_GOALS, SEASON_MS } from '../src/meta.js';
import { dispatchGrainRate, marchTicksPerStep, unitTroopCap } from '../src/war.js';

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

check('관직 단계마다 2택 1 특성을 고를 수 있고 미도달 관직은 막힌다', () => {
  const state = createNewState(data, NOW, 'wu');
  assert.equal(TRAIT_TIERS.length, 7);
  assert.equal(availableRankTraitPicks(state), 0);
  assert.equal(selectRulerTrait(state, 'recruit-discount').ok, false);

  state.rank = 1;
  assert.equal(availableRankTraitPicks(state), 1);
  const pick1 = selectRulerTrait(state, 'recruit-discount');
  assert.equal(pick1.ok, true);
  assert.equal(pick1.usedSeasonPoint, false);
  assert.equal(availableRankTraitPicks(state), 0);

  // 시즌 포인트 없이는 같은 단계의 반대 특성을 고를 수 없다.
  const second = selectRulerTrait(state, 'rapid-muster');
  assert.equal(second.ok, false);
  assert.match(second.error, /시즌 특성 포인트/);
});

check('시즌 목표 3개 이상 완료 시 시즌 특성 포인트 1점을 받아 반대 특성도 연다', () => {
  const state = createNewState(data, NOW, 'shu');
  state.rank = 1;
  assert.equal(selectRulerTrait(state, 'recruit-discount').ok, true);
  // 시즌 목표 3개 달성 후 시즌 종료 정산
  for (const goal of SEASON_GOALS.slice(0, 3)) {
    state.meta.season.progress[goal.id] = goal.goal;
  }
  const ended = ensureSeason(state, NOW + SEASON_MS + 1000);
  assert.equal(ended.length, 1);
  assert.equal(ended[0].traitPointsEarned, 1);
  assert.equal(availableSeasonTraitPoints(state), 1);

  const dual = selectRulerTrait(state, 'rapid-muster');
  assert.equal(dual.ok, true);
  assert.equal(dual.usedSeasonPoint, true);
  assert.equal(availableSeasonTraitPoints(state), 0);
});

check('선택한 특성이 징병·행군·군량·상한·내정·명성·강화 비용에 반영된다', () => {
  const base = createNewState(data, NOW, 'wei');
  base.rank = 7;
  const buffed = createNewState(data, NOW, 'wei');
  buffed.rank = 7;
  assert.equal(selectRulerTrait(buffed, 'rapid-muster').ok, true);
  assert.equal(selectRulerTrait(buffed, 'swift-march').ok, true);
  assert.equal(selectRulerTrait(buffed, 'iron-defense').ok, true);
  assert.equal(selectRulerTrait(buffed, 'fame-banner').ok, true);
  assert.equal(selectRulerTrait(buffed, 'expanded-ranks').ok, true);
  assert.equal(selectRulerTrait(buffed, 'forge-economy').ok, true);
  assert.equal(selectRulerTrait(buffed, 'imperial-logistics').ok, true);

  assert.ok(recruitQueuePerTick(buffed) > recruitQueuePerTick(base));
  assert.ok(marchTicksPerStep('infantry', buffed) < marchTicksPerStep('infantry', base));
  assert.ok(dispatchGrainRate(buffed, null, 1) < dispatchGrainRate(base, null, 1));
  assert.equal(unitTroopCap(buffed, 60) - unitTroopCap(base, 60), 80);
  assert.equal(troopCap(buffed) - troopCap(base), 300);
  assert.ok(fameGain(buffed, 100) > fameGain(base, 100));
  assert.ok(enhanceCost(buffed.equipment[0], buffed) < enhanceCost(base.equipment[0], base));
  assert.equal(traitEffects(buffed).defensePowerMultiplier, 1.1);
  assert.equal(traitEffects(buffed).recruitDiscount, 0.1);

  // 대창 비축 특성 확인
  const econ = createNewState(data, NOW, 'wei');
  econ.rank = 5;
  const beforeIncome = incomeMultiplier(econ);
  assert.equal(selectRulerTrait(econ, 'grand-granary').ok, true);
  assert.ok(incomeMultiplier(econ) > beforeIncome);
});

check('v18 세이브가 v19로 마이그레이션되며 특성 필드가 안전하게 채워진다', () => {
  const old = createNewState(data, NOW, 'wu');
  old.version = 18;
  delete old.rulerTraits;
  const loaded = normalizeState(JSON.parse(JSON.stringify(old)), data, NOW);
  assert.equal(loaded.version, STATE_VERSION);
  assert.equal(STATE_VERSION, 20);
  assert.deepEqual(loaded.rulerTraits, {
    selected: [], seasonPoints: 0, spentSeasonPoints: 0,
  });
});

console.log(passed + ' ruler traits checks passed');
