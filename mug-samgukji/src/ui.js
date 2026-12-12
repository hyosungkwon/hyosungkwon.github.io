// 화면 렌더·탭 전환·전투 그리드 렌더·로그.
import {
  facilityRateAt, facilityUpgradeCost, farmRatePerHour, marketRatePerHour,
  RECRUIT_AMOUNT, RECRUIT_COST_GOLD, TRAIN_COST_GOLD, TRAIN_SECONDS, troopCap,
} from './economy.js';
import { fortressById, generalById, troopTypeById } from './data.js';
import { claimOffline, effectiveStats, exportSave, pushHomeLog } from './state.js';
import {
  aliveUnits, attackUnit, breakGate, createBattle, defendUnit, duelUnit, endTurn,
  moveUnit, reachableCells, retreat, terrainAt, unitAt, waitUnit,
} from './siege.js';
import { playSound } from './audio.js';

const STAT_NAMES = { force: '무력', wits: '지력', leadership: '통솔' };
const FACTION_NAMES = { wei: '위', shu: '촉', wu: '오', warlord: '군웅' };

let state = null;
let data = null;
let hooks = null;
let currentTab = 'home';
let bannerTimer = null;
let cutinTimer = null;
let lastViewKey = '';

const battleUi = {
  selectedId: null,
  mode: 'move',
  previewKey: null,
  previewPath: null,
  infoId: null,
  popups: [],
};

function fmt(n) {
  return Math.floor(n).toLocaleString('ko-KR');
}

function el(id) {
  return document.getElementById(id);
}

export function showBanner(text) {
  const banner = el('banner');
  banner.textContent = text;
  banner.hidden = false;
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => { banner.hidden = true; }, 2600);
}

function showCutin(text) {
  const cutin = el('cutin');
  cutin.querySelector('.cutin-text').textContent = text;
  cutin.hidden = false;
  clearTimeout(cutinTimer);
  cutinTimer = setTimeout(() => { cutin.hidden = true; }, 1200);
}

export function updateHeader() {
  el('res-gold').textContent = fmt(state.gold);
  el('res-grain').textContent = fmt(state.grain);
  el('res-fame').textContent = fmt(state.fame);
  el('res-troops').textContent = fmt(state.troops) + '/' + fmt(troopCap(state));
}

function processEvents(events) {
  let popupIndex = 0;
  for (const event of events) {
    if (event.type === 'sound') playSound(event.name);
    if (event.type === 'popup') {
      battleUi.popups.push(Object.assign({}, event, { delay: popupIndex * 90 }));
      popupIndex += 1;
    }
    if (event.type === 'duel') showCutin(event.text);
    if (event.type === 'end') {
      showBanner(event.outcome === 'win' ? '승리!' : event.outcome === 'lose' ? '패배…' : '후퇴했다.');
    }
  }
  if (battleUi.popups.length > 0) {
    setTimeout(() => {
      battleUi.popups = [];
      if (state.battle && !state.battle.over) render();
    }, 1300);
  }
}

function afterBattleAction(result) {
  if (!result.ok) {
    if (result.error && state.battle) {
      state.battle.log.push(result.error);
      if (state.battle.log.length > 40) state.battle.log = state.battle.log.slice(-40);
    }
    hooks.save();
    render();
    return;
  }
  processEvents(result.events);
  battleUi.previewKey = null;
  battleUi.previewPath = null;
  battleUi.mode = 'move';
  ensureSelection();
  hooks.save();
  render();
}

function ensureSelection() {
  const battle = state.battle;
  if (!battle || battle.over) return;
  const current = battle.units.find((u) => u.id === battleUi.selectedId);
  if (!current || !current.alive || current.acted) {
    const next = aliveUnits(battle, 'player').find((u) => !u.acted);
    battleUi.selectedId = next ? next.id : null;
  }
}

function selectedUnit() {
  if (!state.battle) return null;
  return state.battle.units.find((u) => u.id === battleUi.selectedId) || null;
}

// ---------- 탭 화면 ----------

