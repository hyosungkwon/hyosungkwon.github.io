import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createNewState, normalizeState, STATE_VERSION } from '../src/state.js';
import {
  aiDispatch, dispatchBulk, dispatchPlayer, planBulkDispatch,
  playerTroopTotals, settleWar, unitCurrentTroops,
} from '../src/war.js';
import { settleReserveTroops, troopCap } from '../src/economy.js';
import {
  directionParticle, josa, objectParticle, subjectParticle, topicParticle,
  withParticle,
} from '../src/text.js';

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

check('장수단 카드: 텍스트 열 폭 보장 그리드와 한국어 줄바꿈', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  // 별 올리기 버튼이 텍스트 열을 한 글자 폭으로 눌러버리던 한 줄 flex를
  // 초상화+텍스트 / 전체 폭 버튼 그리드로 바꿨는지 확인한다.
  assert.match(css, /\.general-row:not\(\.stacked\) \{[^}]*display: grid/);
  assert.match(css, /grid-template-columns: 58px minmax\(160px, 1fr\)/);
  assert.match(css, /grid-template-areas: "portrait main" "actions actions"/);
  assert.match(css, /body \{ word-break: keep-all; overflow-wrap: break-word; \}/);
  assert.match(css, /\.equipment-row, \.gacha-result \{[^}]*display: grid/);
  assert.match(css, /\.mission-row \{[^}]*grid-template-columns: minmax\(0, 1fr\) auto/);
  assert.match(css, /\.unit-chip \{[^}]*min-width: 168px/);
  // 캐시 버전은 배포마다 오르므로 숫자를 고정하지 않고 index 쿼리와
  // 같은 버전인지 대조한다.
  const cacheVersion = sw.match(/mug-samgukji-v(\d+)/)[1];
  // 배포 후 옛 CSS가 남지 않게: 코드 파일 네트워크 우선, 설치 시 HTTP
  // 캐시 우회, index 버전 쿼리, 새 워커 활성화 시 자동 새로고침.
  assert.match(sw, /cache: 'reload'/);
  assert.match(sw, /cache: 'no-cache'/);
  assert.match(sw, /\.\/src\/text\.js/);
  assert.match(sw, /\.\/assets\/map\.webp/);
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('styles.css?v=' + cacheVersion),
    'styles.css 쿼리가 캐시 버전과 같다');
  assert.ok(html.includes('src/main.js?v=' + cacheVersion),
    'main.js 쿼리가 캐시 버전과 같다');
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /updateViaCache: 'none'/);
  assert.match(main, /controllerchange/);
});

