// 화면 렌더·탭 전환·전국 지도(성 43개·세력 8개)·집결 현황·로그/채팅 패널·세력 선택.
import {
  BORROW_GRAIN_PER_TROOP, FACILITY_MAX_LEVEL, facilityRateAt, facilityUpgradeCost,
  farmRatePerHour, marketRatePerHour, poolMaxFor, poolRegenPerMinute,
  RECRUIT_AMOUNT, recruitCostGold, RECRUIT_PER_SECOND, RECRUIT_PER_TICK_CAP,
  TRAIN_COST_GOLD, TRAIN_SECONDS, troopCap,
} from './economy.js';
import { powerFactor } from './combat.js';
import { generalById, troopTypeById } from './data.js';
import {
  allGenerals, claimOffline, effectiveStats, enhanceCost, enhanceEquipment,
  equipmentBonus, EQUIPMENT_MAX_LEVEL, exportSave, findGeneralRecord,
  generalEffectiveStats, ownsGeneral, pushHomeLog, RARITY_NAMES, recruitGeneral,
  rollEquipmentDrop, SKILLS,
} from './state.js';
import {
  castleTotals, dispatchPlayer, DISPATCH_GRAIN_PER_TROOP, FACTION_INFO, FACTIONS,
  factionName, generalCastleId, isPlayerContingent, marchPlan, ownedCastleIds,
  playerBuff, playerCastleCount, playerContingent, playerContingents, promoteRank,
  RALLY_WAIT_TICKS, RANKS, reachableCastleIds, setFactionTarget, TICK_SECONDS,
  unitCastleId, unitMarch, withdrawPlayerUnit,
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
let logExpanded = false; // 로그는 기본 접힘: 핵심 액션을 먼저 보여준다
let pendingScrollSelector = null; // 등용 이동 뒤 해당 패널로 스크롤
let selectedUnitId = 'unit-1'; // 지금 조작 중인 부대
let openSheet = null; // 'units' | 'missions' | 'log' | 'info' | 'recruit' | 'castle' | null (하단 시트)
let mapZoomed = false;
let centerMapOnNextRender = false; // 확대를 켠 직후 한 번만 선택 성을 가운데로
let lastOpenSheet = null;
let trainGeneralKey = 'main'; // 수련할 장수
// 행군 표시는 state.war.marches를 그대로 그린다 (연출용 별도 상태 없음)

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
  const troopsWrap = el('res-troops-wrap');
  if (troopsWrap) troopsWrap.classList.toggle('res-danger', state.troops <= 0);
  const troopsHelp = el('res-troops-help');
  if (troopsHelp) {
    troopsHelp.textContent = state.troops <= 0 ? '⚠ 징병 필요' : '보낼 병사';
  }
  const rankEl = el('res-rank');
  if (rankEl) rankEl.textContent = RANKS[state.rank].name;
  const factionEl = el('res-faction');
  if (factionEl) {
    const info = FACTION_INFO[state.playerFaction];
    factionEl.textContent = info.flag + ' ' + info.name + '군';
    factionEl.style.background = info.color;
  }
  updateMissionBadge();
}

