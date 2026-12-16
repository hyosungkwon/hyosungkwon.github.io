import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { counterMultiplierForSkill } from '../src/combat.js';
import {
  breakthroughCost, breakthroughEquipment, createNewState, drawGeneralGacha,
  equipmentBonus, generalCopies, generalEffectiveStats, generalGachaPool,
  generalGachaRates, generalStars, normalizeState, recruitGeneral,
  starUpCost, starUpGeneral, STATE_VERSION,
} from '../src/state.js';
import {
  dispatchGrainRate, dispatchPlayer, ownedCastleIds, settleWar,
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


// 장기 시뮬레이션 시드 고정: 무작위 흔들림으로 간헐 실패하지 않게 한다.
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

function freshState(faction) {
  return createNewState(data, NOW, faction || 'wu');
}

// 결정적 난수 (mulberry32)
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

check('별 올리기: 복사본 소모·부족 시 실패·최고 별', () => {
  const state = freshState();
  state.gold = 100000;
  state.fame = 10000;
  recruitGeneral(state, data, 'hwanggae');
  const record = state.roster.find((r) => r.id === 'hwanggae');
  assert.equal(generalStars(record), 1);
  assert.equal(starUpCost(record), 1);
  // 여분 복사본이 없으면 실패하고 아무것도 소모되지 않는다.
  const fail = starUpGeneral(state, data, 'hwanggae');
  assert.equal(fail.ok, false);
  assert.equal(record.copies, 1);
  assert.equal(generalStars(record), 1);
  // 중복 7개를 더 모으면 ★5까지 정확히 소모된다 (1+1+2+3).
  for (let i = 0; i < 7; i += 1) recruitGeneral(state, data, 'hwanggae');
  assert.equal(record.copies, 8);
  for (const expected of [2, 3, 4, 5]) {
    const result = starUpGeneral(state, data, 'hwanggae');
    assert.equal(result.ok, true);
    assert.equal(result.stars, expected);
  }
  assert.equal(record.copies, 1, '본체 1개는 남아야 한다');
  assert.equal(starUpCost(record), null);
  assert.equal(starUpGeneral(state, data, 'hwanggae').ok, false);
});

check('별 능력치 보너스와 특기 강화', () => {
  const state = freshState();
  state.gold = 100000;
  recruitGeneral(state, data, 'hwanggae'); // 황개 무력 78 지력 50 통솔 72
  const record = state.roster.find((r) => r.id === 'hwanggae');
  record.copies = 8;
  starUpGeneral(state, data, 'hwanggae');
  starUpGeneral(state, data, 'hwanggae');
  starUpGeneral(state, data, 'hwanggae');
  starUpGeneral(state, data, 'hwanggae');
  const stats = generalEffectiveStats(state, 'hwanggae');
  assert.deepEqual(stats, { force: 86, wits: 58, leadership: 80 });
  // 군략 상성 보정: ★1 0.85/1.35 → ★5 0.89/1.39
  assert.equal(counterMultiplierForSkill('infantry', 'cavalry', 'strategy', 1), 1.35);
  assert.ok(Math.abs(
    counterMultiplierForSkill('infantry', 'cavalry', 'strategy', 5) - 1.39) < 1e-9);
  assert.ok(Math.abs(
    counterMultiplierForSkill('cavalry', 'infantry', 'strategy', 5) - 0.89) < 1e-9);
  assert.equal(counterMultiplierForSkill('infantry', 'cavalry', 'charge', 5), 1.3);
  // 군수 군량 할인: ★1 절반 → ★5 30%
  const base = dispatchGrainRate(state, null, 1);
  assert.ok(Math.abs(dispatchGrainRate(state, 'logistics', 1) - base * 0.5) < 1e-9);
  assert.ok(Math.abs(dispatchGrainRate(state, 'logistics', 5) - base * 0.3) < 1e-9);
});

check('돌격 특기 버프가 별만큼 커져 파견에 반영된다', () => {
  const state = freshState(); // 오 태사자(돌격) 주장수
  state.troops = 1000;
  state.grain = 10000;
  const result = dispatchPlayer(state, data, 'suchun', 300, 0, {
    memberId: 'unit:unit-1', unitId: 'unit-1', station: 'hapbi',
    name: '1부대', troopType: 'cavalry', skill: 'charge', stars: 5,
  }, { mode: 'express' });
  assert.equal(result.ok, true);
  const march = state.war.marches[state.war.marches.length - 1];
  assert.equal(march.stars, 5);
  // baseBuff = 0 + 돌격 6% + 별 4% (사기 보정은 buff에만 곱해진다)
  assert.ok(Math.abs(march.baseBuff - 0.10) < 1e-9);
});

check('장비 돌파: 복사본 소모·보너스 상승·최고 단계', () => {
  const state = freshState();
  const item = state.equipment[0]; // 철검 무력 +3
  assert.equal(item.breakthrough, 0);
  assert.equal(breakthroughCost(item), 1);
  assert.equal(breakthroughEquipment(state, item.id).ok, false);
  assert.equal(item.copies, 1);
  item.copies = 8; // 1+1+1+2+2 = 7 소모
  for (const expected of [1, 2, 3, 4, 5]) {
    const result = breakthroughEquipment(state, item.id);
    assert.equal(result.ok, true);
    assert.equal(result.breakthrough, expected);
  }
  assert.equal(item.copies, 1);
  assert.equal(breakthroughCost(item), null);
  assert.equal(breakthroughEquipment(state, item.id).ok, false);
  // 돌파 5단계 보너스: 3 × 1.5 = 4.5 → 반올림 5 (강화 0단계 기준)
  assert.equal(equipmentBonus(item).force, 5);
  item.level = 10; // 강화 +200%와 곱연산: 3 × 3 × 1.5 = 13.5 → 14
  assert.equal(equipmentBonus(item).force, 14);
});

check('장수 뽑기 풀·공개 확률·비용·중복 쌓기', () => {
  const state = freshState('wu');
  const pool = generalGachaPool(state, data);
  assert.deepEqual(pool.map((g) => g.name),
    ['태사자', '엄백호', '장영', '정보', '황개', '노숙', '감녕', '육손', '주유', '정봉']);
  // 건업 해금 일반 2명이 들어와 네 등급 가중치가 그대로 공개된다.
  assert.deepEqual(generalGachaRates(state, data),
    { common: 55, rare: 30, epic: 12, legend: 3 });
  state.gold = 10000;
  const one = drawGeneralGacha(state, data, 1, () => 0);
  assert.equal(one.ok, true);
  assert.equal(one.cost, 1000);
  assert.equal(one.results[0].general.name, '엄백호');
  assert.equal(one.results[0].duplicate, false, '건업 해금 장수가 나와야 한다');
  assert.equal(generalCopies(state, 'eombaekho'), 1);
  assert.equal(state.gold, 9000);
  // 금 부족이면 실패하고 차감되지 않는다.
  state.gold = 500;
  assert.equal(drawGeneralGacha(state, data, 1, () => 0).ok, false);
  assert.equal(state.gold, 500);
});

check('장수 뽑기 천장과 10회 희귀 보장', () => {
  const pityState = freshState('wu');
  pityState.gold = 10000;
  pityState.generalGacha.pityEpic = 29;
  const pity = drawGeneralGacha(pityState, data, 1, () => 0);
  assert.equal(pity.results[0].general.rarity, 'epic');
  assert.equal(pity.results[0].general.name, '노숙');
  assert.equal(pity.results[0].pity, 'epic');
  assert.equal(pityState.generalGacha.pityEpic, 0);

  // 공손찬 풀은 일반 4명 + 희귀 3명 + 전설 1명이라 10회 보장이 작동한다.
  const tenState = freshState('gongsun');
  assert.deepEqual(generalGachaRates(tenState, data),
    { common: 62.5, rare: 34.1, legend: 3.4 });
  tenState.gold = 20000;
  const ten = drawGeneralGacha(tenState, data, 10, () => 0);
  assert.equal(ten.cost, 9000);
  assert.equal(ten.results.length, 10);
  assert.equal(ten.results[9].general.rarity, 'rare');
  assert.equal(ten.results[9].pity, 'rare');
});

check('장수 뽑기 분포와 별 재료 수급 속도', () => {
  const state = freshState('wu');
  state.gold = 100000000;
  const rng = seededRng(20261213);
  const counts = { common: 0, rare: 0, epic: 0, legend: 0 };
  let draws = 0;
  while (draws < 10000) {
    const result = drawGeneralGacha(state, data, 10, rng);
    assert.equal(result.ok, true);
    for (const r of result.results) counts[r.general.rarity] += 1;
    draws += 10;
  }
  // 공개 확률 일반 55%·희귀 30%·영웅 12%·전설 3%에 천장 효과가 조금 얹힌다.
  assert.ok(counts.epic > 900 && counts.epic < 1600, 'epic ' + counts.epic);
  assert.ok(counts.legend > 180 && counts.legend < 500,
    'legend ' + counts.legend);
  assert.equal(counts.common + counts.rare + counts.epic + counts.legend, 10000);
  // 10,000회면 풀 전원 ★5 재료(여분 7개)를 한참 넘게 모은다.
  for (const g of generalGachaPool(state, data)) {
    assert.ok(generalCopies(state, g.id) > 100, g.name);
  }
  console.log('  분포', counts);
});

check('옛 세이브 마이그레이션: 별·돌파·장수 뽑기 기본값과 병합 유지', () => {
  const state = freshState();
  const raw = JSON.parse(JSON.stringify(state));
  raw.version = 12;
  delete raw.generalGacha;
  delete raw.general.stars;
  delete raw.equipment[0].breakthrough;
  raw.roster = [
    { id: 'hwanggae', stats: { force: 78, wits: 50, leadership: 72 },
      proficiency: { force: 0, wits: 0, leadership: 0 },
      troopType: 'infantry', copies: 2, stars: 3 },
    { id: 'hwanggae', stats: { force: 78, wits: 50, leadership: 72 },
      proficiency: { force: 0, wits: 0, leadership: 0 },
      troopType: 'infantry', copies: 1, stars: 9 },
  ];
  raw.equipment.push({
    id: raw.equipment[0].id, name: raw.equipment[0].name, slot: '무기',
    rarity: 'common', bonus: { force: 3 }, equipped: false, level: 0,
    proficiency: 0, copies: 3, breakthrough: 4,
  });
  const loaded = normalizeState(raw, data, NOW);
  assert.equal(loaded.version, STATE_VERSION);
  assert.equal(STATE_VERSION, 23);
  assert.deepEqual(loaded.generalGacha, { pityEpic: 0, totalDraws: 0 });
  assert.equal(loaded.general.stars, 1);
  const hwanggae = loaded.roster.find((r) => r.id === 'hwanggae');
  assert.equal(hwanggae.copies, 3);
  assert.equal(hwanggae.stars, 5, '병합 시 높은 별을 유지하고 상한으로 자른다');
  assert.equal(loaded.equipment.length, 1);
  assert.equal(loaded.equipment[0].copies, 4);
  assert.equal(loaded.equipment[0].breakthrough, 4);
});

check('무개입 3일 시뮬레이션: 전멸 세력 없음', () => {
  for (const [index, faction] of
    ['wei', 'shu', 'wu', 'yuan', 'gongsun', 'mateng', 'dong', 'tao'].entries()) {
    const state = withSeed(20261215 + index, (rng) => {
      const state = freshState(faction);
      settleWar(state, data, NOW + 3 * 24 * 3600 * 1000, 3 * 24 * 3600, rng);
      return state;
    });
    for (const f of ['wei', 'shu', 'wu', 'yuan', 'gongsun', 'mateng', 'dong', 'tao']) {
      assert.ok(ownedCastleIds(state, data, f).length >= 1,
        faction + ' 시작에서 ' + f + ' 전멸');
    }
  }
});

console.log('\n' + passed + ' star/breakthrough checks passed');
