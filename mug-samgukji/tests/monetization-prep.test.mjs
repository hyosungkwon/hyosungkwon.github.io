// 수익화 준비(보석·상점·광고 보상)와 Firebase 멀티 준비(로컬 폴백) 검증.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createNewState, drawEquipmentGacha, drawGeneralGacha, normalizeState,
  STATE_VERSION,
} from '../src/state.js';
import {
  adRewardStatus, buyGemPack, buyShopItem, claimAdReward,
  STARTING_GEMS,
} from '../src/monetization.js';
import {
  buildSyncSnapshot, multiplayerStatus, requestSync,
} from '../src/multiplayer.js';
import { claimAchievement, claimSeasonGoal } from '../src/meta.js';
import { claimDailyCheckin } from '../src/retention.js';

const data = {
  generals: JSON.parse(readFileSync(new URL('../data/generals.json', import.meta.url))),
  fortresses: JSON.parse(readFileSync(new URL('../data/fortresses.json', import.meta.url))),
  members: JSON.parse(readFileSync(new URL('../data/members.json', import.meta.url))),
  troopTypes: JSON.parse(readFileSync(new URL('../data/troopTypes.json', import.meta.url))),
};
const now = new Date('2026-12-15T12:00:00+09:00').getTime();
let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log('ok -', name);
}

check('새 게임 시작 보석과 준비 상태 기본값', () => {
  const state = createNewState(data, now, 'shu');
  assert.equal(STATE_VERSION, 23);
  assert.equal(state.gems, STARTING_GEMS);
  assert.equal(state.monetization.adRewardCount, 0);
  assert.equal(state.multiplayer.mode, 'local');
});

check('옛 세이브 마이그레이션: 보석 지급·멀티 로컬 폴백', () => {
  const raw = JSON.parse(JSON.stringify(createNewState(data, now, 'shu')));
  raw.version = 19;
  delete raw.gems;
  delete raw.monetization;
  raw.multiplayer = { mode: 'online', roomId: 'room-1' };
  const migrated = normalizeState(raw, data, now);
  assert.equal(migrated.version, 23);
  assert.equal(migrated.gems, STARTING_GEMS);
  assert.equal(migrated.multiplayer.mode, 'local');
  assert.equal(migrated.multiplayer.roomId, 'room-1');
});

check('보석 뽑기는 금을 건드리지 않는다', () => {
  const state = createNewState(data, now, 'shu');
  state.gold = 0;
  state.gems = 100;
  const eq = drawEquipmentGacha(state, 1, () => 0.5, 'gems');
  assert.equal(eq.ok, true);
  assert.equal(eq.currency, 'gems');
  assert.equal(state.gold, 0);
  assert.equal(state.gems, 92);
  const gen = drawGeneralGacha(state, data, 10, () => 0.5, 'gems');
  assert.equal(gen.ok, true);
  assert.equal(state.gems, 2);
  const lack = drawEquipmentGacha(state, 1, () => 0.5, 'gems');
  assert.equal(lack.ok, false);
  assert.match(lack.error, /보석이 6 부족/);
});

check('업적·시즌·출석 보상 보석 지급', () => {
  const state = createNewState(data, now, 'shu');
  state.gems = 0;
  state.meta.stats.captures = 1;
  assert.equal(claimAchievement(state, 'capture-1').ok, true);
  assert.equal(state.gems, 3);
  state.meta.season.progress.captures = 5;
  assert.equal(claimSeasonGoal(state, 'captures').ok, true);
  assert.equal(state.gems, 8);
  const checkin = claimDailyCheckin(state, now);
  assert.equal(checkin.ok, true);
  assert.equal(state.gems, 9);
});

check('광고 보상 하루 제한과 날짜 초기화', () => {
  const state = createNewState(data, now, 'shu');
  state.gems = 0;
  for (let i = 0; i < 3; i += 1) {
    assert.equal(claimAdReward(state, now).ok, true);
  }
  assert.equal(state.gems, 9);
  assert.equal(claimAdReward(state, now).ok, false);
  assert.equal(adRewardStatus(state, now).remaining, 0);
  const tomorrow = now + 24 * 60 * 60 * 1000;
  assert.equal(adRewardStatus(state, tomorrow).remaining, 3);
  assert.equal(claimAdReward(state, tomorrow).ok, true);
});

check('상점 구매와 결제 상품 준비 상태', () => {
  const state = createNewState(data, now, 'shu');
  state.gems = 30;
  const goldBefore = state.gold;
  const bought = buyShopItem(state, 'gold-box');
  assert.equal(bought.ok, true);
  assert.equal(state.gems, 20);
  assert.equal(state.gold, goldBefore + 1200);
  assert.equal(buyShopItem(state, 'war-chest').ok, false);
  const pack = buyGemPack(state, 'gems-small');
  assert.equal(pack.ok, false);
  assert.match(pack.error, /결제 연결 준비 중/);
  assert.equal(state.gems, 20);
});

check('멀티 준비: 연결 없이 로컬 폴백·스냅샷 경계', () => {
  const state = createNewState(data, now, 'shu');
  const status = multiplayerStatus(state);
  assert.equal(status.online, false);
  assert.equal(status.mode, 'local');
  const sync = requestSync(state, now);
  assert.equal(sync.sent, false);
  const snapshot = buildSyncSnapshot(state, now);
  assert.equal(snapshot.schema, 1);
  assert.ok(snapshot.castles);
  assert.equal(snapshot.gold, undefined);
  assert.equal(snapshot.gems, undefined);
});

console.log('monetization-prep:', passed, 'passed');