function offlineCardHtml() {
  const pending = state.pendingOffline;
  if (!pending) return '';
  const hours = Math.floor(pending.seconds / 3600);
  const minutes = Math.floor((pending.seconds % 3600) / 60);
  return (
    '<section class="card offline-card">' +
    '<h2>자리 비운 ' + hours + '시간 ' + minutes + '분 동안</h2>' +
    (pending.capped ? '<p class="muted">적립 상한 8시간까지만 쌓였다.</p>' : '') +
    '<p class="big-numbers">금 +' + fmt(pending.gold) + ' · 군량 +' + fmt(pending.grain) + '</p>' +
    '<button class="primary" data-action="claim-offline">받기</button>' +
    '</section>'
  );
}

function facilityCardHtml(kind, icon, name, effectText, nextText) {
  const level = state.facilities[kind];
  const cost = facilityUpgradeCost(kind, level);
  const lack = Math.ceil(cost - state.gold);
  const disabled = lack > 0;
  return (
    '<section class="card">' +
    '<div class="card-head"><span class="card-icon">' + icon + '</span>' +
    '<h2>' + name + ' Lv.' + level + '</h2></div>' +
    '<p>' + effectText + '</p>' +
    '<p class="muted">다음 레벨: ' + nextText + '</p>' +
    '<button class="primary" data-action="upgrade" data-kind="' + kind + '"' +
    (disabled ? ' disabled' : '') + '>레벨업 · 금 ' + fmt(cost) + '</button>' +
    (disabled ? '<p class="lack">금 ' + fmt(lack) + ' 부족</p>' : '') +
    '</section>'
  );
}

function homeHtml() {
  const cap = troopCap(state);
  const space = cap - state.troops;
  const recruitAmount = Math.min(RECRUIT_AMOUNT, Math.max(0, space));
  const recruitCost = recruitAmount >= RECRUIT_AMOUNT
    ? RECRUIT_COST_GOLD
    : Math.ceil((RECRUIT_COST_GOLD * recruitAmount) / RECRUIT_AMOUNT);
  const recruitDisabled = recruitAmount <= 0 || state.gold < recruitCost;
  return (
    offlineCardHtml() +
    facilityCardHtml('market', '🏪', '시장',
      '금 +' + marketRatePerHour(state) + '/시간',
      '금 +' + facilityRateAt('market', state.facilities.market + 1) + '/시간') +
    facilityCardHtml('farm', '🌾', '농지',
      '군량 +' + farmRatePerHour(state) + '/시간',
      '군량 +' + facilityRateAt('farm', state.facilities.farm + 1) + '/시간') +
    facilityCardHtml('barracks', '⛺', '병영',
      '병력 상한 ' + fmt(cap),
      '병력 상한 ' + fmt(facilityRateAt('barracks', state.facilities.barracks + 1))) +
    '<section class="card disabled-card">' +
    '<div class="card-head"><span class="card-icon">🧱</span><h2>성벽 Lv.' +
    state.facilities.wall + '</h2></div>' +
    '<p class="muted">Phase 2에서 열린다.</p></section>' +
    '<section class="card">' +
    '<div class="card-head"><span class="card-icon">⚔️</span><h2>징병</h2></div>' +
    '<p>병력 ' + fmt(state.troops) + ' / ' + fmt(cap) + '</p>' +
    '<button class="primary" data-action="recruit"' + (recruitDisabled ? ' disabled' : '') +
    '>징병 +' + recruitAmount + '명 · 금 ' + fmt(recruitCost) + '</button>' +
    (space <= 0 ? '<p class="lack">병력 상한에 닿았다. 병영을 올리자.</p>' : '') +
    (recruitAmount > 0 && state.gold < recruitCost
      ? '<p class="lack">금 ' + fmt(Math.ceil(recruitCost - state.gold)) + ' 부족</p>' : '') +
    '</section>' +
    '<section class="card"><h2>영지 소식</h2><ul class="log-list">' +
    state.homeLog.slice(-6).map((line) => '<li>' + line + '</li>').join('') +
    '</ul></section>'
  );
}

