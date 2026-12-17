import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const css = read('styles.css');
const ui = read('src/ui.js');
const index = read('index.html');
const sw = read('sw.js');
let passed = 0;
function check(name, fn) { fn(); passed += 1; console.log('ok -', name); }

// 실기기 겹침 원인: map-mode .btn-sub nowrap + 그리드 열 minmax(auto,1fr).
// 수정 규칙이 그 뒤에 와서 덮어야 한다.
check('부대 카드 보조 문구는 지도 모드에서도 줄바꿈한다', () => {
  const nowrapAt = css.indexOf('body.map-mode .btn-sub');
  const fixAt = css.indexOf('.unit-action-card .btn-sub');
  assert.ok(nowrapAt >= 0 && fixAt > nowrapAt, '수정 규칙이 nowrap 규칙 뒤에 있어야 한다');
  const fix = css.slice(fixAt);
  assert.ok(fix.includes('white-space: normal'));
  assert.ok(fix.includes('word-break: keep-all'));
});

check('부대 카드·버튼 쌍 열은 minmax(0,1fr)로 카드 안에 갇힌다', () => {
  assert.ok(css.includes('.unit-action-grid { grid-template-columns: minmax(0, 1fr); }'));
  assert.ok(css.includes(
    'grid-template-columns: repeat(2, minmax(0, 1fr));\n  gap: 6px; align-items: stretch;'));
  assert.ok(!/\.unit-action-pair \{[^}]*grid-template-columns: 1fr 1fr/.test(
    css.slice(css.lastIndexOf('성 패널 부대 카드 버튼 겹침 수정'))),
    '수정 구간에 minmax 없는 1fr 쌍이 없어야 한다');
});

check('쌍 버튼은 폭 100%·최소폭 0·위 여백 0으로 나란히 맞는다', () => {
  const fix = css.slice(css.lastIndexOf('성 패널 부대 카드 버튼 겹침 수정'));
  assert.ok(fix.includes('.unit-action-pair button'));
  assert.ok(fix.includes('min-width: 0; width: 100%; margin-top: 0;'));
  assert.ok(fix.includes('.unit-action-card { min-width: 0; overflow: hidden; }'));
});

check('같은 패턴(출정 방식·철수 행·파견 행)도 넘치지 않는다', () => {
  const fix = css.slice(css.lastIndexOf('성 패널 부대 카드 버튼 겹침 수정'));
  assert.ok(fix.includes(
    '.dispatch-mode-toggle { grid-template-columns: repeat(2, minmax(0, 1fr)); }'));
  assert.ok(fix.includes('minmax(min(104px, 100%), 1fr)'));
  assert.ok(fix.includes('.dispatch-row button { flex: 1 1 140px; min-width: 0; }'));
  assert.ok(fix.includes('.withdraw-unit-btn .btn-sub'));
  assert.ok(fix.includes('.castle-actions .btn-sub'));
});

check('폰 폭에서 버튼 폭 계산이 카드 안에 들어간다', () => {
  // 화면 패딩 12×2 + 성 패널 카드 패딩 14×2 + 부대 카드 패딩 9×2 + 쌍 간격 6
  for (const viewport of [390, 360, 341]) {
    const pairWidth = viewport - 24 - 28 - 18;
    const buttonWidth = (pairWidth - 6) / 2;
    assert.ok(buttonWidth >= 130, viewport + 'px 버튼 폭 ' + buttonWidth);
  }
  // 340px 이하에서는 쌍을 위아래로 쌓는다
  assert.ok(css.includes('@media (max-width: 340px)'));
  // 넓은 화면·PC에서는 카드가 여러 열로 펴진다
  assert.ok(css.includes('@media (min-width: 640px)'));
  assert.ok(css.includes('minmax(min(220px, 100%), 1fr)'));
});

check('공격·수비·증원·철수 버튼 구조는 그대로다', () => {
  assert.ok(ui.includes("'<div class=\"unit-action-pair\">' + sendBtn + idleWithdrawBtn"));
  assert.ok(ui.includes("'<div class=\"unit-action-pair\">' + sendBtn + withdrawBtn"));
  assert.ok(ui.includes('대기 중 · 철수할 병력 없음'));
  assert.ok(ui.includes('증원 보내기'));
  assert.ok(ui.includes('수비 보내기'));
});

check('캐시 v43이 index와 서비스 워커에서 맞춰져 있다', () => {
  assert.ok(index.includes('styles.css?v=43'));
  assert.ok(index.includes('src/main.js?v=43'));
  assert.ok(sw.includes('mug-samgukji-v43'));
});

console.log('unit-card-layout: ' + passed + ' passed');
