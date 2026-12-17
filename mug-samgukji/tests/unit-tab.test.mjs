import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createNewState } from '../src/state.js';
import {
  dispatchPlayer, playerTroopTotals, settleWar, unitCurrentTroops,
  withdrawPlayerUnit,
} from '../src/war.js';

const load = (name) => JSON.parse(
  readFileSync(new URL('../data/' + name, import.meta.url)));
const data = {
  generals: load('generals.json'),
  troopTypes: load('troopTypes.json'),
  fortresses: load('fortresses.json'),
  members: load('members.json'),
};
const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const ui = read('src/ui.js');
const index = read('index.html');
const css = read('styles.css');
const sw = read('sw.js');
const NOW = 1_700_000_000_000;
let passed = 0;
function check(name, fn) { fn(); passed += 1; console.log('ok -', name); }

check('하단 탭에 부대 탭이 있고 장수 탭은 짧은 이름이다', () => {
  const tabs = [...index.matchAll(/data-tab="([a-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(tabs, ['map', 'home', 'units', 'train', 'general', 'more']);
  assert.ok(index.includes('data-tab="units">부대</button>'));
  assert.ok(index.includes('data-tab="general">장수</button>'));
  assert.ok(css.includes('#tabbar button { font-size: 13px;'));
});

check('부대 편성은 부대 탭에만 있고 지도 맨 아래에는 없다', () => {
  const mapFn = ui.slice(ui.indexOf('function mapHtml()'),
    ui.indexOf('function offlineCardHtml()'));
  assert.ok(!mapFn.includes('unitBarHtml()'), '지도에 부대 편성 줄 없음');
  assert.ok(ui.includes('function unitsHtml()'));
  assert.ok(ui.includes("currentTab === 'units' ? unitsHtml()"));
  const unitsFn = ui.slice(ui.indexOf('function unitsHtml()'),
    ui.indexOf('// ---------- 세력 선택 ----------'));
  assert.ok(unitsFn.includes('unitBarHtml()'));
  assert.ok(unitsFn.includes('unitSheetHtml()'));
  assert.ok(unitsFn.includes('편성은 여기서만 관리'));
});

check('성 패널은 부대 버튼으로 공격·수비·철수하고 목표 조정은 없다', () => {
  const panel = ui.slice(ui.indexOf('function castlePanelHtml()'),
    ui.indexOf('// 성 상세 시트'));
  assert.ok(panel.includes('unitActionGridHtml(fortress, castle)'));
  assert.ok(!panel.includes('data-action="unit-size"'), '성 패널 목표 조정 없음');
  assert.ok(!panel.includes('cycle-formation'), '성 패널 진형 순환 없음');
  assert.ok(ui.includes('공격 보내기'));
  assert.ok(ui.includes('수비 보내기'));
  assert.ok(ui.includes('나가 있으면 철수'));
  assert.ok(ui.includes('data-action="dispatch-mode"'));
  assert.ok(ui.includes('data-unit="\' + unit.id +'));
});

check('목표 수량 조정은 부대 탭 밖에서 막힌다', () => {
  assert.ok(ui.includes("목표 수량은 부대 탭에서만 조정할 수 있다."));
  assert.ok(ui.includes("currentTab !== 'units' && openSheet !== 'units'"));
  assert.ok(ui.includes("currentTab === 'units' || openSheet === 'units'"));
});

check('빈 상태 걸어보기: 부대 파견 후 철수해도 총병력이 보존된다', () => {
  const state = createNewState(data, NOW, 'wu');
  state.troops = 300;
  state.grain = 10000;
  for (const member of Object.values(state.war.members)) {
    member.pool = 0;
    member.nextDecisionTick = 999999;
  }
  for (const f of Object.keys(state.war.factionTargets)) {
    state.war.factionTargets[f] = null;
  }
  const unit = state.units[0];
  const before = playerTroopTotals(state, data).total;
  for (const castle of Object.values(state.war.castles)) {
    castle.attackers = [];
    castle.defenders = [];
    castle.recruitQueue = 0;
  }
  const target = data.fortresses.find((f) => f.id === 'hapbi');
  assert.ok(target, '합비가 있어야 한다');
  const result = dispatchPlayer(state, data, target.id, 300, 0, {
    memberId: 'unit:' + unit.id,
    unitId: unit.id,
    station: unit.station,
    name: '1부대',
    troopType: unit.troopType,
    formation: unit.formation || 'balanced',
    skill: null,
    stars: 1,
    leadership: 70,
  }, { mode: 'express', targetSize: unit.size });
  assert.ok(result.ok, result.error);
  assert.ok(unitCurrentTroops(state, data, unit.id).total > 0);
  const withdrawn = withdrawPlayerUnit(state, data, target.id, unit.id);
  assert.ok(withdrawn.ok, withdrawn.error);
  settleWar(state, data, NOW + 5000, 1, () => 0.5);
  assert.equal(playerTroopTotals(state, data).total, before);
});

check('캐시 v41가 index와 서비스 워커에서 맞춰져 있다', () => {
  assert.ok(index.includes('styles.css?v=41'));
  assert.ok(index.includes('src/main.js?v=41'));
  assert.ok(sw.includes('mug-samgukji-v41'));
});

console.log('unit-tab: ' + passed + ' passed');

check('성 패널 대기 부대도 철수 버튼이 상시 표시된다', () => {
  const ui = readFileSync(new URL('../src/ui.js', import.meta.url), 'utf8');
  assert.ok(ui.includes('idleWithdrawBtn'));
  assert.ok(ui.includes('대기 중 · 철수할 병력 없음'));
});