// 상단 헤더의 📜 임무 버튼: 받을 보상이 있으면 숫자 배지를 달아 바로 보이게 한다.
function updateMissionBadge() {
  if (!state) return;
  const badge = el('missions-badge');
  const btn = el('missions-btn');
  const claimable = claimableCount(state);
  if (badge) {
    badge.hidden = claimable <= 0;
    badge.textContent = claimable > 0 ? String(claimable) : '';
  }
  if (btn) {
    btn.classList.toggle('has-reward', claimable > 0);
    btn.setAttribute('aria-label', claimable > 0
      ? '오늘의 임무 — 받을 보상 ' + claimable + '개'
      : '오늘의 임무');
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
        pushHomeLog(state, '전리품으로 ' + drop.item.name + '을(를) 얻었다. 장수·장비 탭에서 장착하자.');
        showBanner('전리품: ' + RARITY_NAMES[drop.item.rarity] + ' ' + drop.item.name);
        playSound('coin');
      } else if (drop.gold) {
        pushHomeLog(state, '전리품을 팔아 금 ' + fmt(drop.gold) + '을(를) 얻었다.');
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


// ---------- 핵심 행동 도우미 (징병·등용·추천 타겟) ----------

// 징병 거점: 선택한 내 성, 아니면 징병 풀이 가장 많은 내 성.
function recruitBaseCastle() {
  const owned = ownedCastleIds(state, data, state.playerFaction);
  if (owned.length === 0) return null;
  if (selectedCastleId && owned.includes(selectedCastleId)) {
    return data.fortresses.find((f) => f.id === selectedCastleId);
  }
  return owned
    .map((id) => data.fortresses.find((f) => f.id === id))
    .sort((a, b) => state.war.castles[b.id].recruitPool -
      state.war.castles[a.id].recruitPool)[0];
}

function recruitTickRemaining() {
  const rt = state.recruitTick || { tick: -1, amount: 0 };
  return rt.tick === state.war.tickCount
    ? Math.max(0, RECRUIT_PER_TICK_CAP - rt.amount)
    : RECRUIT_PER_TICK_CAP;
}

// 전체 징병 대기열 잔량과 도착까지 걸리는 초 (10명당 2초 = 5명/초)
function recruitQueueTotal() {
  return data.fortresses.reduce(
    (sum, f) => sum + (state.war.castles[f.id].recruitQueue || 0), 0);
}

function queueSeconds(queue) {
  return Math.ceil(queue / RECRUIT_PER_SECOND);
}

function queueNoteHtml() {
  const queue = recruitQueueTotal();
  if (queue <= 0) return '';
  return '<span class="pool-chip queue-chip">대기열 ' + fmt(queue) + '명 · 약 ' +
    queueSeconds(queue) + '초</span>';
}

// 요청 인원만큼 징병할 때 실제 인원·비용·풀 사용·막힌 이유를 계산한다.
// 비용은 선택한 부대 병종 단가 기준이고, 병력은 거점 성 대기열로 들어가
// 순차 충원된다. 거점 풀에서 먼저, 부족하면 인접한 내 성 풀에서 군량을
// 내고 데려온다. 상한 판정은 보유 병력 + 대기열 합계로 한다.
function recruitPlan(requested) {
  const cap = troopCap(state);
  const queued = recruitQueueTotal();
  const space = Math.max(0, cap - state.troops - queued);
  const base = recruitBaseCastle();
  const tickRemaining = recruitTickRemaining();
  const poolHere = base ? Math.floor(state.war.castles[base.id].recruitPool) : 0;
  const borrowSources = base ? base.neighbors
    .filter((id) => state.war.castles[id].owner === state.playerFaction)
    .map((id) => data.fortresses.find((f) => f.id === id))
    .sort((a, b) => state.war.castles[b.id].recruitPool -
      state.war.castles[a.id].recruitPool) : [];
  const borrowPool = borrowSources.reduce(
    (sum, f) => sum + Math.floor(state.war.castles[f.id].recruitPool), 0);
  const desired = Math.min(requested, space, tickRemaining);
  const amount = Math.min(desired, poolHere + borrowPool);
  const borrowed = Math.max(0, amount - poolHere);
  const troopType = selectedUnit().troopType;
  const baseCost = amount > 0 ? recruitCostGold(amount, troopType) : 0;
  const cost = Math.ceil(baseCost * (1 - RANKS[state.rank].recruitDiscount));
  const grainCost = Math.ceil(borrowed * BORROW_GRAIN_PER_TROOP);
  let reason = '';
  if (!base) reason = '보유한 성이 없음';
  else if (space <= 0) {
    reason = queued > 0 && state.troops < cap
      ? '대기열 충원 중 — 상한까지 예약됨'
      : '병력 상한 ' + fmt(cap) + '/' + fmt(cap);
  } else if (tickRemaining <= 0) reason = '이번 틱 상한 — 5초 뒤 가능';
  else if (poolHere + borrowPool <= 0) {
    reason = base.name + ' 풀 비었음 · +' + poolRegenPerMinute(base) + '/분';
  } else if (state.gold < cost) reason = '금 ' + fmt(Math.ceil(cost - state.gold)) + ' 부족';
  else if (state.grain < grainCost) {
    reason = '옆 도시 군량 ' + fmt(Math.ceil(grainCost - state.grain)) + ' 부족';
  }
  let limitNote = '';
  if (!reason && amount < requested) {
    if (amount >= tickRemaining) limitNote = '틱 상한 ' + amount + '명만';
    else if (amount >= poolHere + borrowPool) limitNote = '풀 부족 ' + amount + '명만';
    else if (amount >= space) limitNote = '상한까지 ' + amount + '명만';
  }
  return {
    cap, space, queued, base, poolHere, borrowSources, borrowPool, tickRemaining,
    amount, borrowed, cost, grainCost, reason, limitNote, troopType,
  };
}

function recruitButtonsHtml() {
  return '<div class="recruit-row">' + [100, 300].map((requested) => {
    const plan = recruitPlan(requested);
    const disabled = plan.amount <= 0 || Boolean(plan.reason);
    const label = plan.amount > 0 && plan.amount < requested
      ? '징병 +' + fmt(plan.amount) + '명'
      : '징병 +' + requested + '명';
    const troop = troopTypeById(data, plan.troopType);
    const sub = plan.reason || (troop.icon + ' ' + troop.name + ' 금 ' + fmt(plan.cost) +
      (plan.borrowed > 0
        ? ' · 옆 도시 ' + fmt(plan.borrowed) + '명 군량 ' + fmt(plan.grainCost)
        : ' · ' + (plan.base ? plan.base.name : '') + ' 풀') +
      ' · 약 ' + queueSeconds(plan.amount) + '초' +
      (plan.limitNote ? ' · ' + plan.limitNote : ''));
    return '<button class="primary recruit-btn" data-action="recruit" data-amount="' +
      requested + '"' + (disabled ? ' disabled' : '') + '>' + label +
      '<span class="btn-sub">' + sub + '</span></button>';
  }).join('') + '</div>';
}

function recruitCandidates() {
  return data.generals
    .filter((g) => g.unlock === 'recruit' && g.faction === state.playerFaction &&
      !ownsGeneral(state, g.id))
    .sort((a, b) => (a.costGold + (a.costFame || 0) * 5) -
      (b.costGold + (b.costFame || 0) * 5));
}

function canAffordGeneral(g) {
  return state.gold >= g.costGold && state.fame >= (g.costFame || 0);
}

function affordableGenerals() {
  return recruitCandidates().filter(canAffordGeneral);
}

// 지도·영지에서 장수 등용으로 바로 가는 진입점. 가능하면 눈에 띄게 표시한다.
function generalRecruitEntryHtml() {
  const candidates = recruitCandidates();
  if (candidates.length === 0) return '';
  const usable = candidates.filter(canAffordGeneral);
  const cheapest = candidates[0];
  let sub;
  if (usable.length > 0) {
    sub = usable[0].name + ' 금 ' + fmt(usable[0].costGold) +
      ((usable[0].costFame || 0) > 0 ? ' · 명성 ' + fmt(usable[0].costFame) : '');
  } else {
    const lacks = [];
    if (state.gold < cheapest.costGold) {
      lacks.push('금 ' + fmt(Math.ceil(cheapest.costGold - state.gold)));
    }
    if (state.fame < (cheapest.costFame || 0)) {
      lacks.push('명성 ' + fmt(Math.ceil(cheapest.costFame - state.fame)));
    }
    sub = cheapest.name + ' · ' + lacks.join(' · ') + ' 부족';
  }
  return '<button class="general-entry' + (usable.length > 0 ? ' ready' : '') +
    '" data-action="go-general">🎖 장수 등용' +
    '<span class="btn-sub">' + usable.length + '명 가능 · ' + sub + '</span></button>';
}

function recommendedTargetId() {
  const reachable = reachableCastleIds(state, data, state.playerFaction);
  const target = state.war.factionTargets[state.playerFaction];
  if (target && reachable.includes(target) &&
      state.war.castles[target].owner !== state.playerFaction) return target;
  let best = null;
  let bestDefense = Infinity;
  for (const id of reachable) {
    const castle = state.war.castles[id];
    if (castle.owner === state.playerFaction) continue;
    const defense = castleTotals(castle).defense;
    if (defense < bestDefense) { bestDefense = defense; best = id; }
  }
  return best;
}

// 아군 성에서 목표 성까지의 최단 경로. 인접하지 않을 때 먼저 칠 성을 알려준다.
function shortestPathTo(targetId) {
  const owned = ownedCastleIds(state, data, state.playerFaction);
  const starts = owned.length > 0 ? owned : [FACTION_INFO[state.playerFaction].home];
  const prev = new Map(starts.map((id) => [id, null]));
  const queue = starts.slice();
  while (queue.length > 0) {
    const id = queue.shift();
    if (id === targetId) break;
    const fortress = data.fortresses.find((f) => f.id === id);
    if (!fortress) continue;
    for (const neighbor of fortress.neighbors) {
      if (!prev.has(neighbor)) { prev.set(neighbor, id); queue.push(neighbor); }
    }
  }
  if (!prev.has(targetId)) return [];
  const path = [];
  let cursor = targetId;
  while (cursor) { path.unshift(cursor); cursor = prev.get(cursor); }
  return path;
}

function selectedReachableEnemy() {
  if (!selectedCastleId) return false;
  const castle = state.war.castles[selectedCastleId];
  if (!castle || castle.owner === state.playerFaction) return false;
  const unit = selectedUnit();
  const station = unit.station || FACTION_INFO[state.playerFaction].home;
  return Boolean(marchPlan(state, data, state.playerFaction, station,
    selectedCastleId, unit.troopType));
}

function guideSteps() {
  const ux = state.uxProgress || {};
  const dispatched = Boolean(ux.dispatched);
  return [
    { label: '징병하기', done: dispatched || Boolean(ux.recruited) || state.troops > 0 },
    { label: '공격할 성 선택', done: dispatched || selectedReachableEnemy() },
    { label: '병력 파견', done: dispatched },
  ];
}

function quickActionsHtml() {
  const cap = troopCap(state);
  const urgent = state.troops < 100;
  const base = recruitBaseCastle();
  const poolText = base
    ? '풀 ' + fmt(state.war.castles[base.id].recruitPool) + '/' + fmt(poolMaxFor(base)) +
      ' · 틱 ' + fmt(recruitTickRemaining()) + '명'
    : '징병 거점 없음';
  return '<section class="card quick-actions' + (urgent ? ' urgent' : '') + '">' +
    '<div class="quick-head"><strong>⚔️ 징병</strong>' +
    '<span class="muted">병력 ' + fmt(state.troops) + '/' + fmt(cap) + '</span>' +
    '<span class="pool-chip">' + poolText + '</span>' + queueNoteHtml() +
    (state.troops <= 0 ? '<span class="action-alert-inline">⚠ 병사 없음</span>' : '') +
    '</div>' +
    '<div class="quick-row">' + recruitButtonsHtml() + generalRecruitEntryHtml() + '</div>' +
    '</section>';
}

// ---------- 부대 편성 (최대 5개) ----------

function selectedUnit() {
  return state.units.find((u) => u.id === selectedUnitId) || state.units[0];
}

function unitIndex(unit) {
  return state.units.findIndex((u) => u.id === unit.id);
}

function unitLabel(unit) {
  const record = findGeneralRecord(state, unit.generalKey);
  const general = record ? generalById(data, record.id) : null;
  return (unitIndex(unit) + 1) + '부대' + (general ? ' · ' + general.name : '');
}

function unitBuff(unit) {
  const stats = generalEffectiveStats(state, unit.generalKey);
  const record = findGeneralRecord(state, unit.generalKey);
  let buff = playerBuff(state, stats.leadership);
  if (record && generalSkill(record) === 'valor') buff += stats.force / 1000;
  return buff;
}

function freeGeneralKeys() {
  const used = new Set(state.units.map((u) => u.generalKey));
  return allGenerals(state).filter(({ key }) => !used.has(key));
}

function unitStatusText(unit) {
  const march = unitMarch(state, unit.id);
  if (march) {
    const target = data.fortresses.find((f) => f.id === march.to);
    if (march.phase === 'rally-wait') {
      const rally = data.fortresses.find((f) => f.id === march.rally);
      const wait = Math.max(0,
        (march.rallyDepartAtTick - state.war.tickCount) * TICK_SECONDS);
      return '집결 대기 ' + (rally ? rally.name : '') + ' · 출발 ' + wait + '초';
    }
    const remain = Math.max(0,
      (march.arriveAtTick - state.war.tickCount) * TICK_SECONDS);
    return '행군 → ' + (target ? target.name : '') + ' · ' + remain + '초';
  }
  const at = unitCastleId(state, data, unit.id);
  if (at) {
    const atFortress = data.fortresses.find((f) => f.id === at);
    return '⚔ ' + (atFortress ? atFortress.name : '') + ' 집결 중';
  }
  const station = data.fortresses.find((f) => f.id === unit.station);
  return station ? station.name + ' 대기' : '대기';
}

function unitBarHtml() {
  const chips = state.units.map((unit) => {
    const troop = troopTypeById(data, unit.troopType);
    return '<button class="unit-chip' + (selectedUnit().id === unit.id ? ' selected' : '') +
      '" data-action="select-unit" data-id="' + unit.id + '">' +
      troop.icon + ' ' + unitLabel(unit) +
      '<span class="btn-sub">' + fmt(unit.size) + '명 · ' +
      unitStatusText(unit) + '</span></button>';
  }).join('');
  const canAdd = state.units.length < 5 && freeGeneralKeys().length > 0;
  const addReason = state.units.length >= 5 ? '최대 5개'
    : freeGeneralKeys().length === 0 ? '장수 등용 필요' : '새 부대';
  return '<section class="card unit-bar">' +
    '<div class="unit-row">' + chips +
    '<button class="unit-chip add" data-action="add-unit"' + (canAdd ? '' : ' disabled') +
    '>+ 부대<span class="btn-sub">' + addReason + ' (' + state.units.length + '/5)</span></button>' +
    '<button class="unit-chip edit" data-action="open-sheet" data-sheet="units">' +
    '⚙ 편성<span class="btn-sub">장수·병종·병력</span></button>' +
    '</div></section>';
}

function unitSheetHtml() {
  const unit = selectedUnit();
  const record = findGeneralRecord(state, unit.generalKey);
  const generalOptions = allGenerals(state).map(({ key, record: r }) => {
    const g = generalById(data, r.id);
    const inOther = state.units.some((u) => u.id !== unit.id && u.generalKey === key);
    return '<button class="general-chip' + (unit.generalKey === key ? ' selected' : '') +
      '" data-action="unit-general" data-key="' + key + '"' + (inOther ? ' disabled' : '') +
      '>' + g.name + '<span class="btn-sub">' +
      (inOther ? '다른 부대 소속' : '통솔 ' + generalEffectiveStats(state, key).leadership) +
      '</span></button>';
  }).join('');
  const typeOptions = data.troopTypes.map((t) =>
    '<button class="general-chip' + (unit.troopType === t.id ? ' selected' : '') +
    '" data-action="unit-type" data-type="' + t.id + '">' + t.icon + ' ' + t.name +
    '<span class="btn-sub">단가 ×' + t.costFactor + ' · 전투력 ' + t.powerFactor +
    ' · 행군 ' + t.marchSeconds + '초/칸</span></button>').join('');
  const at = unitCastleId(state, data, unit.id);
  const atFortress = at ? data.fortresses.find((f) => f.id === at) : null;
  return '<h2>부대 편성 (최대 5개)</h2>' +
    '<p class="muted">부대를 고르고 장수·병종·편성 병력을 정하세요. 지도에서 성을 누른 뒤 ' +
    '이 부대를 파견합니다. 장수 한 명은 한 부대만 맡습니다.</p>' +
    '<div class="unit-row sheet-units">' + state.units.map((u) =>
      '<button class="unit-chip' + (u.id === unit.id ? ' selected' : '') +
      '" data-action="select-unit" data-id="' + u.id + '">' + unitLabel(u) +
      '<span class="btn-sub">' + fmt(u.size) + '명</span></button>').join('') + '</div>' +
    '<p class="contingent-title">' + unitLabel(unit) + ' · 버프 +' +
    Math.round(unitBuff(unit) * 100) + '% · ' + unitStatusText(unit) + '</p>' +
    '<p class="muted">징병 단가는 선택한 부대 병종 기준이다. 비싼 병종은 같은 ' +
    '병력으로 세게 치고, 기병은 한 칸을 10초에 간다(나머지 15초).</p>' +
    '<p class="contingent-title">장수</p><div class="general-chips">' + generalOptions + '</div>' +
    (freeGeneralKeys().length === 0 && state.units.length < 5
      ? '<p class="lack">새 부대를 만들려면 장수를 먼저 등용해야 합니다.</p>' +
        generalRecruitEntryHtml() : '') +
    '<p class="contingent-title">병종 (상성: 馬▶弓▶扇▶劍▶馬)</p>' +
    '<div class="general-chips">' + typeOptions + '</div>' +
    '<p class="contingent-title">편성 병력 ' + fmt(unit.size) + '명' +
    ' <span class="muted">(보유 병력 ' + fmt(state.troops) + '명에서 파견 시 차감)</span></p>' +
    '<div class="dispatch-row">' +
    '<button data-action="unit-size" data-delta="-100"' +
    (unit.size <= 100 ? ' disabled' : '') + '>-100명</button>' +
    '<button data-action="unit-size" data-delta="100"' +
    (unit.size >= 4500 ? ' disabled' : '') + '>+100명</button>' +
    '<button class="danger" data-action="remove-unit"' +
    (state.units.length <= 1 || at ? ' disabled' : '') + '>부대 해산' +
    '<span class="btn-sub">' +
    (state.units.length <= 1 ? '마지막 부대' : at ? '철수 먼저' : '편성 해제') +
    '</span></button></div>' +
    (record && generalSkill(record)
      ? '<p class="muted">특기 ' + SKILLS[generalSkill(record)].name + ' — ' +
        SKILLS[generalSkill(record)].desc + '</p>' : '');
}

// ---------- 세력 선택 ----------

export function showFactionSelect(onPick) {
  document.body.classList.remove('map-mode');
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
  const owned = castle.owner === state.playerFaction;
  return (
    '<button class="castle-node' + (selected ? ' selected' : '') +
    (underAttack ? ' under-attack' : '') + (mine ? ' mine' : '') +
    (owned ? ' owned' : '') + (isTarget ? ' target' : '') +
    '" data-action="select-castle" data-castle="' + fortress.id +
    '" style="left:' + fortress.x + '%;top:' + fortress.y + '%" ' +
    'aria-label="' + fortress.name + ' ' + info.name + '군">' +
    '<span class="castle-flag" style="background:' + info.color + '">' + info.flag + '</span>' +
    '<span class="castle-short">' + fortress.name.slice(0, 1) + '</span>' +
    '<span class="castle-name">' + fortress.name + (isTarget ? '🎯' : '') + '</span>' +
    (underAttack ? '<span class="battle-badge">⚔</span>' : '') +
    '</button>'
  );
}

// 행군 경로 표시: 출발→경유→목표 점선과, 남은 틱 비율만큼 이동한 부대 표시.
// 집결 대기 중이면 집결지 위에 부대 수·병력·출발까지 남은 초를 한 줄로 보여준다.
function marchProgressPoint(march) {
  const points = march.legPath
    .map((id) => data.fortresses.find((f) => f.id === id))
    .filter(Boolean)
    .map((f) => ({ x: f.x, y: f.y }));
  if (points.length === 0) return null;
  if (march.phase === 'rally-wait' || points.length === 1) return points[points.length - 1];
  const span = Math.max(1, march.legEndTick - march.legStartTick);
  const fraction = Math.min(1, Math.max(0,
    (state.war.tickCount - march.legStartTick) / span));
  const lengths = [];
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const len = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    lengths.push(len);
    total += len;
  }
  if (total <= 0) return points[points.length - 1];
  let remain = fraction * total;
  for (let i = 0; i < lengths.length; i += 1) {
    if (remain <= lengths[i]) {
      const t = lengths[i] === 0 ? 0 : remain / lengths[i];
      return {
        x: points[i].x + (points[i + 1].x - points[i].x) * t,
        y: points[i].y + (points[i + 1].y - points[i].y) * t,
      };
    }
    remain -= lengths[i];
  }
  return points[points.length - 1];
}

function marchOverlayHtml() {
  const marches = state.war.marches || [];
  if (marches.length === 0) return '';
  let lines = '';
  for (const march of marches) {
    const points = march.path
      .map((id) => data.fortresses.find((f) => f.id === id))
      .filter(Boolean)
      .map((f) => f.x + ',' + f.y)
      .join(' ');
    if (points) lines += '<polyline points="' + points + '" />';
  }
  let html = '<svg class="march-paths" viewBox="0 0 100 100" ' +
    'preserveAspectRatio="none" aria-hidden="true">' + lines + '</svg>';
  const rallyGroups = new Map();
  for (const march of marches) {
    const point = marchProgressPoint(march);
    if (!point) continue;
    const remainSeconds = Math.max(0,
      (march.arriveAtTick - state.war.tickCount) * TICK_SECONDS);
    if (march.phase === 'rally-wait') {
      const key = march.rally + '|' + march.to;
      const group = rallyGroups.get(key) ||
        { point, units: 0, troops: 0, depart: march.rallyDepartAtTick };
      group.units += 1;
      group.troops += march.troops;
      group.depart = Math.max(group.depart, march.rallyDepartAtTick);
      rallyGroups.set(key, group);
    } else {
      html += '<span class="march-dot" style="left:' + point.x + '%;top:' + point.y +
        '%" title="' + march.name + ' 행군 중">🐎<small>' + remainSeconds + '초</small></span>';
    }
  }
  for (const group of rallyGroups.values()) {
    const waitSeconds = Math.max(0,
      (group.depart - state.war.tickCount) * TICK_SECONDS);
    html += '<span class="rally-label" style="left:' + group.point.x + '%;top:' +
      group.point.y + '%">집결 ' + group.units + '부대 · ' + fmt(group.troops) +
      '명 · 출발까지 ' + waitSeconds + '초</span>';
  }
  return html;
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

function combatPower(contingents, garrison, garrisonType) {
  return Math.round((garrison || 0) * powerFactor(garrisonType) +
    contingents.reduce((sum, c) =>
      sum + c.troops * (1 + c.buff) * powerFactor(c.troopType), 0));
}

// 성 패널은 핵심만 고정 높이로 보여준다(내부 스크롤 없음).
// 집결 목록·최근 기록·인접 성 같은 상세는 '상세 보기' 하단 시트로 분리했다.
// 출정은 집결 진격(집결지 15초 대기 후 함께 출발)과 즉시 급행 두 가지다.
function castlePanelHtml() {
  const fortress = data.fortresses.find((f) => f.id === selectedCastleId) || data.fortresses[0];
  const castle = state.war.castles[fortress.id];
  const totals = castleTotals(castle);
  const mine = playerContingents(castle);
  const myTroops = mine.reduce((sum, c) => sum + c.troops, 0);
  const rank = RANKS[state.rank];
  const unit = selectedUnit();
  const unitRecord = findGeneralRecord(state, unit.generalKey);
  const unitSkill = unitRecord ? generalSkill(unitRecord) : null;
  let grainRate = DISPATCH_GRAIN_PER_TROOP * (1 - rank.grainDiscount);
  if (unitSkill === 'logistics') grainRate *= 0.5;
  const station = unit.station || FACTION_INFO[state.playerFaction].home;
  const plan = marchPlan(state, data, state.playerFaction, station, fortress.id,
    unit.troopType);
  const unitAt = unitCastleId(state, data, unit.id);
  const unitElsewhere = unitAt && unitAt !== fortress.id;
  const unitMarching = unitMarch(state, unit.id);
  const marchingMine = (state.war.marches || [])
    .filter((m) => m.to === fortress.id)
    .reduce((sum, m) => sum + m.troops, 0);
  const room = rank.dispatchCap - myTroops - marchingMine;
  const castleLimitReached = myTroops + marchingMine === 0 &&
    playerCastleCount(state, data) >= rank.maxCastles;
  const dispatchAmount = Math.max(0, Math.min(unit.size, state.troops, room));
  const dispatchGrain = Math.ceil(dispatchAmount * grainRate);
  let dispatchReason = '';
  if (!plan) dispatchReason = '아군 성 길 없음';
  else if (unitMarching) dispatchReason = unitLabel(unit) + ' 행군 중 — 회군 먼저';
  else if (unitElsewhere) {
    const other = data.fortresses.find((f) => f.id === unitAt);
    dispatchReason = unitLabel(unit) + '는 ' + (other ? other.name : '다른 성') + ' 집결 중 — 철수 먼저';
  } else if (state.troops < 1) dispatchReason = '병력 없음 — 위에서 징병 필요';
  else if (room < 1) dispatchReason = '파견 상한 도달';
  else if (castleLimitReached) dispatchReason = '파견 성 수 상한 ' + rank.maxCastles + '곳';
  else if (state.grain < dispatchGrain) {
    dispatchReason = '군량 ' + fmt(Math.ceil(dispatchGrain - state.grain)) + ' 부족';
  }
  const amountNote = dispatchAmount < unit.size
    ? ' · 편성 ' + fmt(unit.size) + '명 중 일부만' : '';
  const expressSeconds = plan ? plan.expressTicks * TICK_SECONDS : 0;
  const rallySeconds = plan ? plan.rallyTicks * TICK_SECONDS : 0;
  const rallyFortress = plan
    ? data.fortresses.find((f) => f.id === plan.rally) : null;
  const dispatchButtons = plan && plan.steps === 0
    ? '<button class="primary dispatch-btn dispatch-unit-btn" ' +
      'data-action="dispatch-unit" data-mode="express" data-castle="' + fortress.id + '"' +
      (dispatchReason ? ' disabled' : '') + '>' +
      unitLabel(unit) + ' ' + fmt(dispatchAmount) + '명 합류' +
      '<span class="btn-sub">' +
      (dispatchReason || '이 성에 머무는 중 · 군량 ' + fmt(dispatchGrain) + amountNote) +
      '</span></button>'
    : '<div class="dispatch-mode-row">' +
      '<button class="primary dispatch-btn" data-action="dispatch-unit" data-mode="rally" ' +
      'data-castle="' + fortress.id + '"' + (dispatchReason ? ' disabled' : '') + '>' +
      '⚔ 집결 진격 ' + fmt(dispatchAmount) + '명' +
      '<span class="btn-sub">' + (dispatchReason
        ? dispatchReason + ' · 도착 약 ' + rallySeconds + '초'
        : (rallyFortress ? rallyFortress.name + ' 집결 ' +
            (RALLY_WAIT_TICKS * TICK_SECONDS) + '초 대기 · ' : '') +
          '도착 약 ' + rallySeconds + '초 · 군량 ' + fmt(dispatchGrain)) +
      '</span></button>' +
      '<button class="primary dispatch-btn express" data-action="dispatch-unit" ' +
      'data-mode="express" data-castle="' + fortress.id + '"' +
      (dispatchReason ? ' disabled' : '') + '>' +
      '🐎 즉시 급행 ' + fmt(dispatchAmount) + '명' +
      '<span class="btn-sub">' + (dispatchReason
        ? dispatchReason + ' · 도착까지 ' + expressSeconds + '초'
        : '도착까지 ' + expressSeconds + '초 · 군량 ' + fmt(dispatchGrain) + amountNote) +
      '</span></button></div>';
  const isEnemy = castle.owner !== state.playerFaction;
  const isTarget = state.war.factionTargets[state.playerFaction] === fortress.id;
  const ownerInfo = FACTION_INFO[castle.owner];
  let html =
    '<section class="card castle-panel">' +
    '<div class="card-head"><span class="card-icon">🏯</span><h2>' + fortress.name +
    ' (' + fortress.hanja + ') · ' + TIER_NAMES[fortress.tier] + '</h2>' +
    '<span class="owner-badge" style="background:' + ownerInfo.color + '">' +
    ownerInfo.flag + ' ' + ownerInfo.name + '군</span>' +
    '<span class="muted">수비 ' + fmt(totals.defense) + ' · 공격 ' + fmt(totals.attack) +
    '</span></div>';
  // 출정 버튼을 패널 맨 위에 둔다. 핵심 행동이 바로 보인다.
  html += dispatchButtons;
  html += '<p class="pool-line">징병 풀 ' + fmt(castle.recruitPool) + '/' +
    fmt(poolMaxFor(fortress)) + '명 · +' + poolRegenPerMinute(fortress) + '/분 회복' +
    (castle.recruitQueue > 0
      ? ' · 대기열 ' + fmt(castle.recruitQueue) + '명 · 약 ' +
        queueSeconds(castle.recruitQueue) + '초' : '') +
    (castle.owner === state.playerFaction ? ' · 이 성에서 징병 가능' : '') + '</p>';
  if (!plan) {
    const path = shortestPathTo(fortress.id);
    const nextId = path.length > 1 ? path[1] : null;
    const nextFortress = nextId ? data.fortresses.find((f) => f.id === nextId) : null;
    html += '<p class="dispatch-guide alert">아군 성으로 이어진 길이 없어 바로 못 보냅니다.' +
      (nextFortress
        ? ' 먼저 <strong>' + nextFortress.name + '</strong> 점령하면 길이 열립니다.'
        : ' 이웃 성부터 차지하자.') + '</p>' +
      (nextFortress
        ? '<button class="primary next-castle-btn" data-action="select-castle" data-castle="' +
          nextId + '">' + nextFortress.name + ' 선택하기' +
          '<span class="btn-sub">먼저 칠 성</span></button>'
        : '');
  } else {
    const stationFortress = data.fortresses.find((f) => f.id === station);
    html += '<p class="dispatch-guide">' +
      (plan.steps === 0
        ? '보내면 이 성 <strong>' +
          (castle.owner === state.playerFaction ? '방어' : '공격') + '</strong>에 바로 합류'
        : (stationFortress ? stationFortress.name + '에서 ' : '') + plan.steps +
          '칸 행군 · 도착하면 5초마다 <strong>자동 전투</strong>') +
      ' · 보유 ' + fmt(state.troops) + '명 · 상한 ' + fmt(rank.dispatchCap) + '명 · ' +
      playerCastleCount(state, data) + '/' +
      (rank.maxCastles >= 99 ? '∞' : rank.maxCastles) + '곳' +
      (myTroops > 0 ? ' · 집결 ' + fmt(myTroops) + '명' : '') +
      (marchingMine > 0 ? ' · 행군 중 ' + fmt(marchingMine) + '명' : '') +
      (room < 1 ? ' · <span class="lack">상한 도달, 관직을 올리면 더 보낼 수 있다</span>'
        : castleLimitReached
          ? ' · <span class="lack">성 수 상한 도달, 철수하거나 관직을 올리자</span>' : '') +
      '</p>';
  }
  html += '<div class="dispatch-row castle-actions">';
  for (const c of mine) {
    if (String(c.memberId).startsWith('unit:')) {
      const u = state.units.find((x) => 'unit:' + x.id === c.memberId);
      html += '<button data-action="withdraw-unit" data-castle="' + fortress.id +
        '" data-unit="' + c.memberId.slice(5) + '">' +
        (u ? unitLabel(u) : c.name) + ' 철수 (' + fmt(c.troops) + '명)</button>';
    }
  }
  for (const march of (state.war.marches || []).filter((m) => m.to === fortress.id)) {
    const u = state.units.find((x) => x.id === march.unitId);
    const remain = Math.max(0,
      (march.arriveAtTick - state.war.tickCount) * TICK_SECONDS);
    html += '<button data-action="withdraw-unit" data-castle="' + fortress.id +
      '" data-unit="' + march.unitId + '">' +
      (u ? unitLabel(u) : march.name) + ' 회군 (' + fmt(march.troops) + '명 · ' +
      (march.phase === 'rally-wait' ? '집결 대기' : '도착 ' + remain + '초') + ')</button>';
  }
  if (isEnemy && !isTarget) {
    html += '<button data-action="set-target" data-castle="' + fortress.id + '"' +
      (rank.canSetTarget ? '' : ' disabled') + '>🎯 세력 타겟 지정' +
      (rank.canSetTarget ? '' : '<span class="btn-sub">태수 관직부터 가능</span>') + '</button>';
  }
  if (isTarget) html += '<span class="target-note">🎯 지금 세력 타겟이다.</span>';
  html += '<button data-action="open-sheet" data-sheet="castle">🔎 상세 보기</button>';
  html += '</div>';
  return html + '</section>';
}

// 성 상세 시트: 전투력·집결 목록·최근 기록·인접 성. 패널 높이를 차지하지 않는다.
function castleDetailHtml() {
  const fortress = data.fortresses.find((f) => f.id === selectedCastleId) || data.fortresses[0];
  const castle = state.war.castles[fortress.id];
  const ownerInfo = FACTION_INFO[castle.owner];
  const poolPct = Math.round((castle.recruitPool / poolMaxFor(fortress)) * 100);
  const garrisonPct = Math.round((castle.garrison / fortress.garrisonMax) * 100);
  const neighbors = fortress.neighbors.map((id) => {
    const n = data.fortresses.find((f) => f.id === id);
    const nInfo = FACTION_INFO[state.war.castles[id].owner];
    return '<button class="neighbor-chip" data-action="select-castle" data-castle="' + id + '">' +
      '<span class="legend-dot" style="background:' + nInfo.color + '">' + nInfo.flag + '</span>' +
      n.name + '</button>';
  }).join('');
  let html = '<h2>🏯 ' + fortress.name + ' (' + fortress.hanja + ') · ' +
    TIER_NAMES[fortress.tier] + ' · ' + ownerInfo.name + '군</h2>' +
    '<p class="muted">전투력 수비 ' + fmt(combatPower(castle.defenders, castle.garrison, fortress.garrisonType)) +
    ' vs 공격 ' + fmt(combatPower(castle.attackers, 0)) +
    ' · 점령 보상 금 ' + fmt(fortress.reward.gold) + ' · 명성 ' + fmt(fortress.reward.fame) +
    ' · 성 수비대 ' + fmt(castle.garrison) + '/' + fmt(fortress.garrisonMax) + '</p>' +
    '<div class="gauge slim"><div class="gauge-fill garrison" style="width:' + garrisonPct + '%"></div></div>' +
    '<p class="pool-line">징병 풀 ' + fmt(castle.recruitPool) + '/' +
    fmt(poolMaxFor(fortress)) + '명 · +' + poolRegenPerMinute(fortress) + '/분 회복' +
    (castle.recruitQueue > 0
      ? ' · 대기열 ' + fmt(castle.recruitQueue) + '명 · 약 ' +
        queueSeconds(castle.recruitQueue) + '초 뒤 도착' : '') + '</p>' +
    '<div class="gauge slim"><div class="gauge-fill fame" style="width:' + poolPct + '%"></div></div>' +
    contingentListHtml('⚔ 공격 집결', castle.attackers) +
    contingentListHtml('🛡 방어 집결', castle.defenders);
  const incoming = (state.war.marches || []).filter((m) => m.to === fortress.id);
  if (incoming.length > 0) {
    html += '<p class="contingent-title">🐎 행군 중</p><ul class="contingent-list">' +
      incoming.map((m) => {
        const troop = troopTypeById(data, m.troopType);
        const remain = Math.max(0,
          (m.arriveAtTick - state.war.tickCount) * TICK_SECONDS);
        return '<li class="mine">' + troop.icon + ' ' + m.name + ' · ' +
          fmt(m.troops) + '명 · ' +
          (m.phase === 'rally-wait' ? '집결 대기' : '도착까지 ' + remain + '초') + '</li>';
      }).join('') + '</ul>';
  }
  if (castle.history && castle.history.length > 0) {
    html += '<p class="contingent-title">최근 기록</p><ul class="log-list history-list">' +
      castle.history.slice().reverse().map((line) => '<li>' + line + '</li>').join('') + '</ul>';
  }
  html += '<p class="contingent-title">인접 성 (눌러서 이동)</p><div class="neighbor-row">' +
    neighbors + '</div>';
  return html;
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
  const limit = logExpanded ? 14 : 4;
  let body = '';
  if (logView === 'war') {
    body = '<ul class="log-list war-log">' +
      state.war.warLog.slice(-limit).map((line) => '<li>' + line + '</li>').join('') + '</ul>';
  } else {
    body = state.war.chatLog.length === 0
      ? '<p class="muted">아직 오간 말이 없다. 세력원이 모이면 소식이 흐른다.</p>'
      : '<ul class="log-list chat-log">' + state.war.chatLog.slice(-limit)
        .map((line) => '<li><strong>' + line.who + '</strong> ' + line.text + '</li>').join('') +
        '</ul>';
  }
  return (
    '<section class="card log-panel">' +
    '<div class="log-toggle">' +
    '<button data-action="log-view" data-view="war" class="' + warActive.trim() + '">전투 로그</button>' +
    '<button data-action="log-view" data-view="chat" class="' + chatActive.trim() + '">세력 채팅</button>' +
    '<button class="log-expand-btn" data-action="toggle-log">' +
    (logExpanded ? '접기 ▲' : '펼치기 ▼') + '</button>' +
    '</div>' + body +
    (logExpanded ? '' : '<p class="muted log-more">최근 소식만 보여줍니다. 펼치면 더 볼 수 있습니다.</p>') +
    '</section>'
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
  const ux = state.uxProgress || {};
  if (ux.guideDismissed || ux.dispatched) return '';
  const steps = guideSteps();
  const currentIndex = steps.findIndex((step) => !step.done);
  const stepHtml = steps.map((step, i) =>
    '<li class="guide-step' + (step.done ? ' done' : i === currentIndex ? ' current' : '') +
    '"><span class="guide-mark">' + (step.done ? '✓' : (i + 1)) + '</span>' +
    '<span>' + step.label + '</span></li>').join('');
  let action = '';
  if (currentIndex === 1) {
    const targetId = recommendedTargetId();
    const target = targetId ? data.fortresses.find((f) => f.id === targetId) : null;
    if (target) {
      action = '<button class="guide-action" data-action="select-recommended">' +
        '추천 성 ' + target.name + ' 선택</button>';
    }
  }
  return '<section class="card guide-card">' +
    '<ol class="guide-steps">' + stepHtml + '</ol>' + action +
    '<button class="guide-dismiss" data-action="dismiss-guide" aria-label="안내 닫기">✕</button></section>';
}

function sheetHtml() {
  if (!openSheet) return '';
  let content = '';
  if (openSheet === 'units') content = unitSheetHtml();
  else if (openSheet === 'missions') content = missionsCardHtml();
  else if (openSheet === 'log') content = logPanelHtml();
  else if (openSheet === 'info') content = myInfoHtml() + rankCardHtml();
  else if (openSheet === 'recruit') content = recruitSheetHtml();
  else if (openSheet === 'castle') content = castleDetailHtml();
  return '<div class="sheet-overlay" data-action="close-sheet">' +
    '<div class="sheet" role="dialog">' +
    '<button class="sheet-close" data-action="close-sheet" data-close="1" aria-label="닫기">✕ 닫기</button>' +
    content + '</div></div>';
}

// 어느 탭에서든 상단 병력 옆 [+ 징병]으로 바로 열리는 징병 시트.
function recruitSheetHtml() {
  const cap = troopCap(state);
  const base = recruitBaseCastle();
  const pool = base ? state.war.castles[base.id].recruitPool : 0;
  return '<h2>⚔️ 징병</h2>' +
    '<p class="muted">금으로 병사를 모아 지도에서 성으로 보냅니다. 누르면 금과 풀이 ' +
    '바로 빠지고, 병력은 대기열에서 10명당 2초 속도로 도착합니다. 한 틱(5초)에 ' +
    '대기열에 넣을 수 있는 양은 ' + fmt(RECRUIT_PER_TICK_CAP) + '명까지입니다. ' +
    '단가는 선택한 부대 병종 기준(보병 ×1.0 · 궁병 ×1.2 · 책사 ×1.4 · 기병 ×1.6)입니다.</p>' +
    (recruitQueueTotal() > 0
      ? '<p class="pool-line">징병 대기열 ' + fmt(recruitQueueTotal()) +
        '명 · 약 ' + queueSeconds(recruitQueueTotal()) + '초 뒤 모두 도착</p>' : '') +
    '<p>보유 병력 <strong>' + fmt(state.troops) + '</strong> / ' + fmt(cap) +
    ' · 금 <strong>' + fmt(state.gold) + '</strong></p>' +
    (base
      ? '<p class="pool-line">징병 거점 ' + base.name + ' 풀 ' +
        fmt(pool) + '/' + fmt(poolMaxFor(base)) + ' (+' + poolRegenPerMinute(base) +
        '/분) · 이번 틱 남은 ' + fmt(recruitTickRemaining()) + '명</p>'
      : '<p class="lack">징병할 내 성이 없습니다.</p>') +
    (state.troops <= 0
      ? '<p class="action-alert">⚠ 병사가 없습니다. 징병한 뒤 지도에서 인접한 성으로 보냅니다.</p>'
      : '') +
    recruitButtonsHtml() +
    '<p class="muted">풀이 모자라면 인접한 내 성에서 군량을 내고 데려옵니다. ' +
    '영지 탭의 병영을 올리면 병력 상한이 커집니다.</p>' +
    '<button class="sheet-link" data-action="go-home">🏠 영지 탭에서 내정·징병 보기</button>';
}

function drawerButtonsHtml() {
  const claimable = claimableCount(state);
  return '<div class="drawer-row">' +
    '<button data-action="open-sheet" data-sheet="log">⚔ 로그·채팅</button>' +
    '<button data-action="open-sheet" data-sheet="info">🎖 내 정보·관직</button>' +
    (claimable > 0
      ? '<button class="drawer-reward" data-action="open-sheet" data-sheet="missions">🎁 보상 ' +
        claimable + '</button>'
      : '') +
    '</div>';
}

function mapHtml() {
  if (!selectedCastleId || !state.war.castles[selectedCastleId]) {
    // 첫 화면부터 공격할 성이 보이게 세력 타겟 → 추천 성 → 본거지 순으로 고른다.
    selectedCastleId = state.war.factionTargets[state.playerFaction] ||
      recommendedTargetId() || FACTION_INFO[state.playerFaction].home;
  }
  if (!state.units.some((u) => u.id === selectedUnitId)) {
    selectedUnitId = state.units[0].id;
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
    '<section class="card map-card">' +
    '<div class="card-head map-head"><h2>대륙의 정세</h2><span class="muted">점령 ' + owned +
    '/' + data.fortresses.length + '성 · 전투 ' + battles + '곳 · 5초 결산</span>' +
    '<button class="zoom-btn" data-action="toggle-zoom">' +
    (mapZoomed ? '축소' : '확대') + '</button></div>' +
    '<div class="map-legend">' + legend + '</div>' +
    '<div class="map-wrap' + (mapZoomed ? ' zoomed' : '') + '"><div class="map-inner">' +
    mapEdgesSvg() + data.fortresses.map(castleNodeHtml).join('') + marchOverlayHtml() +
    '</div></div></section>' +
    quickActionsHtml() +
    unitBarHtml() +
    castlePanelHtml() +
    drawerButtonsHtml()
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

// 내정 시설은 컴팩트 3열 그리드로 묶어 영지 탭 한 화면 안에 핵심이 들어오게 한다.
const FACILITY_CELLS = [
  { kind: 'market', icon: '🏪', name: '시장', unit: '금' },
  { kind: 'farm', icon: '🌾', name: '농지', unit: '군량' },
  { kind: 'barracks', icon: '⛺', name: '병영', unit: '병력 상한' },
];

function facilityGridHtml() {
  const cells = FACILITY_CELLS.map(({ kind, icon, name, unit }) => {
    const level = state.facilities[kind];
    const maxed = level >= FACILITY_MAX_LEVEL;
    const cost = facilityUpgradeCost(kind, level);
    const lack = Math.ceil(cost - state.gold);
    const now = kind === 'market' ? marketRatePerHour(state)
      : kind === 'farm' ? farmRatePerHour(state) : troopCap(state);
    const next = facilityRateAt(kind, level + 1);
    const nowText = kind === 'barracks' ? fmt(now) : '+' + fmt(now) + '/시간';
    const nextText = kind === 'barracks' ? fmt(next) + '명' : '+' + fmt(next) + '/시간';
    return '<div class="facility-cell">' +
      '<span class="facility-icon">' + icon + '</span>' +
      '<span class="facility-name">' + name + ' <small>Lv.' + level + '</small></span>' +
      '<span class="facility-effect">' + unit + ' ' + nowText + '</span>' +
      (maxed
        ? '<span class="facility-next">최대 단계</span>'
        : '<span class="facility-next' + (lack > 0 ? ' short' : '') + '">' +
          (lack > 0 ? '금 ' + fmt(lack) + ' 부족' : '다음 ' + nextText) + '</span>' +
          '<button data-action="upgrade" data-kind="' + kind + '"' +
          (lack > 0 ? ' disabled' : '') + '>레벨업 ' + fmt(cost) + '</button>') +
      '</div>';
  }).join('');
  return '<section class="card facility-card">' +
    '<div class="card-head"><span class="card-icon">🏛</span><h2>내정 시설</h2>' +
    '<span class="muted">금·군량·병력 상한</span></div>' +
'<div class="facility-grid">' + cells + '</div></section>';
}

function homeHtml() {
  const cap = troopCap(state);
  const urgent = state.troops < 100;
  return (
    offlineCardHtml() +
    '<section class="card quick-actions' + (urgent ? ' urgent' : '') + '">' +
    '<div class="card-head"><span class="card-icon">⚔️</span><h2>징병</h2>' +
    '<span class="muted">병력 ' + fmt(state.troops) + ' / ' + fmt(cap) +
    ' · 금 ' + fmt(state.gold) + '</span></div>' +
    (state.troops <= 0
      ? '<p class="action-alert">⚠ 병사가 없습니다. 금으로 징병해야 지도에서 성으로 보낼 수 있습니다.</p>'
      : '<p class="muted">금으로 병사를 모읍니다. 모은 병사는 지도에서 인접한 성으로 파견합니다.</p>') +
    (() => {
      const base = recruitBaseCastle();
      return base
        ? '<p class="pool-line">징병 거점 ' + base.name + ' 풀 ' +
          fmt(state.war.castles[base.id].recruitPool) + '/' + fmt(poolMaxFor(base)) +
          ' (+' + poolRegenPerMinute(base) + '/분) · 부족하면 인접한 내 성 풀에서 군량을 내고 데려옵니다' +
          ' · 틱당 상한 ' + RECRUIT_PER_TICK_CAP + '명' +
          (recruitQueueTotal() > 0
            ? ' · 대기열 ' + fmt(recruitQueueTotal()) + '명 · 약 ' +
              queueSeconds(recruitQueueTotal()) + '초' : '') + '</p>'
        : '';
    })() +
    recruitButtonsHtml() + generalRecruitEntryHtml() + '</section>' +
    rankCardHtml() +
    facilityGridHtml() +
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
  // 등용 카드를 맨 위에 크게: 비용·보유 자원·부족분을 한눈에.
  const candidates = recruitCandidates();
  const affordable = candidates.filter(canAffordGeneral);
  let recruitHtml =
    '<section class="card recruit-general-card" id="general-recruit">' +
    '<div class="card-head"><span class="card-icon">🎖</span><h2>장수 등용 (뽑기)</h2>' +
    (affordable.length > 0
      ? '<span class="ready-badge">지금 가능 ' + affordable.length + '명</span>' : '') +
    '</div>' +
    '<p class="muted">금·명성을 내고 장수를 영입합니다. 등용한 장수는 지도에서 다른 성 파견을 맡길 수 있습니다.</p>' +
    '<p>보유 금 <strong>' + fmt(state.gold) + '</strong> · 명성 <strong>' +
    fmt(state.fame) + '</strong></p>';
  if (candidates.length === 0) {
    recruitHtml += '<p class="muted">' + factionName(state.playerFaction) +
      '군의 등용 가능한 장수를 모두 모았다.</p>';
  }
  for (const g of candidates) {
    const troop = troopTypeById(data, g.troopType);
    const skill = g.skills && g.skills[0];
    const lackGold = g.costGold - state.gold;
    const lackFame = (g.costFame || 0) - state.fame;
    const disabled = lackGold > 0 || lackFame > 0;
    recruitHtml += '<div class="general-row stacked">' +
      '<div class="general-main">' +
      '<div class="general-title"><strong class="rarity-' + g.rarity + '">' + g.name + '</strong> ' +
      '<span class="muted">' + g.hanja + ' · ' + RARITY_NAMES[g.rarity] + ' · ' +
      troop.icon + ' ' + troop.name + '</span></div>' +
      '<div class="general-badges">' +
      '<span class="stat-badge">무력 ' + g.stats.force + '</span>' +
      '<span class="stat-badge">지력 ' + g.stats.wits + '</span>' +
      '<span class="stat-badge">통솔 ' + g.stats.leadership + '</span>' +
      '</div>' +
      (skill ? '<span class="muted">특기 ' + SKILLS[skill].name + ' — ' + SKILLS[skill].desc + '</span>' : '') +
      '<span class="muted">' + g.flavor + '</span>' +
      (lackGold > 0 ? '<span class="lack">금 ' + fmt(Math.ceil(lackGold)) + ' 부족 — 시장·점령·임무로 모으세요</span>' : '') +
      (lackFame > 0 ? '<span class="lack">명성 ' + fmt(Math.ceil(lackFame)) + ' 부족 — 점령·방어·임무로 쌓입니다</span>' : '') +
      '</div>' +
      '<button class="primary recruit-general-btn" data-action="recruit-general" data-id="' +
      g.id + '"' + (disabled ? ' disabled' : '') + '>등용하기<span class="btn-sub">금 ' +
      fmt(g.costGold) + ((g.costFame || 0) > 0 ? ' · 명성 ' + fmt(g.costFame) : '') +
      (disabled ? ' · 자원 부족' : '') +
      '</span></button></div>';
  }
  recruitHtml += '</section>';
  let html = recruitHtml +
    '<section class="card">' +
    '<div class="card-head"><span class="card-icon">👥</span><h2>내 장수단</h2></div>' +
    '<p class="muted">관직 ' + rank.name + ' · 전적 점령 ' + state.record.captures +
    '회 · 성 상실 ' + state.record.losses + '회 · 보유 성 ' +
    ownedCastleIds(state, data, state.playerFaction).length + ' / ' +
    data.fortresses.length + '</p>' +
    allGenerals(state).map(({ key, record, isMain }) =>
      generalCardHtml(key, record, isMain)).join('') +
    '<p class="muted">부대 편성은 지도 탭 부대 줄에서 합니다(최대 5개). ' +
    '장수 한 명은 한 부대만 맡습니다.</p></section>';

  html += '<section class="card"><h2>상성 · 병종</h2>' +
    '<p class="counter-line">馬 기병 ▶ 弓 궁병 ▶ 扇 책사 ▶ 劍 보병 ▶ 馬 기병</p>' +
    '<p class="muted">유리하면 피해 +30%, 불리하면 -30%. 비싼 병종은 같은 병력으로 ' +
    '세게 치고, 기병은 행군이 빠르다.</p>' +
    data.troopTypes.map((t) =>
      '<p class="troop-spec">' + t.icon + ' ' + t.name +
      ' <span class="muted">단가 ×' + t.costFactor + ' · 전투력 ' + t.powerFactor +
      ' · 행군 ' + t.marchSeconds + '초/칸 · ' + t.description + '</span></p>').join('') +
    '</section>' +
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

// 틱마다 innerHTML을 갈아끼우면 스크롤 위치가 0으로 돌아간다.
// 같은 화면을 다시 그릴 때는 화면·지도(확대)·시트·부대 줄 스크롤을 보존한다.
function captureScroll() {
  const screen = el('screen');
  const mapWrap = document.querySelector('.map-wrap');
  const sheet = document.querySelector('.sheet');
  const unitRow = document.querySelector('.unit-row');
  return {
    screenTop: screen ? screen.scrollTop : 0,
    mapTop: mapWrap ? mapWrap.scrollTop : 0,
    mapLeft: mapWrap ? mapWrap.scrollLeft : 0,
    sheetTop: sheet && openSheet === lastOpenSheet ? sheet.scrollTop : 0,
    unitLeft: unitRow ? unitRow.scrollLeft : 0,
  };
}

function restoreScroll(saved) {
  const screen = el('screen');
  if (screen) screen.scrollTop = saved.screenTop;
  const mapWrap = document.querySelector('.map-wrap');
  if (mapWrap) {
    if (centerMapOnNextRender) {
      centerMapOnNextRender = false;
      const node = mapWrap.querySelector('.castle-node.selected');
      if (node) {
        mapWrap.scrollLeft = node.offsetLeft - mapWrap.clientWidth / 2 + node.offsetWidth / 2;
        mapWrap.scrollTop = node.offsetTop - mapWrap.clientHeight / 2 + node.offsetHeight / 2;
      }
    } else {
      mapWrap.scrollTop = saved.mapTop;
      mapWrap.scrollLeft = saved.mapLeft;
    }
  }
  const sheet = document.querySelector('.sheet');
  if (sheet) sheet.scrollTop = saved.sheetTop;
  const unitRow = document.querySelector('.unit-row');
  if (unitRow) unitRow.scrollLeft = saved.unitLeft;
}

export function render() {
  updateHeader();
  document.body.classList.toggle('map-mode', currentTab === 'map');
  const viewKey = 'tab:' + currentTab;
  const sameView = viewKey === lastViewKey;
  const savedScroll = sameView ? captureScroll() : null;
  for (const btn of document.querySelectorAll('#tabbar button')) {
    btn.classList.toggle('active', btn.dataset.tab === currentTab);
    if (btn.dataset.tab === 'map') {
      const count = claimableCount(state);
      btn.textContent = count > 0 ? '지도 🎁' + count : '지도';
    } else if (btn.dataset.tab === 'general') {
      const count = affordableGenerals().length;
      btn.textContent = count > 0 ? '장수·장비 🎖' + count : '장수·장비';
    } else if (btn.dataset.tab === 'home') {
      btn.textContent = state.troops <= 0 ? '영지 ⚠징병' : '영지';
    }
  }
  const screen = el('screen');
  if (currentTab === 'map') screen.innerHTML = mapHtml();
  else if (currentTab === 'home') screen.innerHTML = homeHtml();
  else if (currentTab === 'train') screen.innerHTML = trainHtml();
  else screen.innerHTML = generalHtml();
  // 시트는 탭 밖(#sheet-root)에 그려 어느 탭에서든 헤더 버튼으로 열 수 있게 한다.
  const sheetRoot = el('sheet-root');
  if (sheetRoot) sheetRoot.innerHTML = sheetHtml();
  // 같은 화면을 다시 그릴 때는 스크롤 위치를 지키고, 화면이 바뀔 때만 맨 위로 올린다.
  if (pendingScrollSelector) {
    const targetEl = document.querySelector(pendingScrollSelector);
    pendingScrollSelector = null;
    if (targetEl) targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } else if (!sameView) {
    screen.scrollTop = 0;
    window.scrollTo(0, 0);
  } else if (savedScroll) {
    restoreScroll(savedScroll);
  }
  lastViewKey = viewKey;
  lastOpenSheet = openSheet;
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
    openSheet = null;
    render();
  } else if (action === 'select-recommended') {
    const targetId = recommendedTargetId();
    if (targetId) selectedCastleId = targetId;
    openSheet = null;
    render();
  } else if (action === 'go-general') {
    currentTab = 'general';
    openSheet = null;
    pendingScrollSelector = '#general-recruit';
    render();
  } else if (action === 'go-home') {
    currentTab = 'home';
    openSheet = null;
    render();
  } else if (action === 'open-sheet') {
    openSheet = target.dataset.sheet;
    render();
  } else if (action === 'close-sheet') {
    openSheet = null;
    render();
  } else if (action === 'select-unit') {
    selectedUnitId = target.dataset.id;
    const at = unitCastleId(state, data, selectedUnitId);
    const march = unitMarch(state, selectedUnitId);
    if (at) selectedCastleId = at;
    else if (march) selectedCastleId = march.to;
    render();
  } else if (action === 'add-unit') {
    const free = freeGeneralKeys()[0];
    if (state.units.length >= 5) { showBanner('부대는 최대 5개까지다.'); return; }
    if (!free) { showBanner('새 부대를 맡을 장수가 없다. 먼저 등용하자.'); return; }
    const id = 'unit-' + Date.now().toString(36);
    state.units.push({
      id, generalKey: free.key, troopType: free.record.troopType, size: 300,
      station: FACTION_INFO[state.playerFaction].home,
    });
    selectedUnitId = id;
    openSheet = 'units';
    showBanner(unitLabel(state.units[state.units.length - 1]) + ' 편성 완료.');
    hooks.save();
    render();
  } else if (action === 'remove-unit') {
    const unit = selectedUnit();
    if (state.units.length <= 1) { showBanner('마지막 부대는 해산할 수 없다.'); return; }
    if (unitCastleId(state, data, unit.id)) {
      showBanner('집결 중인 부대는 철수 먼저 하자.'); return;
    }
    if (unitMarch(state, unit.id)) {
      showBanner('행군 중인 부대는 회군 먼저 하자.'); return;
    }
    state.units = state.units.filter((u) => u.id !== unit.id);
    selectedUnitId = state.units[0].id;
    hooks.save();
    render();
  } else if (action === 'unit-general') {
    const unit = selectedUnit();
    if (state.units.some((u) => u.id !== unit.id && u.generalKey === target.dataset.key)) {
      showBanner('그 장수는 다른 부대 소속이다.'); return;
    }
    unit.generalKey = target.dataset.key;
    hooks.save();
    render();
  } else if (action === 'unit-type') {
    selectedUnit().troopType = target.dataset.type;
    hooks.save();
    render();
  } else if (action === 'unit-size') {
    const unit = selectedUnit();
    unit.size = Math.max(100, Math.min(4500, unit.size + Number(target.dataset.delta)));
    hooks.save();
    render();
  } else if (action === 'toggle-log') {
    logExpanded = !logExpanded;
    render();
  } else if (action === 'toggle-zoom') {
    mapZoomed = !mapZoomed;
    if (mapZoomed) centerMapOnNextRender = true;
    render();
  } else if (action === 'log-view') {
    logView = target.dataset.view;
    render();
  } else if (action === 'select-train-general') {
    trainGeneralKey = target.dataset.key;
    render();
  } else if (action === 'dispatch-unit') {
    const unit = selectedUnit();
    const record = findGeneralRecord(state, unit.generalKey) || state.general;
    const general = generalById(data, record.id);
    const mode = target.dataset.mode === 'rally' ? 'rally' : 'express';
    const result = dispatchPlayer(
      state, data, target.dataset.castle, unit.size, unitBuff(unit), {
        memberId: 'unit:' + unit.id,
        unitId: unit.id,
        station: unit.station,
        name: unitLabel(unit) + ' (' + general.name + ')',
        troopType: unit.troopType,
        skill: generalSkill(record),
      }, { mode });
    if (result.ok) {
      recordMission(state, 'dispatch');
      if (state.uxProgress) {
        state.uxProgress.recruited = true;
        state.uxProgress.dispatched = true;
      }
      const fortress = data.fortresses.find((f) => f.id === target.dataset.castle);
      const arriveSeconds = (result.arriveTicks || 0) * TICK_SECONDS;
      showBanner(arriveSeconds > 0
        ? unitLabel(unit) + ' ' + fmt(result.troops) + '명 ' +
          (mode === 'rally' ? '집결 진격' : '즉시 급행') + ' 출발. ' +
          (fortress ? fortress.name : '선택한 성') + '까지 약 ' + arriveSeconds + '초.'
        : unitLabel(unit) + ' ' + fmt(result.troops) + '명이 ' +
          (fortress ? fortress.name : '선택한 성') + '에 합류했다. 5초마다 자동 전투한다.');
    }
    afterWarAction(result);
  } else if (action === 'withdraw-unit') {
    afterWarAction(withdrawPlayerUnit(
      state, data, target.dataset.castle, target.dataset.unit));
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
    if (state.uxProgress) state.uxProgress.guideDismissed = true;
    hooks.save();
    render();
  } else if (action === 'recruit-general') {
    const result = recruitGeneral(state, data, target.dataset.id);
    if (result.ok) {
      showBanner(result.general.name + ' 등용 완료! 지도에서 파견 장수로 고를 수 있다.');
      playSound('victory');
      pushHomeLog(state, result.general.name + ' 등용에 금 ' +
        fmt(result.general.costGold) + '을(를) 썼다.');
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
    pushHomeLog(state, names[kind] + '을(를) 넓혔다. 이제 Lv.' + state.facilities[kind] + '이다.');
    recordMission(state, 'upgrade');
    hooks.save();
    render();
  } else if (action === 'recruit') {
    const requested = Number(target.dataset.amount) || RECRUIT_AMOUNT;
    const plan = recruitPlan(requested);
    if (plan.reason || plan.amount <= 0) {
      showBanner(plan.reason || '징병할 수 없다.');
      return;
    }
    state.gold -= plan.cost;
    state.grain -= plan.grainCost;
    // 병력은 즉시 차지 않고 거점 성 대기열로 들어가 순차 충원된다.
    const baseCastle = state.war.castles[plan.base.id];
    baseCastle.recruitQueue = (baseCastle.recruitQueue || 0) + plan.amount;
    // 거점 풀에서 먼저, 부족분은 인접한 내 성 풀에서 차감한다.
    let remaining = plan.amount;
    const fromBase = Math.min(remaining, Math.floor(state.war.castles[plan.base.id].recruitPool));
    state.war.castles[plan.base.id].recruitPool -= fromBase;
    remaining -= fromBase;
    for (const source of plan.borrowSources) {
      if (remaining <= 0) break;
      const take = Math.min(remaining, Math.floor(state.war.castles[source.id].recruitPool));
      state.war.castles[source.id].recruitPool -= take;
      remaining -= take;
    }
    const rt = state.recruitTick || { tick: -1, amount: 0 };
    state.recruitTick = rt.tick === state.war.tickCount
      ? { tick: rt.tick, amount: rt.amount + plan.amount }
      : { tick: state.war.tickCount, amount: plan.amount };
    if (state.uxProgress) state.uxProgress.recruited = true;
    pushHomeLog(state, plan.base.name + '에서 병사 ' + plan.amount +
      '명을 징병 대기열에 넣었다. 약 ' + queueSeconds(baseCastle.recruitQueue) +
      '초 뒤 모두 도착한다.' +
      (plan.borrowed > 0 ? ' 옆 도시에서 ' + plan.borrowed + '명이 오고 있다.' : ''));
    recordMission(state, 'recruit');
    showBanner('징병 대기열 +' + fmt(plan.amount) + '명 · 약 ' +
      queueSeconds(baseCastle.recruitQueue) + '초 뒤 도착 (보유 ' +
      fmt(state.troops) + '명).');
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
      openSheet = null;
      playSound('click');
      render();
      return;
    }
    const actionBtn = event.target.closest('[data-action]');
    if (actionBtn) {
      if (actionBtn.dataset.action === 'modal-overlay' && event.target !== actionBtn) return;
      if (actionBtn.dataset.action === 'close-sheet' && event.target !== actionBtn &&
          !actionBtn.dataset.close) return;
      if (actionBtn.disabled) return;
      onAction(actionBtn.dataset.action, actionBtn);
    }
  });
  render();
}

export function replaceState(newState) {
  state = newState;
  selectedCastleId = null;
  selectedUnitId = 'unit-1';
  openSheet = null;
  trainGeneralKey = 'main';
  logExpanded = false;
  pendingScrollSelector = null;
}
