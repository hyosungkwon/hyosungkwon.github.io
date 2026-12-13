import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createNewState, normalizeState, STATE_VERSION } from '../src/state.js';
import {
  aiDispatch, dispatchBulk, dispatchPlayer, planBulkDispatch,
  playerTroopTotals, settleWar, unitCurrentTroops,
} from '../src/war.js';
import { settleReserveTroops, troopCap } from '../src/economy.js';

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
function freshState() {
  const state = createNewState(data, NOW, 'shu');
  state.rank = 4;
  state.gold = 100000;
  state.grain = 100000;
  state.troops = 3000;
  state.reserveTroops = 0;
  state.facilities.barracks = 5;
  for (const member of Object.values(state.war.members)) {
    member.pool = 0;
    member.nextDecisionTick = 999999;
  }
  for (const faction of Object.keys(state.war.factionTargets)) {
    state.war.factionTargets[faction] = null;
  }
  for (const castle of Object.values(state.war.castles)) {
    castle.attackers = [];
    castle.defenders = [];
    castle.recruitQueue = 0;
  }
  return state;
}
function ticks(state, count) {
  for (let i = 0; i < count; i += 1) {
    state.war.lastTickAt -= 5000;
    settleWar(state, data, state.war.lastTickAt + 5000, 5);
  }
}
function dispatch(state, unit, castleId, amount) {
  return dispatchPlayer(state, data, castleId, amount, 0, {
    memberId: 'unit:' + unit.id,
    unitId: unit.id,
    station: unit.station,
    name: unit.id,
    troopType: unit.troopType,
    skill: null,
    leadership: 66,
  }, { mode: 'express', targetSize: unit.size });
}

check('머문 성 합류도 증원 행군을 거친다', () => {
  const state = freshState();
  const unit = state.units[0];
  unit.station = 'seongdo';
  unit.size = 300;
  const result = dispatch(state, unit, 'seongdo', 300);
  assert.equal(result.ok, true);
  assert.equal(result.reinforce, true);
  assert.ok(result.arriveTicks >= 2);
  assert.equal(unitCurrentTroops(state, data, unit.id).deployed, 0);
  assert.equal(unitCurrentTroops(state, data, unit.id).reinforcing, 300);
  ticks(state, result.arriveTicks);
  assert.ok(unitCurrentTroops(state, data, unit.id).deployed > 0);
});

check('편성 목표까지만 반복 증원되고 올리면 추가 증원된다', () => {
  const state = freshState();
  const unit = state.units[0];
  unit.station = 'yangyang';
  unit.size = 300;
  state.war.castles.wan.garrison = 200;
  assert.equal(dispatch(state, unit, 'wan', 300).troops, 300);
  assert.equal(unitCurrentTroops(state, data, unit.id).total, 300,
    '본대 행군도 현재 총원에 포함된다');
  const blocked = dispatch(state, unit, 'wan', 100);
  assert.equal(blocked.ok, false);
  assert.match(blocked.error, /행군 중|편성 목표/);
  ticks(state, 3);
  const current = unitCurrentTroops(state, data, unit.id);
  unit.size = current.total;
  const atTarget = dispatch(state, unit, 'wan', 100);
  assert.equal(atTarget.ok, false);
  assert.match(atTarget.error, /편성 목표/);
  unit.size = current.total + 100;
  const more = dispatch(state, unit, 'wan', 500);
  assert.equal(more.ok, true);
  assert.equal(more.troops, 100, '늘린 목표까지만 나간다');
  assert.equal(more.reinforce, true);
  assert.equal(unitCurrentTroops(state, data, unit.id).deployed,
    current.deployed, '도착 전 집결 병력은 그대로다');
});

check('편성을 낮추면 기존 병력은 유지되고 추가 증원만 막힌다', () => {
  const state = freshState();
  const unit = state.units[0];
  unit.station = 'yangyang';
  unit.size = 600;
  state.war.castles.wan.garrison = 200;
  assert.equal(dispatch(state, unit, 'wan', 600).ok, true);
  ticks(state, 3);
  const deployed = unitCurrentTroops(state, data, unit.id).deployed;
  unit.size = 300;
  const result = dispatch(state, unit, 'wan', 100);
  assert.equal(result.ok, false);
  assert.match(result.error, /편성 목표 300명/);
  assert.equal(unitCurrentTroops(state, data, unit.id).deployed, deployed);
});

