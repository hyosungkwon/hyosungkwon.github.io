import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const index = read('index.html');
const ui = read('src/ui.js');
const css = read('styles.css');
const sw = read('sw.js');

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log('ok -', name);
}

check('하단 탭 6개: 지도·영지·부대·수련·장수·더보기', () => {
  const tabs = [...index.matchAll(/data-tab="([a-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(tabs, ['map', 'home', 'units', 'train', 'general', 'more']);
  assert.ok(index.includes('>더보기</button>'));
});

check('더보기 탭에 계정·튜토리얼·설정·도움말 구역이 있다', () => {
  for (const label of ['👤 계정', '📘 튜토리얼', '⚙️ 설정', '❓ 도움말']) {
    assert.ok(ui.includes(label), label);
  }
  assert.ok(ui.includes("currentTab === 'more'"));
  assert.ok(ui.includes('function moreHtml()'));
  assert.ok(ui.includes('function accountSummaryHtml()'));
  assert.ok(ui.includes('function tutorialHtml()'));
  assert.ok(ui.includes('function helpHtml()'));
});

check('계정 정보에 군주·관직·명성·보석·기록 요약이 있다', () => {
  for (const label of ['군주', '관직', '보석', '보유 성', '기록 요약']) {
    assert.ok(ui.includes("['" + label + "'"), label);
  }
});

check('튜토리얼 다시 보기는 단계 이동이 틱 재렌더에도 유지되는 상태다', () => {
  assert.ok(ui.includes('let tutorialStep = 0'));
  assert.ok(ui.includes("action === 'tutorial-step'"));
  assert.ok(ui.includes("action === 'tutorial-restart'"));
  assert.ok((ui.match(/title: '/g) || []).length >= 6);
});

check('☰ 메뉴는 빠른 이동만 맡고 계정·설정·군주 만들기는 더보기로 옮겼다', () => {
  const menu = ui.slice(ui.indexOf('function menuHtml()'),
    ui.indexOf('function sheetHtml()'));
  assert.ok(!menu.includes("item('info'"), '메뉴에 내 정보 중복 없음');
  assert.ok(!menu.includes('open-settings'), '메뉴에 설정 중복 없음');
  assert.ok(!menu.includes('open-character-create'), '메뉴에 군주 만들기 중복 없음');
  assert.ok(menu.includes('하단 더보기 탭'));
  assert.ok(!ui.includes('☰ 메뉴 → 군주 만들기'));
});

check('설정 토글은 더보기 탭에서 바로 바뀌고 세이브 관리는 모달로 분리', () => {
  assert.ok(ui.includes('function moreSettingsHtml()'));
  assert.ok(ui.includes("currentModalKind === 'settings'"));
  assert.ok(ui.includes('<h2>세이브 관리</h2>'));
});

check('탭 6개 폰 폭 스타일과 캐시 버전이 맞춰져 있다', () => {
  assert.ok(css.includes('.more-section-nav'));
  assert.ok(css.includes('#tabbar button { font-size: 13px;'));
  const version = index.match(/styles\.css\?v=(\d+)/)[1];
  assert.ok(index.includes('src/main.js?v=' + version));
  assert.ok(sw.includes("mug-samgukji-v" + version));
});

console.log('more-tab: ' + passed + ' passed');
