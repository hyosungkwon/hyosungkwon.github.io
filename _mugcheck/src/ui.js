// 화면 렌더·탭 전환·전국 지도(성 43개·세력 8개)·집결 현황·로그/채팅 패널·세력 선택.
import {
  FACILITY_MAX_LEVEL, facilityRateAt, facilityUpgradeCost, farmRatePerHour,
  marketRatePerHour, RECRUIT_AMOUNT, RECRUIT_COST_GOLD, TRAIN_COST_GOLD,
  TRAIN_SECONDS, troopCap,
} from './economy.js';
import { generalById, troopTypeById } from './data.js';
import {
  allGenerals, claimOffline, effectiveStats, enhanceCost, enhanceEquipment,
  equipmentBonus, EQUIPMENT_MAX_LEVEL, exportSave, findGeneralRecord,
  generalEffectiveStats, ownsGeneral, pushHomeLog, RARITY_NAMES, recruitGeneral,
  rollEquipmentDrop, SKILLS,
} from './state.js';
import {
  castleTotals, dispatchPlayer, DISPATCH_GRAIN_PER_TROOP, FACTION_INFO, FACTIONS,
  factionName, generalCastleId, isPlayerContingent, objectParticle, ownedCastleIds, playerBuff,
  playerCastleCount, playerContingent, playerContingents, promoteRank,
  RANKS, reachableCastleIds, setFactionTarget, withdrawPlayer,
} from './war.js';
import {
  ALL_CLEAR_REWARD, claimableCount, claimMission, isMissionDone, MISSIONS,
  missionProgress, recordMission, rewardText,
} from './missions.js';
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
let mapZoomed = false;
let selectedGeneralKey = 'main'; // 파견 부대를 맡을 장수
let trainGeneralKey = 'main'; // 수련할 장수
let travelMarkers = []; // 파견 이동 표시 (연출용, 세이브에 넣지 않는다)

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
  const factionEl = el('res-faction');
  if (factionEl) {
    const info = FACTION_INFO[state.playerFaction];
    factionEl.textContent = info.flag + ' ' + info.name + '군';
    factionEl.style.background = info.color;
  }
}