check('일괄 파견의 머문 성도 즉시 합류하지 않는다', () => {
  const state = freshState();
  const unit = state.units[0];
  unit.station = 'seongdo';
  unit.size = 400;
  const entries = [{
    unitId: unit.id, name: unit.id, troopType: unit.troopType, skill: null,
    station: unit.station, size: 400, buff: 0, selected: true, leadership: 66,
  }];
  const plan = planBulkDispatch(state, data, 'seongdo', entries, 'express');
  assert.equal(plan.rows[0].reinforce, true);
  assert.ok(plan.rows[0].arriveTicks >= 2);
  assert.equal(dispatchBulk(state, data, 'seongdo', entries, 'express').ok, true);
  assert.equal(unitCurrentTroops(state, data, unit.id).deployed, 0);
  assert.equal(unitCurrentTroops(state, data, unit.id).reinforcing, 400);
});

check('AI 일반 파견과 지원 요청 응답도 행군 뒤 합류한다', () => {
  const state = freshState();
  const ally = data.members.find((m) => m.faction === 'shu');
  state.war.members[ally.id].pool = 1000;
  const before = state.war.castles.wan.attackers.length;
  const dispatched = aiDispatch(state, data, ally, 'wan', 0.4, [], false);
  assert.ok(dispatched.troops > 0);
  assert.ok(dispatched.arriveTicks >= 2);
  assert.equal(state.war.castles.wan.attackers.length, before,
    '도착 전에는 공격 집결에 없다');
  assert.equal(state.war.aiMarches.length, 1);
  ticks(state, dispatched.arriveTicks);
  assert.ok(state.war.castles.wan.attackers
    .some((c) => c.memberId === ally.id), '도착 뒤 합류한다');

  const support = freshState();
  const responder = data.members.find((m) => m.faction === 'shu');
  support.war.members[responder.id].pool = 1000;
  support.war.supportRequest = {
    castleId: 'wan', kind: 'attack', requestedTick: 0,
    expiresTick: 100000, joinedMemberIds: [], fameEarned: 0,
  };
  let responded = false;
  for (let i = 0; i < 500 && !responded; i += 1) {
    ticks(support, 1);
    responded = support.war.supportRequest &&
      support.war.supportRequest.joinedMemberIds.includes(responder.id);
    if (responded) {
      assert.ok(support.war.aiMarches
        .some((m) => m.memberId === responder.id && m.to === 'wan'));
      assert.ok(!support.war.castles.wan.attackers
        .some((c) => c.memberId === responder.id),
      '지원 응답도 도착 전에는 집결 병력이 아니다');
    }
  }
  assert.equal(responded, true, '지원 요청 응답이 발생한다');
});

check('병력 상한이 낮아지면 초과 대기 병력이 예비로 분리된다', () => {
  const state = freshState();
  state.troops = 4768;
  state.reserveTroops = 0;
  state.facilities.barracks = 1;
  const cap = troopCap(state);
  settleReserveTroops(state);
  assert.equal(state.troops, cap);
  assert.equal(state.reserveTroops, 4768 - cap);
  assert.equal(playerTroopTotals(state, data).waiting, cap);
});

check('옛 세이브에 AI 행군이 없어도 마이그레이션된다', () => {
  const state = freshState();
  const raw = JSON.parse(JSON.stringify(state));
  raw.version = 16;
  delete raw.war.aiMarches;
  raw.troops = 4768;
  raw.reserveTroops = 0;
  const loaded = normalizeState(raw, data, NOW);
  assert.equal(loaded.version, STATE_VERSION);
  assert.deepEqual(loaded.war.aiMarches, []);
  assert.ok(loaded.troops <= troopCap(loaded));
  assert.equal(loaded.troops + loaded.reserveTroops, 4768);
});

check('UI 진입점: 메뉴·빠른 징병·편성 슬라이더·장수 구역이 분리된다', () => {
  const ui = readFileSync(new URL('../src/ui.js', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  assert.match(html, /id="menu-btn"/);
  assert.doesNotMatch(html, /missions-btn|settings-btn/);
  assert.doesNotMatch(ui, /drawerButtonsHtml|recruitSheetHtml/);
  assert.match(ui, /빠른 징병/);
  assert.match(ui, /병력 현황/);
  assert.match(ui, /data-unit-size-range/);
  assert.match(ui, /general-section-nav/);
  assert.match(ui, /claim-all-rewards/);
  assert.match(ui, /recover-all-units/);
  assert.match(ui, /toggle-map-focus/);
  assert.doesNotMatch(ui, /즉시 합류|바로 합류|이 성에 머무는 중/);
  assert.match(css, /map-focus/);
  assert.match(css, /minmax\(0, 1fr\)/);
});

console.log(passed + ' ui/playtest fix checks passed');
