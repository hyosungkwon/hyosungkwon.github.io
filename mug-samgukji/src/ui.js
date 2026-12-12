// 화면 렌더·탭 전환·전국 지도·집결 현황·로그/채팅 패널.
import {
  facilityRateAt, facilityUpgradeCost, farmRatePerHour, marketRatePerHour,
  RECRUIT_AMOUNT, RECRUIT_COST_GOLD, TRAIN_COST_GOLD, TRAIN_SECONDS, troopCap,
} from './economy.js';
import { generalById, troopTypeById } from './data.js';
import {
  claimOffline, effectiveStats, exportSave, pushHomeLog, rollEquipmentDrop,
} from './state.js';
import {
  castleTotals, dispatchPlayer, DISPATCH_GRAIN_PER_TROOP, FACTION_NAMES,
  objectParticle, ownedCastleIds, playerBuff, playerContingent, PLAYER_FACTION, promoteRank,
  RANKS, reachableCastleIds, setFactionTarget, withdrawPlayer,
} from './war.js';
import { playSound } from './audio.js';

const STAT_NAMES = { force: '무력', wits: '지력', leadership: '통솔' };
const TIER_NAMES = { small: '소성', medium: '중성', large: '대성', capital: '도성' };

let state = null;
let data = null;
let hooks = null;
let currentTab = 'map';
let bannerTimer = null;
let lastViewKey = '';
let selectedCastleId = null;
let logView = 'war'; // 'war' | 'chat'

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

export function updateHeader() {
  el('res-gold').textContent = fmt(state.gold);
  el('res-grain').textContent = fmt(state.grain);
  el('res-fame').textContent = fmt(state.fame);
  el('res-troops').textContent = fmt(state.troops) + '/' + fmt(troopCap(state));
  const rankEl = el('res-rank');
  if (rankEl) rankEl.textContent = RANKS[state.rank].name;
}

// 전쟁 결산·행동 이벤트를 배너·효과음·장비 드롭으로 바꾼다.
export function processEvents(events) {
  for (const event of events || []) {
    if (event.type === 'sound') playSound(event.name);
    if (event.type === 'banner') showBanner(event.text);
    if (event.type === 'equipment-drop') {
      const item = rollEquipmentDrop(state);
      if (item) {
        pushHomeLog(state, '전리품으로 ' + item.name + objectParticle(item.name) +
          ' 얻었다. 장수·장비 탭에서 장착하자.');
        showBanner('전리품: ' + item.name);
      }
    }
  }
}

function afterWarAction(result) {
  if (!result.ok) {
    if (result.error) showBanner(result.error);
    return;
  }
  processEvents(result.events);
  hooks.save();
  render();
}

// ---------- 지도 탭 ----------

function mapEdgesSvg() {
  const seen = new Set();
  let lines = '';
  for (const fortress of data.fortresses) {
    for (const neighborId of fortress.neighbors) {
      const key = [fortress.id, neighborId].sort().join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      const neighbor = data.fortresses.find((f) => f.id === neighborId);
      if (!neighbor) continue;
      lines += '<line x1="' + fortress.x + '" y1="' + fortress.y +
        '" x2="' + neighbor.x + '" y2="' + neighbor.y + '" />';
    }
  }
  return '<svg class="map-edges" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">' +
    lines + '</svg>';
}

function castleNodeHtml(fortress) {
  const castle = state.war.castles[fortress.id];
  const totals = castleTotals(castle);
  const underAttack = totals.attack > 0;
  const isTarget = state.war.factionTargets[PLAYER_FACTION] === fortress.id;
  const selected = selectedCastleId === fortress.id;
  return (
    '<button class="castle-node owner-' + castle.owner + (selected ? ' selected' : '') +
    (underAttack ? ' under-attack' : '') + '" data-action="select-castle" data-castle="' +
    fortress.id + '" style="left:' + fortress.x + '%;top:' + fortress.y + '%" ' +
    'aria-label="' + fortress.name + ' ' + FACTION_NAMES[castle.owner] + '나라">' +
    '<span class="castle-icon">🏯</span>' +
    '<span class="castle-name">' + fortress.name + (isTarget ? ' 🎯' : '') + '</span>' +
    '<span class="castle-troops">' + (underAttack
      ? '🛡 ' + fmt(totals.defense) + '<br>⚔ ' + fmt(totals.attack)
      : fmt(totals.defense)) + '</span>' +
    '</button>'
  );
}

function contingentListHtml(title, contingents) {
  if (contingents.length === 0) return '';
  let html = '<p class="contingent-title">' + title + '</p><ul class="contingent-list">';
  for (const c of contingents) {
    const troop = troopTypeById(data, c.troopType);
    html += '<li class="' + (c.memberId === 'player' ? 'mine' : '') + '">' +
      troop.icon + ' ' + c.name + ' · ' + fmt(c.troops) + '명' +
      (c.buff > 0 ? ' <span class="muted">버프 +' + Math.round(c.buff * 100) + '%</span>' : '') +
      '</li>';
  }
  return html + '</ul>';
}