function trainHtml() {
  const general = generalById(data, state.general.id);
  const stats = effectiveStats(state);
  const training = state.training;
  let html = '<section class="card"><h2>' + general.name + ' 수련</h2>' +
    '<p class="muted">※ 실패 없음. 게이지가 차면 확정 +1</p>';
  if (training) {
    const remain = Math.max(0, Math.ceil((training.endsAt - Date.now()) / 1000));
    const doneAt = new Date(training.endsAt);
    const hh = String(doneAt.getHours()).padStart(2, '0');
    const mm = String(doneAt.getMinutes()).padStart(2, '0');
    const ss = String(doneAt.getSeconds()).padStart(2, '0');
    html += '<p class="training-now">' + STAT_NAMES[training.stat] +
      ' 수련 중… 남은 시간 <span id="train-remain">' + remain + '</span>초' +
      ' (완료 예정 ' + hh + ':' + mm + ':' + ss + ')</p>';
  }
  html += '</section>';
  for (const stat of ['force', 'wits', 'leadership']) {
    const proficiency = state.general.proficiency[stat];
    const disabled = Boolean(training) || state.gold < TRAIN_COST_GOLD;
    html +=
      '<section class="card">' +
      '<div class="card-head"><h2>' + STAT_NAMES[stat] + ' ' + stats[stat] + '</h2>' +
      '<span class="muted">숙련도 ' + proficiency + '%</span></div>' +
      '<div class="gauge"><div class="gauge-fill" style="width:' + proficiency + '%"></div></div>' +
      '<button class="primary" data-action="train" data-stat="' + stat + '"' +
      (disabled ? ' disabled' : '') + '>수련 · 금 ' + TRAIN_COST_GOLD + ' · ' +
      TRAIN_SECONDS + '초 · 숙련도 +25</button>' +
      (!training && state.gold < TRAIN_COST_GOLD
        ? '<p class="lack">금 ' + fmt(Math.ceil(TRAIN_COST_GOLD - state.gold)) + ' 부족</p>' : '') +
      '</section>';
  }
  return html;
}

function siegeListHtml() {
  let html = '';
  for (const fortress of data.fortresses) {
    const defenderTroops = fortress.defenders.reduce((sum, d) => sum + d.troops, 0);
    const defenderNames = fortress.defenders.map((d) => d.name).join(', ');
    const grainLack = fortress.sortieCost - state.grain;
    const noTroops = state.troops < 1;
    const disabled = grainLack > 0 || noTroops;
    html +=
      '<section class="card">' +
      '<div class="card-head"><span class="card-icon">🏯</span><h2>' + fortress.name + '</h2></div>' +
      '<p>수성: ' + defenderNames + '</p>' +
      '<p>수성 병력 ' + fmt(defenderTroops) + ' · 성문 강도 ' + fortress.gateHp + '</p>' +
      '<p>보상: 금 ' + fmt(fortress.reward.gold) + ' · 군량 ' + fmt(fortress.reward.grain) +
      ' · 명성 ' + fmt(fortress.reward.fame) + ' · 장비 1개</p>' +
      '<p>출정 비용: 군량 ' + fortress.sortieCost + '</p>' +
      '<button class="primary" data-action="sortie" data-fortress="' + fortress.id + '"' +
      (disabled ? ' disabled' : '') + '>출정</button>' +
      (grainLack > 0 ? '<p class="lack">군량 ' + fmt(Math.ceil(grainLack)) + ' 부족</p>' : '') +
      (noTroops ? '<p class="lack">병력이 없다. 영지에서 징병하자.</p>' : '') +
      '</section>';
  }
  html += '<section class="card"><h2>상성</h2>' +
    '<p class="counter-line">馬 기병 ▶ 弓 궁병 ▶ 扇 책사 ▶ 劍 보병 ▶ 馬 기병</p>' +
    '<p class="muted">유리하면 피해 +30%, 불리하면 -30%.</p></section>';
  return html;
}

