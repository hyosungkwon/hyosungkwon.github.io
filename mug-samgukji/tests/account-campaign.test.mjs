import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  accountGeneralRecord, addGeneralCopy, collectedGeneral, createCharacter,
  createNewState, equipItem, equipmentBonus, generalEffectiveStats,
  normalizeState, recruitCostFor, recruitGeneral, STATE_VERSION,
} from '../src/state.js';
import {
  convertUnitTroopType, recruitCostGold, troopConversionPlan,
} from '../src/economy.js';
import { rulerEffects, rulerRawStats } from '../src/hero.js';
import {
  chooseEndgame, difficultyProfile, dispatchPlayer, unitTroopCap,
  updateEndgame,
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

function lateSave() {
  const state = createNewState(data, NOW, 'shu');
  createCharacter(state, {
    name: '효성', alloc: { force: 10, wits: 10, leadership: 10 },
  }, NOW);
  state.gold = 290083;
  state.grain = 134987;
  state.gems = 130;
  state.fame = 50940;
  state.rank = 7;
  state.troops = 8292;
  state.reserveTroops = 1485;
  state.facilities = { market: 15, farm: 15, barracks: 15, wall: 15 };
  // 장수 수집: 조운 ★5, 마초 ★3, 황개(오) ★2
  for (const [id, stars, copies] of [
    ['joun', 5, 8], ['macho', 3, 4], ['hwanggae', 2, 2],
  ]) {
    const g = data.generals.find((x) => x.id === id);
    const { record } = addGeneralCopy(state, g);
    record.stars = stars;
    record.copies = copies;
    state.account.generals[id] = JSON.parse(JSON.stringify(record));
  }
  state.equipment.push({
    id: 'eq-dragon-blade', name: '청룡언월도', slot: '무기', rarity: 'legend',
    bonus: { force: 14, leadership: 4 }, equipped: true,
    equippedBy: 'character', level: 10, proficiency: 0, copies: 8,
    breakthrough: 5,
  });
  data.fortresses.forEach((f) => { state.war.castles[f.id].owner = 'shu'; });
  updateEndgame(state, data, [], true);
  return state;
}

check('마이그레이션: v22 세이브가 도감·장비 소유자로 이관된다', () => {
  assert.equal(STATE_VERSION, 23);
  const state = lateSave();
  const raw = JSON.parse(JSON.stringify(state));
  raw.version = 22;
  delete raw.account;
  for (const item of raw.equipment) delete item.equippedBy;
  const loaded = normalizeState(raw, data, NOW + 1000);
  assert.equal(loaded.version, 23);
  assert.ok(collectedGeneral(loaded, 'joun'));
  assert.equal(accountGeneralRecord(loaded, 'joun').stars, 5);
  const blade = loaded.equipment.find((e) => e.id === 'eq-dragon-blade');
  assert.equal(blade.equippedBy, 'character');
  assert.equal(loaded.troops + loaded.reserveTroops, 8292 + 1485);
});

check('새 판: 계정 유지·판 초기화·시설 절반·세력 변경·계승 2명', () => {
  const state = lateSave();
  const result = chooseEndgame(state, data, 'new-campaign', NOW + 1000, {
    faction: 'wu',
    legacyIds: ['joun', 'macho', 'hwanggae'],
  });
  assert.equal(result.ok, true);
  assert.equal(state.playerFaction, 'wu');
  assert.equal(state.general.id, 'taesaja'); // 오 시작 장수
  assert.deepEqual(state.roster.map((r) => r.id), ['joun', 'macho']);
  assert.equal(state.roster[0].stars, 5); // 도감 성장 그대로
  assert.equal(state.units.length, 3);
  assert.equal(state.troops, 700);
  assert.equal(state.reserveTroops, 0);
  assert.equal(state.gold, 6000);
  assert.equal(state.grain, 1800);
  assert.equal(state.fame, 0);
  assert.equal(state.rank, 0);
  assert.deepEqual(state.facilities,
    { market: 8, farm: 8, barracks: 8, wall: 8 });
  // 계정 유지
  assert.equal(state.gems, 130 + 100); // 통일 보상 포함
  assert.ok(state.character);
  assert.ok(collectedGeneral(state, 'hwanggae'));
  assert.ok(state.equipment.some((e) => e.id === 'eq-dragon-blade'));
  // 2회차 시작 전력이 수비대 중앙값(약 1,100)을 압도하지 않는다
  const cap = unitTroopCap(state,
    generalEffectiveStats(state, 'main').leadership);
  assert.ok(cap < 700, '부대 상한 ' + cap);
  const loaded = normalizeState(JSON.parse(JSON.stringify(state)), data, NOW + 2000);
  assert.equal(loaded.playerFaction, 'wu');
  assert.equal(loaded.roster.length, 2);
});

check('재등용: 별 비례 비용, 미수집 타 세력은 차단, 수집 장수는 세력 무관', () => {
  const state = lateSave();
  chooseEndgame(state, data, 'new-campaign', NOW + 1000, {
    faction: 'wu', legacyIds: ['joun'],
  });
  // 마초 ★3 재등용: 기본 3,600 × (1+3×0.5)=9,000
  const macho = data.generals.find((g) => g.id === 'macho');
  const cost = recruitCostFor(state, macho);
  assert.equal(cost.rejoin, true);
  assert.equal(cost.gold, 9000);
  state.gold = 20000;
  const rejoined = recruitGeneral(state, data, 'macho');
  assert.equal(rejoined.ok, true);
  assert.equal(rejoined.rejoin, true);
  assert.equal(state.roster.find((r) => r.id === 'macho').stars, 3);
  // 미수집 타 세력(장료·위) 차단
  const blocked = recruitGeneral(state, data, 'jangryo');
  assert.equal(blocked.ok, false);
  // 수집한 타 세력 시작 장수(황충·촉)도 재등용 가능
  addGeneralCopy(state, data.generals.find((g) => g.id === 'hwangchung'));
  state.roster = state.roster.filter((r) => r.id !== 'hwangchung');
  const startCost = recruitCostFor(
    state, data.generals.find((g) => g.id === 'hwangchung'));
  assert.equal(startCost.rejoin, true);
  assert.ok(startCost.gold >= 2000);
});

check('장비 분리: 장수 무기·방어구, 군주 전역, 돌파 표시=실제', () => {
  const state = createNewState(data, NOW, 'wu');
  createCharacter(state, {
    name: '효성', alloc: { force: 10, wits: 10, leadership: 10 },
  }, NOW);
  recruitGeneral(state, data, 'hwanggae');
  state.gold = 100000;
  state.equipment.push(
    { id: 'eq-long-spear', name: '장창', slot: '무기', rarity: 'rare',
      bonus: { force: 7 }, equipped: false, equippedBy: null,
      level: 0, proficiency: 0, copies: 1, breakthrough: 0 },
    { id: 'eq-star-chart', name: '천문도', slot: '서책', rarity: 'epic',
      bonus: { wits: 10, leadership: 2 }, equipped: false, equippedBy: null,
      level: 0, proficiency: 0, copies: 1, breakthrough: 0 },
  );
  // 장수는 서책 불가
  assert.equal(equipItem(state, 'eq-star-chart', 'hwanggae').ok, false);
  // 장수 무기 장착 → 그 장수 스탯만 상승, 군주 전역에는 안 들어감
  const before = generalEffectiveStats(state, 'hwanggae').force;
  assert.equal(equipItem(state, 'eq-long-spear', 'hwanggae').ok, true);
  assert.equal(generalEffectiveStats(state, 'hwanggae').force, before + 7);
  assert.equal(rulerRawStats(state).force, state.character.stats.force);
  // 같은 장비를 군주에게 옮기면 장수에게서 빠진다
  assert.equal(equipItem(state, 'eq-long-spear', 'character').ok, true);
  assert.equal(generalEffectiveStats(state, 'hwanggae').force, before);
  assert.equal(rulerRawStats(state).force, state.character.stats.force + 7);
  // 돌파 보너스가 표시(equipmentBonus)와 실제 전역 효과에 똑같이 반영
  const blade = {
    id: 'eq-dragon-blade', name: '청룡언월도', slot: '무기', rarity: 'legend',
    bonus: { force: 14, leadership: 4 }, equipped: true,
    equippedBy: 'character', level: 10, proficiency: 0, copies: 8,
    breakthrough: 5,
  };
  state.equipment = [blade];
  assert.equal(equipmentBonus(blade).force, 63); // 14×3.0×1.5
  assert.equal(rulerRawStats(state).force,
    state.character.stats.force + equipmentBonus(blade).force);
  assert.ok(rulerEffects(state).overflow.force > 0);
});

check('징병 가격: 병종 전환 차액·재훈련·파견 차단으로 우회 불가', () => {
  const state = createNewState(data, NOW, 'wu');
  state.gold = 100000;
  const unit = state.units[0];
  unit.troopType = 'infantry';
  unit.size = 300;
  const plan = troopConversionPlan(state, unit, 'cavalry');
  // 보병 징병(900) + 전환 차액 = 기병 징병(1,440)과 같아야 한다
  assert.equal(recruitCostGold(300, 'infantry') + plan.cost,
    recruitCostGold(300, 'cavalry'));
  const goldBefore = state.gold;
  const result = convertUnitTroopType(state, unit, 'cavalry', state.war.tickCount);
  assert.equal(result.ok, true);
  assert.equal(state.gold, goldBefore - plan.cost);
  assert.ok(unit.retrainingUntilTick > state.war.tickCount);
  // 재훈련 중 파견 차단
  const target = data.fortresses.find(
    (f) => state.war.castles[f.id].owner !== 'wu' &&
      f.neighbors.includes(unit.station));
  if (target) {
    const dispatch = dispatchPlayer(state, data, target.id, 100, 0, {
      memberId: 'unit:' + unit.id, unitId: unit.id, name: '1부대',
      troopType: unit.troopType, skill: null, station: unit.station,
      leadership: 70,
    });
    assert.equal(dispatch.ok, false);
    assert.match(dispatch.error, /재훈련/);
  }
  // 하향 전환은 환불 없음
  state.war.tickCount = unit.retrainingUntilTick;
  const gold2 = state.gold;
  const down = convertUnitTroopType(state, unit, 'infantry', state.war.tickCount);
  assert.equal(down.ok, true);
  assert.equal(down.cost, 0);
  assert.equal(state.gold, gold2);
});

check('도전 단계 보정: 단계당 적 전투력 +9%·회복 +10%', () => {
  const state = createNewState(data, NOW, 'wu');
  state.campaign.challengeLevel = 5;
  const profile = difficultyProfile(state);
  assert.ok(Math.abs(profile.aiPowerMultiplier - 1.45) < 1e-9);
  assert.ok(Math.abs(profile.garrisonPowerMultiplier - 1.45) < 1e-9);
  assert.ok(Math.abs(profile.aiRegenMultiplier - 1.5) < 1e-9);
  assert.ok(Math.abs(profile.warRewardMultiplier - 1.5) < 1e-9);
});

check('전설·궁병 장수: 세력별 전설 1명·궁병 1명 이상, 뽑기 풀 반영', () => {
  for (const faction of ['wei', 'shu', 'wu', 'yuan', 'gongsun', 'mateng', 'dong', 'tao']) {
    const legends = data.generals.filter(
      (g) => g.faction === faction && g.rarity === 'legend');
    assert.equal(legends.length, 1, faction);
    assert.ok(data.generals.some(
      (g) => g.faction === faction && g.troopType === 'archer'), faction);
  }
  assert.equal(data.generals.filter((g) => g.troopType === 'archer').length, 10);
});

console.log('account-campaign: ' + passed + ' checks passed');