function castlePanelHtml() {
  const fortress = data.fortresses.find((f) => f.id === selectedCastleId) || data.fortresses[0];
  const castle = state.war.castles[fortress.id];
  const totals = castleTotals(castle);
  const mine = playerContingent(castle);
  const reachable = reachableCastleIds(state, data, PLAYER_FACTION).includes(fortress.id);
  const rank = RANKS[state.rank];
  const room = rank.dispatchCap - (mine ? mine.troops : 0);
  const maxDispatch = Math.max(0, Math.min(state.troops, room));
  const dispatchButtons = [100, 300, 0].map((amount) => {
    const value = amount === 0 ? maxDispatch : Math.min(amount, maxDispatch);
    const grainCost = Math.ceil(value * DISPATCH_GRAIN_PER_TROOP);
    const disabled = !reachable || value < 1 || state.grain < grainCost;
    const label = amount === 0 ? '전부 ' + fmt(value) + '명' : '+' + amount + '명';
    return '<button class="primary dispatch-btn" data-action="dispatch" data-castle="' +
      fortress.id + '" data-amount="' + value + '"' + (disabled ? ' disabled' : '') + '>' +
      label + '<span class="btn-sub">군량 ' + fmt(grainCost) + '</span></button>';
  }).join('');
  const isEnemy = castle.owner !== PLAYER_FACTION;
  const isTarget = state.war.factionTargets[PLAYER_FACTION] === fortress.id;
  let html =
    '<section class="card castle-panel">' +
    '<div class="card-head"><span class="card-icon">🏯</span><h2>' + fortress.name +
    ' (' + fortress.hanja + ') · ' + TIER_NAMES[fortress.tier] + '</h2>' +
    '<span class="owner-badge owner-' + castle.owner + '">' +
    FACTION_NAMES[castle.owner] + '나라</span></div>' +
    '<p class="big-numbers">수비 ' + fmt(totals.defense) + ' · 공격 ' + fmt(totals.attack) + '</p>' +
    '<p class="muted">성 수비대 ' + fmt(castle.garrison) + ' / ' + fmt(fortress.garrisonMax) +
    ' · 점령 보상 금 ' + fmt(fortress.reward.gold) + ' · 명성 ' + fmt(fortress.reward.fame) + '</p>' +
    contingentListHtml('⚔ 공격 집결', castle.attackers) +
    contingentListHtml('🛡 방어 집결', castle.defenders);
  if (!reachable) {
    html += '<p class="lack">아군 성과 붙어 있지 않아 병력을 보낼 수 없다. 이웃 성부터 차지하자.</p>';
  } else {
    html += '<p>내 병력 ' + fmt(state.troops) + '명 · 이 성 파견 상한 ' + fmt(rank.dispatchCap) +
      '명 (' + rank.name + ')' + (mine ? ' · 이미 ' + fmt(mine.troops) + '명 집결 중' : '') + '</p>' +
      '<div class="dispatch-row">' + dispatchButtons + '</div>';
    if (maxDispatch < 1 && state.troops >= 1) {
      html += '<p class="lack">파견 상한에 닿았다. 관직을 올리면 더 보낼 수 있다.</p>';
    }
  }
  html += '<div class="dispatch-row">';
  if (mine) {
    html += '<button data-action="withdraw" data-castle="' + fortress.id + '">병력 철수</button>';
  }
  if (isEnemy && !isTarget) {
    html += '<button data-action="set-target" data-castle="' + fortress.id + '"' +
      (rank.canSetTarget ? '' : ' disabled') + '>🎯 세력 타겟 지정</button>';
  }
  if (isTarget) html += '<span class="target-note">🎯 지금 세력 타겟이다.</span>';
  html += '</div>';
  if (isEnemy && !rank.canSetTarget) {
    html += '<p class="muted">세력 타겟 지정은 태수 관직부터. 지금은 주군의 타겟을 따른다.</p>';
  }
  return html + '</section>';
}

function logPanelHtml() {
  const warActive = logView === 'war' ? ' active' : '';
  const chatActive = logView === 'chat' ? ' active' : '';
  let body = '';
  if (logView === 'war') {
    body = '<ul class="log-list war-log">' +
      state.war.warLog.slice(-14).map((line) => '<li>' + line + '</li>').join('') + '</ul>';
  } else {
    body = state.war.chatLog.length === 0
      ? '<p class="muted">아직 오간 말이 없다. 세력원이 모이면 소식이 흐른다.</p>'
      : '<ul class="log-list chat-log">' + state.war.chatLog.slice(-14)
        .map((line) => '<li><strong>' + line.who + '</strong> ' + line.text + '</li>').join('') +
        '</ul>';
  }
  return (
    '<section class="card log-panel">' +
    '<div class="log-toggle">' +
    '<button data-action="log-view" data-view="war" class="' + warActive.trim() + '">전투 로그</button>' +
    '<button data-action="log-view" data-view="chat" class="' + chatActive.trim() + '">세력 채팅</button>' +
    '</div>' + body + '</section>'
  );
}