function generalHtml() {
  const general = generalById(data, state.general.id);
  const stats = effectiveStats(state);
  const troop = troopTypeById(data, state.general.troopType);
  let html =
    '<section class="card">' +
    '<div class="card-head"><span class="card-icon">' + troop.icon + '</span>' +
    '<h2>' + general.name + ' (' + general.hanja + ')</h2></div>' +
    '<p>' + FACTION_NAMES[general.faction] + ' · ' + troop.name + ' · ' + general.flavor + '</p>' +
    '<p class="big-numbers">무력 ' + stats.force + ' · 지력 ' + stats.wits +
    ' · 통솔 ' + stats.leadership + '</p>' +
    '<p class="muted">숙련도 무력 ' + state.general.proficiency.force + '% · 지력 ' +
    state.general.proficiency.wits + '% · 통솔 ' + state.general.proficiency.leadership + '%</p>' +
    '<p class="muted">전적 승리 ' + state.record.wins + ' · 패배 ' + state.record.losses +
    ' · 후퇴 ' + state.record.retreats + '</p></section>' +
    '<section class="card"><h2>장비</h2>';
  if (state.equipment.length === 0) {
    html += '<p class="muted">보유 장비가 없다. 공성 승리로 얻을 수 있다.</p>';
  }
  for (const item of state.equipment) {
    const bonusText = Object.keys(item.bonus)
      .map((key) => STAT_NAMES[key] + ' +' + item.bonus[key])
      .join(' · ');
    html +=
      '<div class="equipment-row">' +
      '<div><strong>' + item.name + '</strong> <span class="muted">' + item.slot + ' · ' +
      bonusText + (item.equipped ? ' · 장착 중' : '') + '</span></div>' +
      '<button data-action="equip-toggle" data-id="' + item.id + '">' +
      (item.equipped ? '해제' : '장착') + '</button></div>';
  }
  html += '<p class="muted">장비 강화·파밍 확장은 Phase 2에서 열린다.</p></section>';
  return html;
}

// ---------- 전투 화면 ----------

function battleHighlights(fortress, battle, unit) {
  const highlights = new Map();
  if (!unit || unit.acted || battle.over) return highlights;
  if (battleUi.mode === 'move') {
    const moveRange = troopTypeById(data, unit.troopType).moveRange;
    for (const [key, path] of reachableCells(fortress, battle, unit, moveRange)) {
      highlights.set(key, { kind: 'move', path });
    }
  } else if (battleUi.mode === 'attack') {
    const range = troopTypeById(data, unit.troopType).attackRange;
    for (const enemy of aliveUnits(battle, 'enemy')) {
      if (Math.abs(enemy.x - unit.x) + Math.abs(enemy.y - unit.y) <= range) {
        highlights.set(enemy.x + ',' + enemy.y, { kind: 'target' });
      }
    }
  } else if (battleUi.mode === 'duel') {
    for (const enemy of aliveUnits(battle, 'enemy')) {
      if (Math.abs(enemy.x - unit.x) + Math.abs(enemy.y - unit.y) <= 1) {
        highlights.set(enemy.x + ',' + enemy.y, { kind: 'target' });
      }
    }
  } else if (battleUi.mode === 'gate' && !battle.gateOpen) {
    for (const cell of fortress.gateCells) {
      highlights.set(cell.x + ',' + cell.y, { kind: 'target' });
    }
  }
  return highlights;
}