// 전쟁 결산·행동 이벤트를 배너·효과음·장비 드롭으로 바꾼다.
export function processEvents(events) {
  for (const event of events || []) {
    if (event.type === 'sound') playSound(event.name);
    if (event.type === 'banner') showBanner(event.text);
    if (event.type === 'equipment-drop') {
      const drop = rollEquipmentDrop(state);
      if (drop.item) {
        pushHomeLog(state, '전리품으로 ' + drop.item.name + objectParticle(drop.item.name) +
          ' 얻었다. 장수·장비 탭에서 장착하자.');
        showBanner('전리품: ' + RARITY_NAMES[drop.item.rarity] + ' ' + drop.item.name);
        playSound('coin');
      } else if (drop.gold) {
        pushHomeLog(state, '전리품을 팔았다. 금 +' + fmt(drop.gold));
        showBanner('전리품 판매: 금 +' + fmt(drop.gold));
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

// ---------- 세력 선택 ----------

export function showFactionSelect(onPick) {
  // 세이브를 지운 뒤에도 지난 판의 자원·세력·임무 표시가 남지 않게 머리를 비운다.
  el('res-gold').textContent = '0';
  el('res-grain').textContent = '0';
  el('res-fame').textContent = '0';
  el('res-troops').textContent = '0';
  if (el('res-rank')) el('res-rank').textContent = RANKS[0].name;
  const factionEl = el('res-faction');
  if (factionEl) {
    factionEl.textContent = '';
    factionEl.style.background = 'transparent';
  }
  for (const btn of document.querySelectorAll('#tabbar button')) {
    btn.classList.toggle('active', btn.dataset.tab === currentTab);
    if (btn.dataset.tab === 'map') btn.textContent = '지도';
  }
  const cards = FACTIONS.map((faction) => {
    const info = FACTION_INFO[faction];
    const castles = data.fortresses.filter((f) => f.owner === faction);
    const home = data.fortresses.find((f) => f.id === info.home);
    const general = data.generals.find(
      (g) => g.unlock === 'start' && g.faction === faction);
    return (
      '<button class="faction-card" data-faction="' + faction + '">' +
      '<span class="faction-flag" style="background:' + info.color + '">' + info.flag + '</span>' +
      '<span class="faction-card-name">' + info.name + '군 · ' + info.leader + '</span>' +
      '<span class="faction-card-sub">성 ' + castles.length + '개 · 본거지 ' +
      (home ? home.name : '') + ' · 시작 장수 ' + (general ? general.name : '') + '</span>' +
      '<span class="faction-card-flavor">' + info.flavor + '</span>' +
      '</button>'
    );
  }).join('');
  el('screen').innerHTML =
    '<section class="card faction-select">' +
    '<h2>어느 세력으로 시작할까?</h2>' +
    '<p class="muted">여덟 세력이 천하를 나눠 갖고 있다. 한 세력을 골라 관직을 올리고 ' +
    '마흔세 성을 모두 차지하자.</p>' +
    '<div class="faction-grid">' + cards + '</div></section>';
  const screen = el('screen');
  const handler = (event) => {
    const btn = event.target.closest('[data-faction]');
    if (!btn) return;
    screen.removeEventListener('click', handler);
    playSound('click');
    onPick(btn.dataset.faction);
  };
  screen.addEventListener('click', handler);
  window.scrollTo(0, 0);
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
  const info = FACTION_INFO[castle.owner];
  const underAttack = castleTotals(castle).attack > 0;
  const isTarget = state.war.factionTargets[state.playerFaction] === fortress.id;
  const selected = selectedCastleId === fortress.id;
  const mine = Boolean(playerContingent(castle));
  return (
    '<button class="castle-node' + (selected ? ' selected' : '') +
    (underAttack ? ' under-attack' : '') + (mine ? ' mine' : '') +
    '" data-action="select-castle" data-castle="' + fortress.id +
    '" style="left:' + fortress.x + '%;top:' + fortress.y + '%" ' +
    'aria-label="' + fortress.name + ' ' + info.name + '군">' +
    '<span class="castle-flag" style="background:' + info.color + '">' + info.flag + '</span>' +
    '<span class="castle-name">' + fortress.name + (isTarget ? '🎯' : '') + '</span>' +
    (underAttack ? '<span class="battle-badge">⚔</span>' : '') +
    '</button>'
  );
}

function travelMarkersHtml() {
  const now = Date.now();
  travelMarkers = travelMarkers.filter((m) => now - m.startedAt < 1600);
  return travelMarkers.map((m) =>
    '<span class="travel-dot" style="--x1:' + m.fromX + '%;--y1:' + m.fromY +
    '%;--x2:' + m.toX + '%;--y2:' + m.toY + '%">🐎</span>'
  ).join('');
}

// 파견 연출: 가장 가까운 아군 성에서 목표 성으로 말 표시가 달려간다.
function addTravelMarker(targetId) {
  const target = data.fortresses.find((f) => f.id === targetId);
  if (!target) return;
  const owned = ownedCastleIds(state, data, state.playerFaction)
    .map((id) => data.fortresses.find((f) => f.id === id))
    .filter((f) => f && f.id !== targetId);
  const from = owned.sort((a, b) =>
    (Math.abs(a.x - target.x) + Math.abs(a.y - target.y)) -
    (Math.abs(b.x - target.x) + Math.abs(b.y - target.y)))[0] ||
    data.fortresses.find((f) => f.id === FACTION_INFO[state.playerFaction].home);
  if (!from) return;
  travelMarkers.push({
    fromX: from.x, fromY: from.y, toX: target.x, toY: target.y, startedAt: Date.now(),
  });
}

function generalSkill(record) {
  const g = generalById(data, record.id);
  return g && g.skills && g.skills[0] ? g.skills[0] : null;
}

function generalMemberId(key) {
  return key === 'main' ? 'player' : 'gen:' + key;
}

// 장수 버프: 관직 + 통솔 + 용맹 특기
function generalBuff(key) {
  const stats = generalEffectiveStats(state, key);
  const record = findGeneralRecord(state, key);
  let buff = playerBuff(state, stats.leadership);
  if (record && generalSkill(record) === 'valor') buff += stats.force / 1000;
  return buff;
}

function contingentListHtml(title, contingents) {
  if (contingents.length === 0) return '';
  let html = '<p class="contingent-title">' + title + '</p><ul class="contingent-list">';
  for (const c of contingents) {
    const troop = troopTypeById(data, c.troopType);
    html += '<li class="' + (isPlayerContingent(c) ? 'mine' : '') + '">' +
      troop.icon + ' ' + c.name + ' · ' + fmt(c.troops) + '명' +
      (c.buff > 0 ? ' <span class="muted">버프 +' + Math.round(c.buff * 100) + '%</span>' : '') +
      '</li>';
  }
  return html + '</ul>';
}

function combatPower(contingents, garrison) {
  return Math.round((garrison || 0) +
    contingents.reduce((sum, c) => sum + c.troops * (1 + c.buff), 0));
}

function generalChipsHtml(fortressId) {
  const chips = allGenerals(state).map(({ key, record }) => {
    const g = generalById(data, record.id);
    const skill = generalSkill(record);
    const at = generalCastleId(state, data, generalMemberId(key));
    const busyElsewhere = at && at !== fortressId;
    const atFortress = at ? data.fortresses.find((f) => f.id === at) : null;
    const selected = selectedGeneralKey === key;
    return '<button class="general-chip' + (selected ? ' selected' : '') +
      '" data-action="select-general" data-key="' + key + '"' +
      (busyElsewhere ? ' disabled' : '') + '>' +
      g.name + (skill ? ' · ' + SKILLS[skill].name : '') +
      '<span class="btn-sub">' +
      (busyElsewhere ? atFortress.name + ' 배치 중' : at ? '이 성 배치 중' : '대기 중') +
      ' · 버프 +' + Math.round(generalBuff(key) * 100) + '%</span></button>';
  }).join('');
  return '<p class="contingent-title">파견 장수</p><div class="general-chips">' + chips + '</div>';
}

function castlePanelHtml() {
  const fortress = data.fortresses.find((f) => f.id === selectedCastleId) || data.fortresses[0];
  const castle = state.war.castles[fortress.id];
  const totals = castleTotals(castle);
  const mine = playerContingents(castle);
  const myTroops = mine.reduce((sum, c) => sum + c.troops, 0);
  const reachable = reachableCastleIds(state, data, state.playerFaction).includes(fortress.id);
  const rank = RANKS[state.rank];
  const room = rank.dispatchCap - myTroops;
  const maxDispatch = Math.max(0, Math.min(state.troops, room));
  // 선택 장수가 다른 성에 있으면 이 성 장수/대기 장수로 자동 전환
  const selectedAt = generalCastleId(state, data, generalMemberId(selectedGeneralKey));
  if ((selectedAt && selectedAt !== fortress.id) || !findGeneralRecord(state, selectedGeneralKey)) {
    const here = allGenerals(state).find(
      ({ key }) => generalCastleId(state, data, generalMemberId(key)) === fortress.id);
    const free = allGenerals(state).find(
      ({ key }) => !generalCastleId(state, data, generalMemberId(key)));
    selectedGeneralKey = (here || free || { key: 'main' }).key;
  }
  const selRecord = findGeneralRecord(state, selectedGeneralKey);
  const selSkill = selRecord ? generalSkill(selRecord) : null;
  let grainRate = DISPATCH_GRAIN_PER_TROOP * (1 - rank.grainDiscount);
  if (selSkill === 'logistics') grainRate *= 0.5;
  const dispatchButtons = [100, 300, 0].map((amount) => {
    const value = amount === 0 ? maxDispatch : Math.min(amount, maxDispatch);
    const grainCost = Math.ceil(value * grainRate);
    const disabled = !reachable || value < 1 || state.grain < grainCost;
    const label = amount === 0 ? '전부 ' + fmt(value) + '명' : '+' + amount + '명';
    return '<button class="primary dispatch-btn" data-action="dispatch" data-castle="' +
      fortress.id + '" data-amount="' + value + '"' + (disabled ? ' disabled' : '') + '>' +
      label + '<span class="btn-sub">군량 ' + fmt(grainCost) + '</span></button>';
  }).join('');
  const isEnemy = castle.owner !== state.playerFaction;
  const isTarget = state.war.factionTargets[state.playerFaction] === fortress.id;
  const ownerInfo = FACTION_INFO[castle.owner];
  const garrisonPct = Math.round((castle.garrison / fortress.garrisonMax) * 100);
  const neighbors = fortress.neighbors.map((id) => {
    const n = data.fortresses.find((f) => f.id === id);
    const nInfo = FACTION_INFO[state.war.castles[id].owner];
    return '<button class="neighbor-chip" data-action="select-castle" data-castle="' + id + '">' +
      '<span class="legend-dot" style="background:' + nInfo.color + '">' + nInfo.flag + '</span>' +
      n.name + '</button>';
  }).join('');
  let html =
    '<section class="card castle-panel">' +
    '<div class="card-head"><span class="card-icon">🏯</span><h2>' + fortress.name +
    ' (' + fortress.hanja + ') · ' + TIER_NAMES[fortress.tier] + '</h2>' +
    '<span class="owner-badge" style="background:' + ownerInfo.color + '">' +
    ownerInfo.flag + ' ' + ownerInfo.name + '군</span></div>' +
    '<p class="big-numbers">수비 ' + fmt(totals.defense) + ' · 공격 ' + fmt(totals.attack) + '</p>' +
    '<p class="muted">전투력 수비 ' + fmt(combatPower(castle.defenders, castle.garrison)) +
    ' vs 공격 ' + fmt(combatPower(castle.attackers, 0)) +
    ' · 점령 보상 금 ' + fmt(fortress.reward.gold) + ' · 명성 ' + fmt(fortress.reward.fame) + '</p>' +
    '<p class="muted">성 수비대 ' + fmt(castle.garrison) + ' / ' + fmt(fortress.garrisonMax) + '</p>' +
    '<div class="gauge"><div class="gauge-fill garrison" style="width:' + garrisonPct + '%"></div></div>' +
    contingentListHtml('⚔ 공격 집결', castle.attackers) +
    contingentListHtml('🛡 방어 집결', castle.defenders);
  if (castle.history && castle.history.length > 0) {
    html += '<p class="contingent-title">최근 기록</p><ul class="log-list history-list">' +
      castle.history.slice().reverse().map((line) => '<li>' + line + '</li>').join('') + '</ul>';
  }
  html += '<p class="contingent-title">인접 성</p><div class="neighbor-row">' + neighbors + '</div>';
  if (!reachable) {
    html += '<p class="lack">아군 성과 붙어 있지 않아 병력을 보낼 수 없다. 이웃 성부터 차지하자.</p>';
  } else {
    html += generalChipsHtml(fortress.id) +
      '<p>내 병력 ' + fmt(state.troops) + '명 · 이 성 파견 상한 ' + fmt(rank.dispatchCap) +
      '명 (' + rank.name + ') · 파견 중 ' + playerCastleCount(state, data) + '/' +
      (rank.maxCastles >= 99 ? '∞' : rank.maxCastles) + '곳' +
      (myTroops > 0 ? ' · 이미 ' + fmt(myTroops) + '명 집결 중' : '') + '</p>' +
      '<div class="dispatch-row">' + dispatchButtons + '</div>';
    if (maxDispatch < 1 && state.troops >= 1) {
      html += '<p class="lack">파견 상한에 닿았다. 관직을 올리면 더 보낼 수 있다.</p>';
    }
  }
  html += '<div class="dispatch-row">';
  if (myTroops > 0) {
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

function myInfoHtml() {
  const general = generalById(data, state.general.id);
  const stats = effectiveStats(state);
  const info = FACTION_INFO[state.playerFaction];
  const rank = RANKS[state.rank];
  const owned = ownedCastleIds(state, data, state.playerFaction).length;
  return (
    '<section class="card my-info">' +
    '<span class="my-flag" style="background:' + info.color + '">' + info.flag + '</span>' +
    '<div class="my-info-main">' +
    '<p class="my-info-name">' + general.name + ' <span class="muted">' + info.name +
    '군 · ' + rank.name + '</span></p>' +
    '<p class="my-info-sub">무력 ' + stats.force + ' · 지력 ' + stats.wits +
    ' · 통솔 ' + stats.leadership + ' · 명성 ' + fmt(state.fame) +
    ' · 보유 성 ' + owned + '/' + data.fortresses.length + '</p>' +
    '</div></section>'
  );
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

function missionsCardHtml() {
  const rows = MISSIONS.map((mission) => {
    const progress = missionProgress(state, mission);
    const done = isMissionDone(state, mission);
    const claimed = Boolean(state.daily.claimed[mission.id]);
    const pct = Math.round((progress / mission.goal) * 100);
    return '<div class="mission-row">' +
      '<div class="mission-main"><span>' + (claimed ? '✅ ' : done ? '🎁 ' : '▫️ ') +
      mission.name + ' <span class="muted">' + progress + '/' + mission.goal + '</span></span>' +
      '<span class="muted">' + rewardText(mission.reward) + '</span>' +
      '<div class="gauge slim"><div class="gauge-fill" style="width:' + pct + '%"></div></div></div>' +
      (done && !claimed
        ? '<button class="primary mission-claim" data-action="claim-mission" data-id="' +
          mission.id + '">받기</button>'
        : claimed ? '<span class="muted">완료</span>' : '') +
      '</div>';
  }).join('');
  const allClaimed = MISSIONS.every((m) => state.daily.claimed[m.id]);
  const allRow = '<div class="mission-row"><div class="mission-main"><span>' +
    (state.daily.claimed.all ? '✅ ' : allClaimed ? '🎁 ' : '▫️ ') +
    '오늘 임무 전부 완료 <span class="muted">' + rewardText(ALL_CLEAR_REWARD) + '</span></span></div>' +
    (allClaimed && !state.daily.claimed.all
      ? '<button class="primary mission-claim" data-action="claim-mission" data-id="all">받기</button>'
      : state.daily.claimed.all ? '<span class="muted">완료</span>' : '') +
    '</div>';
  return '<section class="card missions-card">' +
    '<div class="card-head"><span class="card-icon">📜</span><h2>오늘의 임무</h2>' +
    '<span class="muted">자정에 초기화</span></div>' + rows + allRow + '</section>';
}

function guideCardHtml() {
  if (state.seenGuide) return '';
  return '<section class="card guide-card">' +
    '<h2>처음 왔는가, 장군</h2>' +
    '<p>지도에서 🎯 타겟 성을 눌러 병력을 보내자. 세력원이 함께 모이면 5초마다 ' +
    '자동으로 싸우고, 수비 병력이 0이 되면 성을 차지한다. 영지에서 징병·시설, ' +
    '수련에서 장수 육성, 장수·장비에서 등용과 강화를 할 수 있다.</p>' +
    '<button class="primary" data-action="dismiss-guide">알겠다</button></section>';
}

function mapHtml() {
  if (!selectedCastleId || !state.war.castles[selectedCastleId]) {
    selectedCastleId = state.war.factionTargets[state.playerFaction] ||
      FACTION_INFO[state.playerFaction].home;
  }
  const owned = ownedCastleIds(state, data, state.playerFaction).length;
  const legend = FACTIONS.map((faction) => {
    const info = FACTION_INFO[faction];
    return '<span class="legend-item"><span class="legend-dot" style="background:' +
      info.color + '">' + info.flag + '</span>' + info.name + ' ' +
      ownedCastleIds(state, data, faction).length + '</span>';
  }).join('');
  const battles = data.fortresses.filter(
    (f) => castleTotals(state.war.castles[f.id]).attack > 0).length;
  return (
    offlineCardHtml() +
    guideCardHtml() +
    missionsCardHtml() +
    '<section class="card map-card">' +
    '<div class="card-head"><h2>대륙의 정세</h2><span class="muted">점령 ' + owned +
    ' / ' + data.fortresses.length + '성 · 전투 중 ' + battles + '곳 · 5초마다 결산</span>' +
    '<button class="zoom-btn" data-action="toggle-zoom">' +
    (mapZoomed ? '지도 축소' : '지도 확대') + '</button></div>' +
    '<div class="map-legend">' + legend + '</div>' +
    '<div class="map-wrap' + (mapZoomed ? ' zoomed' : '') + '"><div class="map-inner">' +
    mapEdgesSvg() + data.fortresses.map(castleNodeHtml).join('') + travelMarkersHtml() +
    '</div></div>' +
    '<p class="muted">성을 눌러 집결 현황을 보고 병력을 보내자. 이웃한 성으로만 파견할 수 있다.' +
    (mapZoomed ? ' 지도를 밀어서 둘러보자.' : '') + '</p>' +
    '</section>' +
    myInfoHtml() +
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
    fmt(rank.dispatchCap) + '명</p>' +
    '<p class="perk-line">특전: ' + rank.perk + '</p>';
  if (next) {
    const lack = next.fameCost - state.fame;
    const pct = Math.min(100, Math.round((state.fame / next.fameCost) * 100));
    html += '<p class="muted">다음 관직 ' + next.name + ': 버프 +' +
      Math.round(next.buff * 100) + '% · 파견 상한 ' + fmt(next.dispatchCap) +
      '명 · 특전 ' + next.perk + '</p>' +
      '<div class="gauge"><div class="gauge-fill fame" style="width:' + pct + '%"></div></div>' +
      '<p class="muted">명성 ' + fmt(state.fame) + ' / ' + fmt(next.fameCost) + '</p>' +
      '<button class="primary" data-action="promote"' + (lack > 0 ? ' disabled' : '') +
      '>승급 · 명성 ' + fmt(next.fameCost) + '</button>' +
      (lack > 0 ? '<p class="lack">명성 ' + fmt(lack) + ' 부족. 성 점령·방어·일일 임무로 명성이 쌓인다.</p>' : '');
  } else {
    html += '<p class="muted">주군의 자리에 올랐다. 천하가 손끝에 있다.</p>';
  }
  const ladder = RANKS.map((r, i) =>
    '<span class="rank-step' + (i === state.rank ? ' current' : i < state.rank ? ' done' : '') +
    '">' + r.name + '</span>').join('<span class="rank-arrow">›</span>');
  html += '<div class="rank-ladder">' + ladder + '</div>';
  return html + '</section>';
}

function facilityCardHtml(kind, icon, name, effectText, nextText) {
  const level = state.facilities[kind];
  const maxed = level >= FACILITY_MAX_LEVEL;
  const cost = facilityUpgradeCost(kind, level);
  const lack = Math.ceil(cost - state.gold);
  const disabled = lack > 0 || maxed;
  return (
    '<section class="card">' +
    '<div class="card-head"><span class="card-icon">' + icon + '</span>' +
    '<h2>' + name + ' Lv.' + level + (maxed ? ' (최대)' : '') + '</h2></div>' +
    '<p>' + effectText + '</p>' +
    (maxed
      ? '<p class="muted">더 넓힐 수 없다.</p>'
      : '<p class="muted">다음 레벨: ' + nextText + '</p>' +
        '<button class="primary" data-action="upgrade" data-kind="' + kind + '"' +
        (disabled ? ' disabled' : '') + '>레벨업 · 금 ' + fmt(cost) + '</button>' +
        (lack > 0 ? '<p class="lack">금 ' + fmt(lack) + ' 부족</p>' : '')) +
    '</section>'
  );
}

function homeHtml() {
  const cap = troopCap(state);
  const space = cap - state.troops;
  const recruitAmount = Math.min(RECRUIT_AMOUNT, Math.max(0, space));
  const recruitBase = recruitAmount >= RECRUIT_AMOUNT
    ? RECRUIT_COST_GOLD
    : Math.ceil((RECRUIT_COST_GOLD * recruitAmount) / RECRUIT_AMOUNT);
  const recruitCost = Math.ceil(recruitBase * (1 - RANKS[state.rank].recruitDiscount));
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
  if (!findGeneralRecord(state, trainGeneralKey)) trainGeneralKey = 'main';
  const record = findGeneralRecord(state, trainGeneralKey);
  const general = generalById(data, record.id);
  const stats = generalEffectiveStats(state, trainGeneralKey);
  const training = state.training;
  const chips = allGenerals(state).map(({ key, record: r }) => {
    const g = generalById(data, r.id);
    return '<button class="general-chip' + (trainGeneralKey === key ? ' selected' : '') +
      '" data-action="select-train-general" data-key="' + key + '">' + g.name +
      '<span class="btn-sub">' + (key === 'main' ? '주장수' : '장수단') + '</span></button>';
  }).join('');
  let html = '<section class="card"><h2>' + general.name + ' 수련</h2>' +
    '<div class="general-chips">' + chips + '</div>' +
    '<p class="muted">※ 실패 없음. 게이지가 차면 확정 +1. 통솔이 오르면 파견 버프도 커진다.</p>';
  if (training) {
    const trainRecord = findGeneralRecord(state, training.generalId || 'main');
    const trainGeneral = trainRecord ? generalById(data, trainRecord.id) : general;
    const remain = Math.max(0, Math.ceil((training.endsAt - Date.now()) / 1000));
    const doneAt = new Date(training.endsAt);
    const hh = String(doneAt.getHours()).padStart(2, '0');
    const mm = String(doneAt.getMinutes()).padStart(2, '0');
    const ss = String(doneAt.getSeconds()).padStart(2, '0');
    html += '<p class="training-now">' + trainGeneral.name + ' ' + STAT_NAMES[training.stat] +
      ' 수련 중… 남은 시간 <span id="train-remain">' + remain + '</span>초' +
      ' (완료 예정 ' + hh + ':' + mm + ':' + ss + ')</p>';
  }
  html += '</section>';
  for (const stat of ['force', 'wits', 'leadership']) {
    const proficiency = record.proficiency[stat];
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

function generalCardHtml(key, record, isMain) {
  const g = generalById(data, record.id);
  const stats = generalEffectiveStats(state, key);
  const troop = troopTypeById(data, record.troopType);
  const skill = generalSkill(record);
  const at = generalCastleId(state, data, generalMemberId(key));
  const atFortress = at ? data.fortresses.find((f) => f.id === at) : null;
  return '<div class="general-row">' +
    '<div class="general-main">' +
    '<strong class="rarity-' + g.rarity + '">' + g.name + '</strong> ' +
    '<span class="muted">' + g.hanja + ' · ' + RARITY_NAMES[g.rarity] + ' · ' +
    troop.icon + ' ' + troop.name + (isMain ? ' · 주장수' : '') + '</span>' +
    '<span class="general-stats">무력 ' + stats.force + ' · 지력 ' + stats.wits +
    ' · 통솔 ' + stats.leadership + ' · 파견 버프 +' +
    Math.round(generalBuff(key) * 100) + '%</span>' +
    (skill ? '<span class="muted">특기 ' + SKILLS[skill].name + ' — ' + SKILLS[skill].desc + '</span>' : '') +
    '<span class="muted">' + (atFortress ? atFortress.name + ' 배치 중' : '대기 중') +
    ' · 숙련도 무' + record.proficiency.force + ' 지' + record.proficiency.wits +
    ' 통' + record.proficiency.leadership + '</span>' +
    '</div></div>';
}

function generalHtml() {
  const rank = RANKS[state.rank];
  let html =
    '<section class="card">' +
    '<div class="card-head"><span class="card-icon">🎖</span><h2>내 장수단</h2></div>' +
    '<p class="muted">관직 ' + rank.name + ' · 전적 점령 ' + state.record.captures +
    '회 · 성 상실 ' + state.record.losses + '회 · 보유 성 ' +
    ownedCastleIds(state, data, state.playerFaction).length + ' / ' +
    data.fortresses.length + '</p>' +
    allGenerals(state).map(({ key, record, isMain }) =>
      generalCardHtml(key, record, isMain)).join('') +
    '<p class="muted">지도에서 성을 고르고 파견 장수를 정하면 그 장수가 부대를 이끈다. ' +
    '장수 한 명은 한 성만 맡을 수 있다.</p></section>';

  // 등용
  const candidates = data.generals.filter(
    (g) => g.unlock === 'recruit' && g.faction === state.playerFaction &&
      !ownsGeneral(state, g.id));
  html += '<section class="card"><h2>장수 등용</h2>';
  if (candidates.length === 0) {
    html += '<p class="muted">' + factionName(state.playerFaction) +
      '군의 등용 가능한 장수를 모두 모았다.</p>';
  }
  for (const g of candidates) {
    const troop = troopTypeById(data, g.troopType);
    const skill = g.skills && g.skills[0];
    const lackGold = g.costGold - state.gold;
    const lackFame = (g.costFame || 0) - state.fame;
    const disabled = lackGold > 0 || lackFame > 0;
    html += '<div class="general-row"><div class="general-main">' +
      '<strong class="rarity-' + g.rarity + '">' + g.name + '</strong> ' +
      '<span class="muted">' + g.hanja + ' · ' + RARITY_NAMES[g.rarity] + ' · ' +
      troop.icon + ' ' + troop.name + '</span>' +
      '<span class="general-stats">무력 ' + g.stats.force + ' · 지력 ' + g.stats.wits +
      ' · 통솔 ' + g.stats.leadership + '</span>' +
      (skill ? '<span class="muted">특기 ' + SKILLS[skill].name + ' — ' + SKILLS[skill].desc + '</span>' : '') +
      '<span class="muted">' + g.flavor + '</span>' +
      (lackGold > 0 ? '<span class="lack">금 ' + fmt(Math.ceil(lackGold)) + ' 부족</span>' : '') +
      (lackFame > 0 ? '<span class="lack">명성 ' + fmt(Math.ceil(lackFame)) + ' 부족</span>' : '') +
      '</div>' +
      '<button class="primary recruit-general-btn" data-action="recruit-general" data-id="' +
      g.id + '"' + (disabled ? ' disabled' : '') + '>등용<span class="btn-sub">금 ' +
      fmt(g.costGold) + ((g.costFame || 0) > 0 ? ' · 명성 ' + fmt(g.costFame) : '') +
      '</span></button></div>';
  }
  html += '</section>' +
    '<section class="card"><h2>상성</h2>' +
    '<p class="counter-line">馬 기병 ▶ 弓 궁병 ▶ 扇 책사 ▶ 劍 보병 ▶ 馬 기병</p>' +
    '<p class="muted">유리하면 피해 +30%, 불리하면 -30%.</p></section>' +
    '<section class="card"><h2>장비</h2>' +
    '<p class="muted">주장수가 장착한다. 강화는 실패 없이 숙련도 100에서 +1단계, ' +
    '단계마다 보너스 +20%.</p>';
  if (state.equipment.length === 0) {
    html += '<p class="muted">보유 장비가 없다. 성을 점령하면 전리품이 나온다.</p>';
  }
  const sorted = state.equipment.slice().sort((a, b) =>
    Number(b.equipped) - Number(a.equipped) ||
    (b.level || 0) - (a.level || 0));
  for (const item of sorted) {
    const bonus = equipmentBonus(item);
    const bonusText = Object.keys(bonus)
      .map((key) => STAT_NAMES[key] + ' +' + bonus[key])
      .join(' · ');
    const cost = enhanceCost(item);
    const maxed = item.level >= EQUIPMENT_MAX_LEVEL;
    html +=
      '<div class="equipment-row">' +
      '<div class="equipment-main"><strong class="rarity-' + item.rarity + '">' + item.name +
      (item.level > 0 ? ' +' + item.level : '') + '</strong> ' +
      '<span class="muted">' + RARITY_NAMES[item.rarity] + ' · ' + item.slot + ' · ' +
      bonusText + (item.equipped ? ' · 장착 중' : '') + '</span>' +
      (maxed
        ? '<span class="muted">강화 최고 단계</span>'
        : '<span class="muted">강화 숙련도 ' + (item.proficiency || 0) + '%</span>' +
          '<div class="gauge slim"><div class="gauge-fill" style="width:' +
          (item.proficiency || 0) + '%"></div></div>') +
      '</div>' +
      '<div class="equipment-btns">' +
      '<button data-action="equip-toggle" data-id="' + item.id + '">' +
      (item.equipped ? '해제' : '장착') + '</button>' +
      (maxed ? '' : '<button data-action="enhance" data-id="' + item.id + '"' +
        (state.gold < cost ? ' disabled' : '') + '>강화 · 금 ' + fmt(cost) + '</button>') +
      '</div></div>';
  }
  html += '</section>';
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
    if (btn.dataset.tab === 'map') {
      const count = claimableCount(state);
      btn.textContent = count > 0 ? '지도 🎁' + count : '지도';
    }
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
  } else if (action === 'toggle-zoom') {
    mapZoomed = !mapZoomed;
    render();
  } else if (action === 'log-view') {
    logView = target.dataset.view;
    render();
  } else if (action === 'select-general') {
    selectedGeneralKey = target.dataset.key;
    render();
  } else if (action === 'select-train-general') {
    trainGeneralKey = target.dataset.key;
    render();
  } else if (action === 'dispatch') {
    const record = findGeneralRecord(state, selectedGeneralKey) || state.general;
    const general = generalById(data, record.id);
    const result = dispatchPlayer(
      state, data, target.dataset.castle,
      Number(target.dataset.amount), generalBuff(selectedGeneralKey), {
        memberId: generalMemberId(selectedGeneralKey),
        name: general.name + ' 부대',
        troopType: record.troopType,
        skill: generalSkill(record),
      });
    if (result.ok) {
      addTravelMarker(target.dataset.castle);
      recordMission(state, 'dispatch');
    }
    afterWarAction(result);
  } else if (action === 'withdraw') {
    afterWarAction(withdrawPlayer(state, data, target.dataset.castle));
  } else if (action === 'set-target') {
    afterWarAction(setFactionTarget(state, data, target.dataset.castle));
  } else if (action === 'promote') {
    const result = promoteRank(state, data);
    if (result.ok) playSound('train');
    afterWarAction(result);
  } else if (action === 'claim-mission') {
    const result = claimMission(state, target.dataset.id);
    if (result.ok) {
      showBanner('임무 보상: ' + rewardText(result.reward));
      playSound('coin');
    } else if (result.error) {
      showBanner(result.error);
    }
    hooks.save();
    render();
  } else if (action === 'dismiss-guide') {
    state.seenGuide = true;
    hooks.save();
    render();
  } else if (action === 'recruit-general') {
    const result = recruitGeneral(state, data, target.dataset.id);
    if (result.ok) {
      showBanner(result.general.name + ' 등용 완료! 지도에서 파견 장수로 고를 수 있다.');
      playSound('victory');
      pushHomeLog(state, result.general.name + ' 등용 완료 (금 -' +
        fmt(result.general.costGold) + ')');
    } else if (result.error) {
      showBanner(result.error);
    }
    hooks.save();
    render();
  } else if (action === 'enhance') {
    const result = enhanceEquipment(state, target.dataset.id);
    if (result.ok) {
      showBanner(result.leveled
        ? result.item.name + ' +' + result.item.level + ' 강화 성공!'
        : result.item.name + ' 강화 숙련도 ' + result.item.proficiency + '%');
      playSound(result.leveled ? 'victory' : 'click');
    } else if (result.error) {
      showBanner(result.error);
    }
    hooks.save();
    render();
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
    if (state.facilities[kind] >= FACILITY_MAX_LEVEL) {
      showBanner('이미 최대 레벨이다.');
      return;
    }
    const cost = facilityUpgradeCost(kind, state.facilities[kind]);
    if (state.gold < cost) { showBanner('금이 부족하다.'); return; }
    state.gold -= cost;
    state.facilities[kind] += 1;
    const names = { market: '시장', farm: '농지', barracks: '병영' };
    pushHomeLog(state, names[kind] + objectParticle(names[kind]) +
      ' 넓혔다. 이제 Lv.' + state.facilities[kind] + '이다.');
    recordMission(state, 'upgrade');
    hooks.save();
    render();
  } else if (action === 'recruit') {
    const cap = troopCap(state);
    const space = cap - state.troops;
    const amount = Math.min(RECRUIT_AMOUNT, Math.max(0, space));
    if (amount <= 0) { showBanner('병력 상한에 닿았다.'); return; }
    const baseCost = amount >= RECRUIT_AMOUNT
      ? RECRUIT_COST_GOLD
      : Math.ceil((RECRUIT_COST_GOLD * amount) / RECRUIT_AMOUNT);
    const cost = Math.ceil(baseCost * (1 - RANKS[state.rank].recruitDiscount));
    if (state.gold < cost) { showBanner('금이 부족하다.'); return; }
    state.gold -= cost;
    state.troops += amount;
    pushHomeLog(state, '새 병사 ' + amount + '명이 영지에 모였다.' +
      (amount < RECRUIT_AMOUNT ? ' 자리가 좁아 일부만 받았다.' : ''));
    recordMission(state, 'recruit');
    hooks.save();
    render();
  } else if (action === 'train') {
    const stat = target.dataset.stat;
    if (state.training) { showBanner('이미 수련 중이다.'); return; }
    if (state.gold < TRAIN_COST_GOLD) { showBanner('금이 부족하다.'); return; }
    state.gold -= TRAIN_COST_GOLD;
    state.training = {
      stat, endsAt: Date.now() + TRAIN_SECONDS * 1000, generalId: trainGeneralKey,
    };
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
    closeModal();
    currentTab = 'map';
    selectedCastleId = null;
    hooks.resetGame(); // 세력 선택 화면으로 돌아간다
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
  selectedGeneralKey = 'main';
  trainGeneralKey = 'main';
  travelMarkers = [];
}