function mapHtml() {
  if (!selectedCastleId || !state.war.castles[selectedCastleId]) {
    selectedCastleId = state.war.factionTargets[PLAYER_FACTION] || 'geon-eop';
  }
  const owned = ownedCastleIds(state, data, PLAYER_FACTION).length;
  const legend = ['wei', 'shu', 'wu', 'warlord'].map((faction) =>
    '<span class="legend-item"><span class="legend-dot owner-' + faction + '"></span>' +
    FACTION_NAMES[faction] + ' ' + ownedCastleIds(state, data, faction).length + '성</span>'
  ).join('');
  return (
    offlineCardHtml() +
    '<section class="card map-card">' +
    '<div class="card-head"><h2>전국 지도</h2><span class="muted">점령 ' + owned +
    ' / ' + data.fortresses.length + '성 · 5초마다 결산</span></div>' +
    '<div class="map-legend">' + legend + '</div>' +
    '<div class="map-wrap">' + mapEdgesSvg() +
    data.fortresses.map(castleNodeHtml).join('') + '</div>' +
    '<p class="muted">성을 눌러 집결 현황을 보고 병력을 보내자. 이웃한 성으로만 파견할 수 있다.</p>' +
    '</section>' +
    castlePanelHtml() +
    logPanelHtml()
  );
}

// ---------- 영지·수련·장수 탭 ----------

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
    (pending.warSummary
      ? '<ul class="log-list">' + pending.warSummary.map((line) => '<li>' + line + '</li>').join('') + '</ul>'
      : '') +
    '<button class="primary" data-action="claim-offline">받기</button>' +
    '</section>'
  );
}

function rankCardHtml() {
  const rank = RANKS[state.rank];
  const next = RANKS[state.rank + 1];
  let html =
    '<section class="card">' +
    '<div class="card-head"><span class="card-icon">🎖</span><h2>관직 ' + rank.name +
    ' (' + rank.hanja + ')</h2></div>' +
    '<p>전투 버프 +' + Math.round(rank.buff * 100) + '% · 성당 파견 상한 ' +
    fmt(rank.dispatchCap) + '명' +
    (rank.canSetTarget ? ' · 세력 타겟 지정 가능' : '') + '</p>';
  if (next) {
    const lack = next.fameCost - state.fame;
    html += '<p class="muted">다음 관직 ' + next.name + ': 버프 +' +
      Math.round(next.buff * 100) + '% · 파견 상한 ' + fmt(next.dispatchCap) + '명</p>' +
      '<button class="primary" data-action="promote"' + (lack > 0 ? ' disabled' : '') +
      '>승급 · 명성 ' + fmt(next.fameCost) + '</button>' +
      (lack > 0 ? '<p class="lack">명성 ' + fmt(lack) + ' 부족. 성을 점령하면 명성이 쌓인다.</p>' : '');
  } else {
    html += '<p class="muted">주군의 자리에 올랐다. 천하가 손끝에 있다.</p>';
  }
  return html + '</section>';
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
    rankCardHtml() +
    facilityCardHtml('market', '🏪', '시장',
      '금 +' + marketRatePerHour(state) + '/시간',
      '금 +' + facilityRateAt('market', state.facilities.market + 1) + '/시간') +
    facilityCardHtml('farm', '🌾', '농지',
      '군량 +' + farmRatePerHour(state) + '/시간',
      '군량 +' + facilityRateAt('farm', state.facilities.farm + 1) + '/시간') +
    facilityCardHtml('barracks', '⛺', '병영',
      '병력 상한 ' + fmt(cap),
      '병력 상한 ' + fmt(facilityRateAt('barracks', state.facilities.barracks + 1))) +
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
    state.homeLog.slice(-12).map((line) => '<li>' + line + '</li>').join('') +
    '</ul></section>'
  );
}