function battleHtml() {
  const battle = state.battle;
  const fortress = fortressById(data, battle.fortressId);
  ensureSelection();
  const unit = selectedUnit();
  const highlights = battleHighlights(fortress, battle, unit);
  const previewKeys = new Set(
    (battleUi.previewPath || []).map((c) => c.x + ',' + c.y)
  );
  let cells = '';
  for (let y = 0; y < fortress.gridSize; y++) {
    for (let x = 0; x < fortress.gridSize; x++) {
      const terrain = terrainAt(fortress, battle, x, y);
      const occupant = unitAt(battle, x, y);
      const key = x + ',' + y;
      const classes = ['cell', 'terrain-' + terrain];
      if (terrain === 'gate' && battle.gateOpen) classes.push('gate-open');
      if (highlights.has(key)) classes.push('highlight-' + highlights.get(key).kind);
      if (previewKeys.has(key)) classes.push('preview');
      if (battleUi.previewKey === key) classes.push('preview-dest');
      if (unit && occupant && occupant.id === unit.id) classes.push('selected');
      let inner = '';
      if (terrain === 'gate') inner = '<span class="terrain-icon">' + (battle.gateOpen ? '開' : '門') + '</span>';
      if (terrain === 'keep') inner = '<span class="terrain-icon">城</span>';
      if (occupant) {
        const troop = troopTypeById(data, occupant.troopType);
        const hpPct = Math.max(0, Math.round((occupant.troops / occupant.maxTroops) * 100));
        inner =
          '<span class="unit unit-' + occupant.side + (occupant.acted ? ' acted' : '') +
          (occupant.defending ? ' defending' : '') + '">' + troop.icon + '</span>' +
          '<span class="unit-troops">' + occupant.troops + '</span>' +
          '<span class="unit-hp"><span style="width:' + hpPct + '%"></span></span>';
      }
      cells += '<button class="' + classes.join(' ') + '" data-cell="' + key +
        '" aria-label="' + x + ',' + y + '">' + inner + '</button>';
    }
  }
  const popups = battleUi.popups.map((p) =>
    '<span class="popup popup-' + p.kind + '" style="left:' +
    ((p.x + 0.5) / fortress.gridSize) * 100 + '%;top:' +
    (p.y / fortress.gridSize) * 100 + '%;animation-delay:' + p.delay + 'ms">' +
    p.text + '</span>'
  ).join('');
  const gatePct = Math.max(0, Math.round((battle.gateHp / battle.gateMax) * 100));
  const info = infoHtml(fortress, battle, unit);
  const duelLabel = battle.duelUsed ? '일기토 (0)' : '일기토 (1)';
  return (
    '<section class="battle-head">' +
    '<div><strong>' + fortress.name + ' 공성</strong> · ' + battle.turn + '턴</div>' +
    '<div class="gate-bar-wrap"><span>성문 ' + battle.gateHp + '/' + battle.gateMax + '</span>' +
    '<div class="gauge"><div class="gauge-fill gate-fill" style="width:' + gatePct + '%"></div></div></div>' +
    '</section>' +
    '<div class="grid-wrap"><div class="grid">' + cells + '</div>' + popups + '</div>' +
    info +
    '<section class="action-bar">' +
    '<button data-battle-action="move" class="' + (battleUi.mode === 'move' ? 'active' : '') + '">이동</button>' +
    '<button data-battle-action="attack" class="' + (battleUi.mode === 'attack' ? 'active' : '') + '">공격</button>' +
    '<button data-battle-action="defend">방어</button>' +
    '<button data-battle-action="duel" class="' + (battleUi.mode === 'duel' ? 'active' : '') + '">' + duelLabel + '</button>' +
    '<button data-battle-action="gate" class="' + (battleUi.mode === 'gate' ? 'active' : '') + '">성문 부수기</button>' +
    '<button data-battle-action="wait">대기</button>' +
    '<button data-battle-action="endturn">턴 종료</button>' +
    '<button data-battle-action="retreat" class="danger">후퇴</button>' +
    '</section>' +
    '<section class="card battle-log"><h2>전투 로그</h2><ul class="log-list">' +
    battle.log.slice(-6).map((line) => '<li>' + line + '</li>').join('') +
    '</ul></section>'
  );
}

function infoHtml(fortress, battle, unit) {
  const infoUnit = battle.units.find((u) => u.id === battleUi.infoId && u.alive);
  if (infoUnit && infoUnit.side === 'enemy') {
    const myWits = effectiveStats(state).wits;
    if (myWits < infoUnit.wits) {
      return '<section class="card info-card"><h2>정체불명</h2>' +
        '<p class="muted">지력이 부족해 적을 식별할 수 없다. (내 지력 ' + myWits + ')</p></section>';
    }
    const troop = troopTypeById(data, infoUnit.troopType);
    return '<section class="card info-card"><h2>' + infoUnit.name + '</h2>' +
      '<p>' + troop.icon + ' ' + troop.name + ' · 병력 ' + infoUnit.troops +
      ' · 사기 ' + infoUnit.morale + ' · 무력 ' + infoUnit.force + '</p>' +
      '<p class="muted">' + troop.description + '</p></section>';
  }
  if (unit) {
    const troop = troopTypeById(data, unit.troopType);
    return '<section class="card info-card"><h2>' + unit.name + '</h2>' +
      '<p>' + troop.icon + ' ' + troop.name + ' · 병력 ' + unit.troops +
      ' · 사기 ' + unit.morale + (unit.acted ? ' · 행동 완료' : '') + '</p>' +
      '<p class="muted">이동 칸을 탭하면 경로가 보이고, 같은 칸을 다시 탭하면 이동한다.</p></section>';
  }
  return '<section class="card info-card"><p class="muted">행동할 부대가 없다. 턴 종료를 누르자.</p></section>';
}