check('P1-1: 밝은 크림 배경 글자색 상속 제거 (어두운 테마 고대비)', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  // 기존에 #f3e9d7 글자와 겹쳐 안 보이던 크림색 배경 5곳이 제거됐는지 확인한다.
  assert.doesNotMatch(css, /#fff8df|#fffaf0|#f4ead2|#f7ecd2|#ffe9ad/i);
  assert.match(css, /\.next-goal \{[^}]*color: var\(--text\)/);
  assert.match(css, /\.unit-size-controls \{[^}]*color: var\(--text\)/);
  assert.match(css, /\.troop-status-grid span \{[^}]*color: var\(--muted\)/);
  assert.match(css, /\.general-section-btn\.selected \{[^}]*color: #fff3c4/);
});

check('P1-2: 한국어 조사 유틸과 하드코딩·괄호 조사 전수 정리', () => {
  assert.equal(directionParticle('성도'), '로');
  assert.equal(directionParticle('신야'), '로');
  assert.equal(directionParticle('건업'), '으로');
  assert.equal(directionParticle('장안'), '으로');
  assert.equal(directionParticle('서울'), '로');
  assert.equal(directionParticle('도독(都督)'), '으로');
  assert.equal(directionParticle('태수(太守)'), '로');
  assert.equal(subjectParticle('관우'), '가');
  assert.equal(subjectParticle('황충'), '이');
  assert.equal(subjectParticle('1부대 (황충)'), '이');
  assert.equal(topicParticle('무력'), '은');
  assert.equal(topicParticle('지력'), '은');
  assert.equal(objectParticle('성도'), '를');
  assert.equal(objectParticle('허창'), '을');
  assert.equal(objectParticle('1,000'), '을');
  assert.equal(objectParticle('2'), '를');
  assert.equal(withParticle('유비'), '와');
  assert.equal(withParticle('조조'), '와');
  assert.equal(withParticle('관우'), '와');
  assert.equal(withParticle('장비'), '와');
  assert.equal(withParticle('황충'), '과');
  assert.equal(josa('성도', '로/으로'), '성도로');
  assert.equal(josa('건업', '로/으로'), '건업으로');

  for (const file of ['main.js', 'state.js', 'war.js', 'ui.js', 'traits.js', 'strategy.js', 'retention.js', 'ui-features.js']) {
    const src = readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');
    const codeLines = src.split(/\r?\n/).filter((l) => !l.trim().startsWith('//'));
    const joined = codeLines.join('\n');
    assert.doesNotMatch(joined, /은\(는\)|을\(를\)|이\(가\)|과\(와\)|으로\(로\)|로\(으로\)/,
      file + '에 괄호 표기 조사가 남아 있으면 안 된다');
    assert.doesNotMatch(joined, /['"]으로\b/,
      file + '에 하드코딩된 "으로" 연결이 남아 있으면 안 된다');
  }
});

check('P1-3·P1-4·P2: 지도 기본 확대·행군 라벨 클램프·모달/토스트/탭/카드 정리', () => {
  const ui = readFileSync(new URL('../src/ui.js', import.meta.url), 'utf8');
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  // P1-3: 기본 150% 확대, 캔버스 최소 248px (map-mode 특이성 반영), 가장자리 클래스
  assert.match(ui, /let mapZoomLevel = 1;/);
  assert.match(css, /body\.map-mode \.map-wrap \{ min-height: 248px/);
  assert.match(ui, /edge-left/);
  assert.match(css, /\.map-head \{[^}]*flex-wrap: nowrap/);
  // P1-4: 행군·집결 라벨 안쪽 정렬 및 스태거·말줄임
  assert.match(ui, /align-left/);
  assert.match(ui, /flip-down/);
  assert.match(ui, /--stagger:/);
  assert.match(css, /\.march-dot \{[^}]*max-width: 148px/);
  assert.match(css, /\.rally-label \{[^}]*max-width: 196px/);
  // P2-1: 모달 상단 고정 ✕ 닫기와 하단 여백, ESC 닫기
  assert.match(ui, /class="modal-close"/);
  assert.match(ui, /event\.key !== 'Escape'/);
  assert.match(css, /\.modal \{[^}]*padding: 14px 16px 32px/);
  // P2-2: 토스트 하단 1줄 말줄임 + pointer-events: none + 중복 방지
  assert.match(css, /#banner \{[^}]*pointer-events: none/);
  assert.match(css, /#banner \{[^}]*text-overflow: ellipsis/);
  assert.match(ui, /onceKey/);
  // P2-3: 세력 선택 직후 군주 모달 자동 팝업 제거
  assert.doesNotMatch(main, /maybePromptCharacterCreation\(true\)/);
  // P2-4: 안내 카드는 지도 카드 아래로 이동
  const mapFnStart = ui.indexOf('function mapHtml()');
  const mapCardPos = ui.indexOf('class="card map-card', mapFnStart);
  const guidePos = ui.indexOf('guideCardHtml()', mapFnStart);
  assert.ok(mapCardPos !== -1 && guidePos > mapCardPos,
    '안내 카드는 지도 카드 아래에 있어야 한다');
  // P2-6: 이벤트 띠 부제 줄바꿈 허용
  assert.match(css, /\.event-strip-sub \{[^}]*white-space: normal/);
  // P2-7: 하단 탭 배지 절대 배치
  assert.match(css, /\.tab-badge \{[^}]*position: absolute/);
  assert.match(ui, /class="tab-badge"/);
  // P2-8, P2-9: 등용 카드 컴팩트/자세히 토글 및 징병 도움말 접기
  assert.match(ui, /toggle-recruit-detail/);
  assert.match(ui, /toggle-recruit-help/);
  // P2-10: 세력 선택 카드 부제 행간
  assert.match(css, /\.faction-card-sub \{[^}]*line-height: 1\.45/);
});

console.log(passed + ' ui/playtest fix checks passed');