function trainHtml() {
  const general = generalById(data, state.general.id);
  const stats = effectiveStats(state);
  const training = state.training;
  let html = '<section class="card"><h2>' + general.name + ' 수련</h2>' +
    '<p class="muted">※ 실패 없음. 게이지가 차면 확정 +1. 통솔이 오르면 파견 버프도 커진다.</p>';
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

function generalHtml() {
  const general = generalById(data, state.general.id);
  const stats = effectiveStats(state);
  const troop = troopTypeById(data, state.general.troopType);
  const rank = RANKS[state.rank];
  let html =
    '<section class="card">' +
    '<div class="card-head"><span class="card-icon">' + troop.icon + '</span>' +
    '<h2>' + general.name + ' (' + general.hanja + ')</h2></div>' +
    '<p>오나라 · ' + troop.name + ' · ' + general.flavor + '</p>' +
    '<p class="big-numbers">무력 ' + stats.force + ' · 지력 ' + stats.wits +
    ' · 통솔 ' + stats.leadership + '</p>' +
    '<p>관직 ' + rank.name + ' · 파견 버프 +' +
    Math.round(playerBuff(state, stats.leadership) * 100) + '%</p>' +
    '<p class="muted">숙련도 무력 ' + state.general.proficiency.force + '% · 지력 ' +
    state.general.proficiency.wits + '% · 통솔 ' + state.general.proficiency.leadership + '%</p>' +
    '<p class="muted">전적 점령 ' + state.record.captures + '회 · 성 상실 ' +
    state.record.losses + '회 · 보유 성 ' +
    ownedCastleIds(state, data, PLAYER_FACTION).length + ' / ' + data.fortresses.length + '</p></section>' +
    '<section class="card"><h2>상성</h2>' +
    '<p class="counter-line">馬 기병 ▶ 弓 궁병 ▶ 扇 책사 ▶ 劍 보병 ▶ 馬 기병</p>' +
    '<p class="muted">유리하면 피해 +30%, 불리하면 -30%. 내 부대는 ' + troop.name + '이다.</p></section>' +
    '<section class="card"><h2>장비</h2>';
  if (state.equipment.length === 0) {
    html += '<p class="muted">보유 장비가 없다. 성을 점령하면 전리품이 나온다.</p>';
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
  html += '<p class="muted">장비 강화·파밍 확장은 다음 단계에서 열린다.</p></section>';
  return html;
}

// ---------- 설정 모달 ----------

function openModal(html) {
  el('modal-root').innerHTML =
    '<div class="modal-overlay" data-action="modal-overlay"><div class="modal">' + html + '</div></div>';
}

function closeModal() {
  el('modal-root').innerHTML = '';
}

export function isModalOpen() {
  return el('modal-root').innerHTML !== '';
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
  const viewKey = 'tab:' + currentTab;
  for (const btn of document.querySelectorAll('#tabbar button')) {
    btn.classList.toggle('active', btn.dataset.tab === currentTab);
  }
  const screen = el('screen');
  if (currentTab === 'map') screen.innerHTML = mapHtml();
  else if (currentTab === 'home') screen.innerHTML = homeHtml();
  else if (currentTab === 'train') screen.innerHTML = trainHtml();
  else screen.innerHTML = generalHtml();
  // 같은 화면을 다시 그릴 때는 스크롤 위치를 지키고, 화면이 바뀔 때만 맨 위로 올린다.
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

function onAction(action, target) {
  playSound('click');
  if (action === 'select-castle') {
    selectedCastleId = target.dataset.castle;
    render();
  } else if (action === 'log-view') {
    logView = target.dataset.view;
    render();
  } else if (action === 'dispatch') {
    const stats = effectiveStats(state);
    afterWarAction(dispatchPlayer(
      state, data, target.dataset.castle,
      Number(target.dataset.amount), playerBuff(state, stats.leadership)));
  } else if (action === 'withdraw') {
    afterWarAction(withdrawPlayer(state, data, target.dataset.castle));
  } else if (action === 'set-target') {
    afterWarAction(setFactionTarget(state, data, target.dataset.castle));
  } else if (action === 'promote') {
    const result = promoteRank(state);
    if (result.ok) playSound('train');
    afterWarAction(result);
  } else if (action === 'claim-offline') {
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
    const names = { market: '시장', farm: '농지', barracks: '병영' };
    pushHomeLog(state, names[kind] + objectParticle(names[kind]) +
      ' 넓혔다. 이제 Lv.' + state.facilities[kind] + '이다.');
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
    pushHomeLog(state, '새 병사 ' + amount + '명이 영지에 모였다.' +
      (amount < RECRUIT_AMOUNT ? ' 자리가 좁아 일부만 받았다.' : ''));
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
      currentTab = 'map';
      selectedCastleId = null;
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
    currentTab = 'map';
    selectedCastleId = null;
    showBanner('새 지도에서 다시 시작한다.');
    render();
  }
}

export function mount(initialState, gameData, gameHooks) {
  state = initialState;
  data = gameData;
  hooks = gameHooks;
  document.addEventListener('click', (event) => {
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
      if (actionBtn.disabled) return;
      onAction(actionBtn.dataset.action, actionBtn);
    }
  });
  render();
}

export function replaceState(newState) {
  state = newState;
  selectedCastleId = null;
}