function resultHtml() {
  const battle = state.battle;
  const result = battle.result;
  const title = result.outcome === 'win' ? '🏯 승리!' : result.outcome === 'lose' ? '패배…' : '후퇴';
  return (
    '<section class="card result-card"><h2>' + title + '</h2>' +
    '<p>' + (result.captured ? '성을 점령했다.' : '성은 아직 적의 손에 있다.') + '</p>' +
    '<p class="big-numbers">금 +' + fmt(result.gold) + ' · 군량 +' + fmt(result.grain) +
    ' · 명성 +' + fmt(result.fame) + '</p>' +
    '<p>병력 손실 ' + fmt(result.losses) + ' · 남은 병력 ' + fmt(result.survivors) + '</p>' +
    (result.equipmentName ? '<p>장비 획득: <strong>' + result.equipmentName + '</strong></p>' : '') +
    '<button class="primary" data-action="result-home">영지로 돌아가기</button></section>' +
    '<section class="card battle-log"><h2>전투 로그</h2><ul class="log-list">' +
    battle.log.slice(-8).map((line) => '<li>' + line + '</li>').join('') +
    '</ul></section>'
  );
}

// ---------- 모달 ----------

function openModal(html) {
  el('modal-root').innerHTML =
    '<div class="modal-overlay" data-action="modal-overlay"><div class="modal">' + html + '</div></div>';
}

function closeModal() {
  el('modal-root').innerHTML = '';
}

function settingsHtml() {
  return (
    '<h2>설정</h2>' +
    '<button class="primary" data-action="toggle-sound">효과음 ' +
    (state.settings.sound ? '켜짐' : '꺼짐') + '</button>' +
    '<h3>세이브 내보내기</h3>' +
    '<textarea id="export-code" readonly rows="3" placeholder="내보내기 코드를 만들면 여기에 표시된다"></textarea>' +
    '<button data-action="export-save">코드 만들기·복사</button>' +
    '<h3>세이브 가져오기</h3>' +
    '<textarea id="import-code" rows="3" placeholder="세이브 코드를 붙여넣자"></textarea>' +
    '<button data-action="import-save">가져오기</button>' +
    '<h3>처음부터 다시 시작</h3>' +
    '<div id="reset-area"><button class="danger" data-action="reset-step1">처음부터 다시 시작</button></div>' +
    '<button data-action="close-modal">닫기</button>'
  );
}

// ---------- 렌더·이벤트 ----------

export function render() {
  updateHeader();
  const inBattle = Boolean(state.battle);
  const viewKey = state.battle
    ? (state.battle.over ? 'result' : 'battle')
    : 'tab:' + currentTab;
  document.body.classList.toggle('in-battle', inBattle);
  for (const btn of document.querySelectorAll('#tabbar button')) {
    btn.classList.toggle('active', btn.dataset.tab === currentTab);
  }
  const screen = el('screen');
  if (state.battle && state.battle.over) {
    screen.innerHTML = resultHtml();
  } else if (state.battle) {
    screen.innerHTML = battleHtml();
  } else if (currentTab === 'home') {
    screen.innerHTML = homeHtml();
  } else if (currentTab === 'train') {
    screen.innerHTML = trainHtml();
  } else if (currentTab === 'siege') {
    screen.innerHTML = siegeListHtml();
  } else {
    screen.innerHTML = generalHtml();
  }
  // 전투 중에는 같은 전투 화면이 다시 그려질 때만 스크롤 위치를 지킨다.
  // 탭 이동·전투 진입·결과 화면처럼 화면이 바뀌면 맨 위로 올린다.
  if (viewKey !== lastViewKey) window.scrollTo(0, 0);
  lastViewKey = viewKey;
}

export function tickUi() {
  updateHeader();
  const remain = el('train-remain');
  if (remain && state.training) {
    remain.textContent = Math.max(0, Math.ceil((state.training.endsAt - Date.now()) / 1000));
  }
}

