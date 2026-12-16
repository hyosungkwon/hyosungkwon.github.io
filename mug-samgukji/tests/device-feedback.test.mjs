import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createNewState } from '../src/state.js';
import { settleWar } from '../src/war.js';

const load = (name) => JSON.parse(
  readFileSync(new URL('../data/' + name, import.meta.url)));
const data = {
  generals: load('generals.json'),
  troopTypes: load('troopTypes.json'),
  fortresses: load('fortresses.json'),
  members: load('members.json'),
};
const NOW = 1_700_000_000_000;

function quietState(faction = 'shu') {
  const state = createNewState(data, NOW, faction);
  state.gold = 100000;
  state.grain = 100000;
  for (const member of Object.values(state.war.members)) {
    member.pool = 0;
    member.nextDecisionTick = 999999;
  }
  for (const f of Object.keys(state.war.factionTargets)) {
    state.war.factionTargets[f] = null;
  }
  for (const castle of Object.values(state.war.castles)) {
    castle.attackers = [];
    castle.defenders = [];
    castle.recruitQueue = 0;
  }
  state.war.marches = [];
  state.war.aiMarches = [];
  return state;
}

function contingent(memberId, faction, troops) {
  return {
    memberId, name: memberId, faction, troops,
    troopType: 'infantry', buff: 0, baseBuff: 0, conditionFactor: 0,
    skill: null, stars: 1, formation: 'balanced',
  };
}

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const ui = read('src/ui.js');
const css = read('styles.css');
const index = read('index.html');
const sw = read('sw.js');

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log('ok -', name);
}

check('장수·장비 탭: 등용 카드 변수 선언 순서(TDZ 예외) 수정', () => {
  const copiesAt = ui.indexOf('const copies = ownsGeneral(state, g.id)');
  const maxStarsAt = ui.indexOf('const maxStars = actualRecord');
  assert.ok(copiesAt > 0 && maxStarsAt > copiesAt,
    'copies·actualRecord 선언이 maxStars 사용보다 먼저여야 한다');
});

check('탭 전환: 화면 HTML을 탭 표시보다 먼저 만들어 어긋남 방지', () => {
  const render = ui.slice(ui.indexOf('export function render()'),
    ui.indexOf('export function tickUi()'));
  assert.ok(render.indexOf('const screenHtml') <
    render.indexOf("document.querySelectorAll('#tabbar button')"));
  for (const tab of ['map', 'home', 'units', 'train', 'more']) {
    assert.ok(render.includes("currentTab === '" + tab + "'"), tab);
  }
  assert.ok(render.includes(': generalHtml()'));
});

