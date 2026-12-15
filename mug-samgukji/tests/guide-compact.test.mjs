import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createNewState, normalizeState } from '../src/state.js';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const load = (name) => JSON.parse(read('data/' + name));
const data = {
  generals: load('generals.json'),
  troopTypes: load('troopTypes.json'),
  fortresses: load('fortresses.json'),
  members: load('members.json'),
};
const ui = read('src/ui.js');
const css = read('styles.css');
const index = read('index.html');
const sw = read('sw.js');
const NOW = 1_700_000_000_000;

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log('ok -', name);
}

check('가이드는 큰 단계 카드가 아니라 한 줄 띠다', () => {
  assert.ok(ui.includes('class="card guide-card guide-strip"'));
  assert.ok(ui.includes('guide-marks'));
  assert.ok(ui.includes('guide-current'));
  assert.ok(!ui.includes('guide-steps'), '단계 목록 카드 제거');
  assert.ok(!ui.includes('guide-note'), '긴 안내 문단 제거');
  assert.ok(!css.includes('.guide-steps'));
  assert.ok(!css.includes('flex-wrap: wrap; }\n\n/* 더보기'), '띠 줄바꿈 금지');
  const strip = css.slice(css.indexOf('.guide-strip {'),
    css.indexOf('.guide-marks {'));
  assert.match(strip, /flex-wrap: nowrap/);
  assert.match(strip, /padding: 4px 6px 4px 10px/);
  const action = css.slice(css.indexOf('.guide-action {'),
    css.indexOf('.guide-dismiss {'));
  assert.match(action, /min-height: 36px/);
  assert.match(action, /white-space: nowrap/);
});

check('현재 단계와 다음 행동 버튼만 보이고 완료는 작은 체크다', () => {
  const fn = ui.slice(ui.indexOf('function guideCardHtml()'),
    ui.indexOf('// ---------- 일괄 파견 시트'));
  assert.ok(fn.includes("step.done ? '✓'"));
  assert.ok(fn.includes('current.label'));
  assert.ok(!fn.includes('step.label'), '완료·미래 단계 이름은 나열하지 않는다');
  for (const action of ['go-general', 'go-map-recruit',
    'select-recommended', 'go-castle-panel', 'dismiss-guide']) {
    assert.ok(fn.includes('data-action="' + action + '"'), action);
  }
  assert.ok(ui.includes("action === 'go-castle-panel'"));
});

check('오래 플레이한 세이브에서는 가이드가 자동으로 사라진다', () => {
  const fn = ui.slice(ui.indexOf('function guideDone()'),
    ui.indexOf('function quickActionsHtml()'));
  for (const rule of ['captures >= 3', '(stats.dispatch || 0) >= 10',
    'state.rank >= 2', 'owned >= 10', 'campaign.number > 1',
    'season.number > 1', 'state.units.length >= 2']) {
    assert.ok(fn.includes(rule), rule);
  }
  assert.ok(ui.includes('ux.guideDismissed || guideDone()'));
  // 튜토리얼 다시 보기는 더보기 탭에 그대로 남는다.
  assert.ok(ui.includes('function tutorialHtml()'));
  assert.ok(ui.includes("moreSection === 'tutorial'"));
});

check('닫기(X)는 세이브에 저장돼 다시 뜨지 않는다', () => {
  const handler = ui.slice(ui.indexOf("action === 'dismiss-guide'"),
    ui.indexOf("action === 'recruit-general'"));
  assert.ok(handler.includes('state.uxProgress.guideDismissed = true'));
  assert.ok(handler.includes('hooks.save()'));
  const state = createNewState(data, NOW, 'shu');
  state.uxProgress.guideDismissed = true;
  const restored = normalizeState(
    JSON.parse(JSON.stringify(state)), data, NOW + 1000);
  assert.equal(restored.uxProgress.guideDismissed, true);
});

check('캐시 버전이 index와 서비스 워커에서 맞춰져 있다', () => {
  const version = index.match(/styles\.css\?v=(\d+)/)[1];
  assert.ok(index.includes('src/main.js?v=' + version));
  assert.ok(sw.includes('mug-samgukji-v' + version));
});

console.log('guide-compact: ' + passed + ' passed');