function onCellTap(key) {
  const battle = state.battle;
  if (!battle || battle.over) return;
  const fortress = fortressById(data, battle.fortressId);
  const [x, y] = key.split(',').map(Number);
  const occupant = unitAt(battle, x, y);
  const unit = selectedUnit();
  playSound('click');
  if (occupant && occupant.side === 'player') {
    battleUi.selectedId = occupant.id;
    battleUi.infoId = null;
    battleUi.mode = 'move';
    battleUi.previewKey = null;
    battleUi.previewPath = null;
    render();
    return;
  }
  if (occupant && occupant.side === 'enemy' && unit && !unit.acted) {
    if (battleUi.mode === 'attack') {
      afterBattleAction(attackUnit(state, data, battle, unit.id, occupant.id));
      return;
    }
    if (battleUi.mode === 'duel') {
      afterBattleAction(duelUnit(state, data, battle, unit.id, occupant.id));
      return;
    }
    battleUi.infoId = occupant.id;
    render();
    return;
  }
  if (!unit || unit.acted) {
    battle.log.push('행동할 부대를 먼저 선택하자.');
    render();
    return;
  }
  if (battleUi.mode === 'gate' && terrainAt(fortress, battle, x, y) === 'gate') {
    afterBattleAction(breakGate(state, data, battle, unit.id));
    return;
  }
  if (battleUi.mode === 'move') {
    const moveRange = troopTypeById(data, unit.troopType).moveRange;
    const cells = reachableCells(fortress, battle, unit, moveRange);
    if (cells.has(key)) {
      if (battleUi.previewKey === key) {
        afterBattleAction(moveUnit(state, data, battle, unit.id, cells.get(key)));
      } else {
        battleUi.previewKey = key;
        battleUi.previewPath = cells.get(key);
        render();
      }
      return;
    }
  }
  battle.log.push('그 칸으로는 행동할 수 없다.');
  if (battle.log.length > 40) battle.log = battle.log.slice(-40);
  hooks.save();
  render();
}

function onBattleAction(action) {
  const battle = state.battle;
  if (!battle || battle.over) return;
  const unit = selectedUnit();
  playSound('click');
  if (action === 'retreat') {
    openModal(
      '<h2>후퇴할까?</h2><p>부분 보상만 받고 영지로 돌아간다.</p>' +
      '<button class="danger" data-action="retreat-confirm">후퇴한다</button>' +
      '<button data-action="close-modal">계속 싸운다</button>'
    );
    return;
  }
  if (action === 'endturn') {
    afterBattleAction(endTurn(state, data, battle));
    return;
  }
  if (!unit || unit.acted) {
    battle.log.push('행동할 부대가 없다. 턴 종료를 누르자.');
    render();
    return;
  }
  if (action === 'move' || action === 'attack' || action === 'duel' || action === 'gate') {
    if (action === 'duel' && battle.duelUsed) {
      battle.log.push('일기토는 1전투 1회만 가능하다.');
      render();
      return;
    }
    if (action === 'gate' && battle.gateOpen) {
      battle.log.push('성문은 이미 열려 있다.');
      render();
      return;
    }
    battleUi.mode = action;
    battleUi.previewKey = null;
    battleUi.previewPath = null;
    battleUi.infoId = null;
    render();
    return;
  }
  if (action === 'defend') afterBattleAction(defendUnit(state, data, battle, unit.id));
  if (action === 'wait') afterBattleAction(waitUnit(state, data, battle, unit.id));
}