check('개별 철수 버튼이 부대 칩·성 패널·편성 화면에 항상 있다', () => {
  assert.ok(ui.includes('function withdrawUnitButtonHtml(unit, compact)'));
  assert.ok((ui.match(/withdrawUnitButtonHtml\(/g) || []).length >= 3);
  assert.ok(ui.includes('대기 중 · 철수할 병력 없음'));
  assert.ok(ui.includes('unit-action-grid'));
  assert.ok(css.includes('.withdraw-unit-btn'));
});

check('지도 기본 350%·500%·전체 맵 별도 버튼', () => {
  assert.ok(ui.includes("let mapZoomLevel = 1;"));
  assert.ok(ui.includes('기본 350%'));
  assert.ok(ui.includes("data-action=\"zoom-whole\""));
  assert.ok(ui.includes('🗺 전체 맵'));
  assert.ok(css.includes('.map-wrap.zoom-350 .map-inner { width: 350%; }'));
  assert.ok(css.includes('.map-wrap.zoom-500 .map-inner { width: 500%; }'));
  assert.ok(!ui.includes('150%') && !ui.includes('190%'));
});

check('주간 이벤트는 지도 띠 없이 배지+시트로 정리', () => {
  assert.ok(!ui.includes('weeklyEventStripHtml'));
  assert.ok(ui.includes('function weeklyEventSheetHtml()'));
  assert.ok(ui.includes("openSheet === 'event'"));
  assert.ok(ui.includes('event-badge'));
  for (const label of ['위치', '상태', '남은 시간', '보상 금']) {
    assert.ok(ui.includes(label), label);
  }
});

check('수련 중 표시가 탭 상단 카드와 해당 능력치 카드에 있다', () => {
  assert.ok(ui.includes('training-now-card'));
  assert.ok(ui.includes('🏋 수련 중: '));
  assert.ok(ui.includes('training-active-card'));
  assert.ok(ui.includes('초 뒤 완료. 끝나면 예약할 수 있다.'));
  assert.ok(!ui.includes("showBanner('이미 수련 중이다.')"));
});

check('징병 동선: 흐름 안내와 도시 선택 접기, 성 패널이 지도 바로 아래', () => {
  assert.ok(ui.includes('① 여기서 징병'));
  assert.ok(ui.includes('toggle-recruit-cities'));
  const mapFn = ui.slice(ui.indexOf('function mapHtml()'),
    ui.indexOf('function offlineCardHtml()'));
  assert.ok(mapFn.indexOf('castlePanelHtml()') <
    mapFn.indexOf('quickActionsHtml()'));
});

check('캐시 버전이 index·sw에 맞춰져 있다', () => {
  const version = index.match(/styles\.css\?v=(\d+)/)[1];
  assert.ok(index.includes('src/main.js?v=' + version));
  assert.ok(sw.includes('mug-samgukji-v' + version));
});

check('다자 전투: 3세력 공격 시 승자만 점령하고 나머지는 공격군으로 남는다', () => {
  const state = quietState('shu');
  const castle = state.war.castles.suchun;
  castle.owner = 'wu';
  castle.garrison = 0;
  castle.defenders = [contingent('wu-1', 'wu', 1)];
  castle.attackers = [
    contingent('unit:unit-1', 'shu', 900),
    contingent('wei-1', 'wei', 500),
    contingent('yuan-1', 'yuan', 300),
  ];
  settleWar(state, data, NOW + 5000, 60, () => 0.5);
  assert.equal(castle.owner, 'shu');
  assert.ok(castle.defenders.some((c) => c.faction === 'shu'));
  assert.ok(castle.attackers.every((c) => c.faction !== 'shu'));
});

check('동맹: 협정 세력은 내 성 공격군이 아니라 수성 합류로 정리된다', () => {
  const state = quietState('shu');
  state.war.diplomacy.relations.wei = {
    status: 'ally', untilTick: 99999, acceptedTick: 0, goldBonus: 0,
  };
  const home = state.units[0].station;
  const castle = state.war.castles[home];
  castle.owner = 'shu';
  castle.garrison = 500;
  castle.defenders = [contingent('unit:unit-1', 'shu', 300)];
  castle.attackers = [
    contingent('wei-1', 'wei', 400),
    contingent('wu-1', 'wu', 200),
  ];
  settleWar(state, data, NOW + 5000, 60, () => 0.5);
  assert.ok(!castle.attackers.some((c) => c.faction === 'wei'),
    '협정 세력이 공격군에 남으면 안 된다');
  assert.ok(castle.defenders.some((c) => c.faction === 'wei') ||
    castle.owner === 'shu');
});

check('동맹 아님: 협정 없는 세력은 그대로 공격군으로 싸운다', () => {
  const state = quietState('shu');
  const home = state.units[0].station;
  const castle = state.war.castles[home];
  castle.owner = 'shu';
  castle.garrison = 500;
  castle.defenders = [contingent('unit:unit-1', 'shu', 300)];
  castle.attackers = [contingent('wei-1', 'wei', 400)];
  settleWar(state, data, NOW + 5000, 60, () => 0.5);
  assert.ok(castle.attackers.some((c) => c.faction === 'wei'));
});

check('PC 반응형과 성 패널 접기가 있다', () => {
  assert.ok(css.includes('@media (min-width: 900px)'));
  assert.ok(css.includes('grid-template-columns: minmax(0, 1.55fr)'));
  assert.ok(ui.includes('castle-more'));
  assert.ok(ui.includes('성 정보 더보기'));
});

console.log('device-feedback: ' + passed + ' passed');
