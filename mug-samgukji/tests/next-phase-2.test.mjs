// v32: 태세 일괄 프리셋·통일 진척·군량 시장 교환·토벌 8종 검증.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createNewState } from '../src/state.js';
import { exchangeResources, RESOURCE_EXCHANGES } from '../src/economy.js';
import {
  applyCastleStancePreset, castleStanceGroups, endgameStatus,
  ownedCastleIds, WEEKLY_EVENTS,
} from '../src/war.js';

const load = (name) => JSON.parse(
  readFileSync(new URL('../data/' + name, import.meta.url)));
const data = {
  generals: load('generals.json'),
  troopTypes: load('troopTypes.json'),
  fortresses: load('fortresses.json'),
  members: load('members.json'),
};
const NOW = new Date(2026, 11, 16, 18, 45, 0).getTime();
let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log('ok -', name);
}

check('태세 그룹: 전선은 적 인접, 후방은 비인접, 합은 내 성 수', () => {
  const state = createNewState(data, NOW, 'shu');
  const groups = castleStanceGroups(state, data);
  assert.equal(groups.frontline.length + groups.interior.length,
    ownedCastleIds(state, data, 'shu').length);
  assert.ok(groups.frontline.length > 0);
  for (const id of groups.frontline) {
    const fortress = data.fortresses.find((f) => f.id === id);
    assert.ok(fortress.neighbors.some(
      (n) => state.war.castles[n].owner !== 'shu'), id + ' 전선 판정 오류');
  }
  for (const id of groups.interior) {
    const fortress = data.fortresses.find((f) => f.id === id);
    assert.ok(fortress.neighbors.every(
      (n) => state.war.castles[n].owner === 'shu'), id + ' 후방 판정 오류');
  }
});

check('태세 일괄: 전선 수성·후방 징병, 재적용은 오류, 적 성 불변', () => {
  const state = createNewState(data, NOW, 'shu');
  const enemyBefore = data.fortresses
    .filter((f) => state.war.castles[f.id].owner !== 'shu')
    .map((f) => state.war.castles[f.id].stance);
  const result = applyCastleStancePreset(state, data, 'frontline');
  assert.equal(result.ok, true);
  assert.ok(result.changed > 0);
  const groups = castleStanceGroups(state, data);
  for (const id of groups.frontline) {
    assert.equal(state.war.castles[id].stance, 'fortress');
  }
  for (const id of groups.interior) {
    assert.equal(state.war.castles[id].stance, 'recruit');
  }
  const again = applyCastleStancePreset(state, data, 'frontline');
  assert.equal(again.ok, false, '같은 프리셋 재적용은 막아야 한다');
  const enemyAfter = data.fortresses
    .filter((f) => state.war.castles[f.id].owner !== 'shu')
    .map((f) => state.war.castles[f.id].stance);
  assert.deepEqual(enemyAfter, enemyBefore, '적 성 태세가 바뀌면 안 된다');
  const all = applyCastleStancePreset(state, data, 'balanced');
  assert.equal(all.ok, true);
  for (const id of ownedCastleIds(state, data, 'shu')) {
    assert.equal(state.war.castles[id].stance, 'balanced');
  }
  assert.equal(applyCastleStancePreset(state, data, 'nope').ok, false);
});

check('통일 진척: 내 성·남은 성·견제까지·남은 세력', () => {
  const state = createNewState(data, NOW, 'wu');
  let status = endgameStatus(state, data);
  assert.equal(status.playerCastles, 7);
  assert.equal(status.remainingCastles, 36);
  assert.equal(status.aliveFactions, 8);
  assert.equal(status.pressureIn, 35 - status.castles);
  // 내 성을 34곳으로 만들면 통일까지 9성, 선두 견제까지 1성.
  let owned = 0;
  for (const fortress of data.fortresses) {
    if (owned < 34) {
      state.war.castles[fortress.id].owner = 'wu';
      owned += 1;
    } else {
      state.war.castles[fortress.id].owner = 'wei';
    }
  }
  status = endgameStatus(state, data);
  assert.equal(status.playerCastles, 34);
  assert.equal(status.remainingCastles, 9);
  assert.equal(status.pressureIn, 1);
});

check('군량 시장: 교환·부족 사유·왕복 차익 없음', () => {
  const state = createNewState(data, NOW, 'shu');
  const gold0 = state.gold;
  const grain0 = state.grain;
  const buy = exchangeResources(state, 'buy-grain');
  assert.equal(buy.ok, true);
  assert.equal(state.gold, gold0 - 500);
  assert.equal(state.grain, grain0 + 400);
  const sell = exchangeResources(state, 'sell-grain');
  assert.equal(sell.ok, true);
  assert.equal(state.grain, grain0 + 400 - 500);
  assert.equal(state.gold, gold0 - 500 + 350);
  assert.ok(state.gold < gold0, '왕복 교환으로 금이 늘면 안 된다');
  state.gold = 100;
  const lack = exchangeResources(state, 'buy-grain');
  assert.equal(lack.ok, false);
  assert.ok(lack.error.includes('부족'));
  assert.equal(state.gold, 100, '실패한 교환은 자원을 건드리지 않는다');
  assert.equal(exchangeResources(state, 'nope').ok, false);
  // 가격 구조 자체가 차익을 막는다: 군량 500 매수 비용 > 매도 수입.
  const buyCostFor500 = RESOURCE_EXCHANGES['buy-grain'].give.gold /
    RESOURCE_EXCHANGES['buy-grain'].get.grain * 500;
  assert.ok(buyCostFor500 > RESOURCE_EXCHANGES['sell-grain'].get.gold);
});

check('콘텐츠·UI: 토벌 8종, 일괄 태세·교환·통일 진척 문구', () => {
  assert.equal(WEEKLY_EVENTS.length, 8);
  assert.ok(WEEKLY_EVENTS.some((e) => e.id === 'mountain-bandits'));
  const ui = readFileSync(new URL('../src/ui.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  for (const text of [
    'castle-stance-bulk', '성 태세 일괄 적용', '전선 수성·후방 징병',
    'resource-exchange', '군량 시장', '통일까지', '연합 견제까지',
    '남은 세력',
  ]) {
    assert.ok(ui.includes(text), text + ' 누락');
  }
  assert.ok(css.includes('.stance-preset-grid'));
  assert.ok(css.includes('.exchange-grid'));
  assert.ok(!css.includes('.next-goal span { min-width: 0;'),
    '다음 목표 텍스트 열 최소폭이 보장돼야 한다');
});

console.log('next-phase-2: ' + passed + ' checks passed');