function onAction(action, target) {
  playSound('click');
  if (action === 'claim-offline') {
    const claimed = claimOffline(state);
    if (claimed) {
      showBanner('금 +' + fmt(claimed.gold) + ', 군량 +' + fmt(claimed.grain) + ' 받았다.');
      playSound('coin');
    }
    hooks.save();
    render();
  } else if (action === 'upgrade') {
    const kind = target.dataset.kind;
    const cost = facilityUpgradeCost(kind, state.facilities[kind]);
    if (state.gold < cost) { showBanner('금이 부족하다.'); return; }
    state.gold -= cost;
    state.facilities[kind] += 1;
    pushHomeLog(state, '시설을 Lv.' + state.facilities[kind] + '로 올렸다.');
    hooks.save();
    render();
  } else if (action === 'recruit') {
    const cap = troopCap(state);
    const space = cap - state.troops;
    const amount = Math.min(RECRUIT_AMOUNT, Math.max(0, space));
    if (amount <= 0) { showBanner('병력 상한에 닿았다.'); return; }
    const cost = amount >= RECRUIT_AMOUNT
      ? RECRUIT_COST_GOLD
      : Math.ceil((RECRUIT_COST_GOLD * amount) / RECRUIT_AMOUNT);
    if (state.gold < cost) { showBanner('금이 부족하다.'); return; }
    state.gold -= cost;
    state.troops += amount;
    pushHomeLog(state, '병력 ' + amount + '명을 징병했다.' +
      (amount < RECRUIT_AMOUNT ? ' 상한 때문에 일부만 받았다.' : ''));
    hooks.save();
    render();
  } else if (action === 'train') {
    const stat = target.dataset.stat;
    if (state.training) { showBanner('이미 수련 중이다.'); return; }
    if (state.gold < TRAIN_COST_GOLD) { showBanner('금이 부족하다.'); return; }
    state.gold -= TRAIN_COST_GOLD;
    state.training = { stat, endsAt: Date.now() + TRAIN_SECONDS * 1000 };
    hooks.save();
    render();
  } else if (action === 'sortie') {
    const fortress = fortressById(data, target.dataset.fortress);
    if (state.grain < fortress.sortieCost) { showBanner('군량이 부족하다.'); return; }
    if (state.troops < 1) { showBanner('병력이 없다.'); return; }
    createBattle(state, data, fortress);
    battleUi.selectedId = null;
    battleUi.mode = 'move';
    battleUi.infoId = null;
    battleUi.popups = [];
    ensureSelection();
    hooks.save();
    render();
  } else if (action === 'equip-toggle') {
    const item = state.equipment.find((e) => e.id === target.dataset.id);
    if (!item) return;
    if (!item.equipped) {
      for (const other of state.equipment) {
        if (other.slot === item.slot) other.equipped = false;
      }
      item.equipped = true;
    } else {
      item.equipped = false;
    }
    hooks.save();
    render();
  } else if (action === 'result-home') {
    state.battle = null;
    currentTab = 'home';
    hooks.save();
    render();
  } else if (action === 'retreat-confirm') {
    closeModal();
    afterBattleAction(retreat(state, data, state.battle));
  } else if (action === 'open-settings') {
    openModal(settingsHtml());
  } else if (action === 'close-modal') {
    closeModal();
  } else if (action === 'toggle-sound') {
    state.settings.sound = !state.settings.sound;
    hooks.onSoundChange(state.settings.sound);
    hooks.save();
    openModal(settingsHtml());
  } else if (action === 'export-save') {
    const code = exportSave(state);
    const textarea = el('export-code');
    textarea.value = code;
    textarea.select();
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(code).then(
        () => showBanner('세이브 코드를 복사했다.'),
        () => showBanner('코드를 길게 눌러 복사하자.')
      );
    } else {
      showBanner('코드를 길게 눌러 복사하자.');
    }
  } else if (action === 'import-save') {
    const code = el('import-code').value;
    const error = hooks.importGame(code);
    if (error) {
      showBanner(error);
    } else {
      closeModal();
      currentTab = 'home';
      showBanner('세이브를 가져왔다.');
      render();
    }
  } else if (action === 'reset-step1') {
    el('reset-area').innerHTML =
      '<p>정말 처음부터 다시 시작할까? 지금 진행은 사라진다.</p>' +
      '<button class="danger" data-action="reset-confirm">네, 지우고 다시 시작</button>' +
      '<button data-action="close-modal">취소</button>';
  } else if (action === 'reset-confirm') {
    hooks.resetGame();
    closeModal();
    currentTab = 'home';
    showBanner('새 영지에서 다시 시작한다.');
    render();
  }
}

export function mount(initialState, gameData, gameHooks) {
  state = initialState;
  data = gameData;
  hooks = gameHooks;
  document.addEventListener('click', (event) => {
    const cell = event.target.closest('[data-cell]');
    if (cell) { onCellTap(cell.dataset.cell); return; }
    const battleBtn = event.target.closest('[data-battle-action]');
    if (battleBtn) { onBattleAction(battleBtn.dataset.battleAction); return; }
    const tabBtn = event.target.closest('#tabbar button');
    if (tabBtn) {
      currentTab = tabBtn.dataset.tab;
      playSound('click');
      render();
      return;
    }
    const actionBtn = event.target.closest('[data-action]');
    if (actionBtn) {
      if (actionBtn.dataset.action === 'modal-overlay' && event.target !== actionBtn) return;
      onAction(actionBtn.dataset.action, actionBtn);
    }
  });
  el('cutin').addEventListener('click', () => {
    el('cutin').hidden = true;
    clearTimeout(cutinTimer);
  });
  render();
}

export function replaceState(newState) {
  state = newState;
  battleUi.selectedId = null;
  battleUi.infoId = null;
  battleUi.popups = [];
}
