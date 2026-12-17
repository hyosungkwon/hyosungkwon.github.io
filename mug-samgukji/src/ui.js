// 화면 렌더·탭 전환·전국 지도(성 43개·세력 8개)·집결 현황·로그/채팅 패널·세력 선택.
import {
  applyFacilityBulk, BORROW_GRAIN_PER_TROOP, convertUnitTroopType,
  exchangeResources, FACILITY_BULK_MAX_STEPS, FACILITY_MAX_LEVEL,
  facilityBulkPlan, facilityRateAt, facilityUpgradeCost,
  farmRatePerHour, marketRatePerHour, poolMaxFor, poolRegenPerMinute,
  RECRUIT_AMOUNT, recruitCostGold, recruitPerSecond, recruitQueuePerTick,
  RECRUIT_PER_TICK_CAP, reserveTroopsOf, settleReserveTroops,
  TRAIN_COST_GOLD, TRAIN_SECONDS, troopCap, troopConversionPlan,
} from './economy.js';
import {
  contingentsPower, counterBadge, effectivePower, FORMATIONS,
  formationMultiplier, formationOf, mainTroopType, powerVerdict,
} from './combat.js';
import { generalById, troopTypeById } from './data.js';
import {
  accountGeneralRecord, allGenerals, breakthroughCost, breakthroughEquipment,
  characterEffectiveStats, claimOffline, createCharacter,
  collectedGeneral, drawEquipmentGacha, drawGeneralGacha, effectiveStats,
  enhanceCost, equipItem,
  enhanceEquipment, equipmentBonus, EQUIPMENT_GACHA_COST,
  EQUIPMENT_GACHA_EPIC_PITY, EQUIPMENT_GACHA_LEGEND_PITY,
  EQUIPMENT_GACHA_RATES, EQUIPMENT_GACHA_TEN_COST, EQUIPMENT_MAX_BREAKTHROUGH,
  EQUIPMENT_MAX_LEVEL, exportSave, findGeneralRecord, generalCopies,
  generalEffectiveStats, generalGachaPool, generalGachaRates, generalStars,
  grantEventGeneralReward,
  GENERAL_EQUIPMENT_SLOTS, GENERAL_GACHA_COST, GENERAL_GACHA_EPIC_PITY,
  isFortressGeneralUnlocked,
  GENERAL_GACHA_TEN_COST, GENERAL_MAX_STARS, ownsGeneral, pushHomeLog,
  RARITY_NAMES, recruitCostFor, recruitGeneral,
  accountShards, buyTraitPointWithShards, convertAllOverflow,
  convertEquipmentOverflow, convertGeneralOverflow, enhanceShardCost,
  equipmentOverflowCopies, generalOverflowCopies, SHARD_BY_RARITY,
  rollEquipmentDrop, SKILLS, starUpCost, starUpGeneral,
  TRAIT_POINT_SHARD_COST, unequipItem,
  unitGenerals,
} from './state.js';
import { GENERAL_PORTRAITS } from './portraits.js';
import { aiEffectiveRank, aiPersonalityOf } from './ai-users.js';
import {
  buffWithCondition, CHARACTER_ALLOC_CAP, CHARACTER_BASE_STAT, CHARACTER_KEY,
  CHARACTER_NAME_MAX, CHARACTER_POINT_POOL, CHARACTER_STAT_CAP, fameGain,
  meritProgress, moraleLabel, newUnitCondition, rulerEffects, trainingLabel,
  unitConditionFactor,
  unitMorale, unitTraining, UNIT_REST_MORALE_CAP, UNIT_REST_MORALE_GAIN,
  UNIT_TRAIN_COST_GOLD, UNIT_TRAIN_GAIN,
} from './hero.js';
import {
  aiDisplayName, aiUserRoster, applyCastleStancePreset, CASTLE_STANCE_PRESETS, castleStanceGroups,
  CASTLE_STANCES, castleStanceOf, castleTotals, chooseEndgame,
  difficultyProfile, dispatchBulk, dispatchGrainRate, dispatchPlayer,
  effectiveStation, endgameStatus, ensureWeeklyEvent, FACTION_INFO, FACTIONS,
  factionName, generalCastleId, isPlayerContingent, marchPlan,
  MAX_CHALLENGE_LEVEL, ownedCastleIds, planBulkDispatch, playerBuff,
  playerCastleCount, playerContingent, playerContingents, promoteRank, RANKS,
  reachableCastleIds, requestSupport, rulerPowerMultiplierFor, setCastleStance,
  setFactionTarget, setUnitFormation, restUnit, SUPPORT_FAME_PER_MEMBER,
  supportStatus, targetParticipation, unitBusyReason,
  BASE_MOVE_COOLDOWN_TICKS,
  BASE_QUEUE_BONUS, PRESSURE_REWARD_FACTORS, PRESSURE_REWARD_MAX_CLAIMS,
  BASE_MOVE_COST_GOLD, movePlayerBase, playerHomeCastleId, playerTroopTotals,
  recruitCastleId, reinforcementPlan, setRecruitCastle, threatenedCastles,
  TICK_SECONDS, trainUnit, unitCastleId, unitCurrentTroops, unitDeployment,
  garrisonMaxFor, unitMarch, unitTroopCap, upgradeCastleWall,
  wallFactorFor, wallLevelOf, wallUpgradeCost, WALL_MAX_LEVEL,
  weeklyEventDefinition, weeklyEventForecast,
  weeklyEventRemainingText, weeklyEventReward, withdrawAllPlayerUnits,
  withdrawPlayerUnit,
} from './war.js';
import {
  ALL_CLEAR_REWARD, claimableCount, claimMission, claimWeeklyMission,
  dailyMissions, isMissionDone, isWeeklyDone, missionProgress, recordMission,
  rewardText, WEEKLY_ALL_CLEAR_REWARD, weeklyMissions, weeklyProgress,
} from './missions.js';
import {
  ACHIEVEMENTS, achievementClaimableCount, achievementProgress,
  claimAchievement, claimSeasonGoal, fameRanking, factionStandings,
  isAchievementDone, isSeasonGoalDone, observeState, recordMetaEvent,
  SEASON_GOALS,
  seasonClaimableCount, seasonGoalProgress, seasonRemainingText,
} from './meta.js';
import { playSound } from './audio.js';
import {
  directionParticle, objectParticle, subjectParticle, topicParticle,
} from './text.js';
import {
  el, escapeHtml, factorText, fmt, pctText, portraitHtml,
} from './ui-helpers.js';
import {
  selectRulerTrait, totalAvailableTraitPicks, traitEffects,
} from './traits.js';
import {
  activePactWith, ambushPowerMultiplier, betrayalWaitTicks, betrayDiplomacy,
  BETRAY_FAME_PENALTY, BETRAY_SPOILS_GOLD, diplomacyAttackMultiplier,
  diplomacySummonWaitMs, executeBattleTactic, maybeCreateDiplomacyOffer,
  respondDiplomacyOffer, terrainTroopMultiplier, terrainWallMultiplier,
} from './strategy.js';
import {
  checkinStatus, claimDailyCheckin, exportFriendSnapshot, parseFriendSnapshot,
} from './retention.js';
import {
  battleTacticsHtml, castleTerrainLineHtml, checkinSheetHtml,
  diplomacyOfferBannerHtml, diplomacySheetHtml, friendShareSheetHtml,
  leaderboardCardHtml, shopSheetHtml, traitsCardHtml,
} from './ui-features.js';
import {
  adRewardStatus, buyGemPack, buyShopItem, claimAdReward,
  EQUIPMENT_GACHA_GEM_COST, EQUIPMENT_GACHA_GEM_TEN_COST,
  GENERAL_GACHA_GEM_COST, GENERAL_GACHA_GEM_TEN_COST,
} from './monetization.js';

const STAT_NAMES = { force: '무력', wits: '지력', leadership: '통솔' };
const TIER_NAMES = { small: '소성', medium: '중성', large: '대성', capital: '도성' };

let state = null;
let data = null;
let hooks = null;
let currentTab = 'map';
let bannerTimer = null;
let lastBannerText = '';
let lastBannerAt = 0;
const shownOnceBanners = new Set();
let lastViewKey = '';
let selectedCastleId = null;
let logView = 'war'; // 'war' | 'chat'
let logExpanded = false; // 로그는 기본 접힘: 핵심 액션을 먼저 보여준다
let recruitHelpOpen = false; // 징병 카드 도움말은 기본 접힘(ⓘ 버튼으로 열기)
let recruitCitiesOpen = false; // 징병 도시 선택 줄 펼침 (기본은 현재 도시만)
let expandedRecruitIds = new Set(); // 등용 카드 상세(특기 설명·소개) 펼친 장수 id
let friendViewSnapshot = null; // 친구 코드로 열람 중인 읽기 전용 스냅샷
let pendingScrollSelector = null; // 등용 이동 뒤 해당 패널로 스크롤
let selectedUnitId = 'unit-1'; // 지금 조작 중인 부대
let generalSection = 'recruit'; // 장수·장비 탭 하위 구역: recruit | roster | collection | equipment
let moreSection = 'account'; // 더보기 탭 하위 구역: account | tutorial | settings | help
let tutorialStep = 0; // 튜토리얼 다시 보기 현재 단계 (틱 재렌더에도 유지)
let mapFocus = false; // 지도 집중 보기: 빠른 징병을 접어 지도를 크게 본다
let openSheet = null; // 'menu' | 'units' | 'missions' | 'records' | 'log' | 'info' | 'castle' | 'bulk' | null (하단 시트)
let currentModalKind = null; // 'character' | 'settings' | 'gacha' | null
let bulkSelection = new Set(); // 일괄 파견 시트에서 체크한 부대 id
let bulkCastleId = null; // 일괄 파견 시트가 열린 성 (성이 바뀌면 선택 초기화)
let bulkMode = 'rally'; // 'rally' 집결 진격 | 'express' 즉시 급행
let dispatchMode = 'express'; // 성 패널 부대 버튼 출정 방식
let bulkTouched = false; // 사용자가 체크를 직접 만졌는지 (전에는 가능한 부대 자동 체크)
let alertDismissed = { castleId: null, untilTick: -1, ratio: Infinity }; // 긴급 방어 배너 닫기(일시 숨김)
// 지도 확대: 1 350%(기본, 인근 전쟁용) · 2 500% · 0 전체 맵 보기(별도 버튼)
let mapZoomLevel = 1;
let centerMapOnNextRender = true; // 다음 렌더에서 선택 성을 지도 가운데로
let pendingMapAnchor = null; // 확대 단계 전환 시 보던 중심 위치(콘텐츠 비율)를 유지
let lastOpenSheet = null;
let trainGeneralKey = 'main'; // 수련할 장수
let withdrawAllArmed = false; // 일괄철수 1차 클릭 후 확인 상태
let endgameArmedChoice = null; // 새 판·도전 재시작 1차 클릭 확인 상태
let endgameFaction = null; // 새 판 세력 선택 (null이면 현재 세력)
let endgameLegacyIds = null; // 새 판 계승 장수 선택 (최대 2명, null이면 자동 추천)
let equipOwnerKey = null; // 장비 탭에서 장착 대상 (군주·장수)
let endgameLegacyExpanded = false; // 계승 후보 전체 펼침 (기본은 상위 8명만)
let recruitFilter = 'all'; // 등용 목록 필터: all | ready | rejoin | fresh
// 군주 생성 모달 초안 (틱 재렌더와 무관하게 모달 안에서만 산다)
let charDraft = null; // { name, alloc:{force,wits,leadership} }
// 행군 표시는 state.war.marches를 그대로 그린다 (연출용 별도 상태 없음)

// 전략 행동은 임무 기록 한 번으로 시즌·업적까지 함께 쌓인다(recordMission 내부).
// 진형·태세 같은 무료 토글은 1분에 한 번만 인정해 반복 클릭 파밍을 막는다.
function recordStrategyAction(kind) {
  const tick = state && state.war ? state.war.tickCount || 0 : 0;
  if (kind === 'free') {
    if (tick < (state.strategyActionCooldownUntilTick || 0)) return false;
    state.strategyActionCooldownUntilTick = tick + 12;
  }
  recordMission(state, 'strategy');
  return true;
}

// 표시 이름. 군주는 data에 없으므로 record.name을 쓴다.
function generalName(key, record) {
  if (!record) return '무명';
  if (key === CHARACTER_KEY || record.id === CHARACTER_KEY) {
    return record.name || '군주';
  }
  const g = generalById(data, record.id);
  return g ? g.name : (record.name || '무명');
}

function recordPortraitHtml(record, className) {
  if (!record || record.id === CHARACTER_KEY) return '';
  const g = generalById(data, record.id);
  return portraitHtml(record.id, className, g ? g.name : record.id);
}

function rulerRecruitNote() {
  const effects = rulerEffects(state);
  if (!effects.hasRuler) return '';
  return '군주 통솔 ' + effects.stats.leadership + ' · 상한 +' +
    fmt(effects.troopCapBonus) + ' · 충원 ' + recruitPerSecond(state) +
    '명/초(' + pctText(effects.recruitBonusPct) + ') · 풀 회복 ' +
    pctText(effects.recruitBonusPct);
}

// 부대 상한: 관직과 부대장 통솔로 정해진다 (war.js unitTroopCap과 같은 식).
function unitCapOf(unit) {
  return unitTroopCap(state,
    generalEffectiveStats(state, unit.generalKey).leadership);
}

// 지금 파견에 쓸 수 있는 병력: 영지 대기 + 예비 병력.
function availableTroops() {
  return state.troops + reserveTroopsOf(state);
}

// 내 거점 성 (본거지가 내 성이면 그곳, 아니면 가장 가까운 내 성).
function homeFortress() {
  const id = playerHomeCastleId(state, data);
  return data.fortresses.find((f) => f.id === id) || data.fortresses[0];
}

function poolRegenText(fortress) {
  const castle = state.war.castles[fortress.id];
  const isBase = fortress.id === homeFortress().id &&
    castle && castle.owner === state.playerFaction;
  const multiplier = castle && castle.owner === state.playerFaction
    ? rulerEffects(state).poolRegenMultiplier * (isBase ? 1.25 : 1) : 1;
  return '+' + poolRegenPerMinute(fortress, multiplier) + '/분' +
    (isBase ? ' (거점 +25%)' : '');
}

// 부대 사기·훈련도 한 줄 표시 (칩·시트 공용)
function conditionText(unit) {
  return '사기 ' + Math.round(unitMorale(unit)) + ' · 훈련도 ' +
    Math.round(unitTraining(unit)) + ' · 보정 ' +
    factorText(unitConditionFactor(unit));
}

function currentWeeklyEvent() {
  return ensureWeeklyEvent(state, data, Date.now()).event;
}

// 주간 이벤트는 지도 위에 띠로 띄우지 않는다. 지도에는 성 배지만 남기고,
// 위치·남은 시간·보상·완료 상태는 이벤트 시트 한곳에서 본다.
function weeklyEventButtonHtml() {
  const event = currentWeeklyEvent();
  if (!event) return '';
  const definition = weeklyEventDefinition(event.id);
  const fortress = data.fortresses.find((f) => f.id === event.castleId);
  return '<button class="zoom-btn event-open-btn' +
    (event.completed ? ' completed' : '') +
    '" data-action="open-sheet" data-sheet="event" aria-label="주간 이벤트 자세히 보기">' +
    definition.icon + ' 이벤트' +
    '<span class="btn-sub">' + (fortress ? fortress.name : '') +
    (event.completed ? ' · 완료' : ' · 진행 중') + '</span></button>';
}

function weeklyEventSheetHtml() {
  const event = currentWeeklyEvent();
  if (!event) return '<h2>주간 이벤트</h2><p class="muted">지금 진행 중인 이벤트가 없다.</p>';
  const definition = weeklyEventDefinition(event.id);
  const fortress = data.fortresses.find((f) => f.id === event.castleId);
  const troop = troopTypeById(data, definition.troopType);
  const reward = weeklyEventReward(state, event);
  const forecast = weeklyEventForecast(state, data);
  const pct = Math.max(0, Math.min(100,
    Math.round((event.troops / event.maxTroops) * 100)));
  return '<h2>' + definition.icon + ' 주간 이벤트 · ' + definition.name + '</h2>' +
    '<p class="muted">' + definition.desc + '</p>' +
    '<div class="event-sheet-grid">' +
    '<span>위치<strong>' + (fortress ? fortress.name : '-') + '</strong></span>' +
    '<span>상태<strong>' + (event.completed ? '토벌 완료' : '진행 중') + '</strong></span>' +
    '<span>남은 시간<strong>' + weeklyEventRemainingText(event, Date.now()) + '</strong></span>' +
    '<span>이벤트 부대<strong>' + troop.icon + ' ' + fmt(event.troops) + '/' +
    fmt(event.maxTroops) + '명</strong></span></div>' +
    '<div class="gauge"><div class="gauge-fill" style="width:' + pct + '%"></div></div>' +
    (forecast && !event.completed
      ? '<p>예상 전투력 내 집결 <strong>' + fmt(forecast.playerPower) +
        '</strong> vs 이벤트 <strong>' + fmt(forecast.eventPower) + '</strong>' +
        (forecast.participants === 0 ? ' <span class="muted">(부대를 보내면 표시)</span>' : '') +
        '</p>' : '') +
    '<p>보상 금 <strong>' + fmt(reward.gold) + '</strong> · 군량 <strong>' +
    fmt(reward.grain) + '</strong> · 명성 <strong>' + fmt(reward.fame) +
    '</strong> · 보석 <strong>' + fmt(reward.gems) + '</strong> + 장비 1개 + 장수 복사본 1개</p>' +
    (event.completed
      ? '<p class="muted">토벌 완료. 다음 월요일에 새 이벤트가 열린다.</p>'
      : '<p class="muted">내 부대를 이벤트 성으로 보내면 성 전투와 별도로 자동 토벌한다.</p>') +
    '<button class="primary" data-action="select-castle" data-castle="' +
    event.castleId + '">' + (fortress ? fortress.name : '이벤트 성') +
    '으로 이동<span class="btn-sub">지도에서 그 성을 선택한다</span></button>';
}

function weeklyEventPanelHtml(fortress) {
  const event = currentWeeklyEvent();
  if (!event || event.castleId !== fortress.id) return '';
  const definition = weeklyEventDefinition(event.id);
  const troop = troopTypeById(data, definition.troopType);
  const reward = weeklyEventReward(state, event);
  const forecast = weeklyEventForecast(state, data);
  const forecastText = forecast && !event.completed
    ? ' · 예상 전투력 내 집결 ' + fmt(forecast.playerPower) +
      ' vs 이벤트 ' + fmt(forecast.eventPower) +
      (forecast.participants === 0 ? ' (부대를 보내면 표시)' : '')
    : '';
  return '<p class="event-line">' + definition.icon + ' <strong>' +
    definition.name + '</strong> · ' + definition.desc + ' 이벤트 부대 ' +
    troop.icon + ' ' + fmt(event.troops) + '/' + fmt(event.maxTroops) +
    forecastText +
    '명 · ' + weeklyEventRemainingText(event, Date.now()) +
    (event.completed
      ? ' · 토벌 완료'
      : ' · 내 부대를 이 성으로 보내면 자동 토벌 · 보상 금 ' +
        fmt(reward.gold) + ' · 군량 ' + fmt(reward.grain) + ' · 명성 ' +
        fmt(reward.fame) + ' · 보석 ' + fmt(reward.gems) +
        ' + 장비·장수 복사본') + '</p>';
}

export function showBanner(text, opts) {
  if (!text) return;
  if (opts && opts.onceKey) {
    if (shownOnceBanners.has(opts.onceKey)) return;
    shownOnceBanners.add(opts.onceKey);
  }
  const now = Date.now();
  if (text === lastBannerText && now - lastBannerAt < 5000) return;
  lastBannerText = text;
  lastBannerAt = now;
  const banner = el('banner');
  if (!banner) return;
  banner.textContent = text;
  banner.hidden = false;
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => { banner.hidden = true; }, 2600);
}

// 점령·방어·뽑기·별 올리기 성공 연출: 색종이 + 큰 문구 + 진동(옵션).
let celebrateTimer = null;
export function celebrate(kind, text) {
  const root = el('celebration-root');
  if (root) {
    const pieces = Array.from({ length: 28 }, (_, i) =>
      '<span class="confetti c' + (i % 5) + '" style="left:' +
      ((i * 37) % 100) + '%;animation-delay:' + ((i % 7) * 0.06) +
      's"></span>').join('');
    root.innerHTML = '<div class="celebration celebrate-' + kind + '">' +
      pieces + '<div class="celebration-text">' + escapeHtml(text) +
      '</div></div>';
    clearTimeout(celebrateTimer);
    celebrateTimer = setTimeout(() => { root.innerHTML = ''; }, 1800);
  }
  if (state && state.settings.vibration && navigator.vibrate) {
    navigator.vibrate(kind === 'capture' ? [60, 40, 90] : [40, 30, 60]);
  }
}

// 받을 수 있는 보상 전체 수 (일일·주간 임무 + 시즌 목표 + 업적)
function totalClaimable() {
  return claimableCount(state) + seasonClaimableCount(state) +
    achievementClaimableCount(state);
}

// 헤더 배지는 임무 보상만이 아니라 출석·광고·오프라인·외교 제안처럼
// 지금 확인할 것도 함께 센다. 모두 받기 버튼 수치는 totalClaimable만 쓴다.
function attentionCount() {
  let count = totalClaimable();
  if (checkinStatus(state, Date.now()).canClaim) count += 1;
  if (adRewardStatus(state, Date.now()).canClaim) count += 1;
  if (state.pendingOffline) count += 1;
  const offer = state.war && state.war.diplomacy && state.war.diplomacy.offer;
  if (offer && Date.now() < offer.expiresAt) count += 1;
  return count;
}

export function updateHeader() {
  settleReserveTroops(state);
  el('res-gold').textContent = fmt(state.gold);
  const gemsEl = el('res-gems');
  if (gemsEl) gemsEl.textContent = fmt(state.gems || 0);
  el('res-grain').textContent = fmt(state.grain);
  el('res-fame').textContent = fmt(state.fame);
  el('res-troops').textContent = fmt(state.troops) + '/' + fmt(troopCap(state));
  const troopsWrap = el('res-troops-wrap');
  if (troopsWrap) troopsWrap.classList.toggle('res-danger', state.troops <= 0);
  const troopsHelp = el('res-troops-help');
  if (troopsHelp) {
    const reserve = reserveTroopsOf(state);
    troopsHelp.textContent = availableTroops() <= 0 ? '⚠ 징병 필요'
      : reserve > 0 ? '예비 ' + fmt(reserve) + '명' : '보낼 병사';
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

// 우상단 ☰ 메뉴 버튼: 받을 보상이 있으면 숫자 배지를 달아 바로 보이게 한다.
function updateMissionBadge() {
  if (!state) return;
  const badge = el('menu-badge');
  const btn = el('menu-btn');
  const claimable = attentionCount();
  if (badge) {
    badge.hidden = claimable <= 0;
    badge.textContent = claimable > 0 ? String(claimable) : '';
  }
  if (btn) {
    btn.classList.toggle('has-reward', claimable > 0);
    btn.setAttribute('aria-label', claimable > 0
      ? '메뉴 — 받을 보상·확인할 일 ' + claimable + '개'
      : '메뉴');
  }
}

function claimAllRewards() {
  const total = { gold: 0, gems: 0, grain: 0, fame: 0, troops: 0 };
  let count = 0;
  const collect = (result) => {
    if (!result || !result.ok) return false;
    count += 1;
    for (const key of Object.keys(total)) {
      total[key] += result.reward && result.reward[key] ? result.reward[key] : 0;
    }
    return true;
  };
  for (const mission of dailyMissions(state)) collect(claimMission(state, mission.id));
  collect(claimMission(state, 'all'));
  for (const mission of weeklyMissions(state)) {
    collect(claimWeeklyMission(state, mission.id));
  }
  collect(claimWeeklyMission(state, 'all'));
  for (const goal of SEASON_GOALS) collect(claimSeasonGoal(state, goal.id));
  for (const achievement of ACHIEVEMENTS) {
    collect(claimAchievement(state, achievement.id));
  }
  return { count, reward: total };
}

function nextGoalHtml() {
  const claimable = totalClaimable();
  if (claimable > 0) {
    return '<button class="next-goal reward" data-action="claim-all-rewards">' +
      '🎁 받을 보상 ' + claimable + '개 · 모두 받기</button>';
  }
  if (availableTroops() < 100 && recruitQueueTotal() <= 0) {
    return '<p class="next-goal">다음 목표 · 아래에서 징병해 병력을 모으자</p>';
  }
  const unit = selectedUnit();
  const current = unitCurrentTroops(state, data, unit.id);
  if (current.total < unit.size && availableTroops() > 0) {
    const target = selectedCastleId
      ? data.fortresses.find((f) => f.id === selectedCastleId) : null;
    return '<p class="next-goal">다음 목표 · ' + unitLabel(unit) + ' 편성 ' +
      fmt(current.total) + '/' + fmt(unit.size) + '명' +
      (target ? ' · ' + target.name + directionParticle(target.name) + ' 증원' : '') + '</p>';
  }
  const nextRank = RANKS[state.rank + 1];
  if (nextRank && state.fame >= nextRank.fameCost) {
    return '<button class="next-goal reward" data-action="promote">' +
      '🎖 ' + nextRank.name + ' 승급 가능 · 지금 승급</button>';
  }
  const targetId = recommendedTargetId();
  const target = targetId ? data.fortresses.find((f) => f.id === targetId) : null;
  const status = endgameStatus(state, data);
  // 통일 직전 구간에서는 남은 성 수를 목표에 붙여 끝이 보이게 한다.
  const unificationNote = status.playerCastles >= 30 &&
      status.remainingCastles > 0
    ? ' · 👑 통일까지 ' + status.remainingCastles + '성' +
      (status.pressureIn > 0 && status.faction === state.playerFaction
        ? ' · 연합 견제까지 ' + status.pressureIn + '성' : '')
    : '';
  return '<p class="next-goal">다음 목표 · ' +
    (target ? target.name + ' 공략' : '내 성 방어와 병력 확충') +
    unificationNote +
    (nextRank ? ' · 다음 관직까지 명성 ' +
      fmt(Math.max(0, nextRank.fameCost - state.fame)) : '') + '</p>';
}

// 전쟁 결산·행동 이벤트를 배너·효과음·장비 드롭으로 바꾼다.
export function processEvents(events) {
  for (const event of events || []) {
    if (event.type === 'sound') playSound(event.name);
    if (event.type === 'banner') showBanner(event.text);
    if (event.type === 'celebrate') {
      celebrate(event.kind, event.text);
      playSound('fanfare');
      if (event.kind === 'capture') {
        // 첫 점령 직후에만 군주 만들기를 권유한다(행군 관람을 끊지 않게).
        setTimeout(() => maybePromptCharacterCreation(false), 1900);
      }
    }
    if (event.type === 'general-copy') {
      const reward = grantEventGeneralReward(state, data);
      if (reward) {
        showBanner('이벤트 보상 장수: ' + reward.general.name +
          (reward.duplicate ? ' 복사본 ×' + reward.copies : ' 등용'));
        playSound('sparkle');
      }
    }
    if (event.type === 'equipment-drop') {
      const drop = rollEquipmentDrop(state);
      if (drop.item) {
        pushHomeLog(state, '전리품으로 ' + drop.item.name +
          objectParticle(drop.item.name) + ' 얻었다' +
          (drop.duplicate ? ' (중복 보유 ×' + drop.copies + ')' : '') +
          '. 장수·장비 탭에서 장착하자.');
        showBanner('전리품: ' + RARITY_NAMES[drop.item.rarity] + ' ' +
          drop.item.name + (drop.duplicate ? ' ×' + drop.copies : ''));
        playSound('coin');
      } else if (drop.gold) {
        const goldText = fmt(drop.gold);
        pushHomeLog(state, '전리품을 팔아 금 ' + goldText +
          objectParticle(goldText) + ' 얻었다.');
        showBanner('전리품 판매: 금 +' + goldText);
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

// 징병 도시: 고정해 둔 성, 아니면 거점을 따른다. 풀이 많은 성으로
// 몰래 바뀌지 않으므로 어디서 징병하는지 항상 화면과 일치한다.
function recruitBaseCastle() {
  const id = recruitCastleId(state, data);
  return id ? data.fortresses.find((f) => f.id === id) : null;
}

// 징병 도시 후보: 거점·현재 징병 도시 + 풀이 많은 내 성 몇 곳.
function recruitCityChoices() {
  const owned = ownedCastleIds(state, data, state.playerFaction)
    .map((id) => data.fortresses.find((f) => f.id === id));
  const byPool = owned.slice().sort((a, b) =>
    state.war.castles[b.id].recruitPool - state.war.castles[a.id].recruitPool);
  const picked = [];
  const add = (f) => {
    if (f && !picked.some((x) => x.id === f.id)) picked.push(f);
  };
  add(homeFortress());
  add(recruitBaseCastle());
  for (const f of byPool) { if (picked.length >= 4) break; add(f); }
  return { choices: picked, best: byPool[0] || null };
}

function recruitTickRemaining() {
  const rt = state.recruitTick || { tick: -1, amount: 0 };
  return rt.tick === state.war.tickCount
    ? Math.max(0, RECRUIT_PER_TICK_CAP - rt.amount)
    : RECRUIT_PER_TICK_CAP;
}

// 전체 징병 대기열 잔량과 도착까지 걸리는 초 (기본 5명/초, 군주 통솔 보정)
function recruitQueueTotal() {
  return data.fortresses.reduce(
    (sum, f) => sum + (state.war.castles[f.id].recruitQueue || 0), 0);
}

// 대기열 충원 속도(틱당): 거점 25% 보너스와 성 태세 배율을 실제 결산과
// 같은 식으로 반영한다. 표시는 틱 단위(5초)로 올림해 실제 도착과 맞춘다.
function queuePerTickAt(castleId) {
  const castle = castleId ? state.war.castles[castleId] : null;
  const baseBonus = castleId && castleId === homeFortress().id
    ? BASE_QUEUE_BONUS : 1;
  const stanceMult = castle ? castleStanceOf(castle).queueMultiplier : 1;
  return Math.max(1, Math.floor(
    recruitQueuePerTick(state) * baseBonus * stanceMult));
}

function queueSeconds(queue, castleId) {
  if (!queue || queue <= 0) return 0;
  const id = castleId || (recruitBaseCastle() && recruitBaseCastle().id);
  return Math.ceil(queue / queuePerTickAt(id)) * TICK_SECONDS;
}

// 여러 성 대기열은 병렬로 충원되므로 전체 도착 시간은 가장 늦은 성 기준이다.
function recruitQueueSecondsTotal() {
  return data.fortresses.reduce((max, f) => Math.max(max,
    queueSeconds(state.war.castles[f.id].recruitQueue || 0, f.id)), 0);
}

function queueNoteHtml() {
  const queue = recruitQueueTotal();
  if (queue <= 0) return '';
  return '<span class="pool-chip queue-chip">대기열 ' + fmt(queue) + '명 · 약 ' +
    recruitQueueSecondsTotal() + '초</span>';
}

// 요청 인원만큼 징병할 때 실제 인원·비용·풀 사용·막힌 이유를 계산한다.
// 비용은 선택한 부대 병종 단가 기준이고, 병력은 거점 성 대기열로 들어가
// 순차 충원된다. 거점 풀에서 먼저, 부족하면 인접한 내 성 풀에서 군량을
// 내고 데려온다. 상한 판정은 보유 병력 + 대기열 합계로 한다.
function recruitPlan(requested) {
  const cap = troopCap(state);
  const queued = recruitQueueTotal();
  const reserve = reserveTroopsOf(state);
  // 예비 병력이 남아 있으면 그만큼 징병 공간이 줄어든다.
  const space = Math.max(0, cap - state.troops - reserve - queued);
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
  const poolAmount = Math.min(desired, poolHere + borrowPool);
  const troopType = selectedUnit().troopType;
  const costFor = (n) => n > 0
    ? Math.ceil(recruitCostGold(n, troopType) *
        (1 - RANKS[state.rank].recruitDiscount) *
        (1 - traitEffects(state).recruitDiscount)) : 0;
  const grainFor = (n) => Math.ceil(
    Math.max(0, n - poolHere) * BORROW_GRAIN_PER_TROOP);
  // 금·군량이 조금 모자라면 전부 막지 않고 감당 가능한 인원까지 줄인다.
  let amount = poolAmount;
  if (base && amount > 0 &&
      (state.gold < costFor(amount) || state.grain < grainFor(amount))) {
    let lo = 0;
    let hi = amount;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (state.gold >= costFor(mid) && state.grain >= grainFor(mid)) lo = mid;
      else hi = mid - 1;
    }
    amount = lo;
  }
  const borrowed = Math.max(0, amount - poolHere);
  const cost = costFor(amount);
  const grainCost = grainFor(amount);
  let reason = '';
  if (!base) reason = '보유한 성이 없음';
  else if (space <= 0) {
    reason = reserve > 0
      ? '예비 병력 ' + fmt(reserve) + '명 먼저 소모 — 징병 불가'
      : queued > 0 && state.troops < cap
        ? '대기열 충원 중 — 상한까지 예약됨'
        : '병력 상한 ' + fmt(cap) + '/' + fmt(cap);
  } else if (tickRemaining <= 0) reason = '이번 틱 상한 — 5초 뒤 가능';
  else if (poolHere + borrowPool <= 0) {
    reason = base.name + ' 풀 비었음 · ' + poolRegenText(base);
  } else if (amount <= 0 && state.gold < costFor(1)) {
    reason = '금 ' + fmt(Math.ceil(costFor(1) - state.gold)) + ' 부족';
  }
  else if (amount <= 0 && state.grain < grainFor(1)) {
    reason = '옆 도시 군량 ' + fmt(Math.ceil(grainFor(1) - state.grain)) + ' 부족';
  }
  let limitNote = '';
  if (!reason && amount < requested) {
    if (amount < poolAmount) limitNote = '금·군량만큼 ' + amount + '명만';
    else if (amount >= tickRemaining) limitNote = '틱 상한 ' + amount + '명만';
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
      ' · 약 ' + queueSeconds(
        (plan.base ? state.war.castles[plan.base.id].recruitQueue || 0 : 0) +
          plan.amount, plan.base && plan.base.id) + '초' +
      (plan.limitNote ? ' · ' + plan.limitNote : ''));
    return '<button class="primary recruit-btn" data-action="recruit" data-amount="' +
      requested + '"' + (disabled ? ' disabled' : '') + '>' + label +
      '<span class="btn-sub">' + sub + '</span></button>';
  }).join('') + '</div>';
}

function recruitCandidates() {
  // 자기 세력 등용 가능 장수 + 도감에 수집했지만 이번 판에 없는 장수(재등용).
  // 미보유 → 재등용 → 중복 순으로 보여준다.
  const rankOf = (g) => ownsGeneral(state, g.id) ? 2
    : collectedGeneral(state, g.id) ? 1 : 0;
  return data.generals
    .filter((g) => (g.faction === state.playerFaction &&
        (g.unlock === 'recruit' || isFortressGeneralUnlocked(state, g))) ||
      (collectedGeneral(state, g.id) && !ownsGeneral(state, g.id)))
    .sort((a, b) => Number(canAffordGeneral(b)) - Number(canAffordGeneral(a)) ||
      rankOf(a) - rankOf(b) ||
      (recruitCostFor(state, a).gold + recruitCostFor(state, a).fame * 5) -
      (recruitCostFor(state, b).gold + recruitCostFor(state, b).fame * 5));
}

function canAffordGeneral(g) {
  const cost = recruitCostFor(state, g);
  return state.gold >= cost.gold && state.fame >= cost.fame;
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
  const cheapestCost = recruitCostFor(state, cheapest);
  let sub;
  if (usable.length > 0) {
    const cost = recruitCostFor(state, usable[0]);
    sub = usable[0].name + ' 금 ' + fmt(cost.gold) +
      (cost.fame > 0 ? ' · 명성 ' + fmt(cost.fame) : '') +
      (cost.rejoin ? ' · 재등용' : '');
  } else {
    const lacks = [];
    if (state.gold < cheapestCost.gold) {
      lacks.push('금 ' + fmt(Math.ceil(cheapestCost.gold - state.gold)));
    }
    if (state.fame < cheapestCost.fame) {
      lacks.push('명성 ' + fmt(Math.ceil(cheapestCost.fame - state.fame)));
    }
    sub = cheapest.name + ' · ' + lacks.join(' · ') + ' 부족';
  }
  return '<button class="general-entry' + (usable.length > 0 ? ' ready' : '') +
    '" data-action="go-general">🎖 장수 확정 등용' +
    '<span class="btn-sub">' + usable.length + '명 가능(중복 포함) · ' +
    sub + '</span></button>';
}

// 추천 성은 선택 부대 출발지에서 실제로 행군 가능한 성만 고른다.
// 고립 영지 이웃처럼 닿을 수 없는 성을 추천하면 파견 불가 막다른 길이 된다.
function selectedUnitStationId() {
  const unit = selectedUnit();
  if (unit && state.war.castles[unit.station] &&
      state.war.castles[unit.station].owner === state.playerFaction) {
    return unit.station;
  }
  return homeFortress().id;
}

function canMarchFromStation(targetId) {
  const unit = selectedUnit();
  if (unitCastleId(state, data, unit.id) === targetId) return true;
  return Boolean(marchPlan(state, data, state.playerFaction,
    selectedUnitStationId(), targetId, unit.troopType, unit.formation));
}

function recommendedTargetId() {
  const reachable = reachableCastleIds(state, data, state.playerFaction);
  const target = state.war.factionTargets[state.playerFaction];
  if (target && reachable.includes(target) &&
      state.war.castles[target].owner !== state.playerFaction &&
      canMarchFromStation(target)) return target;
  let best = null;
  let bestDefense = Infinity;
  for (const id of reachable) {
    const castle = state.war.castles[id];
    if (castle.owner === state.playerFaction) continue;
    if (!canMarchFromStation(id)) continue;
    const defense = castleTotals(castle).defense;
    if (defense < bestDefense) { bestDefense = defense; best = id; }
  }
  return best;
}

// 선택 부대 출발지에서 목표 성까지 가는 길의 첫 적 성. 그 성을 차지하면
// 길이 열리고, 출발지에서 실제로 행군할 수 있다. 목표 자기 자신은 돌려주지
// 않아 "먼저 칠 성" 안내가 자기 자신을 가리키는 일이 없다.
function firstStepCastleId(targetId) {
  const station = selectedUnitStationId();
  if (station === targetId) return null;
  const prev = new Map([[station, null]]);
  const queue = [station];
  while (queue.length > 0) {
    const id = queue.shift();
    if (id === targetId) break;
    const fortress = data.fortresses.find((f) => f.id === id);
    if (!fortress) continue;
    for (const neighbor of fortress.neighbors) {
      if (!prev.has(neighbor)) { prev.set(neighbor, id); queue.push(neighbor); }
    }
  }
  if (!prev.has(targetId)) return null;
  const path = [];
  let cursor = targetId;
  while (cursor) { path.unshift(cursor); cursor = prev.get(cursor); }
  const firstEnemy = path.find((id) => id !== station &&
    state.war.castles[id].owner !== state.playerFaction);
  return firstEnemy && firstEnemy !== targetId ? firstEnemy : null;
}

function selectedReachableEnemy() {
  if (!selectedCastleId) return false;
  const castle = state.war.castles[selectedCastleId];
  if (!castle || castle.owner === state.playerFaction) return false;
  const unit = selectedUnit();
  const station = effectiveStation(state, data, unit);
  return Boolean(marchPlan(state, data, state.playerFaction, station,
    selectedCastleId, unit.troopType));
}

function guideSteps() {
  const ux = state.uxProgress || {};
  const dispatched = Boolean(ux.dispatched);
  if (!dispatched) {
    const unit = selectedUnit();
    const current = unitCurrentTroops(state, data, unit.id);
    const queued = Object.values(state.war.castles).reduce(
      (sum, castle) => sum + (castle.recruitQueue || 0), 0);
    const prepared = state.units.length >= 2 || current.total >= unit.size ||
      availableTroops() + queued + current.total >= unit.size;
    return [
      { label: '병력 준비', done: prepared, action: 'prepare' },
      { label: '공격할 성 선택',
        done: Boolean(ux.targetSelected) && selectedReachableEnemy() },
      { label: '병력 파견', done: false },
    ];
  }
  // 첫 파견 뒤에는 다음 동선을 안내한다: 전멸했으면 증원, 아니면 2부대.
  const wiped = state.units.some((unit) =>
    unitCurrentTroops(state, data, unit.id).total <= 0 &&
    !unitMarch(state, unit.id));
  if (wiped && availableTroops() > 0) {
    return [
      { label: '병력 파견', done: true },
      { label: '증원 계속 보내기', done: false, action: 'reinforce' },
      { label: '성 점령', done: (state.record.captures || 0) > 0 },
    ];
  }
  return [
    { label: '병력 파견', done: true },
    { label: '장수 등용해 2부대', done: state.units.length >= 2, action: 'general' },
    { label: '두 성 동시 공략', done: false },
  ];
}

function guideDone() {
  const ux = state.uxProgress || {};
  if (!ux.dispatched) return false;
  const wiped = state.units.some((unit) =>
    unitCurrentTroops(state, data, unit.id).total <= 0 &&
    !unitMarch(state, unit.id));
  if (state.units.length >= 2 && !wiped) return true;
  // 오래 플레이한 세이브에서는 첫 플레이 안내를 자동으로 거둔다.
  // 전멸 안내가 다시 필요하면 더보기 탭 튜토리얼 다시 보기로 확인한다.
  const stats = (state.meta && state.meta.stats) || {};
  const captures = Math.max(state.record.captures || 0, stats.captures || 0);
  const owned = ownedCastleIds(state, data, state.playerFaction).length;
  return captures >= 3 ||
    (stats.dispatch || 0) >= 10 ||
    state.rank >= 2 ||
    owned >= 10 ||
    (stats.peakCastles || 0) >= 10 ||
    (state.campaign && state.campaign.number > 1) ||
    (state.meta && state.meta.season && state.meta.season.number > 1);
}

function quickActionsHtml() {
  const cap = troopCap(state);
  const totals = playerTroopTotals(state, data);
  const urgent = availableTroops() < 100;
  const base = recruitBaseCastle(); // 징병 도시
  const home = homeFortress(); // 거점
  const followsBase = !state.recruitCastleId;
  const { choices, best } = recruitCityChoices();
  const poolHere = base ? Math.floor(state.war.castles[base.id].recruitPool) : 0;
  const plan300 = recruitPlan(300);
  const poolEmpty = base && plan300.poolHere + plan300.borrowPool <= 0;
  const cityBtn = (f) => {
    const pool = Math.floor(state.war.castles[f.id].recruitPool);
    const selected = base && f.id === base.id;
    return '<button class="recruit-city-btn' + (selected ? ' selected' : '') +
      '" data-action="set-recruit-city" data-castle="' + f.id + '">' +
      (f.id === home.id ? '🏠 ' : '') + f.name +
      '<span class="btn-sub">풀 ' + fmt(pool) + '/' + fmt(poolMaxFor(f)) +
      (f.id === home.id ? ' · 거점' : '') + '</span></button>';
  };
  return '<section class="card quick-actions compact' + (urgent ? ' urgent' : '') +
    '" id="quick-recruit">' +
    '<div class="quick-head"><strong>⚔️ 빠른 징병</strong>' +
    '<span class="muted">대기 ' + fmt(totals.waiting) + '/' + fmt(cap) +
    (totals.reserve > 0 ? ' · 예비 ' + fmt(totals.reserve) : '') + '</span>' +
    queueNoteHtml() +
    (availableTroops() <= 0
      ? '<span class="action-alert-inline">⚠ 병사 없음</span>' : '') +
    '<button class="help-toggle-btn' + (recruitHelpOpen ? ' open' : '') +
    '" data-action="toggle-recruit-help" aria-expanded="' +
    (recruitHelpOpen ? 'true' : 'false') + '" aria-label="징병 안내 ' +
    (recruitHelpOpen ? '접기' : '열기') + '">ⓘ</button>' +
    '</div>' +
    '<p class="base-recruit-line">🏠 거점 <strong>' + home.name +
    '</strong> · 🪖 징병 도시 <strong>' + (base ? base.name : '없음') +
    '</strong>' + (base
      ? ' 풀 ' + fmt(poolHere) + '/' + fmt(poolMaxFor(base)) +
        ' (' + poolRegenText(base) + ')' : '') +
    (followsBase ? ' · 거점을 따라감' : ' · 고정됨') + '</p>' +
    '<p class="flow-steps">① 여기서 징병 → ② 부대 탭에서 편성 확인 → ' +
    '③ 지도에서 성을 누르고 부대를 눌러 공격·수비·철수</p>' +
    (recruitHelpOpen
      ? '<p class="muted base-recruit-help">거점은 징병 기본 도시이고 ' +
        '풀 회복·대기열 충원이 25% 빠릅니다. 징병 도시는 풀 많은 성으로 따로 ' +
        '고정할 수 있습니다. 부족하면 인접한 내 성 풀에서 군량을 내고 데려옵니다.</p>'
      : '') +
    // 징병 도시 선택은 기본 접어 둔다. 현재 도시와 바꾸기 버튼만 보여
    // 징병 버튼이 화면 아래로 밀리지 않게 한다.
    '<div class="recruit-city-row">' +
    (recruitCitiesOpen
      ? '<button class="recruit-city-btn' + (followsBase ? ' selected' : '') +
        '" data-action="set-recruit-city" data-castle="">거점 따라가기' +
        '<span class="btn-sub">' + home.name + '에서 징병</span></button>' +
        choices.map(cityBtn).join('')
      : (base ? cityBtn(base) : '') +
        (best && base && best.id !== base.id
          ? cityBtn(best) : '')) +
    '<button class="recruit-city-btn city-toggle" data-action="toggle-recruit-cities" ' +
    'aria-expanded="' + (recruitCitiesOpen ? 'true' : 'false') + '">' +
    (recruitCitiesOpen ? '도시 접기' : '징병 도시 바꾸기') +
    '<span class="btn-sub">' + (recruitCitiesOpen
      ? '현재 도시만 보기' : '풀 많은 성으로 고정') + '</span></button></div>' +
    (poolEmpty
      ? '<p class="action-alert">⚠ ' + base.name + ' 징병 풀이 비었습니다 (' +
        poolRegenText(base) + ').' +
        (best && best.id !== base.id &&
          state.war.castles[best.id].recruitPool > 0
          ? ' 풀이 가장 많은 ' + best.name + directionParticle(best.name) +
            ' 바꾸면 바로 징병할 수 있습니다.</p>' +
            '<button class="primary" data-action="set-recruit-city" data-castle="' +
            best.id + '">징병 도시를 ' + best.name + directionParticle(best.name) +
            ' 바꾸기 (풀 ' +
            fmt(state.war.castles[best.id].recruitPool) + ')</button>'
          : ' 풀이 차오를 때까지 기다리거나 거점을 큰 성으로 옮기세요.</p>')
      : '') +
    recruitButtonsHtml() +
    nextGoalHtml() +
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
  return (unitIndex(unit) + 1) + '부대' +
    (record ? ' · ' + generalName(unit.generalKey, record) : '');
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
  return unitGenerals(state).filter(({ key }) => !used.has(key));
}

// 부대 위치 한 줄. 병력 숫자는 칩·목록이 따로 보여주므로 기본은 위치만 적고,
// withTroops를 켠 곳에서만 실제 병력을 붙인다(중복 표시 방지).
function unitStatusText(unit, withTroops) {
  const deployment = unitDeployment(state, data, unit.id);
  const march = deployment.march;
  const troopsNote = withTroops && deployment.kind !== 'station'
    ? ' · 실제 ' + fmt(deployment.troops) + '명' : '';
  const reinforceNote = deployment.reinforcing > 0
    ? ' · 충원 ' + fmt(deployment.reinforcing) + '명 오는 중' +
      (deployment.nextReinforcement
        ? ' (' + Math.max(0, (deployment.nextReinforcement.arriveAtTick -
            state.war.tickCount) * TICK_SECONDS) + '초)' : '')
    : '';
  if (march) {
    const target = data.fortresses.find((f) => f.id === march.to);
    if (march.phase === 'blocked') {
      return '⛔ ' + (march.blockedReason || '길이 끊겨 대기 중') + troopsNote;
    }
    if (march.phase === 'rally-wait') {
      const rally = data.fortresses.find((f) => f.id === march.rally);
      const wait = Math.max(0,
        (march.rallyDepartAtTick - state.war.tickCount) * TICK_SECONDS);
      return '📍 ' + (rally ? rally.name : '') + ' 집결 대기 · ' +
        (target ? target.name : '') + ' 출발까지 ' + wait + '초' + troopsNote;
    }
    const remain = Math.max(0,
      (march.arriveAtTick - state.war.tickCount) * TICK_SECONDS);
    const pathNames = march.path.map((id) => {
      const f = data.fortresses.find((x) => x.id === id);
      return f ? f.name : id;
    }).join('→');
    return '🧭 ' + pathNames + ' 행군 · 도착까지 ' + remain + '초' + troopsNote;
  }
  if (deployment.kind === 'attacking' || deployment.kind === 'defending') {
    const atFortress = data.fortresses.find((f) => f.id === deployment.castleId);
    return '📍 ' + (atFortress ? atFortress.name : '') + ' ' +
      (deployment.kind === 'defending' ? '방어 집결' : '공격 집결') +
      troopsNote + reinforceNote;
  }
  const station = data.fortresses.find((f) => f.id === deployment.station);
  const statusUnit = unit;
  const retrainNote = statusUnit && statusUnit.retrainingUntilTick &&
      state.war.tickCount < statusUnit.retrainingUntilTick
    ? ' · 🔁 병종 재훈련 ' +
      ((statusUnit.retrainingUntilTick - state.war.tickCount) * TICK_SECONDS) +
      '초 뒤 파견 가능' : '';
  return '📍 ' + (station ? station.name : '') + ' 대기' + retrainNote + reinforceNote;
}

function unitLocationsHtml() {
  const totals = playerTroopTotals(state, data);
  const home = homeFortress();
  const recruitCity = recruitBaseCastle();
  const cooldownTicks = Math.max(0,
    (state.baseMoveCooldownUntilTick || 0) - state.war.tickCount);
  const cooldownText = cooldownTicks > 0
    ? '이동 쿨다운 ' + Math.ceil(cooldownTicks * TICK_SECONDS / 60) + '분 남음'
    : '지금 이동 가능';
  const owned = ownedCastleIds(state, data, state.playerFaction)
    .map((id) => data.fortresses.find((f) => f.id === id))
    .sort((a, b) => (a.id === home.id ? -1 : b.id === home.id ? 1 : 0));
  const castleRows = owned.map((fortress) => {
    const castle = state.war.castles[fortress.id];
    const totalsAt = castleTotals(castle);
    const isHome = fortress.id === home.id;
    const isRecruit = recruitCity && fortress.id === recruitCity.id;
    const moveReason = isHome ? '현재 거점'
      : cooldownTicks > 0 ? cooldownText
      : state.gold < BASE_MOVE_COST_GOLD
        ? '금 ' + fmt(BASE_MOVE_COST_GOLD - state.gold) + ' 부족' : '';
    return '<div class="unit-location-row base-row' + (isHome ? ' home-castle' : '') + '">' +
      '<button class="base-row-main" data-action="select-castle" data-castle="' +
      fortress.id + '">' +
      '<span class="unit-location-main">' + (isHome ? '🏠 ' : '') +
      fortress.name + (isHome ? ' · 내 거점' : '') +
      (isRecruit ? ' · 🪖 징병 도시' : '') + '</span>' +
      '<span class="btn-sub">수비 ' + fmt(totalsAt.defense) +
      (totalsAt.attack > 0 ? ' · ⚔ 공격 ' + fmt(totalsAt.attack) : '') +
      ' · 징병 풀 ' + fmt(castle.recruitPool) + '/' +
      fmt(poolMaxFor(fortress)) + ' (' + poolRegenText(fortress) + ')</span></button>' +
      '<span class="base-row-actions">' +
      '<button data-action="move-base" data-castle="' + fortress.id + '"' +
      (moveReason ? ' disabled' : '') + '>🏠 거점으로 이동' +
      '<span class="btn-sub">' + (moveReason ||
        '금 ' + fmt(BASE_MOVE_COST_GOLD) + ' · 쿨다운 10분') + '</span></button>' +
      '<button data-action="set-recruit-city" data-castle="' + fortress.id + '"' +
      (isRecruit && state.recruitCastleId ? ' disabled' : '') +
      '>🪖 징병 도시로' +
      '<span class="btn-sub">' + (isRecruit
        ? (state.recruitCastleId ? '고정됨' : '거점을 따라감')
        : '풀 ' + fmt(castle.recruitPool) + '에서 징병') + '</span></button>' +
      '</span>' +
      '<span class="base-row-stances">' +
      Object.values(CASTLE_STANCES).map((st) =>
        '<button class="stance-mini-btn' +
        (castleStanceOf(castle).id === st.id ? ' selected' : '') +
        '" data-action="castle-stance" data-castle="' + fortress.id +
        '" data-stance="' + st.id + '"' +
        (castleStanceOf(castle).id === st.id ? ' disabled' : '') +
        ' title="' + st.desc + '">' + st.icon + ' ' + st.name + '</button>'
      ).join('') + '</span></div>';
  }).join('');
  const rows = state.units.map((unit) => {
    const troop = troopTypeById(data, unit.troopType);
    const current = unitCurrentTroops(state, data, unit.id);
    const actual = '현재 ' + fmt(current.total) + ' · 목표 ' + fmt(unit.size) +
      ' · 상한 ' + fmt(unitCapOf(unit)) + '명';
    return '<button class="unit-location-row' +
      (selectedUnit().id === unit.id ? ' selected' : '') +
      '" data-action="locate-unit" data-id="' + unit.id + '">' +
      '<span class="unit-location-main">' + troop.icon + ' ' + unitLabel(unit) +
      ' · ' + troop.name + ' · ' + actual + '</span>' +
      '<span class="btn-sub">' + unitStatusText(unit) + '</span></button>';
  }).join('');
  const stanceGroups = castleStanceGroups(state, data);
  const stancePresetHtml = '<div class="stance-preset-box">' +
    '<p class="stance-preset-head">🧭 성 태세 일괄 적용 · 전선 ' +
    stanceGroups.frontline.length + '곳 · 후방 ' +
    stanceGroups.interior.length + '곳</p>' +
    '<div class="stance-preset-grid">' +
    Object.entries(CASTLE_STANCE_PRESETS).map(([id, preset]) =>
      '<button class="' + (id === 'frontline' ? 'primary ' : '') +
      'stance-preset-btn" data-action="castle-stance-bulk" data-preset="' +
      id + '">' + preset.icon + ' ' + preset.name + '</button>').join('') +
    '</div></div>';
  return '<h2>🏠 거점·징병 도시</h2>' +
    '<p class="muted">내 거점은 <strong>' + home.name + '</strong>, 징병 도시는 <strong>' +
    (recruitCity ? recruitCity.name : '없음') + '</strong>' +
    (state.recruitCastleId ? ' (고정)' : ' (거점을 따라감)') + '입니다.</p>' +
    '<div class="base-explain">' +
    '<p><strong>거점</strong>은 징병 기본 도시입니다. 철수한 부대는 지금 머물던 성에 그대로 대기합니다. ' +
    '거점 성은 징병 풀 회복과 대기열 충원이 25% 빠릅니다.</p>' +
    '<p><strong>징병 도시</strong>는 실제로 풀을 써서 병사를 모으는 성입니다. ' +
    '거점과 다르게 고정할 수 있어, 풀 많은 후방 성에서 징병하면서 거점은 ' +
    '전선에 둘 수 있습니다.</p>' +
    '<p><strong>태세 일괄 적용</strong>은 전선(적 성 인접)과 후방을 나눠 한 번에 ' +
    '정리합니다. 성이 많아져도 하나씩 바꾸지 않아도 됩니다.</p>' +
    '<p><strong>거점을 전방·큰 성으로 옮기면</strong> 풀 상한이 크고 충원이 빠르며 ' +
    '철수 후 다시 나가기 가깝습니다. 대신 공격받기 쉬운 곳이면 거점을 잃어 ' +
    '징병 기본 도시가 후방으로 밀릴 수 있습니다. 이동은 금 ' +
    fmt(BASE_MOVE_COST_GOLD) + ', 쿨다운 10분입니다 (' + cooldownText + ').</p>' +
    '</div>' + stancePresetHtml +
    '<div class="unit-location-list">' + castleRows + '</div>' +
    '<h2>📍 내 부대 위치</h2>' +
    '<p class="troop-accounting">전체 병력 <strong>' + fmt(totals.total) +
    '명</strong> = 대기 ' + fmt(totals.waiting) +
    (totals.reserve > 0 ? ' + 예비 ' + fmt(totals.reserve) : '') +
    ' + 행군 ' + fmt(totals.marching) + ' + 집결 ' + fmt(totals.deployed) +
    '</p>' +
    '<p class="muted">부대를 누르면 지도에서 그 위치를 선택합니다. ' +
    '군주는 출정하지 않고 전체 부대를 지휘합니다.</p>' +
    '<div class="unit-location-list">' + rows + '</div>';
}

// 별 표시: ★★★☆☆ (채운 별이 현재 별 등급)
function starsText(stars) {
  const n = Math.min(GENERAL_MAX_STARS, Math.max(1, stars || 1));
  return '★'.repeat(n) + '☆'.repeat(GENERAL_MAX_STARS - n);
}

function starBadgeHtml(record) {
  if (!record) return '';
  return ' <span class="star-badge" title="별 등급">' +
    starsText(generalStars(record)) + '</span>';
}

// 상성 배지: 상대 주력 병종 기준으로 ▲유리/▼불리/—보통. 상대가 없으면 숨긴다.
function counterBadgeHtml(troopType, enemyMainType, skill, stars) {
  const badge = counterBadge(troopType, enemyMainType, skill, stars);
  if (!badge) return '';
  return '<span class="counter-badge ' + badge.cls + '">' + badge.label + '</span>';
}

// 이 성에서 내 부대가 상대할 주력 병종. 적 성이면 수비 주력, 내 성이면 공격 주력.
function opposingMainType(fortress, castle) {
  return castle.owner === state.playerFaction
    ? mainTroopType(castle.attackers, 0)
    : mainTroopType(castle.defenders, castle.garrison, fortress.garrisonType);
}

function selectedOpposingMainType() {
  const fortress = data.fortresses.find((f) => f.id === selectedCastleId);
  if (!fortress) return null;
  return opposingMainType(fortress, state.war.castles[fortress.id]);
}

function unitSizeControlsHtml(unit, compact) {
  const cap = unitCapOf(unit);
  const current = unitCurrentTroops(state, data, unit.id);
  const pct = Math.max(0, Math.min(100, Math.round((unit.size / cap) * 100)));
  return '<div class="unit-size-controls' + (compact ? ' compact' : '') + '">' +
    '<div class="unit-size-head"><span><strong>' + unitLabel(unit) +
    ' 편성 목표</strong> <span class="muted">현재 ' + fmt(current.total) +
    '명 · 상한 ' + fmt(cap) + '명</span></span>' +
    '<strong class="unit-size-value">' + fmt(unit.size) + '명</strong></div>' +
    '<input class="unit-size-range" type="range" min="100" max="' + cap +
    '" step="10" value="' + unit.size + '" data-unit-size-range="' + unit.id +
    '" aria-label="' + unitLabel(unit) + ' 편성 인원">' +
    '<div class="unit-size-buttons">' +
    '<button data-action="unit-size" data-delta="-100"' +
    (unit.size <= 100 ? ' disabled' : '') + '>-100</button>' +
    '<button data-action="unit-size" data-delta="-10"' +
    (unit.size <= 100 ? ' disabled' : '') + '>-10</button>' +
    '<span class="unit-size-pct">' + pct + '%</span>' +
    '<button data-action="unit-size" data-delta="10"' +
    (unit.size >= cap ? ' disabled' : '') + '>+10</button>' +
    '<button data-action="unit-size" data-delta="100"' +
    (unit.size >= cap ? ' disabled' : '') + '>+100</button>' +
    '<button data-action="unit-size-max"' +
    (unit.size >= cap ? ' disabled' : '') + '>최대</button></div>' +
    (current.total > unit.size
      ? '<p class="lack unit-size-note">현재 병력이 목표보다 ' +
        fmt(current.total - unit.size) + '명 많습니다. 추가 증원만 멈추고 기존 병력은 유지됩니다.</p>'
      : '<p class="muted unit-size-note">파견·증원은 이 목표 총원까지만 보냅니다.</p>') +
    '</div>';
}

// 개별 철수 버튼은 부대 상태와 무관하게 항상 같은 자리에 둔다.
// 대기 중이면 비활성 + 사유를 적어 "어디 갔지"가 되지 않게 한다.
function withdrawUnitButtonHtml(unit, compact) {
  const deployment = unitDeployment(state, data, unit.id);
  const current = unitCurrentTroops(state, data, unit.id);
  const active = current.total > 0;
  const marching = deployment.kind === 'march' || deployment.kind === 'blocked' ||
    deployment.kind === 'rally-wait';
  const label = marching ? '회군' : '철수';
  const sub = !active ? '대기 중 · 철수할 병력 없음'
    : deployment.kind === 'station'
      ? '증원 ' + fmt(current.reinforcing) + '명 회수'
      : fmt(current.total) + '명 · 머물던 성에 대기';
  return '<button class="withdraw-unit-btn' + (compact ? ' compact' : '') +
    '" data-action="withdraw-unit" data-castle="' + deployment.castleId +
    '" data-unit="' + unit.id + '"' + (active ? '' : ' disabled') +
    ' aria-label="' + unitLabel(unit) + ' ' + label + '">' +
    (compact ? '↩ ' + label : unitLabel(unit) + ' ' + label) +
    '<span class="btn-sub">' + sub + '</span></button>';
}

function withdrawAllButtonHtml() {
  const active = state.units.filter((unit) => {
    const d = unitDeployment(state, data, unit.id);
    return d.troops > 0 || d.reinforcing > 0 || unitMarch(state, unit.id);
  });
  const troops = active.reduce((sum, unit) =>
    sum + unitCurrentTroops(state, data, unit.id).total, 0);
  if (withdrawAllArmed && active.length > 0) {
    return '<button class="danger withdraw-all-btn" data-action="withdraw-all">' +
      '정말 일괄철수?' +
      '<span class="btn-sub">' + active.length + '부대 ' + fmt(troops) +
      '명 · 머물던 성에 대기 · 다시 누르면 실행</span></button>';
  }
  return '<button class="withdraw-all-btn" data-action="withdraw-all"' +
    (active.length > 0 ? '' : ' disabled') + '>↩ 일괄철수' +
    '<span class="btn-sub">' + (active.length > 0
      ? active.length + '부대 ' + fmt(troops) + '명 · 머물던 성에 대기'
      : '철수할 부대 없음') + '</span></button>';
}

function unitBarHtml() {
  const enemyMain = selectedOpposingMainType();
  const chips = state.units.map((unit) => {
    const troop = troopTypeById(data, unit.troopType);
    const record = findGeneralRecord(state, unit.generalKey);
    const current = unitCurrentTroops(state, data, unit.id);
    const cap = unitCapOf(unit);
    const pct = Math.max(0, Math.min(100,
      Math.round((current.total / Math.max(1, unit.size)) * 100)));
    return '<div class="unit-chip' + (selectedUnit().id === unit.id ? ' selected' : '') +
      '"><button class="unit-chip-main" data-action="select-unit" data-id="' +
      unit.id + '" aria-label="' + unitLabel(unit) + ' 선택만 하기">' +
      '<span class="unit-chip-title">' +
      recordPortraitHtml(record, 'portrait-chip') +
      '<span>' + troop.icon + ' ' + unitLabel(unit) + ' · ' + troop.name +
      ' · ' + formationOf(unit.formation).icon + formationOf(unit.formation).name +
      (record && generalStars(record) > 1
        ? ' <span class="star-badge">' + starsText(generalStars(record)) + '</span>'
        : '') + ' ' +
      counterBadgeHtml(unit.troopType, enemyMain,
        record ? generalSkill(record) : null,
        record ? generalStars(record) : 1) + '</span></span>' +
      '<span class="unit-chip-nums"><span>현재<strong>' + fmt(current.total) +
      '</strong></span><span>목표<strong>' + fmt(unit.size) +
      '</strong></span><span>상한<strong>' + fmt(cap) + '</strong></span></span>' +
      '<span class="unit-chip-gauge"><span style="width:' + pct + '%"></span></span>' +
      '<span class="btn-sub unit-chip-status">' + unitStatusText(unit) + '</span>' +
      '<span class="btn-sub condition-sub">🔥사기 ' + Math.round(unitMorale(unit)) +
      ' · 🎯훈련 ' + Math.round(unitTraining(unit)) + ' (' +
      factorText(unitConditionFactor(unit)) + ')</span></button>' +
      '<span class="unit-chip-side">' +
      '<button class="unit-chip-locate" data-action="locate-unit" data-id="' +
      unit.id + '" aria-label="' + unitLabel(unit) + ' 위치로 이동">📍' +
      '<span class="btn-sub">위치</span></button>' +
      withdrawUnitButtonHtml(unit, true) + '</span></div>';
  }).join('');
  const canAdd = state.units.length < 5 && freeGeneralKeys().length > 0;
  const addReason = state.units.length >= 5 ? '최대 5개'
    : freeGeneralKeys().length === 0 ? '장수 등용 필요' : '새 부대';
  const recoverable = state.units.some((unit) =>
    !unitBusyReason(state, data, unit.id) &&
    (unitMorale(unit) < UNIT_REST_MORALE_CAP || unitTraining(unit) < 100));
  const unit = selectedUnit();
  return '<section class="card unit-bar">' +
    '<div class="unit-bar-head"><strong>🪖 부대 현황</strong>' +
    '<span class="muted">' + unitLabel(unit) + ' 선택 중 · 칩 선택 · 📍 위치 · ↩ 철수</span>' +
    withdrawAllButtonHtml() + '</div>' +
    '<div class="unit-row">' + chips +
    '<button class="unit-chip add" data-action="add-unit"' + (canAdd ? '' : ' disabled') +
    '>+ 부대<span class="btn-sub">' + addReason + ' (' + state.units.length + '/5)</span></button>' +
    '<button class="unit-chip edit" data-action="go-unit-formation">' +
    '⚙ 편성<span class="btn-sub">장수·병종·진형·인원 조정</span></button>' +
    '<button class="unit-chip recover" data-action="recover-all-units"' +
    (recoverable ? '' : ' disabled') +
    '>😴 일괄 회복<span class="btn-sub">' +
    (recoverable ? '대기 부대 휴식·훈련' : '회복할 대기 부대 없음') +
    '</span></button>' +
    '</div></section>';
}

// 선택 부대의 사기·훈련도 게이지와 훈련/휴식 행동.
function conditionPanelHtml(unit) {
  const morale = Math.round(unitMorale(unit));
  const training = Math.round(unitTraining(unit));
  const tick = state.war.tickCount;
  const busy = unitBusyReason(state, data, unit.id);
  const busyReason = busy ? busy + '에는 불가 — 철수·회군 먼저' : '';
  const trainCooldown = Math.max(0, (unit.nextTrainTick || 0) - tick) * TICK_SECONDS;
  const restCooldown = Math.max(0, (unit.nextRestTick || 0) - tick) * TICK_SECONDS;
  const trainReason = busyReason || (training >= 100 ? '훈련도 최고'
    : trainCooldown > 0 ? trainCooldown + '초 뒤 가능'
    : state.gold < UNIT_TRAIN_COST_GOLD ? '금 부족' : '');
  const restReason = busyReason || (morale >= UNIT_REST_MORALE_CAP ? '사기 이미 높음'
    : restCooldown > 0 ? restCooldown + '초 뒤 가능' : '');
  const streak = (unit.winStreak || 0) > 1 ? ' · 🔥' + unit.winStreak + '연승 중'
    : (unit.lossStreak || 0) > 1 ? ' · 💧' + unit.lossStreak + '연패 중' : '';
  return '<div class="condition-panel">' +
    '<p class="condition-line"><span>사기 <strong>' + morale + '</strong> ' +
    moraleLabel(morale) + '</span><span>훈련도 <strong>' + training +
    '</strong> ' + trainingLabel(training) + '</span>' +
    '<span>전투력 보정 <strong>' + factorText(unitConditionFactor(unit)) +
    '</strong></span></p>' +
    '<div class="gauge slim"><div class="gauge-fill morale" style="width:' +
    morale + '%"></div></div>' +
    '<div class="gauge slim"><div class="gauge-fill training" style="width:' +
    training + '%"></div></div>' +
    '<p class="muted">연승하면 사기가 오르고, 전멸·긴 행군·연속 전투로 떨어진다. ' +
    '쉬면 기본값(60) 쪽으로 회복한다' + streak + '.</p>' +
    '<div class="dispatch-row condition-actions">' +
    '<button data-action="train-unit" data-unit="' + unit.id + '"' +
    (trainReason ? ' disabled' : '') + '>🎯 훈련하기' +
    '<span class="btn-sub">' + (trainReason ||
      '훈련도 +' + UNIT_TRAIN_GAIN + ' · 금 ' + UNIT_TRAIN_COST_GOLD) +
    '</span></button>' +
    '<button data-action="rest-unit" data-unit="' + unit.id + '"' +
    (restReason ? ' disabled' : '') + '>😴 휴식하기' +
    '<span class="btn-sub">' + (restReason ||
      '사기 +' + UNIT_REST_MORALE_GAIN + ' · 무료') +
    '</span></button></div></div>';
}

function unitSheetHtml() {
  const unit = selectedUnit();
  const record = findGeneralRecord(state, unit.generalKey);
  const busyText = unitBusyReason(state, data, unit.id);
  const busy = Boolean(busyText);
  const generalOptions = unitGenerals(state).map(({ key, record: r }) => {
    const inOther = state.units.some((u) => u.id !== unit.id && u.generalKey === key);
    return '<button class="general-chip' + (unit.generalKey === key ? ' selected' : '') +
      '" data-action="unit-general" data-key="' + key + '"' +
      (inOther || busy ? ' disabled' : '') +
      '>' + recordPortraitHtml(r, 'portrait-chip') +
      escapeHtml(generalName(key, r)) +
      ((r.copies || 1) > 1 ? ' ×' + r.copies : '') +
      '<span class="btn-sub">' +
      (busy ? busyText + ' · 변경 불가'
        : inOther ? '다른 부대 소속'
        : '통솔 ' + generalEffectiveStats(state, key).leadership) +
      '</span></button>';
  }).join('');
  const retraining = unit.retrainingUntilTick &&
    state.war.tickCount < unit.retrainingUntilTick;
  const retrainSeconds = retraining
    ? (unit.retrainingUntilTick - state.war.tickCount) * TICK_SECONDS : 0;
  const typeOptions = data.troopTypes.map((t) => {
    const plan = unit.troopType === t.id ? null
      : troopConversionPlan(state, unit, t.id, unitCapOf(unit));
    const lack = plan && plan.ok && state.gold < plan.cost;
    return '<button class="general-chip' + (unit.troopType === t.id ? ' selected' : '') +
    '" data-action="unit-type" data-type="' + t.id + '"' +
    (unit.troopType === t.id || busy || retraining || lack ? ' disabled' : '') +
    '>' + t.icon + ' ' + t.name +
    '<span class="btn-sub">' + (unit.troopType === t.id ? '현재 병종 · '
      : busy ? busyText + ' · 변경 불가 · '
      : retraining ? '재훈련 ' + retrainSeconds + '초 남음 · '
      : plan && plan.ok ? '상한 ' + fmt(plan.costSize) + '명 기준 전환 금 ' +
        fmt(plan.cost) + ' · 재훈련 ' +
        (plan.retrainTicks * TICK_SECONDS) + '초' +
        (lack ? ' · 금 부족' : '') + ' · ' : '') +
    '단가 ×' + t.costFactor + ' · 전투력 ' + t.powerFactor +
    ' · 기본 행군 ' + t.marchSeconds + '초/칸</span></button>';
  }).join('');
  const formationOptions = Object.values(FORMATIONS).map((f) =>
    '<button class="general-chip' +
    ((unit.formation || 'balanced') === f.id ? ' selected' : '') +
    '" data-action="unit-formation" data-formation="' + f.id + '"' +
    (busy ? ' disabled' : '') + '>' + f.icon + ' ' + f.name +
    '<span class="btn-sub">' +
    (busy ? busyText + ' · 변경 불가 · ' : '') + f.desc + '</span></button>').join('');
  const current = unitCurrentTroops(state, data, unit.id);
  const troop = troopTypeById(data, unit.troopType);
  return '<h2>부대 편성 (최대 5개)</h2>' +
    '<p class="muted">부대를 고르고 장수·병종·진형·편성 병력을 정하세요. 지도에서 성을 누른 뒤 ' +
    '이 부대를 파견합니다. 장수 한 명은 한 부대만 맡고, 군주는 출정하지 않습니다.</p>' +
    '<div class="unit-summary">' +
    '<strong>' + troop.icon + ' ' + unitLabel(unit) + ' · ' + troop.name + '</strong>' +
    '<span class="unit-chip-nums"><span>현재<strong>' + fmt(current.total) +
    '</strong></span><span>목표<strong>' + fmt(unit.size) +
    '</strong></span><span>상한<strong>' + fmt(unitCapOf(unit)) +
    '</strong></span></span>' +
    '<span class="btn-sub">' + unitStatusText(unit) + '</span></div>' +
    '<p class="contingent-title">🎚 편성 인원 조정</p>' +
    unitSizeControlsHtml(unit, false) +
    '<div class="unit-row sheet-units">' + state.units.map((u) =>
      '<button class="unit-chip' + (u.id === unit.id ? ' selected' : '') +
      '" data-action="select-unit" data-id="' + u.id + '">' + unitLabel(u) +
      '<span class="btn-sub">' + unitStatusText(u) + ' · 🔥' +
      Math.round(unitMorale(u)) + ' 🎯' + Math.round(unitTraining(u)) +
      '</span></button>').join('') + '</div>' +
    '<p class="contingent-title">' + unitLabel(unit) + ' · 버프 +' +
    Math.round(buffWithCondition(unitBuff(unit), unitConditionFactor(unit)) * 100) +
    '% (컨디션 보정 ' + factorText(unitConditionFactor(unit)) + ' 포함) · ' +
    unitStatusText(unit) + '</p>' +
    conditionPanelHtml(unit) +
    '<p class="muted">장수 장비: ' + generalEquipmentSummary(unit.generalKey) +
    ' (장착은 장수·장비 탭 장비 구역에서)</p>' +
    '<p class="muted">징병 단가는 선택한 부대 병종 기준이다. 병종을 바꾸면 편성 ' +
    '부대 상한 기준 단가 차액과 재훈련 시간이 들고, 재훈련 중에는 파견할 수 없다. ' +
    '비싼 병종은 같은 병력으로 세게 치고, 기병은 기본 한 칸을 10초에 간다(나머지 15초).' +
    (state.character
      ? ' 군주 무력으로 전체 부대 전투력 ' +
        pctText(rulerEffects(state).powerBonusPct) + '가 적용된다.'
      : '') + '</p>' +
    '<p class="contingent-title">장수</p><div class="general-chips">' + generalOptions + '</div>' +
    (freeGeneralKeys().length === 0 && state.units.length < 5
      ? '<p class="lack">새 부대를 만들려면 장수를 먼저 등용해야 합니다.</p>' +
        generalRecruitEntryHtml() : '') +
    '<p class="contingent-title">병종 (상성: 馬 기병 ▶ 弓 궁병 ▶ 扇 책사 ▶ 劍 보병 ▶ 馬 기병)</p>' +
    '<div class="general-chips">' + typeOptions + '</div>' +
    '<p class="contingent-title">진형 (출정 전에 고른다)</p>' +
    '<div class="general-chips formation-chips">' + formationOptions + '</div>' +
    '<p class="muted">편성 상한은 관직·장수 통솔 ' +
    generalEffectiveStats(state, unit.generalKey).leadership +
    ' 기준입니다. 파견 병력은 보유 ' + fmt(availableTroops()) +
    '명에서 차감됩니다.</p>' +
    '<div class="dispatch-row">' +
    withdrawUnitButtonHtml(unit, false) +
    '<button class="danger" data-action="remove-unit"' +
    (state.units.length <= 1 || busy ? ' disabled' : '') + '>부대 해산' +
    '<span class="btn-sub">' +
    (state.units.length <= 1 ? '마지막 부대' : busy ? busyText + ' · 철수·회군 먼저' : '편성 해제') +
    '</span></button></div>' +
    (record && generalSkill(record)
      ? '<p class="muted">특기 ' + SKILLS[generalSkill(record)].name + ' — ' +
        SKILLS[generalSkill(record)].desc + '</p>' : '');
}


function unitsHtml() {
  if (!state.units.some((u) => u.id === selectedUnitId)) {
    selectedUnitId = state.units[0].id;
  }
  return '<section class="card units-intro"><div class="card-head">' +
    '<span class="card-icon">🪖</span><h2>부대</h2>' +
    '<span class="muted">편성은 여기서만 관리</span></div>' +
    '<p class="muted">장수·병종·진형·목표 수량은 이 탭에서만 바꿉니다. ' +
    '지도에서는 성을 누른 뒤 부대를 눌러 공격·수비로 보내거나, ' +
    '나가 있는 부대를 철수시킵니다.</p></section>' +
    unitBarHtml() +
    '<section class="card unit-formation-card" id="unit-formation">' +
    unitSheetHtml() + '</section>';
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
  const isHome = fortress.id === playerHomeCastleId(state, data);
  const weeklyEvent = state.war.event;
  const isEventCastle = weeklyEvent && !weeklyEvent.completed &&
    weeklyEvent.castleId === fortress.id;
  const eventDefinition = isEventCastle
    ? weeklyEventDefinition(weeklyEvent.id) : null;
  const unitBadges = state.units.filter((unit) => {
    const deployment = unitDeployment(state, data, unit.id);
    return deployment.castleId === fortress.id && deployment.kind !== 'march' &&
      deployment.kind !== 'blocked' && deployment.kind !== 'rally-wait';
  }).map((unit) => {
    const deployment = unitDeployment(state, data, unit.id);
    const label = (unitIndex(unit) + 1) + '부대' +
      (deployment.kind === 'station' ? ' 대기' : ' ' + fmt(deployment.troops));
    return '<span class="castle-unit-badge">' + label + '</span>';
  }).join('');
  const edgeCls =
    (fortress.x <= 10 ? ' edge-left' : fortress.x >= 88 ? ' edge-right' : '') +
    (fortress.y <= 13 ? ' edge-top' : fortress.y >= 87 ? ' edge-bottom' : '');
  return (
    '<button class="castle-node' + (selected ? ' selected' : '') +
    (underAttack ? ' under-attack' : '') + (mine ? ' mine' : '') +
    (owned ? ' owned' : '') + (isTarget ? ' target' : '') +
    (isHome ? ' home-castle' : '') + (isEventCastle ? ' event-castle' : '') +
    edgeCls +
    '" data-action="select-castle" data-castle="' + fortress.id +
    '" style="left:' + fortress.x + '%;top:' + fortress.y + '%" ' +
    'aria-label="' + fortress.name + ' ' + info.name + '군' +
    (isHome ? ' 내 거점' : '') +
    (isEventCastle ? ' 주간 이벤트 ' + eventDefinition.name : '') + '">' +
    (isHome ? '<span class="home-badge">🏠 거점</span>' : '') +
    '<span class="castle-flag" style="background:' + info.color + '">' + info.flag + '</span>' +
    '<span class="castle-short">' + fortress.name.slice(0, 1) + '</span>' +
    '<span class="castle-name">' + (isHome ? '🏠' : '') + fortress.name +
    (isTarget ? '🎯' : '') + '</span>' +
    (underAttack ? '<span class="battle-badge">⚔</span>' : '') +
    (isEventCastle ? '<span class="event-badge">' + eventDefinition.icon + '</span>' : '') +
    (unitBadges ? '<span class="castle-unit-badges">' + unitBadges + '</span>' : '') +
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
  const aiMarches = (state.war.aiMarches || []).filter((march) =>
    march.faction === state.playerFaction || march.to === selectedCastleId ||
    (state.war.castles[march.to] &&
      state.war.castles[march.to].owner === state.playerFaction));
  const marches = (state.war.marches || []).concat(aiMarches);
  if (marches.length === 0) return '';
  let lines = '';
  for (const march of marches) {
    const points = march.path
      .map((id) => data.fortresses.find((f) => f.id === id))
      .filter(Boolean)
      .map((f) => f.x + ',' + f.y)
      .join(' ');
    const cls = march.ai
      ? (march.faction === state.playerFaction ? 'ally' : 'enemy') : 'mine';
    if (points) {
      lines += '<polyline class="' + cls + '" points="' + points + '" />';
    }
  }
  let html = '<svg class="march-paths" viewBox="0 0 100 100" ' +
    'preserveAspectRatio="none" aria-hidden="true">' + lines + '</svg>';
  const rallyGroups = new Map();
  const placedLabels = [];
  // 지도 가장자리 넘침 방지: 좌우 끝에서는 안쪽으로 정렬하고, 상단에서는 아래로
  // 펼치며, 가까운 라벨이 겹치면 세로 오프셋(--stagger)을 준다.
  const placeOverlay = (pt) => {
    const x = Math.max(2, Math.min(98, pt.x));
    const y = Math.max(6, Math.min(94, pt.y));
    const hCls = x <= 24 ? ' align-left' : x >= 76 ? ' align-right' : '';
    const vCls = y <= 24 ? ' flip-down' : '';
    let stagger = 0;
    for (const prev of placedLabels) {
      if (Math.abs(prev.x - x) < 18 && Math.abs(prev.y - y) < 14) {
        stagger += 1;
      }
    }
    placedLabels.push({ x, y });
    const cappedStagger = Math.min(3, stagger);
    return {
      cls: hCls + vCls,
      style: 'left:' + x + '%;top:' + y + '%;--stagger:' + cappedStagger,
    };
  };
  for (const march of marches) {
    const point = marchProgressPoint(march);
    if (!point) continue;
    const remainSeconds = Math.max(0,
      (march.arriveAtTick - state.war.tickCount) * TICK_SECONDS);
    const troop = troopTypeById(data, march.troopType);
    const targetFortress = data.fortresses.find((f) => f.id === march.to);
    const enemyMain = targetFortress
      ? opposingMainType(targetFortress, state.war.castles[march.to]) : null;
    if (march.phase === 'rally-wait') {
      const key = march.rally + '|' + march.to;
      const group = rallyGroups.get(key) ||
        { point, units: 0, troops: 0, depart: march.rallyDepartAtTick, icons: [], labels: [] };
      group.units += 1;
      group.troops += march.troops;
      group.icons.push(troop.icon);
      group.labels.push(aiMarchLabel(march) + ' ' + fmt(march.troops) + '명');
      group.depart = Math.max(group.depart, march.rallyDepartAtTick);
      rallyGroups.set(key, group);
    } else {
      const blocked = march.phase === 'blocked';
      const sideCls = march.ai
        ? (march.faction === state.playerFaction ? ' ally' : ' enemy') : ' mine';
      const sideLabel = march.ai
        ? (march.faction === state.playerFaction ? '아군 ' : '적군 ') : '';
      const pos = placeOverlay(point);
      html += '<span class="march-dot' + sideCls + (blocked ? ' blocked' : '') +
        pos.cls + '" style="' + pos.style +
        '" title="' + escapeHtml(sideLabel + aiMarchLabel(march) + ' ' +
          fmt(march.troops) + '명 · ' +
          (blocked ? march.blockedReason : '도착까지 ' + remainSeconds + '초')) +
        '"><span class="march-dot-icon">' +
        troop.icon + counterBadgeHtml(march.troopType, enemyMain, march.skill, march.stars) +
        '</span><small>' + sideLabel + escapeHtml(aiMarchLabel(march)) +
        (march.kind === 'reinforce' ? ' 증원' : '') + ' · ' +
        fmt(march.troops) +
        '명</small><small>' + (blocked
          ? '⛔ 길 끊김' + (march.ai ? '' : ' · 회군 가능')
          : '→ ' + (targetFortress ? targetFortress.name : '') + ' ' +
            remainSeconds + '초') + '</small></span>';
    }
  }
  for (const group of rallyGroups.values()) {
    const waitSeconds = Math.max(0,
      (group.depart - state.war.tickCount) * TICK_SECONDS);
    const pos = placeOverlay(group.point);
    const summary = group.units > 1
      ? group.units + '부대 ' + fmt(group.troops) + '명'
      : group.labels[0];
    html += '<span class="rally-label' + pos.cls + '" style="' + pos.style +
      '" title="' + escapeHtml('집결 대기 ' + group.labels.join(' · ') +
        ' · 출발까지 ' + waitSeconds + '초') +
      '">📍 집결 ' + group.icons.join('') + ' ' +
      escapeHtml(summary) + ' · ' + waitSeconds + '초</span>';
  }
  return html;
}

function generalSkill(record) {
  if (!record) return null;
  if (record.id === CHARACTER_KEY) return null; // 군주는 특기로 출정하지 않는다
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

function aiMemberById(memberId) {
  return data.members.find((member) => member.id === memberId) || null;
}

function aiMemberLabel(memberId) {
  const member = aiMemberById(memberId);
  if (!member) return null;
  const saved = state.war.members ? state.war.members[member.id] : null;
  return 'AI 유저 ' + aiDisplayName(member) + ' · ' +
    RANKS[aiEffectiveRank(member, saved)].name;
}

function aiMarchLabel(march) {
  const member = march && march.memberId ? aiMemberById(march.memberId) : null;
  return member ? aiDisplayName(member) + ' 부대' : march.name;
}

function contingentListHtml(title, contingents, enemyMainType) {
  if (contingents.length === 0) return '';
  let html = '<p class="contingent-title">' + title + '</p><ul class="contingent-list">';
  for (const c of contingents) {
    const troop = troopTypeById(data, c.troopType);
    const unit = String(c.memberId).startsWith('unit:')
      ? state.units.find((u) => u.id === String(c.memberId).slice(5)) : null;
    const record = unit ? findGeneralRecord(state, unit.generalKey) : null;
    const aiLabel = aiMemberLabel(c.memberId);
    html += '<li class="' + (isPlayerContingent(c) ? 'mine' : '') + '">' +
      recordPortraitHtml(record, 'portrait-mini') +
      troop.icon + ' ' + escapeHtml(aiLabel || c.name) + ' · ' +
      fmt(c.troops) + '명 ' +
      counterBadgeHtml(c.troopType, enemyMainType, c.skill, c.stars) +
      (c.buff > 0 ? ' <span class="muted">버프 +' + Math.round(c.buff * 100) + '%</span>' : '') +
      '</li>';
  }
  return html + '</ul>';
}

// 성 패널 한 줄: 상성·버프·병종 배율을 반영한 예상 전투력.
// 판정은 지금 집결한 병력만이 아니라 보낼 병력과 합류 중인 내 행군·아군
// 증원까지 포함한 예상치로 한다. "내 공격 0 vs 수비 700"처럼 보내면 안 되는
// 것으로 읽히지 않게, 지금 집결분과 추가분을 나눠 적는다.
function expectedPowerHtml(fortress, castle, unit, dispatchAmount, canDispatch) {
  const defending = castle.owner === state.playerFaction;
  const side = defending ? castle.defenders : castle.attackers;
  const mine = side.filter(isPlayerContingent);
  const allies = side.filter(
    (c) => c.faction === state.playerFaction && !isPlayerContingent(c));
  const myMarches = (state.war.marches || [])
    .filter((m) => m.to === fortress.id);
  const allyMarches = (state.war.aiMarches || [])
    .filter((m) => m.to === fortress.id && m.faction === state.playerFaction);
  const enemyMarches = (state.war.aiMarches || [])
    .filter((m) => m.to === fortress.id && m.faction !== state.playerFaction);
  const incomingMine = myMarches.reduce((sum, m) => sum + m.troops, 0);
  const incomingAlly = allyMarches.reduce((sum, m) => sum + m.troops, 0);
  const incomingEnemy = enemyMarches.reduce((sum, m) => sum + m.troops, 0);
  const plannedTroops = canDispatch && dispatchAmount > 0 ? dispatchAmount : 0;
  const atkMain = defending
    ? mainTroopType(castle.attackers, 0)
    : mainTroopType(side.concat(plannedTroops > 0
        ? [{ troopType: unit.troopType, troops: plannedTroops }] : []), 0);
  const defMain = defending
    ? mainTroopType(side.concat(plannedTroops > 0
        ? [{ troopType: unit.troopType, troops: plannedTroops }] : []),
        castle.garrison, fortress.garrisonType)
    : mainTroopType(castle.defenders, castle.garrison, fortress.garrisonType);
  const enemyMain = defending ? atkMain : defMain;
  const wall = defending ? 1 : wallFactorFor(castle) * terrainWallMultiplier(fortress.id);
  const effects = rulerEffects(state);
  const traits = traitEffects(state);
  const sideName = defending ? 'defense' : 'attack';
  const stanceMult = defending ? castleStanceOf(castle).defenseMultiplier : 1;
  const playerSideMult = (defending
    ? traits.defensePowerMultiplier : traits.attackPowerMultiplier) *
    ambushPowerMultiplier(state, fortress.id) *
    (defending ? 1 : diplomacyAttackMultiplier(state, castle.owner));
  const powerOf = (troops, troopType, buff, skill, stars, formation, isPlayer) =>
    effectivePower(troops, troopType, buff, enemyMain, skill, stars,
      formationMultiplier(formation, sideName)) * wall * stanceMult *
      terrainTroopMultiplier(fortress.id, troopType) *
      (isPlayer ? playerSideMult : 1);
  const myPower = mine.reduce((sum, c) =>
    sum + powerOf(c.troops, c.troopType, c.buff, c.skill, c.stars,
      c.formation, true), 0) * effects.powerMultiplier;
  const allyPower = allies.reduce((sum, c) =>
    sum + powerOf(c.troops, c.troopType, c.buff, c.skill, c.stars,
      c.formation, false), 0);
  const record = findGeneralRecord(state, unit.generalKey);
  const plannedSkill = record ? generalSkill(record) : null;
  const plannedStars = record ? generalStars(record) : 1;
  let plannedBaseBuff = unitBuff(unit);
  const starExtra = 0.01 * (Math.min(5, Math.max(1, plannedStars)) - 1);
  if (plannedSkill === 'charge' && !defending) plannedBaseBuff += 0.06 + starExtra;
  if (plannedSkill === 'bulwark' && defending) plannedBaseBuff += 0.08 + starExtra;
  const plannedPower = plannedTroops > 0
    ? powerOf(plannedTroops, unit.troopType,
        buffWithCondition(plannedBaseBuff, unitConditionFactor(unit)),
        plannedSkill, plannedStars, unit.formation, true) *
      effects.powerMultiplier
    : 0;
  const incomingMinePower = myMarches.reduce((sum, m) =>
    sum + powerOf(m.troops, m.troopType, m.buff, m.skill, m.stars,
      m.formation, true), 0) * effects.powerMultiplier;
  const incomingAllyPower = allyMarches.reduce((sum, m) =>
    sum + powerOf(m.troops, m.troopType, m.buff, m.skill, m.stars,
      m.formation, false), 0);
  const enemySideName = defending ? 'attack' : 'defense';
  const enemyMultiplierFor = (c) => rulerPowerMultiplierFor(state, c) *
    terrainTroopMultiplier(fortress.id, c.troopType) *
    (isPlayerContingent(c)
      ? (defending ? traits.attackPowerMultiplier
        : traits.defensePowerMultiplier) *
        ambushPowerMultiplier(state, fortress.id)
      : 1);
  let enemyPower = defending
    ? contingentsPower(castle.attackers, 0, null, defMain, {
        side: 'attack',
        powerMultiplierFor: enemyMultiplierFor,
      }) * wallFactorFor(castle) * terrainWallMultiplier(fortress.id)
    : contingentsPower(castle.defenders, castle.garrison,
        fortress.garrisonType, atkMain, {
          side: 'defense',
          powerMultiplierFor: enemyMultiplierFor,
          garrisonMultiplier: difficultyProfile(state).garrisonPowerMultiplier *
            terrainTroopMultiplier(fortress.id, fortress.garrisonType),
        }) * castleStanceOf(castle).defenseMultiplier;
  const incomingEnemyPower = enemyMarches.reduce((sum, m) =>
    sum + effectivePower(m.troops, m.troopType, m.buff,
      defending ? defMain : atkMain, m.skill, m.stars,
      formationMultiplier(m.formation, enemySideName)) *
      terrainTroopMultiplier(fortress.id, m.troopType) *
      (defending ? wallFactorFor(castle) * terrainWallMultiplier(fortress.id)
        : castleStanceOf(castle).defenseMultiplier), 0);
  enemyPower += incomingEnemyPower;
  const currentPower = myPower + allyPower;
  const projectedPower = currentPower + plannedPower + incomingMinePower +
    incomingAllyPower;
  const verdict = powerVerdict(projectedPower, enemyPower);
  const verdictCls = verdict === '유리' ? 'good' : verdict === '불리' ? 'bad' : 'neutral';
  const myTroop = troopTypeById(data, unit.troopType);
  const enemyTroop = enemyMain ? troopTypeById(data, enemyMain) : null;
  const joinNotes = [];
  if (plannedTroops > 0) joinNotes.push('보낼 ' + fmt(plannedTroops) + '명 포함');
  if (incomingMine > 0) {
    joinNotes.push('내 행군·증원 ' + fmt(incomingMine) + '명 합류 중');
  }
  if (incomingAlly > 0) joinNotes.push('아군 ' + fmt(incomingAlly) + '명 합류 중');
  if (incomingEnemy > 0) {
    joinNotes.push('적 증원 ' + fmt(incomingEnemy) + '명 포함');
  }
  let text;
  if (defending && enemyPower <= 0) {
    text = '🛡 예상 수비 전투력 <strong>' + fmt(projectedPower) + '</strong>' +
      (joinNotes.length > 0
        ? ' <span class="muted">(' + joinNotes.join(' · ') + ')</span>' : '') +
      ' · 공격 없음';
  } else {
    text = '⚖ 예상 전투력 ' + (defending ? '내 수비 ' : '내 공격 ') +
      '<strong>' + fmt(projectedPower) + '</strong>' +
      ' <span class="muted">(지금 집결 ' + fmt(currentPower) +
      (joinNotes.length > 0 ? ' · ' + joinNotes.join(' · ') : '') + ')</span>' +
      ' vs ' + (defending ? '공격 ' : '수비 ') + '<strong>' + fmt(enemyPower) +
      '</strong> · <span class="power-verdict ' + verdictCls + '">' + verdict + '</span>' +
      (enemyTroop
        ? ' <span class="muted">(' + myTroop.icon + ' vs 상대 주력 ' +
          enemyTroop.icon + ' ' + enemyTroop.name +
          (defending ? '' : ' · 성벽·지형·특성 보정') + ')</span>'
        : '');
  }
  return '<p class="power-line">' + text + '</p>';
}

// 성 패널 집결 칩: 내 부대(집결·행군)는 병종 아이콘과 상성 배지까지,
// 아군 AI 유저는 개인별로, 적 집결군은 합계와 참여 AI 수로 보여준다.
function panelContingentsHtml(fortress, castle) {
  const defending = castle.owner === state.playerFaction;
  const side = defending ? castle.defenders : castle.attackers;
  const enemySide = defending ? castle.attackers : castle.defenders;
  const enemyMain = opposingMainType(fortress, castle);
  const chips = [];
  for (const c of side.filter(isPlayerContingent)) {
    const troop = troopTypeById(data, c.troopType);
    const u = String(c.memberId).startsWith('unit:')
      ? state.units.find((x) => 'unit:' + x.id === c.memberId) : null;
    chips.push('<span class="contingent-chip mine">' + troop.icon + ' ' +
      (u ? unitLabel(u) : c.name) + ' ' + fmt(c.troops) + '명 ' +
      (u ? '🔥' + Math.round(unitMorale(u)) + ' 🎯' +
        Math.round(unitTraining(u)) + ' ' : '') +
      counterBadgeHtml(c.troopType, enemyMain, c.skill, c.stars) + '</span>');
  }
  for (const m of (state.war.marches || []).filter((x) => x.to === fortress.id)) {
    const troop = troopTypeById(data, m.troopType);
    const u = state.units.find((x) => x.id === m.unitId);
    const remain = Math.max(0,
      (m.arriveAtTick - state.war.tickCount) * TICK_SECONDS);
    chips.push('<span class="contingent-chip mine marching">' + troop.icon + ' ' +
      (u ? unitLabel(u) : m.name) + ' ' + fmt(m.troops) + '명 ' +
      (m.kind === 'reinforce' ? '증원 중 · ' : '') +
      (m.phase === 'blocked' ? '⛔ 길 끊김' : m.phase === 'rally-wait' ? '집결 대기' : remain + '초') + ' ' +
      counterBadgeHtml(m.troopType, enemyMain, m.skill, m.stars) + '</span>');
  }
  const allies = side.filter(
    (c) => c.faction === state.playerFaction && !isPlayerContingent(c));
  for (const c of allies) {
    const troop = troopTypeById(data, c.troopType);
    chips.push('<span class="contingent-chip ally">' + troop.icon + ' ' +
      escapeHtml(aiMemberLabel(c.memberId) || c.name) + ' · ' +
      fmt(c.troops) + '명</span>');
  }
  for (const m of (state.war.aiMarches || []).filter((x) => x.to === fortress.id)) {
    const troop = troopTypeById(data, m.troopType);
    const remain = Math.max(0,
      (m.arriveAtTick - state.war.tickCount) * TICK_SECONDS);
    const ally = m.faction === state.playerFaction;
    chips.push('<span class="contingent-chip ' + (ally ? 'ally' : 'enemy') +
      ' marching">' + troop.icon + ' ' + (ally ? '아군 ' : '적군 ') +
      escapeHtml(aiMarchLabel(m)) + ' ' + fmt(m.troops) + '명 · 도착 ' + remain + '초</span>');
  }
  const enemyTroops = enemySide.reduce((sum, c) => sum + c.troops, 0) +
    (defending ? 0 : castle.garrison);
  if (enemyTroops > 0) {
    const enemyTroop = enemyMain ? troopTypeById(data, enemyMain) : null;
    const enemyAiNames = enemySide
      .map((c) => aiMemberLabel(c.memberId)).filter(Boolean);
    chips.push('<span class="contingent-chip enemy"' +
      (enemyAiNames.length > 0
        ? ' title="' + escapeHtml(enemyAiNames.join(' · ')) + '"' : '') + '>' +
      (enemyTroop ? enemyTroop.icon + ' ' : '') +
      (defending ? '공격군 ' : '수비 ') + fmt(enemyTroops) + '명' +
      (enemyAiNames.length > 0 ? ' · AI 유저 ' + enemyAiNames.length + '명' : '') +
      '</span>');
  }
  if (chips.length === 0) return '';
  return '<div class="panel-contingents">' + chips.join('') + '</div>';
}

// 성 패널은 핵심만 고정 높이로 보여준다(내부 스크롤 없음).
// 집결 목록·최근 기록·인접 성 같은 상세는 '상세 보기' 하단 시트로 분리했다.
// 출정은 집결 진격(집결지 기본 15초 대기 후 함께 출발)과 즉시 급행 두 가지다.
// 지원 요청 버튼: 적 성(공략) 또는 공격받는 내 성(수비)에서만 보인다.
// 진행 중·쿨다운이면 사유와 남은 시간을 비활성 버튼에 표시한다.
function supportButtonHtml(fortress, castle) {
  const isEnemy = castle.owner !== state.playerFaction;
  const underAttack = !isEnemy && castleTotals(castle).attack > 0;
  const status = supportStatus(state);
  const active = status.active;
  if (active && active.castleId === fortress.id) {
    const remain = Math.max(0,
      (active.expiresTick - state.war.tickCount) * TICK_SECONDS);
    return '<button disabled>📣 지원 요청 중<span class="btn-sub">참여 ' +
      active.joinedMemberIds.length + '명 · 명성 +' + active.fameEarned +
      ' · 마감 ' + remain + '초</span></button>';
  }
  if (!isEnemy && !underAttack) return '';
  if (isEnemy && activePactWith(state, castle.owner)) {
    return '<button disabled>📣 지원 요청<span class="btn-sub">협정 상대에게는 요청 불가</span></button>';
  }
  if (active) {
    const activeFortress = data.fortresses.find((f) => f.id === active.castleId);
    return '<button disabled>📣 지원 요청<span class="btn-sub">' +
      (activeFortress ? activeFortress.name : '다른 성') + ' 요청 중</span></button>';
  }
  if (status.cooldownRemainingTicks > 0) {
    return '<button disabled>📣 지원 요청<span class="btn-sub">' +
      (status.cooldownRemainingTicks * TICK_SECONDS) + '초 뒤 가능</span></button>';
  }
  return '<button data-action="request-support" data-castle="' + fortress.id +
    '">📣 지원 요청<span class="btn-sub">AI 유저 참여 시 명성 +' +
    fameGain(state, SUPPORT_FAME_PER_MEMBER) + '/명' +
    (state.character
      ? ' (군주 지력 ' + pctText(rulerEffects(state).fameBonusPct) + ')'
      : '') + '</span></button>';
}

function castleWallHtml(fortress, castle) {
  const level = wallLevelOf(castle);
  if (castle.owner !== state.playerFaction) {
    return '<p class="stance-line scout">🧱 정찰: 성벽 ' + level + '/' +
      WALL_MAX_LEVEL + '단계 · 수비대 상한 ' +
      fmt(garrisonMaxFor(fortress, castle)) + '명</p>';
  }
  const cost = wallUpgradeCost(fortress, castle);
  const lack = cost === null ? 0 : cost - state.gold;
  return '<div class="stance-panel"><p class="contingent-title">🧱 성벽 ' +
    level + '/' + WALL_MAX_LEVEL + '단계 ' +
    '<span class="muted">단계마다 받는 피해 -4% · 수비대 상한 +12% · ' +
    '점령당하면 절반으로 깎임</span></p>' +
    (cost === null
      ? '<p class="muted">성벽 최고 단계다.</p>'
      : '<button class="primary wall-upgrade-btn" data-action="wall-upgrade" ' +
        'data-castle="' + fortress.id + '"' + (lack > 0 ? ' disabled' : '') +
        '>성벽 ' + (level + 1) + '단계로 올리기 · 금 ' + fmt(cost) +
        (lack > 0 ? '<span class="btn-sub">금 ' + fmt(lack) + ' 모자람</span>' : '') +
        '</button>') + '</div>';
}

function castleStanceHtml(fortress, castle) {
  const stance = castleStanceOf(castle);
  if (castle.owner !== state.playerFaction) {
    return '<p class="stance-line scout">🔎 정찰: 적 성 운영 태세 ' +
      stance.icon + ' <strong>' + stance.name + '</strong> · ' + stance.desc +
      '</p>' + castleWallHtml(fortress, castle);
  }
  const buttons = Object.values(CASTLE_STANCES).map((s) =>
    '<button class="stance-btn' + (stance.id === s.id ? ' selected' : '') +
    '" data-action="castle-stance" data-castle="' + fortress.id +
    '" data-stance="' + s.id + '"' + (stance.id === s.id ? ' disabled' : '') +
    '>' + s.icon + ' ' + s.name +
    '<span class="btn-sub">' + s.desc + '</span></button>').join('');
  return '<div class="stance-panel"><p class="contingent-title">🏯 성 운영 태세 ' +
    '<span class="muted">전방은 수성, 후방 큰 성은 징병이 유리</span></p>' +
    '<div class="stance-row">' + buttons + '</div></div>' +
    castleWallHtml(fortress, castle);
}


// 성 패널 부대 버튼 미리보기: 각 부대를 단독으로 눌렀을 때의 양·사유를
// 일괄 파견과 같은 계획 함수로 계산한다(앞 부대 배정에 깎이지 않게 단독 계산).
function unitDispatchRow(unit, fortress) {
  const entry = bulkEntries().find((e) => e.unitId === unit.id);
  const plan = planBulkDispatch(state, data, fortress.id,
    [Object.assign({}, entry, { selected: true })], dispatchMode);
  return plan.rows[0];
}

// 성을 누르면 부대 목록이 바로 뜬다. 대기 부대는 공격/수비, 나가 있는
// 부대는 철수(회군)로 뜨고, 이 성에 있는 부대는 증원과 철수를 함께 둔다.
// 목표 수량·진형 조정은 부대 탭에서만 하며 여기서는 표시만 한다.
function unitActionGridHtml(fortress, castle) {
  const defending = castle.owner === state.playerFaction;
  const modeBtn = (mode, label, sub) =>
    '<button class="dispatch-mode-btn' + (dispatchMode === mode ? ' selected' : '') +
    '" data-action="dispatch-mode" data-mode="' + mode + '"' +
    (dispatchMode === mode ? ' disabled' : '') + '>' + label +
    '<span class="btn-sub">' + sub + '</span></button>';
  const cards = state.units.map((unit) => {
    const troop = troopTypeById(data, unit.troopType);
    const current = unitCurrentTroops(state, data, unit.id);
    const deployment = unitDeployment(state, data, unit.id);
    const row = unitDispatchRow(unit, fortress);
    const out = current.total > 0;
    const atHere = current.castleId === fortress.id ||
      (current.reinforcements || []).some((m) => m.to === fortress.id) ||
      (deployment.kind !== 'station' && deployment.castleId === fortress.id);
    const marching = deployment.kind === 'march' ||
      deployment.kind === 'blocked' || deployment.kind === 'rally-wait';
    const sendLabel = row && row.reinforce ? '증원 보내기'
      : defending ? '수비 보내기' : '공격 보내기';
    const sendBtn = '<button class="primary unit-send-btn" ' +
      'data-action="dispatch-unit" data-unit="' + unit.id +
      '" data-mode="' + dispatchMode + '" data-castle="' + fortress.id + '"' +
      (row && row.ok ? '' : ' disabled') + '>' + sendLabel +
      (row && row.ok ? ' ' + fmt(row.troops) + '명' : '') +
      '<span class="btn-sub">' + (row && row.ok
        ? '도착 약 ' + ((row.arriveTicks || 0) * TICK_SECONDS) +
          '초 · 군량 ' + fmt(row.grainCost) +
          (row.reason ? ' · ' + row.reason : '')
        : (row ? row.reason || row.blocked : '보낼 수 없음')) +
      '</span></button>';
    const withdrawBtn = '<button class="unit-withdraw-btn" ' +
      'data-action="withdraw-unit" data-castle="' + deployment.castleId +
      '" data-unit="' + unit.id + '">' + (marching ? '회군' : '철수') +
      '<span class="btn-sub">' + fmt(current.total) +
      '명 · 머물던 성에 대기</span></button>';
    const idleWithdrawBtn = '<button class="unit-withdraw-btn" disabled>' +
      '철수<span class="btn-sub">대기 중 · 철수할 병력 없음</span></button>';
    const actions = !out
      ? '<div class="unit-action-pair">' + sendBtn + idleWithdrawBtn + '</div>'
      : atHere ? '<div class="unit-action-pair">' + sendBtn + withdrawBtn + '</div>'
      : withdrawBtn;
    return '<div class="unit-action-card' +
      (selectedUnit().id === unit.id ? ' selected' : '') + '">' +
      '<div class="unit-action-head"><strong>' + troop.icon + ' ' +
      unitLabel(unit) + '</strong><span class="muted">현재 ' +
      fmt(current.total) + ' · 목표 ' + fmt(unit.size) + '명</span></div>' +
      '<p class="btn-sub unit-action-status">' + unitStatusText(unit) + '</p>' +
      actions + '</div>';
  }).join('');
  return '<div class="unit-action-box">' +
    '<div class="unit-action-title"><strong>' +
    (defending ? '🛡 수비 보낼 부대' : '⚔ 공격 보낼 부대') +
    '</strong><span class="muted">부대를 누르면 바로 출발 · 나가 있으면 철수</span></div>' +
    '<div class="dispatch-mode-toggle" role="group" aria-label="출정 방식">' +
    modeBtn('express', '🐎 즉시 급행', '바로 출발') +
    modeBtn('rally', '⚔ 집결 진격', '모여서 동시 도착') + '</div>' +
    '<div class="unit-action-grid">' + cards + '</div></div>';
}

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
  const grainRate = dispatchGrainRate(state, unitSkill,
    unitRecord ? generalStars(unitRecord) : 1);
  const station = effectiveStation(state, data, unit);
  const current = unitCurrentTroops(state, data, unit.id);
  const initialPlan = marchPlan(
    state, data, state.playerFaction, station, fortress.id, unit.troopType,
    unit.formation);
  const reinforcing = current.castleId === fortress.id ||
    (current.reinforcements || []).some((m) => m.to === fortress.id) ||
    Boolean(initialPlan && initialPlan.steps === 0);
  const supplyPlan = reinforcing
    ? reinforcementPlan(state, data, state.playerFaction, fortress.id,
        unit.troopType, unit.formation) : null;
  const plan = reinforcing ? null : initialPlan;
  const reinforcementElsewhere = (current.reinforcements || [])
    .find((m) => m.to !== fortress.id);
  const unitAt = unitCastleId(state, data, unit.id);
  const unitElsewhere = unitAt && unitAt !== fortress.id;
  const unitMarching = unitMarch(state, unit.id);
  const marchingMine = (state.war.marches || [])
    .filter((m) => m.to === fortress.id)
    .reduce((sum, m) => sum + m.troops, 0);
  const room = rank.dispatchCap - myTroops - marchingMine;
  const castleLimitReached = myTroops + marchingMine === 0 &&
    playerCastleCount(state, data) >= rank.maxCastles;
  const unitCap = unitCapOf(unit);
  const unitRoom = unitCap - current.total;
  const targetRoom = unit.size - current.total;
  const wantedAmount = Math.max(0,
    Math.min(targetRoom, availableTroops(), room, unitRoom));
  const grainAmount = Math.floor(state.grain / grainRate);
  const dispatchAmount = Math.min(wantedAmount, grainAmount);
  const dispatchGrain = Math.ceil(dispatchAmount * grainRate);
  const pactWaitTicks = castle.owner !== state.playerFaction
    ? betrayalWaitTicks(state, castle.owner) : 0;
  const retraining = unit.retrainingUntilTick &&
    state.war.tickCount < unit.retrainingUntilTick;
  let dispatchReason = '';
  if (!reinforcing && !plan) dispatchReason = '아군 성 길 없음';
  else if (unitMarching) {
    dispatchReason = unitMarching.phase === 'blocked'
      ? unitLabel(unit) + ' ' + unitMarching.blockedReason + ' — 회군 먼저'
      : unitLabel(unit) + ' 행군 중 — 회군 먼저';
  }
  else if (reinforcementElsewhere) {
    const other = data.fortresses.find((f) => f.id === reinforcementElsewhere.to);
    const otherName = other ? other.name : '다른 성';
    dispatchReason = unitLabel(unit) + ' 증원 병력이 ' +
      otherName + directionParticle(otherName) + ' 가는 중 — 도착·철수 먼저';
  } else if (unitElsewhere) {
    const other = data.fortresses.find((f) => f.id === unitAt);
    dispatchReason = unitLabel(unit) + topicParticle(unitLabel(unit)) + ' ' +
      (other ? other.name : '다른 성') + ' 집결 중 — 철수 먼저';
  } else if (targetRoom < 1) {
    dispatchReason = '편성 목표 ' + fmt(unit.size) + '명 도달 (현재 ' +
      fmt(current.total) + '명) — 편성 인원을 늘리자';
  } else if (unitRoom < 1) {
    dispatchReason = '부대 상한 ' + fmt(unitCap) + '명 도달 (지금 ' +
      fmt(current.total) + '명)';
  } else if (retraining) {
    dispatchReason = unitLabel(unit) + ' 병종 재훈련 중 — 약 ' +
      ((unit.retrainingUntilTick - state.war.tickCount) * TICK_SECONDS) +
      '초 뒤 파견 가능';
  } else if (pactWaitTicks > 0) {
    dispatchReason = '협정 유지 중 — 배신 파견은 ' +
      (pactWaitTicks * TICK_SECONDS) + '초 뒤 가능';
  } else if (availableTroops() < 1) {
    dispatchReason = '병력 없음 — 위에서 징병 필요';
  } else if (room < 1) dispatchReason = '파견 상한 도달';
  else if (castleLimitReached) dispatchReason = '파견 성 수 상한 ' + rank.maxCastles + '곳';
  else if (dispatchAmount < 1) {
    dispatchReason = '군량 부족 — 1명도 보낼 수 없음';
  }
  const amountNote = dispatchAmount < wantedAmount
    ? ' · 군량만큼 ' + fmt(dispatchAmount) + '명만'
    : dispatchAmount < targetRoom
      ? ' · 목표까지 ' + fmt(targetRoom) + '명 중 일부만' : '';
  const expressSeconds = plan ? plan.expressTicks * TICK_SECONDS : 0;
  const rallySeconds = plan ? plan.rallyTicks * TICK_SECONDS : 0;
  const rallyFortress = plan
    ? data.fortresses.find((f) => f.id === plan.rally) : null;
  const supplyFortress = supplyPlan
    ? data.fortresses.find((f) => f.id === supplyPlan.origin) : null;
  // 합류 가능한 부대가 2개 미만이면 즉시 급행을 기본(primary)으로 앞에 두고
  // 집결 진격은 여러 부대 동시 도착용 종속 버튼으로 내린다.
  const joinableUnits = state.units.filter((u) => {
    if (unitMarch(state, u.id)) return false;
    const at = unitCastleId(state, data, u.id);
    if (at && at !== fortress.id) return false;
    const cur = unitCurrentTroops(state, data, u.id);
    if (u.size - cur.total < 1) return false;
    if (at === fortress.id) return true;
    const st = state.war.castles[u.station] &&
      state.war.castles[u.station].owner === state.playerFaction
      ? u.station : homeFortress().id;
    return Boolean(marchPlan(state, data, state.playerFaction, st,
      fortress.id, u.troopType, u.formation));
  }).length;
  const pact = castle.owner !== state.playerFaction
    ? activePactWith(state, castle.owner) : null;
  const pactNetGold = pact
    ? BETRAY_SPOILS_GOLD - Math.min(state.gold, pact.goldBonus || 0) : 0;
  const pactWarningHtml = pact
    ? '<p class="dispatch-guide alert">🕊 ' +
      FACTION_INFO[castle.owner].name + '군과 ' +
      (pact.status === 'ally' ? '동맹' : '휴전') + ' 중이다. ' +
      (pactWaitTicks > 0
        ? '협정을 맺은 지 얼마 안 돼 ' + (pactWaitTicks * TICK_SECONDS) +
          '초 동안은 배신 파견을 할 수 없다.'
        : '이 성으로 파견하면 배신으로 처리돼 협정이 파기되고 명성 -' +
          BETRAY_FAME_PENALTY + ' · 금 ' +
          (pactNetGold >= 0 ? '+' : '') + fmt(pactNetGold) +
          (pact.goldBonus ? ' (예물 반환 포함)' : '') + '.') + '</p>'
    : '';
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
  // 성을 누르면 부대 목록이 바로 뜨고, 부대를 누르면 공격·수비·철수한다.
  html += unitActionGridHtml(fortress, castle);
  html += pactWarningHtml;
  const selectedRow = unitDispatchRow(unit, fortress);
  html += expectedPowerHtml(fortress, castle, unit,
    selectedRow && selectedRow.ok ? selectedRow.troops : 0,
    Boolean(selectedRow && selectedRow.ok));
  html += weeklyEventPanelHtml(fortress);
  html += panelContingentsHtml(fortress, castle);
  html += '<details class="castle-more"><summary>성 정보 더보기 · 징병 풀·지형·태세·정찰</summary>';
  html += '<p class="pool-line">징병 풀 ' + fmt(castle.recruitPool) + '/' +
    fmt(poolMaxFor(fortress)) + ' · ' + poolRegenText(fortress) + ' 회복' +
    (castle.recruitQueue > 0
      ? ' · 대기열 ' + fmt(castle.recruitQueue) + '명' : '') +
    (fortress.id === homeFortress().id ? ' · 🏠 내 거점' : '') + '</p>';
  html += castleTerrainLineHtml(fortress.id);
  html += castleStanceHtml(fortress, castle);
  html += '</details>';
  html += battleTacticsHtml(state, fortress.id, mine.length > 0,
    isEnemy ? (castle.garrison > 0 || castle.defenders.length > 0) : castle.attackers.length > 0,
    isEnemy ? 'attack' : 'defense');
  if (reinforcing) {
    html += '<p class="dispatch-guide">증원 병력은 ' +
      (supplyFortress ? supplyFortress.name : '공급 거점') +
      '에서 행군해 도착한 뒤 합류합니다. 도착 전에는 전투력에 안 들어갑니다.</p>';
  } else if (!plan) {
    const nextId = firstStepCastleId(fortress.id);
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
      ((stationFortress ? stationFortress.name + '에서 ' : '') + plan.steps +
        '칸 행군 · 도착 후 5초마다 <strong>자동 전투</strong>') +
      ' · 보유 ' + fmt(availableTroops()) + '명 · 현재 ' + fmt(current.total) +
      ' · 목표 ' + fmt(unit.size) + ' · 상한 ' + fmt(unitCap) + '명' +
      (room < 1 ? ' · <span class="lack">성 파견 상한 도달</span>'
        : castleLimitReached
          ? ' · <span class="lack">성 수 상한 도달</span>' : '') +
      '</p>';
  }
  html += '<div class="dispatch-row castle-actions">';
  if (isEnemy && !isTarget) {
    const targetBlocked = pact
      ? '협정 상대는 타겟 지정 불가'
      : rank.canSetTarget ? '' : '태수 관직부터 가능';
    html += '<button data-action="set-target" data-castle="' + fortress.id + '"' +
      (targetBlocked ? ' disabled' : '') + '>🎯 세력 타겟 지정' +
      (targetBlocked ? '<span class="btn-sub">' + targetBlocked + '</span>' : '') + '</button>';
  }
  html += '<button data-action="open-sheet" data-sheet="bulk">👥 일괄 파견' +
    '<span class="btn-sub">여러 부대 한 번에</span></button>';
  html += withdrawAllButtonHtml();
  html += supportButtonHtml(fortress, castle);
  html += '<button data-action="open-sheet" data-sheet="castle">🔎 상세 보기</button>';
  html += '</div>';
  if (isTarget || (supportStatus(state).active &&
      supportStatus(state).active.castleId === fortress.id)) {
    const joined = targetParticipation(state, data, fortress.id);
    html += '<p class="target-line">🎯 ' +
      (isTarget ? '세력 타겟' : '지원 요청 중') +
      ' · 참여 AI 유저 ' + joined.memberCount + '명 · 집결 ' +
      fmt(joined.memberTroops) + '명' +
      (joined.myTroops > 0 ? ' · 내 병력 ' + fmt(joined.myTroops) + '명' : '') +
      (joined.marchingTroops > 0
        ? ' · 내 행군 ' + fmt(joined.marchingTroops) + '명' : '') +
      (joined.allyMarchingTroops > 0
        ? ' · 아군 증원 ' + fmt(joined.allyMarchingTroops) + '명 도착 예정' : '') +
      '</p>';
  }
  return html + '</section>';
}

// 성 상세 시트: 전투력·집결 목록·최근 기록·인접 성. 패널 높이를 차지하지 않는다.
function castleDetailHtml() {
  const fortress = data.fortresses.find((f) => f.id === selectedCastleId) || data.fortresses[0];
  const castle = state.war.castles[fortress.id];
  const ownerInfo = FACTION_INFO[castle.owner];
  const poolPct = Math.round((castle.recruitPool / poolMaxFor(fortress)) * 100);
  const garrisonPct = Math.round((castle.garrison / garrisonMaxFor(fortress, castle)) * 100);
  const neighbors = fortress.neighbors.map((id) => {
    const n = data.fortresses.find((f) => f.id === id);
    const nInfo = FACTION_INFO[state.war.castles[id].owner];
    return '<button class="neighbor-chip" data-action="select-castle" data-castle="' + id + '">' +
      '<span class="legend-dot" style="background:' + nInfo.color + '">' + nInfo.flag + '</span>' +
      n.name + '</button>';
  }).join('');
  const atkMain = mainTroopType(castle.attackers, 0);
  const defMain = mainTroopType(castle.defenders, castle.garrison, fortress.garrisonType);
  const detailTraits = traitEffects(state);
  const detailMultiplierFor = (sideName) => (c) =>
    rulerPowerMultiplierFor(state, c) *
    terrainTroopMultiplier(fortress.id, c.troopType) *
    (isPlayerContingent(c)
      ? (sideName === 'defense'
          ? detailTraits.defensePowerMultiplier
          : detailTraits.attackPowerMultiplier *
            diplomacyAttackMultiplier(state, castle.owner)) *
        ambushPowerMultiplier(state, fortress.id)
      : 1);
  const defPower = contingentsPower(castle.defenders, castle.garrison,
    fortress.garrisonType, atkMain, {
      side: 'defense',
      powerMultiplierFor: detailMultiplierFor('defense'),
      garrisonMultiplier: (castle.owner === state.playerFaction
        ? 1 : difficultyProfile(state).garrisonPowerMultiplier) *
        terrainTroopMultiplier(fortress.id, fortress.garrisonType),
    }) * castleStanceOf(castle).defenseMultiplier;
  const atkPower = contingentsPower(castle.attackers, 0, null, defMain, {
    side: 'attack',
    powerMultiplierFor: detailMultiplierFor('attack'),
  }) * wallFactorFor(castle) * terrainWallMultiplier(fortress.id);
  const joined = targetParticipation(state, data, fortress.id);
  const isTarget = state.war.factionTargets[state.playerFaction] === fortress.id;
  const support = supportStatus(state).active;
  let html = '<h2>🏯 ' + fortress.name + ' (' + fortress.hanja + ') · ' +
    TIER_NAMES[fortress.tier] + ' · ' + ownerInfo.name + '군</h2>' +
    '<p class="muted">상성 반영 전투력 수비 ' + fmt(defPower) +
    ' vs 공격 ' + fmt(atkPower) + ' (성벽·지형·특성 보정) · ' +
    (atkPower > defPower * 1.15 ? '공격 우세'
      : defPower > atkPower * 1.15 ? '수비 우세' : '팽팽') +
    ' · 점령 보상 금 ' + fmt(fortress.reward.gold) + ' · 명성 ' +
    fmt(fameGain(state, fortress.reward.fame)) +
    (state.character
      ? ' (군주 지력 ' + pctText(rulerEffects(state).fameBonusPct) + ')'
      : '') +
    ' · 성 수비대 ' + fmt(castle.garrison) + '/' + fmt(garrisonMaxFor(fortress, castle)) +
    ' · 성벽 ' + wallLevelOf(castle) + '/' + WALL_MAX_LEVEL + '단계' +
    (castle.owner === state.playerFaction ? '' : ' · 난이도 수비 배율 ×' +
      difficultyProfile(state).garrisonPowerMultiplier.toFixed(2)) + '</p>' +
    weeklyEventPanelHtml(fortress) +
    (isTarget || (support && support.castleId === fortress.id)
      ? '<p class="target-line">🎯 ' + (isTarget ? '세력 타겟' : '지원 요청 중') +
        ' · 참여 AI 유저 ' + joined.memberCount + '명 · 집결 ' +
        fmt(joined.memberTroops) + '명' +
        (joined.myTroops > 0 ? ' · 내 병력 ' + fmt(joined.myTroops) + '명' : '') +
        (joined.marchingTroops > 0
          ? ' · 내 행군 ' + fmt(joined.marchingTroops) + '명' : '') +
        (joined.allyMarchingTroops > 0
          ? ' · 아군 증원 ' + fmt(joined.allyMarchingTroops) + '명 도착 예정' : '') +
        (support && support.castleId === fortress.id
          ? ' · 지원 참여 ' + support.joinedMemberIds.length + '명 · 명성 +' +
            support.fameEarned : '') + '</p>'
      : '') +
    '<div class="gauge slim"><div class="gauge-fill garrison" style="width:' + garrisonPct + '%"></div></div>' +
    '<p class="pool-line">징병 풀 ' + fmt(castle.recruitPool) + '/' +
    fmt(poolMaxFor(fortress)) + '명 · ' + poolRegenText(fortress) + ' 회복' +
      (castle.recruitQueue > 0
      ? ' · 대기열 ' + fmt(castle.recruitQueue) + '명 · 약 ' +
        queueSeconds(castle.recruitQueue, fortress.id) + '초 뒤 도착' : '') + '</p>' +
    '<div class="gauge slim"><div class="gauge-fill fame" style="width:' + poolPct + '%"></div></div>' +
    contingentListHtml('⚔ 공격 집결', castle.attackers, defMain) +
    contingentListHtml('🛡 방어 집결', castle.defenders, atkMain);
  const incoming = (state.war.marches || []).concat(state.war.aiMarches || [])
    .filter((m) => m.to === fortress.id);
  if (incoming.length > 0) {
    html += '<p class="contingent-title">🐎 행군 중</p><ul class="contingent-list">' +
      incoming.map((m) => {
        const troop = troopTypeById(data, m.troopType);
        const remain = Math.max(0,
          (m.arriveAtTick - state.war.tickCount) * TICK_SECONDS);
        const sideLabel = m.ai
          ? (m.faction === state.playerFaction ? '아군 ' : '적군 ') : '';
        return '<li class="' + (m.ai && m.faction !== state.playerFaction ? '' : 'mine') +
          '">' + troop.icon + ' ' + sideLabel + escapeHtml(m.name) + ' · ' +
          fmt(m.troops) + '명 · ' +
          (m.phase === 'rally-wait' ? '집결 대기' : '도착까지 ' + remain + '초') +
          ' ' + counterBadgeHtml(m.troopType, opposingMainType(fortress, castle), m.skill, m.stars) +
          '</li>';
      }).join('') + '</ul>';
  }
  if (castle.history && castle.history.length > 0) {
    html += '<p class="contingent-title">최근 기록</p><ul class="log-list history-list">' +
      castle.history.slice().reverse().map((line) => '<li>' + escapeHtml(line) + '</li>').join('') + '</ul>';
  }
  html += '<p class="contingent-title">인접 성 (눌러서 이동)</p><div class="neighbor-row">' +
    neighbors + '</div>';
  return html;
}

// 군주 카드: 이름·능력치(장비 반영)·전역 효과·공훈/레벨·장착 장비.
// 아직 없으면 생성 안내 카드를 돌려준다.
function characterCardHtml() {
  const character = state.character;
  if (!character) {
    return '<section class="card character-card empty">' +
      '<div class="card-head"><span class="card-icon">👑</span>' +
      '<h2>군주</h2></div>' +
      '<p class="muted">이름과 능력치를 직접 정한 군주를 만들 수 있다. ' +
      '군주는 부대에 출정하지 않고, 스탯이 전체 부대 전투력·징병·행군·명성에 ' +
      '작용한다. 장비도 군주가 장착한다.</p>' +
      '<button class="primary character-create-btn" ' +
      'data-action="open-character-create">👑 군주 만들기</button></section>';
  }
  const stats = characterEffectiveStats(state);
  const effects = rulerEffects(state);
  const progress = meritProgress(character);
  const equipped = state.equipment.filter(
    (item) => item.equippedBy === CHARACTER_KEY);
  const equippedText = equipped.length > 0
    ? equipped.map((item) => item.name +
        (item.level > 0 ? ' +' + item.level : '') + '(' + item.slot + ')').join(' · ')
    : '장착 장비 없음 — 장수·장비 탭에서 장착';
  const statLine = ['force', 'wits', 'leadership'].map((key) =>
    STAT_NAMES[key] + ' <strong>' + stats[key] + '</strong>' +
    (stats[key] !== character.stats[key]
      ? '<span class="muted">(기본 ' + character.stats[key] + ')</span>' : '') +
    ' <span class="muted">숙련 ' + Math.round(character.proficiency[key]) + '%</span>'
  ).join(' · ');
  const effectRows = [
    '통솔 ' + effects.stats.leadership + ' — 병력 상한 +' +
      fmt(effects.troopCapBonus) + ' · 징병 충원 ' +
      recruitPerSecond(state) + '명/초(' + pctText(effects.recruitBonusPct) +
      ') · 도시 징병 풀 회복 ' + pctText(effects.recruitBonusPct),
    '무력 ' + effects.stats.force + ' — 전체 부대 전투력 ' +
      pctText(effects.powerBonusPct),
    '지력 ' + effects.stats.wits + ' — 행군 속도 ' +
      pctText(effects.marchBonusPct) + ' · 집결 대기 ' +
      (effects.rallyWaitTicks * TICK_SECONDS) + '초 · 명성 획득 ' +
      pctText(effects.fameBonusPct),
  ].map((line) => '<li>' + line + '</li>').join('');
  return '<section class="card character-card">' +
    '<div class="card-head"><span class="card-icon">👑</span>' +
    '<h2>' + escapeHtml(character.name) + ' <span class="muted">군주 Lv.' +
    progress.level + '</span></h2>' +
    '<span class="muted">출정하지 않음 · 전체 지휘</span></div>' +
    '<p class="character-stats">' + statLine + '</p>' +
    '<p class="muted">능력치 상한 ' + CHARACTER_STAT_CAP +
    ' · 수련 숙련도 100%에서 확정 +1, 실패 없음 · 전역 효과는 장비 포함 ' +
    '실효 스탯 120까지 반영하고, 넘는 만큼은 충원·전투력·행군 전환 효과로 ' +
    '바뀐다' +
    ((effects.overflow.force + effects.overflow.wits +
      effects.overflow.leadership) > 0
      ? ' (현재 초과 무력 ' + effects.overflow.force + ' · 지력 ' +
        effects.overflow.wits + ' · 통솔 ' + effects.overflow.leadership + ')'
      : '') + '</p>' +
    '<p class="contingent-title">전역 효과</p>' +
    '<ul class="ruler-effect-list">' + effectRows + '</ul>' +
    '<p>공훈 <strong>' + fmt(progress.merit) + '</strong> · 다음 레벨까지 ' +
    fmt(progress.remain) + ' (Lv.' + (progress.level + 1) + '는 공훈 ' +
    fmt(progress.nextAt) + ')</p>' +
    '<div class="gauge"><div class="gauge-fill fame" style="width:' +
    progress.pct + '%"></div></div>' +
    '<p class="muted">내 부대 점령·방어 성공 ' + (character.wins || 0) +
    '회 · 전멸 ' + (character.losses || 0) +
    '회 · 레벨업 시 가장 낮은 능력치 +1</p>' +
    '<p class="muted">장착 장비: ' + escapeHtml(equippedText) + '</p></section>';
}

function myInfoHtml() {
  const general = generalById(data, state.general.id);
  const stats = effectiveStats(state);
  const info = FACTION_INFO[state.playerFaction];
  const rank = RANKS[state.rank];
  const owned = ownedCastleIds(state, data, state.playerFaction).length;
  return (
    characterCardHtml() +
    '<section class="card my-info">' +
    '<span class="my-flag" style="background:' + info.color + '">' + info.flag + '</span>' +
    '<div class="my-info-main">' +
    '<p class="my-info-name">' + general.name + ' <span class="muted">' + info.name +
    '군 · ' + rank.name + ' · 주장수</span></p>' +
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
      state.war.warLog.slice(-limit).map((line) => '<li>' + escapeHtml(line) + '</li>').join('') + '</ul>';
  } else {
    body = state.war.chatLog.length === 0
      ? '<p class="muted">아직 오간 말이 없다. AI 유저들이 움직이면 소식이 흐른다.</p>'
      : '<ul class="log-list chat-log">' + state.war.chatLog.slice(-limit)
        .map((line) => '<li><strong>' + escapeHtml(line.who) + '</strong> ' + escapeHtml(line.text) + '</li>').join('') +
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

function missionRowsHtml(missions, progressOf, doneOf, claimed, action) {
  return missions.map((mission) => {
    const progress = progressOf(mission);
    const done = doneOf(mission);
    const isClaimed = Boolean(claimed[mission.id]);
    const pct = Math.round((progress / mission.goal) * 100);
    return '<div class="mission-row">' +
      '<div class="mission-main"><span>' + (isClaimed ? '✅ ' : done ? '🎁 ' : '▫️ ') +
      mission.name + ' <span class="muted">' + fmt(progress) + '/' +
      fmt(mission.goal) + '</span></span>' +
      '<span class="muted">' + rewardText(mission.reward, state) + '</span>' +
      '<div class="gauge slim"><div class="gauge-fill" style="width:' + pct + '%"></div></div></div>' +
      (done && !isClaimed
        ? '<button class="primary mission-claim" data-action="' + action +
          '" data-id="' + mission.id + '">받기</button>'
        : isClaimed ? '<span class="muted">완료</span>' : '') +
      '</div>';
  }).join('');
}

function allClearRowHtml(missions, claimed, reward, label, action) {
  const allClaimed = missions.every((m) => claimed[m.id]);
  const remaining = missions.filter((m) => !claimed[m.id]).length;
  return '<div class="mission-row"><div class="mission-main"><span>' +
    (claimed.all ? '✅ ' : allClaimed ? '🎁 ' : '▫️ ') + label +
    ' <span class="muted">' + rewardText(reward, state) + '</span></span></div>' +
    (allClaimed && !claimed.all
      ? '<button class="primary mission-claim" data-action="' + action +
        '" data-id="all">받기</button>'
      : claimed.all ? '<span class="muted">완료</span>'
        : '<span class="muted">남은 임무 ' + remaining + '개</span>') +
    '</div>';
}

function missionsCardHtml() {
  const fameNote = state.character
    ? ' · 명성 보상은 군주 지력 ' + pctText(rulerEffects(state).fameBonusPct)
    : '';
  return '<section class="card missions-card">' +
    '<div class="card-head"><span class="card-icon">📜</span><h2>오늘의 임무</h2>' +
    '<span class="muted">자정에 초기화' + fameNote + '</span></div>' +
    missionRowsHtml(dailyMissions(state),
      (m) => missionProgress(state, m), (m) => isMissionDone(state, m),
      state.daily.claimed, 'claim-mission') +
    allClearRowHtml(dailyMissions(state), state.daily.claimed, ALL_CLEAR_REWARD,
      '오늘 임무 전부 완료', 'claim-mission') +
    '</section>' +
    '<section class="card missions-card weekly-card">' +
    '<div class="card-head"><span class="card-icon">🗓</span><h2>주간 임무</h2>' +
    '<span class="muted">월요일 자정에 초기화 · 보상 큼</span></div>' +
    missionRowsHtml(weeklyMissions(state),
      (m) => weeklyProgress(state, m), (m) => isWeeklyDone(state, m),
      state.weekly.claimed, 'claim-weekly') +
    allClearRowHtml(weeklyMissions(state), state.weekly.claimed,
      WEEKLY_ALL_CLEAR_REWARD, '주간 임무 전부 완료', 'claim-weekly') +
    '</section>' +
    '<button class="sheet-link" data-action="open-sheet" data-sheet="records">' +
    '🏆 시즌·업적·기록 보기</button>';
}

// 시즌 목표·업적·기록·순위 시트
function recordsHtml() {
  const meta = state.meta;
  const season = meta.season;
  const stats = meta.stats;
  const goalRows = SEASON_GOALS.map((goal) => {
    const progress = seasonGoalProgress(state, goal);
    const done = isSeasonGoalDone(state, goal);
    const claimed = Boolean(season.claimed[goal.id]);
    const pct = Math.round((progress / goal.goal) * 100);
    return '<div class="mission-row"><div class="mission-main"><span>' +
      (claimed ? '✅ ' : done ? '🎁 ' : '▫️ ') + goal.name +
      ' <span class="muted">' + fmt(progress) + '/' + fmt(goal.goal) +
      '</span></span><span class="muted">' + rewardText(goal.reward, state) +
      '</span><div class="gauge slim"><div class="gauge-fill fame" style="width:' +
      pct + '%"></div></div></div>' +
      (done && !claimed
        ? '<button class="primary mission-claim" data-action="claim-season" data-id="' +
          goal.id + '">받기</button>'
        : claimed ? '<span class="muted">완료</span>' : '') +
      '</div>';
  }).join('');
  const achievementRows = ACHIEVEMENTS.map((a) => {
    const progress = achievementProgress(state, a);
    const done = isAchievementDone(state, a);
    const claimed = Boolean(meta.achievementsClaimed[a.id]);
    const pct = Math.round((progress / a.goal) * 100);
    return '<div class="mission-row"><div class="mission-main"><span>' +
      (claimed ? '🏅 ' : done ? '🎁 ' : '▫️ ') + '<strong>' + a.name +
      '</strong> <span class="muted">' + a.desc + ' · ' + fmt(progress) + '/' +
      fmt(a.goal) + '</span></span><span class="muted">' +
      rewardText(a.reward, state) + '</span>' +
      '<div class="gauge slim"><div class="gauge-fill" style="width:' + pct +
      '%"></div></div></div>' +
      (done && !claimed
        ? '<button class="primary mission-claim" data-action="claim-achievement" data-id="' +
          a.id + '">받기</button>'
        : claimed ? '<span class="muted">달성</span>' : '') +
      '</div>';
  }).join('');
  const recordRows = [
    ['최대 보유 성', fmt(stats.peakCastles) + '곳'],
    ['최고 관직', RANKS[stats.peakRank] ? RANKS[stats.peakRank].name : '-'],
    ['누적 점령 / 방어 / 상실',
      fmt(stats.captures) + ' / ' + fmt(stats.defenses) + ' / ' + fmt(stats.losses)],
    ['누적 격파', fmt(stats.kills) + '명'],
    ['최고 연승', fmt(stats.bestStreak) + '연승'],
    ['누적 명성 획득', fmt(stats.fameEarned)],
    ['뽑기 합계', fmt(stats.gacha + stats.generalGacha) + '회'],
    ['별 올리기 / 돌파', fmt(stats.starUps) + ' / ' + fmt(stats.breakthroughs)],
    ['주간 이벤트 토벌', fmt(stats.eventWins || 0) + '회'],
    ['전략 행동', fmt(stats.strategyActions || 0) + '회'],
    ['연합 견제 성공', fmt(stats.checkWins || 0) + '회'],
    ['천하통일', fmt(stats.unifications || 0) + '회'],
    ['도전 단계 통일', fmt(stats.challengeClears || 0) + '회'],
  ].map(([label, value]) =>
    '<div class="record-row"><span>' + label + '</span><strong>' + value +
    '</strong></div>').join('');
  const factionRows = factionStandings(state, data, FACTIONS).map((row, i) => {
    const info = FACTION_INFO[row.faction];
    return '<tr' + (row.faction === state.playerFaction ? ' class="me"' : '') +
      '><td>' + (i + 1) + '</td><td><span class="legend-dot" style="background:' +
      info.color + '">' + info.flag + '</span> ' + info.name + '군</td><td>' +
      row.castles + '성</td><td>' + fmt(row.troops) + '</td></tr>';
  }).join('');
  const playerName = state.character ? state.character.name : '나';
  const ranking = fameRanking(state, data, RANKS, playerName);
  const topRows = ranking.slice(0, 10);
  const playerRow = ranking.find((r) => r.isPlayer);
  const rankRowHtml = (row) =>
    '<tr' + (row.isPlayer ? ' class="me"' : '') + '><td>' + row.place +
    '</td><td>' + escapeHtml(row.name) + (row.isPlayer ? ' (나)' : '') +
    (row.isAi ? ' <span class="ai-badge">AI</span>' : '') +
    '</td><td>' + FACTION_INFO[row.faction].name + '군 · ' +
    RANKS[row.rank].name +
    (row.personalityName
      ? ' · ' + row.personalityIcon + ' ' + row.personalityName : '') +
    '</td><td>' + fmt(row.fame) + '</td></tr>';
  const aiRoster = aiUserRoster(state, data);
  const aiFactionOrder = [state.playerFaction]
    .concat(FACTIONS.filter((faction) => faction !== state.playerFaction));
  const aiRosterGroups = aiFactionOrder.map((faction) => {
    const info = FACTION_INFO[faction];
    const rows = aiRoster.filter((row) => row.member.faction === faction)
      .map((row) => {
        const stats = row.stats || {};
        const weeklyScore = row.weekly ? row.weekly.score || 0 : 0;
        return '<div class="ai-user-row">' +
          '<div class="ai-user-main"><strong>' +
          escapeHtml(row.member.name) + '</strong> ' +
          '<span class="ai-badge">AI</span> ' +
          '<span>' + row.personality.icon + ' ' + row.personality.name +
          '</span><span class="muted">' + row.rankName + ' · ' +
          escapeHtml(row.status) + '</span></div>' +
          '<div class="ai-user-numbers"><strong>총 ' +
          fmt(row.totalTroops) + '명</strong><span>예비 ' + fmt(row.pool) +
          ' · 배치 ' + fmt(row.deployedTroops) + ' · 행군 ' +
          fmt(row.marchingTroops) + '</span><span>명성 ' + fmt(row.fame) +
          ' · 주간 ' + fmt(weeklyScore) + '점</span></div>' +
          '<div class="ai-user-stats">점령 ' + fmt(stats.captures || 0) +
          ' · 방어 ' + fmt(stats.defenses || 0) + ' · 격파 ' +
          fmt(stats.kills || 0) + ' · 파견 ' + fmt(stats.dispatches || 0) +
          ' · 증원 ' + fmt(stats.reinforcements || 0) + ' · 철수 ' +
          fmt(stats.withdrawals || 0) + ' · 최근 ' +
          escapeHtml(row.lastAction || '대기') + '</div></div>';
      }).join('');
    return '<div class="ai-roster-group"><h3><span class="legend-dot" style="background:' +
      info.color + '">' + info.flag + '</span> ' + info.name + '군 AI 유저 5명' +
      (faction === state.playerFaction ? ' · 내 세력' : '') + '</h3>' +
      rows + '</div>';
  }).join('');
  const aiRosterCard = '<section class="card ai-roster-card">' +
    '<div class="card-head"><span class="card-icon">🤖</span>' +
    '<h2>AI 유저 40명</h2><span class="muted">세력별 5명 · 성향별 판단</span></div>' +
    '<p class="muted">공격형·수비형·지원형·균형형·기동형이 각 세력에 한 명씩 있어 ' +
    '파견·증원·철수와 타겟·지원 요청 반응을 따로 합니다. 내 세력 AI도 ' +
    '플레이어가 정한 타겟을 바꾸지 않습니다.</p>' +
    '<div class="ai-roster-groups">' + aiRosterGroups + '</div></section>';
  const unificationRows = (meta.unificationHistory || []).slice().reverse()
    .map((h) => '<div class="record-row"><span>' + h.campaign + '번째 판 · ' +
      escapeHtml(h.factionName || '') + '군 통일 · 도전 단계 ' +
      (h.challengeLevel || 0) + '</span><strong>' +
      (h.choice === 'continue' ? '계속 통치/저항'
        : h.choice === 'new-campaign' ? '새 판 시작'
          : h.choice === 'challenge' ? '도전 재시작' : '선택 대기') +
      '</strong></div>').join('');
  const historyRows = meta.seasonHistory.slice().reverse().map((h) =>
    '<div class="record-row"><span>시즌 ' + h.number + ' · 목표 ' +
    h.goalsDone + '/' + SEASON_GOALS.length + ' · 점령 ' + h.captures +
    ' · 방어 ' + h.defenses + ' · 최대 ' + h.peakCastles + '성</span>' +
    '<strong>금 +' + fmt(h.rewardGold) + '</strong></div>').join('');
  const weeklyEvent = currentWeeklyEvent();
  const eventDefinition = weeklyEvent
    ? weeklyEventDefinition(weeklyEvent.id) : null;
  const eventFortress = weeklyEvent
    ? data.fortresses.find((f) => f.id === weeklyEvent.castleId) : null;
  const difficulty = difficultyProfile(state);
  const eventCard = weeklyEvent
    ? '<section class="card event-card"><div class="card-head">' +
      '<span class="card-icon">' + eventDefinition.icon + '</span><h2>주간 이벤트 · ' +
      eventDefinition.name + '</h2><span class="muted">' +
      weeklyEventRemainingText(weeklyEvent, Date.now()) + '</span></div>' +
      '<p>' + eventDefinition.desc + ' <strong>' +
      (eventFortress ? eventFortress.name : '') + '</strong>에 이벤트 부대 ' +
      fmt(weeklyEvent.troops) + '/' + fmt(weeklyEvent.maxTroops) +
      '명이 있다. 내 부대를 그 성으로 보내면 성 전투와 별도로 자동 토벌한다.</p>' +
      '<p class="muted">보상 금 ' + fmt(weeklyEventReward(state, weeklyEvent).gold) +
      ' · 군량 ' + fmt(weeklyEventReward(state, weeklyEvent).grain) +
      ' · 명성 ' + fmt(weeklyEventReward(state, weeklyEvent).fame) +
      ' + 장비 1개 + 자기 세력 장수 복사본 1개' +
      (weeklyEvent.completed ? ' · 이번 주는 토벌 완료' : '') + '</p>' +
      '<button class="primary" data-action="select-castle" data-castle="' +
      weeklyEvent.castleId + '">' +
      ((eventFortress ? eventFortress.name : '이벤트 성') +
        directionParticle(eventFortress ? eventFortress.name : '이벤트 성')) +
      ' 이동</button></section>'
    : '';
  const difficultyCard = '<section class="card"><div class="card-head">' +
    '<span class="card-icon">📈</span><h2>난이도 곡선</h2><span class="muted">' +
    RANKS[state.rank].name + ' · 시즌 ' + season.number + '</span></div>' +
    '<p>적 AI 전투력 ×' + difficulty.aiPowerMultiplier.toFixed(2) +
    ' · 병력 회복 ×' + difficulty.aiRegenMultiplier.toFixed(2) +
    ' · 적 성 수비대 ×' + difficulty.garrisonPowerMultiplier.toFixed(2) +
    ' · 전쟁 보상 ×' + difficulty.warRewardMultiplier.toFixed(2) +
    '</p><p class="muted">' + state.campaign.number + '번째 판 · 도전 단계 ' +
    difficulty.challengeLevel + ' · 관직·시즌·도전 단계가 오를수록 완만히 강해지고 보상도 함께 오른다. ' +
    '아군 AI 유저에게는 적용하지 않는다.</p></section>';
  const endgameSummary = (() => {
    const status = endgameStatus(state, data);
    if (!['pending', 'ruling', 'resistance'].includes(status.endgame.status)) {
      return endgameCardHtml();
    }
    const winner = FACTION_INFO[status.endgame.winner];
    return '<section class="card endgame-card"><div class="card-head">' +
      '<span class="card-icon">👑</span><h2>천하통일 · ' + winner.name + '군</h2>' +
      '<span class="muted">' + status.campaign.number + '번째 판</span></div>' +
      '<p class="muted">새 판·도전 재도전 선택은 지도 탭 천하통일 카드에서 합니다. ' +
      '여기서는 기록만 확인합니다.</p>' +
      '<button class="primary" data-action="go-map-recruit">🗺 지도에서 선택하기</button></section>';
  })();
  return endgameSummary + eventCard + difficultyCard +
    '<section class="card missions-card season-card">' +
    '<div class="card-head"><span class="card-icon">🏆</span><h2>시즌 ' +
    season.number + '</h2><span class="muted">7일 주기 · ' +
    seasonRemainingText(state, Date.now()) +
    ' · 못 받은 완료 보상은 시즌 종료 때 자동 정산</span></div>' +
    goalRows + '</section>' +
    '<section class="card missions-card"><div class="card-head">' +
    '<span class="card-icon">🏅</span><h2>업적</h2><span class="muted">평생 누적</span></div>' +
    achievementRows + '</section>' +
    '<section class="card"><div class="card-head"><span class="card-icon">📖</span>' +
    '<h2>내 기록</h2></div>' + recordRows + '</section>' +
    '<section class="card"><div class="card-head"><span class="card-icon">🗺</span>' +
    '<h2>세력 현황</h2></div><table class="rank-table"><thead><tr><th>순위</th>' +
    '<th>세력</th><th>보유 성</th><th>총병력</th></tr></thead><tbody>' +
    factionRows + '</tbody></table></section>' + aiRosterCard +
    '<section class="card"><div class="card-head"><span class="card-icon">🎖</span>' +
    '<h2>누적 명성 순위</h2><span class="muted">AI 유저 개인 명성 기준</span></div>' +
    '<table class="rank-table"><thead><tr><th>순위</th><th>이름</th><th>소속·관직</th>' +
    '<th>누적 명성</th></tr></thead><tbody>' +
    topRows.map(rankRowHtml).join('') +
    (playerRow && playerRow.place > 10 ? rankRowHtml(playerRow) : '') +
    '</tbody></table></section>' +
    (unificationRows
      ? '<section class="card"><div class="card-head"><span class="card-icon">👑</span>' +
        '<h2>천하통일 기록</h2></div>' + unificationRows + '</section>'
      : '') +
    (historyRows
      ? '<section class="card"><div class="card-head"><span class="card-icon">🗄</span>' +
        '<h2>지난 시즌</h2></div>' + historyRows + '</section>'
      : '');
}

function guideCardHtml() {
  const ux = state.uxProgress || {};
  if (ux.guideDismissed || guideDone()) return '';
  const steps = guideSteps();
  const currentIndex = steps.findIndex((step) => !step.done);
  if (currentIndex < 0) return '';
  const current = steps[currentIndex];
  // 큰 단계 카드 대신 한 줄 띠: 완료는 작은 체크, 현재 단계와 다음 행동만 보인다.
  const marks = steps.map((step, i) =>
    '<span class="guide-mark' + (step.done ? ' done'
      : i === currentIndex ? ' current' : ' todo') + '" aria-hidden="true">' +
    (step.done ? '✓' : i === currentIndex ? String(i + 1) : '·') +
    '</span>').join('');
  let action = '';
  if (current.action === 'general') {
    action = '<button class="guide-action" data-action="go-general">등용·뽑기</button>';
  } else if (current.action === 'reinforce') {
    action = '<button class="guide-action" data-action="go-map-recruit" ' +
      'title="부대가 전멸해도 편성 목표까지 증원을 계속 보낼 수 있다">' +
      '징병해 증원</button>';
  } else if (!ux.dispatched && currentIndex === 0) {
    action = '<button class="guide-action" data-action="go-map-recruit">징병·편성</button>';
  } else if (!ux.dispatched && currentIndex === 1) {
    const targetId = recommendedTargetId();
    const target = targetId ? data.fortresses.find((f) => f.id === targetId) : null;
    if (target) {
      action = '<button class="guide-action" data-action="select-recommended">' +
        '추천 ' + target.name + '</button>';
    }
  } else if (!ux.dispatched && currentIndex === 2) {
    action = '<button class="guide-action" data-action="go-castle-panel">파견</button>';
  }
  return '<section class="card guide-card guide-strip" aria-label="첫 플레이 안내">' +
    '<span class="guide-marks">' + marks + '</span>' +
    '<span class="guide-current"><span class="guide-kicker">다음</span> ' +
    current.label + '</span>' + action +
    '<button class="guide-dismiss" data-action="dismiss-guide" ' +
    'aria-label="안내 닫기" title="안내 닫기">✕</button></section>';
}


// ---------- 일괄 파견 시트 ----------

function bulkEntries() {
  return state.units.map((unit) => {
    const record = findGeneralRecord(state, unit.generalKey);
    return {
      unitId: unit.id,
      name: unitLabel(unit) +
        (record ? ' (' + generalName(unit.generalKey, record) + ')' : ''),
      troopType: unit.troopType,
      formation: unit.formation || 'balanced',
      skill: record ? generalSkill(record) : null,
      stars: record ? generalStars(record) : 1,
      station: effectiveStation(state, data, unit),
      size: unit.size,
      leadership: generalEffectiveStats(state, unit.generalKey).leadership,
      buff: unitBuff(unit),
      selected: bulkSelection.has(unit.id),
    };
  });
}

function arriveText(minTicks, maxTicks) {
  if (minTicks === null || minTicks === undefined) return '—';
  const min = minTicks * TICK_SECONDS;
  const max = maxTicks * TICK_SECONDS;
  if (max <= 0) return '도착 시간 없음';
  return min === max ? '약 ' + min + '초' : '약 ' + min + '~' + max + '초';
}

// 부대 체크박스 → 합계 병력·군량·도착 시간 미리보기 → 집결/급행 선택해 한 번에 파견.
// 미리보기 수치는 planBulkDispatch가 계산하고 실행(dispatchBulk)도 같은 계획을 쓴다.
function bulkSheetHtml() {
  const fortress = data.fortresses.find((f) => f.id === selectedCastleId) ||
    data.fortresses[0];
  const castle = state.war.castles[fortress.id];
  if (bulkCastleId !== fortress.id) {
    bulkCastleId = fortress.id;
    bulkSelection = new Set();
    bulkTouched = false;
    bulkMode = state.units.length < 2 ? 'express' : 'rally';
  }
  if (!bulkTouched) {
    // 사용자가 만지기 전에는 파견 가능한 부대를 모두 체크해 둔다.
    // 징병으로 병력이 생기면 틱 재렌더에서 자동으로 체크가 살아난다.
    const probe = planBulkDispatch(state, data, fortress.id,
      bulkEntries().map((e) => Object.assign({}, e, { selected: true })), bulkMode);
    bulkSelection = new Set(
      probe.rows.filter((row) => !row.blocked).map((row) => row.unitId));
  }
  const entries = bulkEntries();
  const plan = planBulkDispatch(state, data, fortress.id, entries, bulkMode);
  const planRally = bulkMode === 'rally' ? plan
    : planBulkDispatch(state, data, fortress.id, entries, 'rally');
  const planExpress = bulkMode === 'express' ? plan
    : planBulkDispatch(state, data, fortress.id, entries, 'express');
  const enemyMain = opposingMainType(fortress, castle);
  const rows = plan.rows.map((row) => {
    const unit = state.units.find((u) => u.id === row.unitId);
    const troop = troopTypeById(data, row.troopType);
    const stationFortress = data.fortresses.find((f) => f.id === row.station);
    const detail = row.ok
      ? (row.reinforce ? '증원 ' : '파견 ') + fmt(row.troops) +
        '명 · 군량 ' + fmt(row.grainCost) +
        ' · 도착 ' + arriveText(row.arriveTicks, row.arriveTicks) +
        (row.reason && row.reason !== '증원 행군' ? ' · ' + row.reason : '')
      : row.reason;
    return '<label class="bulk-row' + (row.blocked ? ' blocked' : '') +
      (row.selected ? ' checked' : '') + '">' +
      '<input type="checkbox" class="bulk-check" data-unit="' + row.unitId + '"' +
      (row.selected ? ' checked' : '') + (row.blocked ? ' disabled' : '') +
      ' aria-label="' + (unit ? unitLabel(unit) : row.name) + ' 선택">' +
      '<span class="bulk-main"><span class="bulk-name">' +
      (unit ? recordPortraitHtml(findGeneralRecord(state, unit.generalKey),
        'portrait-mini') : '') + troop.icon + ' ' +
      (unit ? unitLabel(unit) : row.name) + ' ' +
      formationOf(row.formation).icon + formationOf(row.formation).name + ' ' +
      counterBadgeHtml(row.troopType, enemyMain, row.skill, row.stars) + '</span>' +
      '<span class="bulk-sub">현재 ' + fmt(row.currentTroops) +
      ' · 목표 ' + fmt(row.size) + ' · 상한 ' + fmt(row.unitCap) + '명 · ' +
      (unit ? unitStatusText(unit) : (stationFortress ? stationFortress.name : '')) +
      (unit ? ' · ' + conditionText(unit) : '') +
      '</span>' +
      '<span class="bulk-sub' + (row.ok ? ' ok' : ' lack') + '">' + detail +
      '</span></span></label>';
  }).join('');
  const modeBtn = (mode, label, modePlan) =>
    '<button class="bulk-mode-btn' + (bulkMode === mode ? ' selected' : '') +
    '" data-action="bulk-mode" data-mode="' + mode + '">' + label +
    '<span class="btn-sub">' +
    (mode === 'rally' ? '여러 부대 동시 도착용 · ' : '') + '도착 ' +
    arriveText(modePlan.minArriveTicks, modePlan.maxArriveTicks) + '</span></button>';
  return '<h2>👥 일괄 파견 → ' + fortress.name + '</h2>' +
    '<p class="muted">보낼 부대를 체크하세요. 병력·군량·파견 상한은 위 부대부터 ' +
    '차례로 배정되고, 모자라면 일부만 나갑니다. 상성 馬 기병 ▶ 弓 궁병 ▶ 扇 책사 ▶ 劍 보병 ▶ 馬 기병.' +
    (state.character
      ? ' 군주 지력으로 행군 ' + pctText(rulerEffects(state).marchBonusPct) +
        ' · 집결 대기 ' + (rulerEffects(state).rallyWaitTicks * TICK_SECONDS) + '초.'
      : '') + '</p>' +
    (plan.betrayalFaction
      ? '<p class="action-alert">🕊 ' +
        FACTION_INFO[plan.betrayalFaction].name + '군과 협정 중이다. ' +
        (plan.betrayalWaitTicks > 0
          ? '협정을 맺은 지 얼마 안 돼 ' + (plan.betrayalWaitTicks * TICK_SECONDS) +
            '초 동안은 배신 파견을 할 수 없다.'
          : '파견하면 배신으로 처리돼 협정이 파기되고 명성 -' +
            BETRAY_FAME_PENALTY + ' · 금 ' +
            fmt(BETRAY_SPOILS_GOLD -
              Math.min(state.gold,
                (activePactWith(state, plan.betrayalFaction) || {}).goldBonus || 0)) +
            ' (예물 반환 포함).') + '</p>'
      : '') +
    (availableTroops() <= 0
      ? '<p class="action-alert">⚠ 보낼 병사가 없습니다. 지도 빠른 징병에서 먼저 모으세요.</p>' +
        '<button class="primary" data-action="go-map-recruit">' +
        '🗺 지도 빠른 징병으로 가기</button>'
      : '') +
    '<div class="bulk-list">' + rows + '</div>' +
    '<div class="bulk-mode-row">' +
    (state.units.length < 2
      ? modeBtn('express', '🐎 즉시 급행', planExpress) +
        modeBtn('rally', '⚔ 집결 진격', planRally)
      : modeBtn('rally', '⚔ 집결 진격', planRally) +
        modeBtn('express', '🐎 즉시 급행', planExpress)) + '</div>' +
    '<p class="bulk-summary">선택 <strong>' + plan.okCount + '부대</strong> · 합계 병력 ' +
    '<strong>' + fmt(plan.totalTroops) + '명</strong> · 군량 <strong>' +
    fmt(plan.totalGrain) + '</strong> (보유 ' + fmt(state.grain) + ') · 도착 ' +
    '<strong>' + arriveText(plan.minArriveTicks, plan.maxArriveTicks) + '</strong></p>' +
    '<button class="primary bulk-dispatch-btn" data-action="bulk-dispatch"' +
    (plan.okCount > 0 ? '' : ' disabled') + '>👥 ' + plan.okCount + '부대 일괄 파견' +
    '<span class="btn-sub">' +
    (plan.okCount > 0
      ? (bulkMode === 'rally' ? '집결 진격' : '즉시 급행') + ' · 병력 ' +
        fmt(plan.totalTroops) + '명 · 군량 ' + fmt(plan.totalGrain)
      : '보낼 수 있는 부대를 체크하세요') +
    '</span></button>';
}

function menuHtml() {
  const claimable = totalClaimable();
  const checkinCan = checkinStatus(state, Date.now()).canClaim;
  const traitPicks = totalAvailableTraitPicks(state);
  const hasDipOffer = Boolean(state.war && state.war.diplomacy &&
    state.war.diplomacy.offer && Date.now() < state.war.diplomacy.offer.expiresAt);
  const item = (sheet, icon, title, sub, badge) =>
    '<button class="menu-item" data-action="open-sheet" data-sheet="' + sheet + '">' +
    '<span class="menu-icon">' + icon + '</span>' +
    '<span class="menu-main"><strong>' + title + '</strong>' +
    '<span class="btn-sub">' + sub + '</span></span>' +
    (badge ? '<span class="menu-badge">' + badge + '</span>' : '') +
    '</button>';
  return '<h2>☰ 메뉴</h2>' +
    '<p class="muted">빠른 이동 메뉴입니다. 계정 정보·튜토리얼·설정·도움말은 하단 더보기 탭에서 봅니다.</p>' +
    (claimable > 0
      ? '<button class="primary claim-all-btn" data-action="claim-all-rewards">' +
        '🎁 받을 보상 ' + claimable + '개 모두 받기</button>' : '') +
    '<div class="menu-grid">' +
    item('checkin', '📅', '7일 출석', '매일 연속 접속 보상', checkinCan ? 'NEW' : '') +
    item('traits', '🌟', '군주 특성', '관직 2택 1 · 시즌 포인트', traitPicks > 0 ? traitPicks : '') +
    item('diplomacy', '🕊', '외교·협정', '휴전·동맹·배신 카드', hasDipOffer ? '!' : '') +
    item('friends', '🤝', '친구 공유', '읽기 전용 스냅샷 코드', '') +
    item('missions', '📜', '임무', '오늘·주간 임무와 보상',
      claimableCount(state) > 0 ? claimableCount(state) : '') +
    item('records', '🏆', '시즌·업적·순위', '시즌·업적·주간 리더보드',
      seasonClaimableCount(state) + achievementClaimableCount(state) > 0
        ? seasonClaimableCount(state) + achievementClaimableCount(state) : '') +
    item('locations', '📍', '내 성·부대 위치', '거점과 부대 실제 위치', '') +
    item('log', '⚔', '로그·채팅', '전투 소식과 세력 대화', '') +
    item('shop', '🛒', '상점·보석', '보석 💎 ' + fmt(state.gems || 0) +
      ' · 광고 보상·상점', '') +
    '</div>';
}

function sheetHtml() {
  if (!openSheet) return '';
  let content = '';
  if (openSheet === 'menu') content = menuHtml();
  else if (openSheet === 'checkin') content = checkinSheetHtml(state, Date.now());
  else if (openSheet === 'traits') content = traitsCardHtml(state);
  else if (openSheet === 'diplomacy') content = diplomacySheetHtml(state, data, Date.now());
  else if (openSheet === 'friends') content = friendShareSheetHtml(state, data, Date.now(), friendViewSnapshot);
  else if (openSheet === 'units') content = unitSheetHtml();
  else if (openSheet === 'locations') content = unitLocationsHtml();
  else if (openSheet === 'missions') content = missionsCardHtml();
  else if (openSheet === 'records') content = recordsHtml() + leaderboardCardHtml(state, Date.now(), data);
  else if (openSheet === 'log') content = logPanelHtml();
  else if (openSheet === 'info') content = myInfoHtml() + rankCardHtml();
  else if (openSheet === 'castle') content = castleDetailHtml();
  else if (openSheet === 'bulk') content = bulkSheetHtml();
  else if (openSheet === 'shop') content = shopSheetHtml(state, Date.now());
  else if (openSheet === 'event') content = weeklyEventSheetHtml();
  return '<div class="sheet-overlay" data-action="close-sheet">' +
    '<div class="sheet" role="dialog">' +
    '<button class="sheet-close" data-action="close-sheet" data-close="1" aria-label="닫기">✕ 닫기</button>' +
    content + '</div></div>';
}

function endgameSetupHtml() {
  const faction = FACTION_INFO[endgameFaction] ? endgameFaction
    : state.playerFaction;
  const startData = data.generals.find(
    (g) => g.unlock === 'start' && g.faction === faction);
  const collected = Object.values(state.account && state.account.generals || {})
    .filter((record) => !startData || record.id !== startData.id)
    .sort((a, b) => (b.stars || 1) - (a.stars || 1) ||
      (b.copies || 1) - (a.copies || 1));
  if (endgameLegacyIds === null) {
    endgameLegacyIds = new Set(collected.slice(0, 2).map((r) => r.id));
  }
  const factionChips = FACTIONS.map((id) => {
    const info = FACTION_INFO[id];
    return '<button class="general-chip' + (faction === id ? ' selected' : '') +
      '" data-action="endgame-faction" data-faction="' + id + '">' +
      info.flag + ' ' + info.name + '군' +
      '<span class="btn-sub">' + info.leader +
      (id === state.playerFaction ? ' · 현재 세력' : ' · 세력 변경') +
      '</span></button>';
  }).join('');
  // 도감이 커지면 후보가 수십 명이 돼 실행 버튼이 화면 밖으로 밀린다.
  // 기본은 선택된 장수와 별 높은 순 상위 8명만 보여주고 나머지는 펼친다.
  const ordered = collected.slice().sort((a, b) =>
    Number(endgameLegacyIds.has(b.id)) - Number(endgameLegacyIds.has(a.id)));
  const visible = endgameLegacyExpanded ? ordered : ordered.slice(0, 8);
  const legacyChips = collected.length === 0
    ? '<p class="muted">도감에 계승할 장수가 아직 없다.</p>'
    : visible.map((record) => {
        const g = generalById(data, record.id);
        const selected = endgameLegacyIds.has(record.id);
        return '<button class="general-chip' + (selected ? ' selected' : '') +
          '" data-action="endgame-legacy" data-id="' + record.id + '">' +
          portraitHtml(record.id, 'portrait-chip', g ? g.name : record.id) +
          (g ? g.name : record.id) + ' ★' + (record.stars || 1) +
          '<span class="btn-sub">' + (selected ? '✓ 계승 선택됨' : '눌러서 계승') +
          ' · 보유 ×' + (record.copies || 1) + '</span></button>';
      }).join('') +
      (collected.length > 8
        ? '<button class="general-chip legacy-toggle" ' +
          'data-action="endgame-legacy-toggle">' +
          (endgameLegacyExpanded ? '후보 접기' : '후보 ' + collected.length + '명 모두 보기') +
          '<span class="btn-sub">선택 ' + endgameLegacyIds.size + '/2명</span></button>'
        : '');
  const legacyNames = Array.from(endgameLegacyIds).map((id) => {
    const g = generalById(data, id);
    return g ? g.name : id;
  });
  return '<div class="endgame-setup">' +
    '<p class="endgame-summary">새 판 준비: <strong>' + FACTION_INFO[faction].name +
    '군</strong> · 계승 장수 <strong>' + endgameLegacyIds.size + '/2명</strong>' +
    (legacyNames.length ? ' (' + legacyNames.join('·') + ')' : ' (선택 안 해도 시작 가능)') +
    '</p>' +
    '<p class="contingent-title">새 판 세력 (바꾸면 그 세력 장수를 새로 모을 수 있다)</p>' +
    '<div class="general-chips">' + factionChips + '</div>' +
    '<p class="contingent-title">계승 장수 최대 2명 (도감 성장 그대로 처음부터 함께)</p>' +
    '<div class="general-chips">' + legacyChips + '</div>' +
    '<p class="muted">계정 유지: 군주·군주 특성 선택(관직 도달 시 활성)·장수 도감(별·복사본)·' +
    '장비·보석·기록·뽑기 천장·임무·시즌 진행도. ' +
    '새 판 초기화: 지도·병력 700·금 6,000·군량 1,800·관직·명성·장수 등용. ' +
    '시설은 절반 계승한다. 나머지 도감 장수는 별이 높을수록 비싼 재등용으로 돌아온다.</p></div>';
}

function endgameButtonsHtml(status) {
  const endgame = status.endgame;
  if (!['pending', 'ruling', 'resistance'].includes(endgame.status)) return '';
  const isPlayerWinner = endgame.winner === state.playerFaction;
  const challenge = status.campaign.challengeLevel || 0;
  const armText = (choice, label) => endgameArmedChoice === choice
    ? '정말 ' + label + '? 다시 누르면 실행' : label;
  const continueBtn = endgame.status === 'pending'
    ? '<button class="primary" data-action="endgame-choice" data-choice="continue">' +
      (isPlayerWinner ? '👑 계속 통치' : '⚔ 계속 저항') +
      '<span class="btn-sub">' + (isPlayerWinner
        ? '2시간마다 통일 배당 · 기록에서 나중에 새 판 가능'
        : '성·병력이 없으면 의병이 모여 최소 병력을 채운다') + '</span></button>'
    : '';
  const challengeBtn = isPlayerWinner && challenge >= MAX_CHALLENGE_LEVEL
    ? '<button disabled>🔥 최고 도전 단계<span class="btn-sub">새 판으로 다시 시작</span></button>'
    : '<button data-action="endgame-choice" data-choice="challenge">' +
      armText('challenge', isPlayerWinner ? '🔥 난이도 올려 재도전' : '🌱 난이도 낮춰 재도전') +
      '<span class="btn-sub">지도 초기화 · 도전 단계 ' + challenge + ' → ' +
      Math.max(0, Math.min(MAX_CHALLENGE_LEVEL, challenge + (isPlayerWinner ? 1 : -1))) +
      ' · 계정 성장 유지·판 성장 초기화</span></button>';
  return endgameSetupHtml() + '<div class="endgame-actions">' + continueBtn +
    '<button data-action="endgame-choice" data-choice="new-campaign">' +
    armText('new-campaign', '🏯 새 판 시작') +
    '<span class="btn-sub">지도 초기화 · 도전 단계 유지 · 기록 보관됨</span></button>' +
    challengeBtn + '</div>';
}

function endgameCardHtml() {
  const status = endgameStatus(state, data);
  const endgame = status.endgame;
  const leader = FACTION_INFO[status.faction];
  if (['pending', 'ruling', 'resistance'].includes(endgame.status)) {
    const winner = FACTION_INFO[endgame.winner];
    const isPlayerWinner = endgame.winner === state.playerFaction;
    return '<section class="card endgame-card"><div class="card-head">' +
      '<span class="card-icon">👑</span><h2>천하통일 · ' + winner.name + '군</h2>' +
      '<span class="muted">' + status.campaign.number + '번째 판 · 도전 단계 ' +
      (status.campaign.challengeLevel || 0) + '</span></div>' +
      '<p>' + (isPlayerWinner
        ? '성 ' + status.total + '곳이 모두 우리 깃발 아래 섰다. 통일 기록은 보관됐고, 이제 다음 길을 고를 수 있다.'
        : winner.name + '군이 전 성을 차지했다. 계속 저항해 되찾거나, 기록을 남기고 새 판을 시작할 수 있다.') +
      '</p>' + endgameButtonsHtml(status) + '</section>';
  }
  if (status.pressureActive) {
    const pressure = FACTION_INFO[endgame.pressureFaction];
    const minutes = Math.ceil(status.pressureRemainingTicks * TICK_SECONDS / 60);
    return '<section class="card pressure-card"><div class="card-head">' +
      '<span class="card-icon">⚔</span><h2>연합 견제 중</h2>' +
      '<span class="muted">약 ' + minutes + '분 남음</span></div>' +
      '<p><strong>' + pressure.flag + ' ' + pressure.name + '군 ' +
      status.counts[endgame.pressureFaction] + '/' + status.total + '성</strong> · ' +
      (endgame.pressureFaction === state.playerFaction
        ? '다른 세력들이 약한 국경 성을 노린다. 전방 성은 수성 태세, 부대는 방진이 유리하다. 불가침 세력은 약속을 지킨다.'
        : (endgame.pressureRewardClaims || 0) >= PRESSURE_REWARD_MAX_CLAIMS
          ? '이번 판 견제 보상은 ' + PRESSURE_REWARD_MAX_CLAIMS +
            '회를 모두 받아 더 지급되지 않는다.'
          : '선두 세력의 약한 성을 빼앗으면 견제 보상을 받는다. 이번 판 ' +
            ((endgame.pressureRewardClaims || 0) + 1) + '/' +
            PRESSURE_REWARD_MAX_CLAIMS + '회차 · 금 ' +
            fmt(Math.floor(12000 *
              PRESSURE_REWARD_FACTORS[endgame.pressureRewardClaims || 0])) +
            '·군량 ' + fmt(Math.floor(4000 *
              PRESSURE_REWARD_FACTORS[endgame.pressureRewardClaims || 0])) +
            '·명성 ' + fmt(Math.floor(800 *
              PRESSURE_REWARD_FACTORS[endgame.pressureRewardClaims || 0])) +
            '·보석 ' + Math.floor(20 *
              PRESSURE_REWARD_FACTORS[endgame.pressureRewardClaims || 0]) + '.') +
      '</p></section>';
  }
  if (status.castles >= 25) {
    return '<p class="dominance-line">👑 선두 ' + leader.flag + ' ' + leader.name +
      '군 ' + status.castles + '/' + status.total + '성 · 내 성 ' +
      status.playerCastles + '곳 · 통일까지 ' + status.remainingCastles +
      '성 · 남은 세력 ' + status.aliveFactions + '개' +
      (status.pressureIn > 0
        ? ' · 연합 견제까지 선두 ' + status.pressureIn + '성'
        : ' · 35성 연합 견제 구간') + ' · ' +
      status.campaign.number + '번째 판 · 도전 단계 ' +
      (status.campaign.challengeLevel || 0) + '</p>';
  }
  return '';
}

function mapHtml() {
  if (!selectedCastleId || !state.war.castles[selectedCastleId]) {
    // 첫 화면부터 실제로 칠 수 있는 성이 보이게 추천 성 → 본거지 순으로 고른다.
    selectedCastleId = recommendedTargetId() ||
      FACTION_INFO[state.playerFaction].home;
  }
  if (!state.units.some((u) => u.id === selectedUnitId)) {
    selectedUnitId = state.units[0].id;
  }
  const owned = ownedCastleIds(state, data, state.playerFaction).length;
  const legend = FACTIONS.map((faction) => {
    const info = FACTION_INFO[faction];
    const count = ownedCastleIds(state, data, faction).length;
    const fallen = count === 0;
    return '<span class="legend-item' + (fallen ? ' fallen' : '') +
      '"><span class="legend-dot" style="background:' +
      info.color + '">' + info.flag + '</span>' + info.name + ' ' +
      count + (fallen ? ' 멸망' : '') + '</span>';
  }).join('');
  const battles = data.fortresses.filter(
    (f) => castleTotals(state.war.castles[f.id]).attack > 0).length;
  const zoomBtnLabel = mapZoomLevel === 1
    ? '🔍 기본 350%' : mapZoomLevel === 2 ? '🔍 500%' : '🔍 기본 350%로';
  return (
    offlineCardHtml() +
    '<section class="card map-card' + (mapFocus ? ' map-focus' : '') + '">' +
    '<div class="card-head map-head"><h2>지도</h2><span class="muted">🏠 ' +
    homeFortress().name + ' · ' + owned +
    '/' + data.fortresses.length + '성 · ⚔' + battles + '</span>' +
    '<div class="map-head-actions">' +
    '<button class="zoom-btn" data-action="toggle-zoom" aria-label="' +
    (mapZoomLevel === 0 ? '지도 기본 350%로 확대'
      : mapZoomLevel === 1 ? '지도 500%로 더 확대' : '지도 기본 350%로 축소') + '">' +
    zoomBtnLabel +
    '</button>' +
    '<button class="zoom-btn whole-map-btn' + (mapZoomLevel === 0 ? ' selected' : '') +
    '" data-action="zoom-whole" aria-label="전체 맵 보기">🗺 전체 맵</button>' +
    (state.uxProgress && state.uxProgress.dispatched
      ? weeklyEventButtonHtml() : '') +
    '<button class="zoom-btn focus-btn" data-action="toggle-map-focus">' +
    (mapFocus ? '접기 해제' : '지도 크게') + '</button></div></div>' +
    '<div class="map-legend">' + legend + '</div>' +
    '<div class="map-wrap' +
    (mapZoomLevel > 0 ? ' zoomed zoom-' + (mapZoomLevel === 1 ? '350' : '500') : '') +
    '"><div class="map-inner">' +
    mapEdgesSvg() + data.fortresses.map(castleNodeHtml).join('') + marchOverlayHtml() +
    '</div></div></section>' +
    endgameCardHtml() +
    diplomacyOfferBannerHtml(state, Date.now()) +
    guideCardHtml() +
    // 파견·철수가 있는 성 패널을 지도 바로 아래에 둔다. 부대 편성은 부대 탭으로
    // 분리했고, 지도 아래에는 빠른 징병만 남긴다.
    castlePanelHtml() +
    (mapFocus ? '' : quickActionsHtml())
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
      ? '<ul class="log-list">' + pending.warSummary.map((line) => '<li>' + escapeHtml(line) + '</li>').join('') + '</ul>'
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
    const next = facilityRateAt(kind, level + 1, state);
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
  const bulk = facilityBulkPlan(state);
  const bulkNames = { market: '시장', farm: '농지', barracks: '병영' };
  const bulkSummary = bulk.steps.length > 0
    ? bulk.steps.map((step) => bulkNames[step.kind] + ' Lv.' + step.to)
      .join(' · ')
    : '';
  const bulkButton = '<button class="primary facility-bulk-btn" ' +
    'data-action="upgrade-bulk"' +
    (bulk.steps.length === 0 ? ' disabled' : '') + '>' +
    '시설 일괄 레벨업 최대 ' + FACILITY_BULK_MAX_STEPS + '회' +
    '<span class="btn-sub">' +
    (bulk.steps.length > 0
      ? '가장 싼 시설부터 ' + bulk.steps.length + '회 · 금 ' +
        fmt(bulk.totalCost) + ' · ' + bulkSummary
      : bulk.allMaxed
        ? '시설이 전부 최대 단계'
        : '금 ' + fmt(Math.ceil(bulk.cheapestNext - state.gold)) +
          ' 부족 — 가장 싼 레벨업 금 ' + fmt(bulk.cheapestNext)) +
    '</span></button>';
  return '<section class="card facility-card">' +
    '<div class="card-head"><span class="card-icon">🏛</span><h2>내정 시설</h2>' +
    '<span class="muted">금·군량·병력 상한' +
    (state.character
      ? ' · 군주 통솔 +' + fmt(rulerEffects(state).troopCapBonus)
      : '') + '</span></div>' +
    '<div class="facility-grid">' + cells + '</div>' + bulkButton +
    '</section>';
}

// 군량 시장: 금·군량 한쪽만 쌓일 때 쓰는 선택 교환(유지비 아님).
// 매수·매도 가격 차이가 있어 왕복으로 자원이 늘지 않는다.
function resourceExchangeHtml() {
  const exchangeButton = (kind, times) => {
    const buy = kind === 'buy-grain';
    const giveAmount = 500 * times;
    const getAmount = (buy ? 400 : 350) * times;
    const balance = buy ? state.gold : state.grain;
    const lack = Math.ceil(giveAmount - balance);
    const giveLabel = buy ? '금' : '군량';
    const getLabel = buy ? '군량' : '금';
    return '<button data-action="resource-exchange" data-kind="' + kind +
      '" data-times="' + times + '"' + (lack > 0 ? ' disabled' : '') + '>' +
      giveLabel + ' ' + fmt(giveAmount) + ' → ' + getLabel + ' +' +
      fmt(getAmount) + (times > 1 ? ' (' + times + '회분)' : '') +
      '<span class="btn-sub">' +
      (lack > 0
        ? giveLabel + ' ' + fmt(lack) + ' 부족'
        : buy ? '파견·전술 군량 확보' : '징병·등용 금 확보') +
      '</span></button>';
  };
  return '<section class="card exchange-card">' +
    '<div class="card-head"><span class="card-icon">🌾</span>' +
    '<h2>군량 시장</h2><span class="muted">금 ' + fmt(state.gold) +
    ' · 군량 ' + fmt(state.grain) + '</span></div>' +
    '<p class="muted">파견 군량이 모자라거나 군량이 쌓였을 때만 쓰는 교환입니다. ' +
    '가격 차이 때문에 되팔아 이득을 볼 수는 없습니다.</p>' +
    '<div class="exchange-grid">' +
    exchangeButton('buy-grain', 1) + exchangeButton('sell-grain', 1) +
    exchangeButton('buy-grain', 5) + exchangeButton('sell-grain', 5) +
    '</div></section>';
}

function homeHtml() {
  const cap = troopCap(state);
  const totals = playerTroopTotals(state, data);
  const base = recruitBaseCastle();
  const home = homeFortress();
  return (
    offlineCardHtml() +
    '<section class="card recruit-status-card">' +
    '<div class="card-head"><span class="card-icon">⚔️</span><h2>병력 현황</h2>' +
    '<span class="muted">징병은 지도 탭 빠른 징병에서 합니다</span></div>' +
    '<div class="troop-status-grid">' +
    '<span>대기<strong>' + fmt(totals.waiting) + '/' + fmt(cap) + '</strong></span>' +
    '<span>예비<strong>' + fmt(totals.reserve) + '</strong></span>' +
    '<span>행군<strong>' + fmt(totals.marching) + '</strong></span>' +
    '<span>집결<strong>' + fmt(totals.deployed) + '</strong></span>' +
    '<span>전체<strong>' + fmt(totals.total) + '</strong></span></div>' +
    '<p class="pool-line">🏠 거점 ' + home.name +
    (base ? ' · 🪖 징병 도시 ' + base.name +
      (state.recruitCastleId ? ' (고정)' : ' (거점을 따라감)') + ' 풀 ' +
      fmt(state.war.castles[base.id].recruitPool) + '/' + fmt(poolMaxFor(base)) +
      ' (' + poolRegenText(base) + ')' : ' · 징병할 내 성 없음') +
    (recruitQueueTotal() > 0
      ? ' · 대기열 ' + fmt(recruitQueueTotal()) + '명 · 약 ' +
        recruitQueueSecondsTotal() + '초' : '') +
    (state.character
      ? ' · 군주 통솔 상한 +' + fmt(rulerEffects(state).troopCapBonus) +
        ' · 충원 ' + recruitPerSecond(state) + '명/초' : '') + '</p>' +
    '<p class="muted">거점은 징병 기본 도시이고 풀 회복·충원이 ' +
    '25% 빠릅니다. 징병 도시는 지도 빠른 징병에서 풀 많은 성으로 따로 고정할 수 ' +
    '있습니다. 한 틱(5초) 징병 상한 ' + fmt(RECRUIT_PER_TICK_CAP) +
    '명 · 도시 풀 부족 시 인접한 내 성에서 군량을 내고 데려옵니다. ' +
    '예비 병력이 남아 있으면 새 징병보다 먼저 소모됩니다.</p>' +
    '<button class="primary" data-action="go-map-recruit">🗺 지도에서 빠른 징병</button>' +
    '<button data-action="open-sheet" data-sheet="locations">🏯 내 성 관리' +
    '<span class="btn-sub">거점·징병 도시·성 태세·부대 위치</span></button>' +
    '</section>' +
    rankCardHtml() +
    facilityGridHtml() +
    resourceExchangeHtml() +
    '<section class="card"><h2>영지 소식</h2><ul class="log-list">' +
    state.homeLog.slice(-12).map((line) => '<li>' + escapeHtml(line) + '</li>').join('') +
    '</ul></section>'
  );
}

function trainHtml() {
  if (!findGeneralRecord(state, trainGeneralKey)) trainGeneralKey = 'main';
  const record = findGeneralRecord(state, trainGeneralKey);
  const stats = generalEffectiveStats(state, trainGeneralKey);
  const training = state.training;
  const chips = allGenerals(state).map(({ key, record: r, isCharacter }) => {
    return '<button class="general-chip' + (trainGeneralKey === key ? ' selected' : '') +
      '" data-action="select-train-general" data-key="' + key + '">' +
      (isCharacter ? '👑 ' : recordPortraitHtml(r, 'portrait-chip')) +
      escapeHtml(generalName(key, r)) +
      (!isCharacter && generalStars(r) > 1
        ? ' ★' + generalStars(r) : '') +
      (!isCharacter && (r.copies || 1) > 1 ? ' ×' + r.copies : '') +
      '<span class="btn-sub">' + (isCharacter ? '군주 Lv.' + r.level
        : key === 'main' ? '주장수' : '장수단') + '</span></button>';
  }).join('');
  let html = '';
  if (training) {
    const trainRecord = findGeneralRecord(state, training.generalId || 'main');
    const remain = Math.max(0, Math.ceil((training.endsAt - Date.now()) / 1000));
    const doneAt = new Date(training.endsAt);
    const hh = String(doneAt.getHours()).padStart(2, '0');
    const mm = String(doneAt.getMinutes()).padStart(2, '0');
    const ss = String(doneAt.getSeconds()).padStart(2, '0');
    html += '<section class="card training-now-card" role="status">' +
      '<strong>🏋 수련 중: ' +
      escapeHtml(generalName(training.generalId || 'main', trainRecord || record)) +
      ' · ' + STAT_NAMES[training.stat] + '</strong>' +
      '<span>남은 시간 <span id="train-remain">' + remain + '</span>초 · 완료 예정 ' +
      hh + ':' + mm + ':' + ss +
      (training.queue > 0
        ? ' · 연속 수련 예약 ' + training.queue + '회 남음' : '') +
      '</span><span class="muted">수련이 끝나야 다음 수련을 예약할 수 있습니다.</span>' +
      '</section>';
  }
  html += '<section class="card"><h2>' +
    escapeHtml(generalName(trainGeneralKey, record)) + ' 수련</h2>' +
    '<div class="general-chips">' + chips + '</div>' +
    '<p class="muted">※ 실패 없음. 숙련도 100%에서 확정 +1. ' +
    (trainGeneralKey === CHARACTER_KEY
      ? '군주 통솔은 병력 상한·징병 속도, 무력은 전체 부대 전투력, ' +
        '지력은 행군·집결 대기·명성에 작용한다. 능력치 상한은 ' +
        CHARACTER_STAT_CAP + '이다.'
      : '장수 통솔이 오르면 그 부대 파견 버프도 커진다.') + '</p>' +
    (state.character ? ''
      : '<button class="sheet-link" data-action="open-character-create">' +
        '👑 군주 만들어서 수련시키기</button>') +
    '</section>';
  for (const stat of ['force', 'wits', 'leadership']) {
    const proficiency = record.proficiency[stat];
    const statCap = trainGeneralKey === CHARACTER_KEY ? CHARACTER_STAT_CAP : 120;
    const capped = record.stats[stat] >= statCap;
    const trainButton = (count) => {
      const cost = TRAIN_COST_GOLD * count;
      const disabled = Boolean(training) || state.gold < cost || capped;
      const label = capped
        ? STAT_NAMES[stat] + ' 상한 ' + statCap + ' 도달'
        : count > 1
          ? '연속 수련 ' + count + '회<span class="btn-sub">금 ' + fmt(cost) +
            ' · ' + (TRAIN_SECONDS * count) + '초 · 숙련도 +100 (확정 +1)' +
            (training ? ' · 수련 중에는 예약 불가'
              : state.gold < cost
                ? ' · 금 ' + fmt(Math.ceil(cost - state.gold)) + ' 부족' : '') +
            '</span>'
          : '수련 1회<span class="btn-sub">금 ' + TRAIN_COST_GOLD + ' · ' +
            TRAIN_SECONDS + '초 · 숙련도 +25' +
            (training ? ' · 수련 중에는 예약 불가'
              : state.gold < TRAIN_COST_GOLD
                ? ' · 금 ' + fmt(Math.ceil(TRAIN_COST_GOLD - state.gold)) + ' 부족' : '') +
            '</span>';
      return '<button class="primary train-btn" data-action="train" data-stat="' +
        stat + '" data-count="' + count + '"' +
        (disabled ? ' disabled' : '') + '>' + label + '</button>';
    };
    const isTrainingThis = Boolean(training) &&
      (training.generalId || 'main') === trainGeneralKey && training.stat === stat;
    html +=
      '<section class="card' + (isTrainingThis ? ' training-active-card' : '') + '">' +
      '<div class="card-head"><h2>' + STAT_NAMES[stat] + ' ' + stats[stat] +
      (isTrainingThis ? ' · 🏋 수련 중' : '') + '</h2>' +
      '<span class="muted">숙련도 ' + proficiency + '%</span></div>' +
      '<div class="gauge"><div class="gauge-fill" style="width:' + proficiency + '%"></div></div>' +
      '<div class="train-actions">' + trainButton(1) + trainButton(4) +
      '</div>' +
      (!training && !capped && state.gold < TRAIN_COST_GOLD
        ? '<p class="lack">금 ' + fmt(Math.ceil(TRAIN_COST_GOLD - state.gold)) + ' 부족</p>' : '') +
      '</section>';
  }
  return html;
}

// 장수 장비 요약 한 줄 (편성 화면·장수 카드 공용, 관리는 장비 구역에서)
function generalEquipmentSummary(key) {
  const items = state.equipment.filter((item) => item.equippedBy === key);
  if (items.length === 0) return '없음';
  return items.map((item) => item.slot + ' ' + item.name +
    (item.level > 0 ? ' +' + item.level : '')).join(' · ');
}

function equipmentOwnerName(ownerKey) {
  if (!ownerKey) return '미장착';
  if (ownerKey === CHARACTER_KEY) {
    return '👑 ' + (state.character ? state.character.name : '군주');
  }
  const record = findGeneralRecord(state, ownerKey);
  return record ? generalName(ownerKey, record) : '미장착';
}

function generalCardHtml(key, record, isMain) {
  const isCharacter = key === CHARACTER_KEY;
  const g = isCharacter ? null : generalById(data, record.id);
  const stats = generalEffectiveStats(state, key);
  const troop = troopTypeById(data, record.troopType);
  const skill = generalSkill(record);
  const at = generalCastleId(state, data, generalMemberId(key));
  const atFortress = at ? data.fortresses.find((f) => f.id === at) : null;
  const unit = state.units.find((u) => u.generalKey === key);
  return '<div class="general-row">' +
    (isCharacter ? '<span class="ruler-portrait">👑</span>'
      : recordPortraitHtml(record, 'portrait-card')) +
    '<div class="general-main">' +
    '<strong class="' + (isCharacter ? 'character-name' : 'rarity-' + g.rarity) +
    '">' + (isCharacter ? '👑 ' : '') +
    escapeHtml(generalName(key, record)) +
    (isCharacter ? '' : starBadgeHtml(record)) +
    (!isCharacter && (record.copies || 1) > 1
      ? ' <span class="copy-badge">×' + record.copies + '</span>' : '') +
    '</strong> ' +
    '<span class="muted">' + (isCharacter
      ? '군주 Lv.' + record.level + ' · 공훈 ' + fmt(record.merit) + ' · 출정하지 않음'
      : g.hanja + ' · ' + RARITY_NAMES[g.rarity] + ' · ' +
        troop.icon + ' ' + troop.name + (isMain ? ' · 주장수' : '')) + '</span>' +
    '<span class="general-stats">무력 ' + stats.force + ' · 지력 ' + stats.wits +
    ' · 통솔 ' + stats.leadership +
    (isCharacter
      ? ' · 전체 부대 전투력 ' + pctText(rulerEffects(state).powerBonusPct)
      : ' · 파견 버프 +' + Math.round(generalBuff(key) * 100) + '%') +
    '</span>' +
    (skill ? '<span class="muted">특기 ' + SKILLS[skill].name + ' — ' + SKILLS[skill].desc + '</span>' : '') +
    (isCharacter ? '' : '<span class="muted">장비 ' +
      generalEquipmentSummary(key) + '</span>') +
    '<span class="muted">' + (isCharacter ? '전체 부대·징병 지휘 중'
      : unit ? unitStatusText(unit)
      : atFortress ? atFortress.name + ' 배치 중' : '대기 중') +
    ' · 숙련도 무' + Math.round(record.proficiency.force) + ' 지' +
    Math.round(record.proficiency.wits) + ' 통' +
    Math.round(record.proficiency.leadership) +
    (unit ? ' · ' + unitLabel(unit) + ' ' + conditionText(unit) : '') + '</span>' +
    '</div>' +
    (isCharacter ? '' : starUpButtonHtml(key, record)) + '</div>';
}

// 별 올리기 버튼: 필요 복사본과 여분을 함께 보여주고, 모자라면 이유를 적는다.
function overflowConvertButtonHtml(kind, key, overflow, rarity) {
  if (overflow <= 0) return '';
  const shards = overflow * (SHARD_BY_RARITY[rarity] || 1);
  return '<button class="overflow-convert-btn" data-action="convert-overflow" ' +
    'data-kind="' + kind + '" data-key="' + key + '">초과 복사본 ' +
    overflow + '개 → 특성 조각 ' + shards + '개 전환</button>';
}

function starUpButtonHtml(key, record) {
  const need = starUpCost(record);
  const g = generalById(data, record.id);
  const convertBtn = overflowConvertButtonHtml('general', key,
    generalOverflowCopies(record), g ? g.rarity : 'common');
  if (need === null) {
    return '<div class="general-actions"><span class="star-max">★5 최고 별</span>' +
      convertBtn + '</div>';
  }
  const spare = (record.copies || 1) - 1;
  const lack = need - spare;
  return '<div class="general-actions">' +
    '<button class="star-up-btn" data-action="star-up" data-key="' + key + '"' +
    (lack > 0 ? ' disabled' : '') + '>⭐ 별 올리기' +
    '<span class="btn-sub">★' + generalStars(record) + '→★' +
    (generalStars(record) + 1) + ' · 복사본 ' + need + '개 소모' +
    (lack > 0 ? ' · 여분 ' + spare + '개 (부족 ' + lack + ')'
      : ' · 여분 ' + spare + '개') +
    '</span></button>' + convertBtn + '</div>';
}

// 돌파 버튼: 필요 복사본과 여분을 보여주고, 모자라면 이유를 적는다.
function breakthroughButtonHtml(item) {
  const need = breakthroughCost(item);
  const convertBtn = overflowConvertButtonHtml('equipment', item.id,
    equipmentOverflowCopies(item), item.rarity);
  if (need === null) {
    return '<span class="star-max">돌파 최고 단계</span>' + convertBtn;
  }
  const spare = (item.copies || 1) - 1;
  const lack = need - spare;
  return '<button class="breakthrough-btn" data-action="breakthrough" data-id="' +
    item.id + '"' + (lack > 0 ? ' disabled' : '') + '>◆ 돌파 ' +
    ((item.breakthrough || 0) + 1) + '단계' +
    '<span class="btn-sub">복사본 ' + need + '개 소모' +
    (lack > 0 ? ' · 여분 ' + spare + '개 (부족 ' + lack + ')'
      : ' · 여분 ' + spare + '개') + '</span></button>' + convertBtn;
}

function generalGachaCardHtml() {
  const gacha = state.generalGacha || { pityEpic: 0, totalDraws: 0 };
  const pool = generalGachaPool(state, data);
  const rates = generalGachaRates(state, data);
  const rateBadges = ['common', 'rare', 'epic', 'legend']
    .filter((rarity) => rates[rarity] !== undefined)
    .map((rarity) => '<span class="stat-badge rarity-' + rarity + '">' +
      RARITY_NAMES[rarity] + ' ' + rates[rarity] + '%</span>').join('');
  const rarityCounts = {};
  for (const g of pool) rarityCounts[g.rarity] = (rarityCounts[g.rarity] || 0) + 1;
  const poolNames = pool.map((g) => {
    const each = rates[g.rarity] && rarityCounts[g.rarity]
      ? (rates[g.rarity] / rarityCounts[g.rarity]) : 0;
    return g.name + ' ' + each.toFixed(each < 1 ? 2 : 1) + '%';
  }).join(' · ');
  const hasUnlocked = pool.some((g) => String(g.unlock || '').startsWith('fortress:'));
  const drawButton = (count, cost, currency) => {
    const balance = currency === 'gems' ? (state.gems || 0) : state.gold;
    const lack = cost - balance;
    const unit = currency === 'gems' ? '보석' : '금';
    return '<button class="primary gacha-btn" data-action="draw-general-gacha" ' +
      'data-count="' + count + '" data-currency="' + currency + '"' +
      (lack > 0 ? ' disabled' : '') +
      '>🎖 장수 ' + count + '회 뽑기<span class="btn-sub">' + unit + ' ' +
      fmt(cost) +
      (lack > 0 ? ' · ' + unit + ' ' + fmt(Math.ceil(lack)) + ' 부족'
        : count === 10 ? ' · 희귀 이상 1명 보장' : '') + '</span></button>';
  };
  const hasEpic = pool.some((g) => g.rarity === 'epic' || g.rarity === 'legend');
  return '<section class="card general-gacha-card" id="general-gacha">' +
    '<div class="card-head"><span class="card-icon">🎖</span>' +
    '<h2>장수 랜덤 뽑기</h2><span class="muted">누적 ' + fmt(gacha.totalDraws) +
    '회</span></div>' +
    '<p class="muted">등용보다 싸게 자기 세력 장수를 랜덤으로 뽑습니다. ' +
    '중복은 별 올리기 재료로 쌓이고, 시작 장수도 나옵니다.</p>' +
    '<p class="muted">등장 장수·개별 확률: ' + poolNames + '</p>' +
    (hasUnlocked
      ? '<p class="muted">건업 해금 장수가 풀에 들어와 기존 장수 개별 확률이 낮아졌다. ' +
        '건업을 잃으면 풀에서 빠진다.</p>' : '') +
    '<div class="general-badges">' + rateBadges + '</div>' +
    (hasEpic
      ? '<p class="muted">천장: 영웅 이상 ' + GENERAL_GACHA_EPIC_PITY +
        '회 안 확정(현재 ' + gacha.pityEpic + '/' + GENERAL_GACHA_EPIC_PITY +
        ')</p>' : '') +
    '<p class="muted">보유 금 ' + fmt(state.gold) + ' · 보석 💎 ' +
    fmt(state.gems || 0) + ' — 금과 보석 중 골라 결제할 수 있습니다.</p>' +
    '<div class="gacha-actions">' +
    drawButton(1, GENERAL_GACHA_COST, 'gold') +
    drawButton(10, GENERAL_GACHA_TEN_COST, 'gold') +
    drawButton(1, GENERAL_GACHA_GEM_COST, 'gems') +
    drawButton(10, GENERAL_GACHA_GEM_TEN_COST, 'gems') + '</div></section>';
}

function generalGachaResultHtml(result) {
  const rows = result.results.map((entry, index) => {
    const g = entry.general;
    const record = entry.record;
    const troop = troopTypeById(data, g.troopType);
    const key = state.general.id === g.id ? 'main' : g.id;
    const need = starUpCost(record);
    const spare = (record.copies || 1) - 1;
    const canStar = need !== null && spare >= need;
    const stats = generalEffectiveStats(state, key);
    return '<div class="gacha-result rarity-border-' + g.rarity +
      '" style="animation-delay:' + (index * 70) + 'ms">' +
      portraitHtml(g.id, 'portrait-mini', g.name) +
      '<div class="gacha-result-main"><strong class="rarity-' + g.rarity +
      '">' + g.name + starBadgeHtml(record) + '</strong>' +
      ' <span class="copy-badge">×' + entry.copies + '</span>' +
      '<span class="muted">' + RARITY_NAMES[g.rarity] + ' · ' + troop.icon +
      ' ' + troop.name + (entry.duplicate ? ' · 중복 쌓임'
        : entry.collectedBefore ? ' · 도감 장수 복귀+복사본' : ' · 새 장수') +
      (entry.pity ? ' · 천장/보장' : '') +
      ' · 무 ' + stats.force + ' 지 ' + stats.wits + ' 통 ' + stats.leadership +
      '</span></div>' +
      '<div class="gacha-result-btns">' +
      (need === null
        ? '<span class="star-max">★5 최고 별</span>'
        : '<button data-action="gacha-star-up" data-key="' + key + '"' +
          (canStar ? '' : ' disabled') + '>⭐ 별 올리기' +
          '<span class="btn-sub">복사본 ' + need + '개' +
          (canStar ? '' : ' · 여분 ' + spare + '개') + '</span></button>') +
      '</div></div>';
  }).join('');
  return '<div class="modal-head"><h2>🎖 장수 랜덤 뽑기 결과</h2>' +
    '<button class="modal-close" data-action="close-modal" aria-label="닫기">✕</button></div>' +
    '<p class="muted">' + (result.currency === 'gems' ? '보석' : '금') + ' ' +
    fmt(result.cost) + ' 사용 · 보유 금 ' + fmt(state.gold) +
    ' · 보석 💎 ' + fmt(state.gems || 0) + ' · 영웅 천장 ' +
    result.generalGacha.pityEpic + '/' +
    GENERAL_GACHA_EPIC_PITY + '</p>' +
    '<div class="gacha-results">' + rows + '</div>' +
    '<button class="primary" data-action="close-modal">확인</button>';
}

function equipmentGachaCardHtml() {
  const gacha = state.gacha || { pityEpic: 0, pityLegend: 0, totalDraws: 0 };
  const rates = ['common', 'rare', 'epic', 'legend'].map((rarity) =>
    '<span class="stat-badge rarity-' + rarity + '">' + RARITY_NAMES[rarity] +
    ' ' + EQUIPMENT_GACHA_RATES[rarity] + '%</span>').join('');
  const drawButton = (count, cost, currency) => {
    const balance = currency === 'gems' ? (state.gems || 0) : state.gold;
    const lack = cost - balance;
    const unit = currency === 'gems' ? '보석' : '금';
    return '<button class="primary gacha-btn" data-action="draw-gacha" data-count="' +
      count + '" data-currency="' + currency + '"' +
      (lack > 0 ? ' disabled' : '') + '>🎁 장비 ' + count +
      '회 뽑기<span class="btn-sub">' + unit + ' ' + fmt(cost) +
      (lack > 0 ? ' · ' + unit + ' ' + fmt(Math.ceil(lack)) + ' 부족'
        : count === 10 ? ' · 희귀 이상 1개 보장' : '') + '</span></button>';
  };
  return '<section class="card equipment-gacha-card" id="equipment-gacha">' +
    '<div class="card-head"><span class="card-icon">🎁</span>' +
    '<h2>장비 뽑기</h2><span class="muted">누적 ' + fmt(gacha.totalDraws) +
    '회</span></div>' +
    '<p class="muted">금이나 보석으로 무기와 장비를 뽑습니다. 중복 장비는 사라지지 않고 ' +
    '보유 수량으로 쌓여 돌파 재료로 씁니다.</p>' +
    '<div class="general-badges">' + rates + '</div>' +
    '<p class="muted">천장: 영웅 이상 ' + EQUIPMENT_GACHA_EPIC_PITY +
    '회 안 확정(현재 ' + gacha.pityEpic + '/' + EQUIPMENT_GACHA_EPIC_PITY +
    ') · 전설 ' + EQUIPMENT_GACHA_LEGEND_PITY + '회 안 확정(현재 ' +
    gacha.pityLegend + '/' + EQUIPMENT_GACHA_LEGEND_PITY + ')</p>' +
    '<p class="muted">보유 금 ' + fmt(state.gold) + ' · 보석 💎 ' +
    fmt(state.gems || 0) + ' — 금과 보석 중 골라 결제할 수 있습니다.</p>' +
    '<div class="gacha-actions">' +
    drawButton(1, EQUIPMENT_GACHA_COST, 'gold') +
    drawButton(10, EQUIPMENT_GACHA_TEN_COST, 'gold') +
    drawButton(1, EQUIPMENT_GACHA_GEM_COST, 'gems') +
    drawButton(10, EQUIPMENT_GACHA_GEM_TEN_COST, 'gems') + '</div></section>';
}

function equipmentGachaResultHtml(result) {
  const rows = result.results.map((entry, index) => {
    const item = entry.item;
    const bonus = equipmentBonus(item);
    const bonusText = Object.keys(bonus)
      .map((key) => STAT_NAMES[key] + ' +' + bonus[key]).join(' · ');
    const cost = enhanceCost(item, state);
    return '<div class="gacha-result rarity-border-' + item.rarity +
      '" style="animation-delay:' + (index * 70) + 'ms">' +
      '<div class="gacha-result-main"><strong class="rarity-' + item.rarity +
      '">' + item.name + '</strong> <span class="copy-badge">×' +
      entry.copies + '</span>' +
      '<span class="muted">' + RARITY_NAMES[item.rarity] + ' · ' + item.slot +
      ' · ' + bonusText + (entry.duplicate ? ' · 중복 쌓임' : ' · 새 장비') +
      (entry.pity ? ' · 천장/보장' : '') + '</span></div>' +
      '<div class="gacha-result-btns">' +
      '<button data-action="gacha-equip" data-id="' + item.id + '">' +
      (item.equipped ? escapeHtml(equipmentOwnerName(item.equippedBy)) + ' 장착 중 보기' : (state.character ? '군주에게 바로 장착' : '주장수에게 바로 장착')) + '</button>' +
      '<button data-action="gacha-enhance" data-id="' + item.id + '"' +
      (state.gold < cost || item.level >= EQUIPMENT_MAX_LEVEL ? ' disabled' : '') +
      '>강화 · 금 ' + fmt(cost) + '</button></div></div>';
  }).join('');
  return '<div class="modal-head"><h2>🎁 장비 뽑기 결과</h2>' +
    '<button class="modal-close" data-action="close-modal" aria-label="닫기">✕</button></div>' +
    '<p class="muted">' + (result.currency === 'gems' ? '보석' : '금') + ' ' +
    fmt(result.cost) + ' 사용 · 보유 금 ' + fmt(state.gold) +
    ' · 보석 💎 ' + fmt(state.gems || 0) + ' · 영웅 천장 ' +
    result.gacha.pityEpic + '/' +
    EQUIPMENT_GACHA_EPIC_PITY + ' · 전설 천장 ' + result.gacha.pityLegend +
    '/' + EQUIPMENT_GACHA_LEGEND_PITY + '</p>' +
    '<div class="gacha-results">' + rows + '</div>' +
    '<button class="primary" data-action="close-modal">확인</button>';
}

function recruitFilterHtml(candidates) {
  const counts = {
    all: candidates.length,
    ready: candidates.filter(canAffordGeneral).length,
    rejoin: candidates.filter((g) => recruitCostFor(state, g).rejoin).length,
    fresh: candidates.filter((g) => !ownsGeneral(state, g.id) &&
      !recruitCostFor(state, g).rejoin).length,
  };
  const btn = (id, label) => '<button class="recruit-filter-btn' +
    (recruitFilter === id ? ' selected' : '') +
    '" data-action="recruit-filter" data-filter="' + id + '">' + label +
    ' ' + counts[id] + '</button>';
  return '<div class="recruit-filter-row" role="group" aria-label="등용 목록 필터">' +
    btn('all', '전체') + btn('ready', '지금 가능') +
    btn('rejoin', '재등용') + btn('fresh', '새 장수') + '</div>';
}

function equipOwnerSummaryHtml() {
  const mine = state.equipment.filter((item) => item.equippedBy === equipOwnerKey);
  const slots = equipOwnerKey === CHARACTER_KEY || !state.character
    ? ['무기', '방어구', '서책', '탈것'] : GENERAL_EQUIPMENT_SLOTS;
  const parts = slots.map((slot) => {
    const item = mine.find((entry) => entry.slot === slot);
    return slot + ' ' + (item ? item.name : '비어 있음');
  });
  return '<p class="equip-owner-summary"><strong>' +
    escapeHtml(equipmentOwnerName(equipOwnerKey)) + '</strong> 장착 ' +
    mine.length + '/' + slots.length + ' · ' + parts.join(' · ') +
    '<span class="btn-sub">아래 목록은 이 대상 장비 → 미장착 → 다른 사람 장비 순입니다.</span></p>';
}


function collectionHtml() {
  const all = data.generals.slice();
  const collectedCount = all.filter((g) => collectedGeneral(state, g.id)).length;
  const factionSections = FACTIONS.map((faction) => {
    const info = FACTION_INFO[faction];
    const generals = all.filter((g) => g.faction === faction);
    const got = generals.filter((g) => collectedGeneral(state, g.id)).length;
    const rows = generals.map((g) => {
      const record = accountGeneralRecord(state, g.id);
      const inCampaign = ownsGeneral(state, g.id);
      const troop = troopTypeById(data, g.troopType);
      const stats = record
        ? generalEffectiveStats(state, 'account:' + g.id) : g.stats;
      const status = !record ? '미수집'
        : inCampaign ? '이번 판 등용 중' : '도감 보유 · 재등용 가능';
      return '<div class="general-row collection-row' + (record ? '' : ' missing') + '">' +
        portraitHtml(g.id, 'portrait-card', g.name) +
        '<div class="general-main"><strong class="rarity-' + g.rarity + '">' +
        g.name + (record ? starBadgeHtml(record) : '') + '</strong> ' +
        '<span class="muted">' + g.hanja + ' · ' + RARITY_NAMES[g.rarity] +
        ' · ' + troop.icon + ' ' + troop.name + ' · ' + status +
        (record ? ' · 보유 ×' + (record.copies || 1) : '') + '</span>' +
        '<span class="general-stats">무력 ' + stats.force + ' · 지력 ' +
        stats.wits + ' · 통솔 ' + stats.leadership + '</span></div>' +
        (record ? starUpButtonHtml('account:' + g.id, record) : '') + '</div>';
    }).join('');
    return '<section class="card collection-card"><div class="card-head">' +
      '<span class="legend-dot" style="background:' + info.color + '">' +
      info.flag + '</span><h2>' + info.name + '군 도감</h2>' +
      '<span class="muted">' + got + '/' + generals.length + '명</span></div>' +
      rows + '</section>';
  }).join('');
  return '<section class="card collection-summary"><div class="card-head">' +
    '<span class="card-icon">📚</span><h2>장수 도감</h2>' +
    '<span class="ready-badge">' + collectedCount + '/' + all.length + '명 수집</span></div>' +
    '<p>특성 조각 <strong>' + fmt(accountShards(state)) + '개</strong> ' +
    '<span class="muted">별·돌파 경로를 채우고 남는 초과 복사본을 전환해 모읍니다. ' +
    '조각 ' + TRAIT_POINT_SHARD_COST + '개로 시즌 특성 포인트 1점을 살 수 있습니다.</span> ' +
    '<button data-action="convert-all-overflow">초과 복사본 전부 전환</button> ' +
    '<button data-action="buy-trait-point">특성 포인트 구매 · 조각 ' +
    TRAIT_POINT_SHARD_COST + '개</button></p>' +
    '<p class="muted">도감은 새 판에서도 유지됩니다. 이번 판에 없는 도감 장수도 여기서 ' +
    '별을 올릴 수 있고, 등용·뽑기 구역에서 재등용할 수 있습니다. 미수집 장수는 ' +
    '해당 세력으로 새 판을 시작하거나 건업 같은 해금 조건을만족해야 모을 수 있습니다.</p></section>' +
    factionSections;
}

function generalHtml() {
  const rank = RANKS[state.rank];
  // 등용 카드를 맨 위에 크게: 비용·보유 자원·부족분을 한눈에.
  const candidates = recruitCandidates();
  const affordable = candidates.filter(canAffordGeneral);
  let recruitHtml =
    '<section class="card recruit-general-card" id="general-recruit">' +
    '<div class="card-head"><span class="card-icon">🎖</span><h2>장수 확정 등용</h2>' +
    (affordable.length > 0
      ? '<span class="ready-badge">지금 가능 ' + affordable.length + '명</span>' : '') +
    '</div>' +
    '<p class="muted">금·명성을 내고 원하는 장수를 확정으로 영입합니다. 이미 있는 ' +
    '장수도 다시 등용할 수 있고, 중복은 보유 수량으로 쌓여 별 올리기 재료로 씁니다. ' +
    '도감에 수집한 장수는 세력이 달라도 재등용할 수 있고 별이 높을수록 비쌉니다. ' +
    '싸게 랜덤으로 모으려면 아래 장수 랜덤 뽑기를 쓰세요.</p>' +
    '<p>보유 금 <strong>' + fmt(state.gold) + '</strong> · 명성 <strong>' +
    fmt(state.fame) + '</strong> · 지금 가능한 장수를 먼저 보여줍니다.</p>' +
    recruitFilterHtml(candidates);
  if (candidates.length === 0) {
    recruitHtml += '<p class="muted">' + factionName(state.playerFaction) +
      '군에서 등용할 장수가 없다.</p>';
  }
  const visibleCandidates = candidates.filter((g) => {
    if (recruitFilter === 'ready') return canAffordGeneral(g);
    if (recruitFilter === 'rejoin') return recruitCostFor(state, g).rejoin;
    if (recruitFilter === 'fresh') {
      return !ownsGeneral(state, g.id) && !recruitCostFor(state, g).rejoin;
    }
    return true;
  });
  if (candidates.length > 0 && visibleCandidates.length === 0) {
    recruitHtml += '<p class="muted">이 필터에 맞는 장수가 없다. 전체를 눌러 보자.</p>';
  }
  for (const g of visibleCandidates) {
    const troop = troopTypeById(data, g.troopType);
    const skill = g.skills && g.skills[0];
    const cost = recruitCostFor(state, g);
    const lackGold = cost.gold - state.gold;
    const lackFame = cost.fame - state.fame;
    const accountRecord = accountGeneralRecord(state, g.id);
    const copies = ownsGeneral(state, g.id)
      ? generalCopies(state, g.id)
      : accountRecord ? (accountRecord.copies || 1) : 0;
    const detailOpen = expandedRecruitIds.has(g.id);
    const actualRecord = ownsGeneral(state, g.id)
      ? findGeneralRecord(state, state.general.id === g.id ? 'main' : g.id)
      : accountRecord;
    const maxStars = actualRecord && generalStars(actualRecord) >= GENERAL_MAX_STARS;
    const startDuplicate = copies > 0 && g.unlock === 'start';
    const disabled = lackGold > 0 || lackFame > 0 || maxStars || startDuplicate;
    const actualStats = actualRecord
      ? generalEffectiveStats(state, ownsGeneral(state, g.id)
          ? (state.general.id === g.id ? 'main' : g.id) : 'account:' + g.id)
      : g.stats;
    const lackParts = [];
    if (lackGold > 0) lackParts.push('금 ' + fmt(Math.ceil(lackGold)));
    if (lackFame > 0) lackParts.push('명성 ' + fmt(Math.ceil(lackFame)));
    recruitHtml += '<div class="general-row stacked recruit-general-row recruit-compact">' +
      '<div class="recruit-top">' +
      portraitHtml(g.id, 'portrait-recruit', g.name) +
      '<div class="general-main">' +
      '<div class="general-title"><strong class="rarity-' + g.rarity + '">' + g.name +
      (copies > 0
        ? starBadgeHtml(ownsGeneral(state, g.id)
            ? findGeneralRecord(state, state.general.id === g.id ? 'main' : g.id)
            : accountRecord) +
          ' <span class="copy-badge">' + (cost.rejoin ? '도감 ×' : '보유 ×') +
          copies + '</span>' : '') +
      '</strong> ' +
      '<span class="muted">' + g.hanja + ' · ' + RARITY_NAMES[g.rarity] + ' · ' +
      troop.icon + ' ' + troop.name +
      (cost.rejoin ? ' · 재등용' : '') + '</span></div>' +
      '<div class="general-badges compact">' +
      '<span class="stat-badge">무 ' + actualStats.force + '</span>' +
      '<span class="stat-badge">지 ' + actualStats.wits + '</span>' +
      '<span class="stat-badge">통 ' + actualStats.leadership + '</span>' +
      (actualRecord ? '<span class="stat-badge">성장 반영</span>' : '') +
      '</div>' +
      '<div class="recruit-skill-line">' +
      (skill ? '<span class="muted recruit-skill-summary">특기 ' + SKILLS[skill].name +
        (detailOpen ? ' — ' + SKILLS[skill].desc : '') + '</span>' : '') +
      '<button class="detail-toggle-btn" data-action="toggle-recruit-detail" data-id="' +
      g.id + '" aria-expanded="' + (detailOpen ? 'true' : 'false') + '">' +
      (detailOpen ? '접기' : '자세히') + '</button></div>' +
      (detailOpen ? '<span class="muted recruit-flavor">' + g.flavor + '</span>' : '') +
      (cost.rejoin
        ? '<span class="muted">재등용 비용: 기본 금 ' + fmt(cost.baseGold) +
          ' × ★' + cost.stars + ' 배율 ' + cost.mult + '</span>' : '') +
      (lackParts.length > 0
        ? '<span class="lack">' + lackParts.join(' · ') + ' 부족</span>' : '') +
      '</div></div>' +
      '<button class="primary recruit-general-btn" data-action="recruit-general" data-id="' +
      g.id + '"' + (disabled ? ' disabled' : '') + '>' +
      (maxStars ? '★5 최고 별 · 중복 등용 불가'
        : startDuplicate ? '시작 장수는 뽑기로 복사본 수집'
        : (cost.rejoin ? '재등용하기' : copies > 0 ? '중복 등용' : '등용하기') +
          ' · 금 ' + fmt(cost.gold) +
          (cost.fame > 0 ? ' · 명성 ' + fmt(cost.fame) : '')) +
      '</button></div>';
  }
  recruitHtml += '</section>';
  const rosterHtml = characterCardHtml() +
    '<section class="card">' +
    '<div class="card-head"><span class="card-icon">👥</span><h2>내 장수단</h2></div>' +
    '<p class="muted">관직 ' + rank.name + ' · 전적 점령 ' + state.record.captures +
    '회 · 성 상실 ' + state.record.losses + '회 · 보유 성 ' +
    ownedCastleIds(state, data, state.playerFaction).length + ' / ' +
    data.fortresses.length + '</p>' +
    unitGenerals(state).map(({ key, record, isMain }) =>
      generalCardHtml(key, record, isMain)).join('') +
    '<p class="muted">부대 편성은 부대 탭에서 합니다(최대 5개). ' +
    '장수 한 명은 한 부대만 맡고, 군주는 출정하지 않습니다.</p></section>';

  const counterHtml = '<section class="card"><h2>상성 · 병종</h2>' +
    '<p class="counter-line">馬 기병 ▶ 弓 궁병 ▶ 扇 책사 ▶ 劍 보병 ▶ 馬 기병</p>' +
    '<p class="muted">유리하면 피해 +30%, 불리하면 -30%. 비싼 병종은 같은 병력으로 ' +
    '세게 치고, 기병은 행군이 빠르다.' +
    (state.character
      ? ' 군주 지력으로 전체 행군 ' + pctText(rulerEffects(state).marchBonusPct) + '.'
      : '') + '</p>' +
    data.troopTypes.map((t) =>
      '<p class="troop-spec">' + t.icon + ' ' + t.name +
      ' <span class="muted">단가 ×' + t.costFactor + ' · 전투력 ' + t.powerFactor +
      ' · 기본 행군 ' + t.marchSeconds + '초/칸 · ' + t.description +
      '</span></p>').join('') +
    '</section>';
  if (!equipOwnerKey || (equipOwnerKey !== CHARACTER_KEY &&
      !findGeneralRecord(state, equipOwnerKey))) {
    equipOwnerKey = state.character ? CHARACTER_KEY : 'main';
  }
  const ownerChips = [
    ...(state.character
      ? [{ key: CHARACTER_KEY, label: '👑 ' + state.character.name + ' 군주',
          sub: '전역 장비 4슬롯' }] : []),
    ...unitGenerals(state).map(({ key, record }) => ({
      key,
      label: generalName(key, record),
      sub: '무기·방어구 · ' + generalEquipmentSummary(key),
    })),
  ].map((owner) =>
    '<button class="general-chip' + (equipOwnerKey === owner.key ? ' selected' : '') +
    '" data-action="equip-owner" data-key="' + owner.key + '">' +
    escapeHtml(owner.label) +
    '<span class="btn-sub">' + escapeHtml(owner.sub) + '</span></button>').join('');
  let equipmentHtml = equipmentGachaCardHtml() +
    '<section class="card" id="equipment-card"><h2>장비</h2>' +
    '<p class="muted">군주 장비는 전역 효과를 높이고, 장수 장비(무기·방어구 ' +
    '2슬롯)는 그 장수 능력치를 높인다. 같은 장비를 동시에 낄 수 없다. ' +
    '강화는 실패 없이 숙련도 100에서 +1단계, 단계마다 보너스 +20%. ' +
    '중복 장비를 소모하는 돌파는 단계마다 보너스 +10%(최대 ' +
    EQUIPMENT_MAX_BREAKTHROUGH + '단계)입니다.</p>' +
    '<p>특성 조각 <strong>' + fmt(accountShards(state)) + '개</strong> ' +
    '<span class="muted">초과 복사본 전환으로 모으고, 금 대신 강화 비용으로 쓸 수 있습니다.</span></p>' +
    '<p class="contingent-title">장착 대상</p>' +
    '<div class="general-chips equip-owner-row">' + ownerChips + '</div>' +
    equipOwnerSummaryHtml();
  if (state.equipment.length === 0) {
    equipmentHtml += '<p class="muted">보유 장비가 없다. 성을 점령하면 전리품이 나온다.</p>';
  }
  const ownerRank = (item) => item.equippedBy === equipOwnerKey ? 0
    : !item.equippedBy ? 1 : 2;
  const sorted = state.equipment.slice().sort((a, b) =>
    ownerRank(a) - ownerRank(b) ||
    (b.level || 0) - (a.level || 0));
  for (const item of sorted) {
    const bonus = equipmentBonus(item);
    const bonusText = Object.keys(bonus)
      .map((key) => STAT_NAMES[key] + ' +' + bonus[key])
      .join(' · ');
    const cost = enhanceCost(item, state);
    const maxed = item.level >= EQUIPMENT_MAX_LEVEL;
    equipmentHtml +=
      '<div class="equipment-row">' +
      '<div class="equipment-main"><strong class="rarity-' + item.rarity + '">' + item.name +
      (item.level > 0 ? ' +' + item.level : '') +
      ((item.breakthrough || 0) > 0
        ? ' <span class="bt-badge">돌파 ' + item.breakthrough + '</span>' : '') +
      ' <span class="copy-badge">×' + (item.copies || 1) + '</span></strong> ' +
      '<span class="muted">' + RARITY_NAMES[item.rarity] + ' · ' + item.slot + ' · ' +
      bonusText + (item.equipped
        ? ' · ' + escapeHtml(equipmentOwnerName(item.equippedBy)) + ' 장착 중'
        : '') + '</span>' +
      (maxed
        ? '<span class="muted">강화 최고 단계</span>'
        : '<span class="muted">강화 숙련도 ' + (item.proficiency || 0) + '%</span>' +
          '<div class="gauge slim"><div class="gauge-fill" style="width:' +
          (item.proficiency || 0) + '%"></div></div>') +
      '</div>' +
      '<div class="equipment-btns">' +
      (() => {
        const mine = item.equippedBy === equipOwnerKey;
        const slotBlocked = equipOwnerKey !== CHARACTER_KEY &&
          Boolean(state.character) &&
          !GENERAL_EQUIPMENT_SLOTS.includes(item.slot);
        return '<button data-action="equip-toggle" data-id="' + item.id + '"' +
          (slotBlocked ? ' disabled' : '') + '>' +
          (mine ? '해제'
            : slotBlocked ? '군주 전용 슬롯'
            : item.equippedBy
              ? escapeHtml(equipmentOwnerName(item.equippedBy)) + '에게서 옮겨 장착'
              : escapeHtml(equipmentOwnerName(equipOwnerKey)) + '에게 장착') +
          '</button>';
      })() +
      (maxed ? '' : '<button data-action="enhance" data-id="' + item.id + '"' +
        (state.gold < cost ? ' disabled' : '') + '>강화 · 금 ' + fmt(cost) + '</button>' +
        '<button data-action="enhance-shards" data-id="' + item.id + '"' +
        (accountShards(state) < enhanceShardCost(item, state) ? ' disabled' : '') +
        '>조각 강화 · 조각 ' + enhanceShardCost(item, state) + '개</button>') +
      breakthroughButtonHtml(item) +
      '</div></div>';
  }
  equipmentHtml += '</section>';
  const sectionBtn = (id, label, sub) =>
    '<button class="general-section-btn' +
    (generalSection === id ? ' selected' : '') +
    '" data-action="general-section" data-section="' + id + '">' + label +
    '<span class="btn-sub">' + sub + '</span></button>';
  const nav = '<nav class="general-section-nav" aria-label="장수 장비 구역">' +
    sectionBtn('recruit', '🎖 등용·뽑기',
      affordable.length > 0 ? '지금 가능 ' + affordable.length + '명' : '확정 등용·랜덤 뽑기') +
    sectionBtn('roster', '👥 장수단',
      unitGenerals(state).length + '명 · 별 올리기') +
    sectionBtn('collection', '📚 도감',
      data.generals.filter((g) => collectedGeneral(state, g.id)).length +
      '/' + data.generals.length + '명') +
    sectionBtn('equipment', '🎁 장비',
      state.equipment.length + '종 · 강화·돌파') + '</nav>';
  if (generalSection === 'roster') return nav + rosterHtml + counterHtml;
  if (generalSection === 'collection') return nav + collectionHtml();
  if (generalSection === 'equipment') return nav + equipmentHtml;
  return nav + recruitHtml + generalGachaCardHtml();
}

// ---------- 더보기 탭: 계정 정보·튜토리얼·설정·도움말 ----------
// 우상단 ☰ 메뉴는 빠른 이동(임무·외교·상점 등)만 맡고,
// 정보 확인과 설정은 하단 더보기 탭 한곳에서 본다.

const TUTORIAL_STEPS = [
  {
    title: '1. 징병하기',
    body: '지도 탭 빠른 징병에서 병사를 모은다. 한 틱(5초)에 최대 300명까지 ' +
      '대기열에 넣을 수 있고, 대기열 병사는 시간이 지나며 차례로 합류한다. ' +
      '도시 징병 풀이 비면 인접한 내 성 풀에서 군량을 내고 데려온다.',
    action: 'go-map-recruit', actionLabel: '🗺 지도 빠른 징병으로 가기',
  },
  {
    title: '2. 공격할 성 고르기',
    body: '아군 성으로 이어진 길로만 행군할 수 있고, 마지막 한 칸만 적 성이어도 ' +
      '공격할 수 있다. 처음에는 지도에서 추천 성을 골라 예상 전투력이 유리한지 ' +
      '먼저 확인하자. 상성은 馬 기병 ▶ 弓 궁병 ▶ 扇 책사 ▶ 劍 보병 순으로 강하다.',
    action: 'select-recommended', actionLabel: '🎯 추천 성 선택하기',
  },
  {
    title: '3. 병력 파견',
    body: '부대가 하나면 즉시 급행이 빠르다. 집결 진격은 여러 부대가 집결지에서 ' +
      '모였다가 같은 시각에 함께 도착하는 방식이라, 부대가 여럿일 때 쓴다. ' +
      '행군 시간은 기병 1칸 10초, 그 외 병종 15초다.',
    action: 'go-map-recruit', actionLabel: '🗺 지도로 가기',
  },
  {
    title: '4. 증원과 철수',
    body: '전투 중에도 같은 성으로 증원을 계속 보낼 수 있다. 증원 병력은 이동 ' +
      '시간이 걸려 도착하고, 도착 전에는 전투력에 들어가지 않는다. 철수한 부대는 ' +
      '거점으로 끌려가지 않고 지금 머물던 성에 그대로 대기한다.',
    action: null, actionLabel: '',
  },
  {
    title: '5. 장수 등용해 2부대 만들기',
    body: '장수·장비 탭에서 확정 등용이나 랜덤 뽑기로 장수를 얻으면 부대를 ' +
      '늘릴 수 있다. 중복 장수는 사라지지 않고 쌓여 별 올리기 재료가 된다. ' +
      '부대가 여럿이면 두 성을 동시에 공략할 수 있다.',
    action: 'go-general', actionLabel: '🎖 장수 등용·뽑기로 가기',
  },
  {
    title: '6. 성장과 천하통일',
    body: '명성이 쌓이면 관직이 올라 파견 상한과 특전이 늘어난다. 군주는 부대에 ' +
      '나가지 않고 전체 부대·징병·행군에 영향을 준다. 35성부터는 다른 세력이 ' +
      '연합 견제를 걸고, 43성을 모두 차지하면 천하통일 뒤 계속 통치·새 판·' +
      '도전 단계 재도전 중 하나를 고를 수 있다.',
    action: null, actionLabel: '',
  },
];

function moreNavHtml() {
  const btn = (id, label) =>
    '<button class="more-section-btn' + (moreSection === id ? ' selected' : '') +
    '" data-action="more-section" data-section="' + id + '">' + label + '</button>';
  return '<nav class="more-section-nav" aria-label="더보기 구역">' +
    btn('account', '👤 계정') + btn('tutorial', '📘 튜토리얼') +
    btn('settings', '⚙️ 설정') + btn('help', '❓ 도움말') + '</nav>';
}

function accountSummaryHtml() {
  const info = FACTION_INFO[state.playerFaction];
  const rank = RANKS[state.rank];
  const stats = (state.meta && state.meta.stats) || {};
  const owned = ownedCastleIds(state, data, state.playerFaction).length;
  const rulerName = state.character
    ? escapeHtml(state.character.name) : '아직 만들지 않음';
  const rows = [
    ['군주', rulerName],
    ['세력', info.flag + ' ' + info.name + '군'],
    ['관직', rank.name + ' · 명성 ' + fmt(state.fame)],
    ['보석', '💎 ' + fmt(state.gems || 0)],
    ['금 · 군량', fmt(state.gold) + ' · ' + fmt(state.grain)],
    ['보유 성', owned + '/' + data.fortresses.length + '곳'],
    ['판 · 시즌', (state.campaign ? state.campaign.number : 1) + '번째 판 · 시즌 ' +
      (state.meta && state.meta.season ? state.meta.season.number : 1) +
      ' · 도전 단계 ' + (state.campaign ? state.campaign.challengeLevel || 0 : 0)],
    ['기록 요약', '점령 ' + fmt(stats.captures || 0) + ' · 방어 ' +
      fmt(stats.defenses || 0) + ' · 격파 ' + fmt(stats.kills || 0) +
      ' · 천하통일 ' + fmt(stats.unifications || 0) + '회'],
  ].map(([label, value]) =>
    '<div class="account-row"><span>' + label + '</span><strong>' + value +
    '</strong></div>').join('');
  return '<section class="card account-card"><div class="card-head">' +
    '<span class="card-icon">👤</span><h2>계정 정보</h2>' +
    '<span class="muted">이 기기에 저장된 진행 상황</span></div>' +
    '<div class="account-grid">' + rows + '</div></section>';
}

function tutorialHtml() {
  const step = TUTORIAL_STEPS[tutorialStep];
  const dots = TUTORIAL_STEPS.map((s, i) =>
    '<span class="tutorial-dot' + (i === tutorialStep ? ' current' : '') +
    '">' + (i + 1) + '</span>').join('');
  return '<section class="card tutorial-card"><div class="card-head">' +
    '<span class="card-icon">📘</span><h2>튜토리얼 다시 보기</h2>' +
    '<span class="muted">' + (tutorialStep + 1) + '/' + TUTORIAL_STEPS.length +
    ' 단계</span></div>' +
    '<div class="tutorial-dots">' + dots + '</div>' +
    '<h3 class="tutorial-title">' + step.title + '</h3>' +
    '<p class="tutorial-body">' + step.body + '</p>' +
    (step.action
      ? '<button class="primary" data-action="' + step.action + '">' +
        step.actionLabel + '</button>' : '') +
    '<div class="tutorial-nav">' +
    '<button data-action="tutorial-step" data-delta="-1"' +
    (tutorialStep <= 0 ? ' disabled' : '') + '>◀ 이전</button>' +
    (tutorialStep < TUTORIAL_STEPS.length - 1
      ? '<button class="primary" data-action="tutorial-step" data-delta="1">다음 ▶</button>'
      : '<button class="primary" data-action="tutorial-restart">처음부터 다시</button>') +
    '</div></section>';
}

function moreSettingsHtml() {
  return '<section class="card"><div class="card-head">' +
    '<span class="card-icon">⚙️</span><h2>설정</h2></div>' +
    '<button class="primary" data-action="toggle-sound">효과음 ' +
    (state.settings.sound ? '켜짐' : '꺼짐') + '</button>' +
    '<button class="primary" data-action="toggle-vibration">진동 피드백 ' +
    (state.settings.vibration ? '켜짐' : '꺼짐') + '</button>' +
    '<p class="muted">홈 화면에 추가하면 앱처럼 전체 화면으로 실행되고, ' +
    '오프라인에서도 열립니다.</p>' +
    '<button data-action="open-settings">💾 세이브 관리' +
    '<span class="btn-sub">내보내기·가져오기·처음부터 다시 시작</span></button>' +
    '</section>';
}

function helpHtml() {
  const topic = (title, lines) =>
    '<section class="card help-card"><h3>' + title + '</h3><ul class="help-list">' +
    lines.map((line) => '<li>' + line + '</li>').join('') + '</ul></section>';
  return topic('⚔ 행군과 전투', [
    '5초 틱마다 자동 결산된다. 수비 병력이 0이 되면 점령, 동시 전멸이면 방어 측이 지킨다.',
    '행군은 아군 성으로 이어진 길로만 가능하고 마지막 한 칸만 적 성이어도 공격할 수 있다.',
    '즉시 급행은 바로 출발, 집결 진격은 집결지에서 모여 같은 시각에 함께 도착한다.',
    '증원은 이동 시간이 걸려 도착하며 도착 전에는 전투력에 들어가지 않는다.',
    '상성은 馬 기병 ▶ 弓 궁병 ▶ 扇 책사 ▶ 劍 보병 순으로 유리하다.',
    '점령·방어 보상은 전투 피해 기여율에 비례한다(하한 20%). 막차로 붙어도 몫은 받되 전액은 아니다.',
  ]) + topic('🪖 징병과 거점', [
    '징병은 지도 탭 빠른 징병에서만 한다. 틱당 최대 300명, 대기열로 차례로 충원된다.',
    '거점은 징병 기본 도시이며 풀 회복·충원이 25% 빠르다.',
    '징병 도시는 풀 많은 성으로 따로 고정할 수 있다. 거점 이동은 내 성 관리에서 금 500, 쿨다운 10분.',
    '철수한 부대는 거점으로 가지 않고 지금 머물던 성에 대기한다.',
    '금·군량 한쪽만 쌓이면 영지 탭 군량 시장에서 교환할 수 있다(금 500↔군량 400/500, 되팔아 이득은 없다).',
  ]) + topic('🏯 부대·진형·성 태세', [
    '부대 상한은 관직과 부대장 통솔로 정해지고, 편성 목표 인원은 부대 탭에서만 조정한다.',
    '진형은 부대 탭에서 출정 전에 고른다: 균형·돌격·방진·기동. 행군·집결 중에는 바꿀 수 없다.',
    '성 운영 태세는 균형·수성·징병 중 고르며 수비와 징병 속도가 서로 맞바뀐다.',
    '성이 많으면 내 성 관리에서 전선 수성·후방 징병 프리셋으로 한 번에 정리할 수 있다.',
    '내 성 성벽은 최대 5단계까지 금으로 올릴 수 있다. 단계마다 받는 피해 -4%·수비대 상한 +12%, 점령당하면 절반으로 깎인다.',
  ]) + topic('🕊 외교와 전술', [
    '외교 사신은 6분 간격으로 휴전·동맹 제안을 가져온다. 협정 상대 성을 공격하면 배신으로 처리된다.',
    '야습은 공격 전용(군량 160, 적 수비 즉시 타격 6%/발각 2%), 기습 매복은 수비 전용(금·군량 각 120, 30초 수비 전투력 +15%)이다. 둘은 성별 쿨다운 2분을 공유하고 협정 세력은 대상에서 제외된다.',
  ]) + topic('👑 천하통일', [
    '35성부터 다른 세력이 30분 연합 견제를 건다.',
    '43성을 모두 차지하면 통일 연출·보상·기록 보관 뒤 계속 통치, 새 판, 도전 단계 조정 재도전 중 고를 수 있다.',
    '새 판은 군주·장수 도감·장비·보석·기록을 계승하고 지도·병력·금·군량·관직·명성·장수 등용을 초기화한다. 시설은 절반 계승, 세력 변경과 계승 장수 2명 선택이 가능하다.',
  ]) + topic('💎 재화와 뽑기', [
    '금은 징병·등용·강화, 보석은 뽑기와 상점에 쓴다.',
    '장수·장비 중복은 사라지지 않고 쌓여 별 올리기와 돌파 재료가 된다.',
    '별·돌파 경로를 채우고 남는 초과 복사본은 특성 조각으로 전환할 수 있다. 조각은 금 대신 강화에 쓰거나 60개로 시즌 특성 포인트를 산다.',
    '뽑기 확률과 천장은 장수·장비 탭 뽑기 카드에 표시된다.',
  ]);
}

function moreHtml() {
  let body = '';
  if (moreSection === 'tutorial') body = tutorialHtml();
  else if (moreSection === 'settings') body = moreSettingsHtml();
  else if (moreSection === 'help') body = helpHtml();
  else body = accountSummaryHtml() + myInfoHtml() + rankCardHtml();
  return moreNavHtml() + body;
}

// ---------- 설정 모달 ----------

function openModal(html, kind) {
  currentModalKind = kind || null;
  el('modal-root').innerHTML =
    '<div class="modal-overlay" data-action="modal-overlay"><div class="modal" role="dialog" aria-modal="true">' +
    html + '</div></div>';
  disarmBackExit();
  syncBackHistory();
}

function closeModal() {
  currentModalKind = null;
  el('modal-root').innerHTML = '';
}

function dismissCurrentModal() {
  if (!isModalOpen()) return false;
  if (currentModalKind === 'character') {
    syncCharDraftName();
    state.characterDeferred = true;
    closeModal();
    showBanner('더보기 탭 → 계정에서 언제든 군주를 만들 수 있다.',
      { onceKey: 'char-defer-hint' });
    hooks.save();
    render();
  } else {
    closeModal();
  }
  return true;
}

export function isModalOpen() {
  return el('modal-root').innerHTML !== '';
}

// ---------- 모바일 뒤로가기(popstate) 가드 ----------

const BACK_DEBOUNCE_MS = 250;
const EXIT_WINDOW_MS = 2000;
let backGuardInstalled = false;
let backExitArmed = false;
let backExitArmedAt = 0;
let backExitTimer = null;
let lastBackActionAt = 0;
let backExiting = false;

function pushHistoryLayer(layer) {
  try {
    window.history.pushState({ __backGuard: true, __layer: layer }, '', window.location.href);
  } catch (err) {}
}

function replaceHistoryLayer(layer) {
  try {
    window.history.replaceState({ __backGuard: true, __layer: layer }, '', window.location.href);
  } catch (err) {}
}

function isBackBaseState() {
  return !isModalOpen() && !openSheet && currentTab === 'map';
}

function showBackToast(message) {
  const toast = el('back-toast');
  if (!toast) return;
  toast.textContent = message;
  toast.hidden = false;
}

function hideBackToast() {
  const toast = el('back-toast');
  if (!toast) return;
  toast.hidden = true;
}

function disarmBackExit() {
  backExitArmed = false;
  backExitArmedAt = 0;
  if (backExitTimer) {
    clearTimeout(backExitTimer);
    backExitTimer = null;
  }
  hideBackToast();
}

function syncBackHistory() {
  if (!backGuardInstalled) return;
  if (!isBackBaseState()) {
    const st = window.history.state;
    if (!st || !st.__backGuard) pushHistoryLayer('guard');
    if (!window.history.state || window.history.state.__layer !== 'sub') {
      pushHistoryLayer('sub');
    }
  }
}

function onPopState(event) {
  if (backExiting) return;
  const now = Date.now();
  const st = event.state;
  const hasGuard = Boolean(st && st.__backGuard);

  if (isModalOpen() || openSheet || currentTab !== 'map') {
    disarmBackExit();
    if (now - lastBackActionAt < BACK_DEBOUNCE_MS) {
      if (!hasGuard) pushHistoryLayer('guard');
      if (!st || st.__layer !== 'sub') pushHistoryLayer('sub');
      return;
    }
    lastBackActionAt = now;
    if (isModalOpen()) {
      dismissCurrentModal();
    } else if (openSheet) {
      openSheet = null;
      render();
    } else if (currentTab !== 'map') {
      currentTab = 'map';
      render();
    }
    if (!hasGuard) pushHistoryLayer('guard');
    if (!isBackBaseState()) pushHistoryLayer('sub');
    return;
  }

  if (backExitArmed && (now - backExitArmedAt <= EXIT_WINDOW_MS)) {
    disarmBackExit();
    backExiting = true;
    if (hasGuard) window.history.go(-2);
    else window.history.back();
    return;
  }
  if (now - lastBackActionAt < BACK_DEBOUNCE_MS) {
    if (!hasGuard) pushHistoryLayer('guard');
    return;
  }
  backExitArmed = true;
  backExitArmedAt = now;
  showBackToast('한 번 더 누르면 나갑니다');
  if (backExitTimer) clearTimeout(backExitTimer);
  backExitTimer = setTimeout(disarmBackExit, EXIT_WINDOW_MS);
  if (!hasGuard) pushHistoryLayer('guard');
}

function initBackGuard() {
  if (backGuardInstalled || typeof window === 'undefined' || !window.history) return;
  backGuardInstalled = true;
  if (window.history.state && window.history.state.__backGuard) {
    replaceHistoryLayer('guard');
  } else {
    pushHistoryLayer('guard');
  }
  if (!isBackBaseState()) pushHistoryLayer('sub');
  window.addEventListener('popstate', onPopState);
}

// ---------- 군주 생성 ----------

const CHARACTER_NAME_IDEAS = [
  '청운', '백호', '현무', '주작', '청룡', '검객', '모사', '맹장', '의협', '풍운',
];

function defaultCharDraft() {
  return {
    // 추천 이름을 미리 채워 바로 시작할 수 있게 한다(바꿔 써도 된다).
    name: CHARACTER_NAME_IDEAS[
      Math.floor(Math.random() * CHARACTER_NAME_IDEAS.length)],
    alloc: { force: 10, wits: 10, leadership: 10 },
  };
}

// 모달을 다시 그리기 전에 입력 중인 이름을 초안에 옮긴다(틱 재렌더와 무관).
function syncCharDraftName() {
  const input = el('char-name');
  if (input && charDraft) charDraft.name = input.value;
}

function characterCreateHtml() {
  if (!charDraft) charDraft = defaultCharDraft();
  const spent = charDraft.alloc.force + charDraft.alloc.wits +
    charDraft.alloc.leadership;
  const remaining = CHARACTER_POINT_POOL - spent;
  const effectDesc = {
    force: '전체 부대 전투력 상승',
    wits: '행군·집결 대기·명성 보정',
    leadership: '병력 상한·징병 속도 상승',
  };
  const allocRows = ['force', 'wits', 'leadership'].map((key) => {
    const value = charDraft.alloc[key];
    return '<div class="alloc-row">' +
      '<span class="alloc-label">' + STAT_NAMES[key] +
      '<small>' + effectDesc[key] + '</small></span>' +
      '<button class="alloc-btn" data-action="char-alloc" data-stat="' + key +
      '" data-delta="-1"' + (value <= 0 ? ' disabled' : '') +
      ' aria-label="' + STAT_NAMES[key] + ' 줄이기">−</button>' +
      '<span class="alloc-value"><strong>' + (CHARACTER_BASE_STAT + value) +
      '</strong><small>기본 ' + CHARACTER_BASE_STAT + ' +' + value + '</small></span>' +
      '<button class="alloc-btn" data-action="char-alloc" data-stat="' + key +
      '" data-delta="1"' +
      (value >= CHARACTER_ALLOC_CAP || remaining <= 0 ? ' disabled' : '') +
      ' aria-label="' + STAT_NAMES[key] + ' 늘리기">+</button></div>';
  }).join('');
  return '<div class="modal-head"><h2>👑 군주 만들기</h2>' +
    '<button class="modal-close" data-action="char-create-later" aria-label="나중에 하기">✕</button></div>' +
    '<p class="muted">이름과 능력치를 직접 정하는 군주다. 부대에 출정하지 않고 ' +
    '전체를 관리하며, 스탯이 전체 부대와 징병 가능 수 등에 작용한다. ' +
    '점령·방어 공훈과 수련, 장비로 계속 키울 수 있다. 나중에 해도 된다.</p>' +
    '<label class="char-name-label" for="char-name">이름 (' +
    CHARACTER_NAME_MAX + '자까지)</label>' +
    '<div class="char-name-row">' +
    '<input id="char-name" type="text" maxlength="' + CHARACTER_NAME_MAX +
    '" placeholder="예: 청운" value="' + escapeHtml(charDraft.name) +
    '" autocomplete="off">' +
    '<button class="char-random-btn" data-action="char-random-name">추천 이름</button>' +
    '</div>' +
    '<p class="contingent-title">초기 포인트 분배 · 남은 포인트 <strong class="' +
    (remaining === 0 ? 'alloc-done' : 'alloc-left') + '">' + remaining +
    '</strong>/' + CHARACTER_POINT_POOL + '</p>' +
    '<p class="muted">기본 능력치 ' + CHARACTER_BASE_STAT +
    '에서 시작해 한 항목에 최대 +' + CHARACTER_ALLOC_CAP +
    '까지 넣을 수 있다. 전부 나눠 줘야 만들 수 있다.</p>' +
    allocRows +
    '<ul class="ruler-effect-list">' +
    '<li>통솔 — 병력 상한 +4/점 · 징병 충원·도시 풀 회복 +0.2%/점</li>' +
    '<li>무력 — 전체 부대 전투력 +0.08%/점</li>' +
    '<li>지력 — 행군 속도·명성 획득 +0.2%/점 · 지력 70에서 집결 대기 10초, ' +
    '100에서 5초</li></ul>' +
    '<button class="primary character-confirm-btn" data-action="char-create-confirm"' +
    (remaining !== 0 ? ' disabled' : '') + '>👑 이 군주로 시작' +
    '<span class="btn-sub">' + (remaining !== 0
      ? '포인트 ' + remaining + '를 더 나눠 주자'
      : '부대에는 나가지 않고 전체를 지휘한다') + '</span></button>' +
    '<button data-action="char-create-later">나중에 하기' +
    '<span class="btn-sub">더보기 탭 → 계정에서 언제든 만들 수 있다</span></button>';
}

export function openCharacterCreate() {
  if (!state || state.character) return false;
  if (!charDraft) charDraft = defaultCharDraft();
  openSheet = null;
  openModal(characterCreateHtml(), 'character');
  return true;
}

// 군주 만들기는 첫 파견 직후 행군 관람을 끊지 않게 첫 점령 뒤에만 권유한다.
// '나중에 하기'를 고른 세이브는 다시 자동으로 띄우지 않는다.
export function maybePromptCharacterCreation(isNewGame) {
  if (!state || state.character) return false;
  if (!isNewGame && state.characterDeferred) return false;
  if (!isNewGame && !(state.record && state.record.captures > 0)) return false;
  return openCharacterCreate();
}

function settingsHtml() {
  return (
    '<div class="modal-head"><h2>세이브 관리</h2>' +
    '<button class="modal-close" data-action="close-modal" aria-label="세이브 관리 닫기">✕</button></div>' +
    '<p class="muted">홈 화면에 추가하면 앱처럼 전체 화면으로 실행되고, ' +
    '오프라인에서도 열립니다.</p>' +
    '<h3>세이브 내보내기</h3>' +
    '<textarea id="export-code" readonly rows="3" placeholder="내보내기 코드를 만들면 여기에 표시된다"></textarea>' +
    '<button data-action="export-save">코드 만들기·복사</button>' +
    '<h3>세이브 가져오기</h3>' +
    '<textarea id="import-code" rows="3" placeholder="세이브 코드를 붙여넣자"></textarea>' +
    '<button data-action="import-save">가져오기</button>' +
    '<h3>처음부터 다시 시작</h3>' +
    '<div id="reset-area"><button class="danger" data-action="reset-step1">처음부터 다시 시작</button></div>' +
    '<button class="modal-footer-close" data-action="close-modal">닫기</button>'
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

// 노드는 translate(-50%,-50%)라 offsetLeft/Top이 곧 성의 중심 좌표다.
function clampMapScroll(mapWrap, left, top) {
  const maxLeft = Math.max(0, mapWrap.scrollWidth - mapWrap.clientWidth);
  const maxTop = Math.max(0, mapWrap.scrollHeight - mapWrap.clientHeight);
  mapWrap.scrollLeft = Math.max(0, Math.min(maxLeft, left));
  mapWrap.scrollTop = Math.max(0, Math.min(maxTop, top));
}

function centerMapOnSelected(mapWrap) {
  const node = mapWrap.querySelector('.castle-node.selected');
  if (!node) return;
  clampMapScroll(mapWrap,
    node.offsetLeft - mapWrap.clientWidth / 2,
    node.offsetTop - mapWrap.clientHeight / 2);
}

// 확대 단계가 바뀌기 전 보던 중심을 콘텐츠 비율로 기억해 두면,
// 배율이 달라져도 같은 지점이 화면 가운데에 남는다.
function captureMapAnchor() {
  const mapWrap = document.querySelector('.map-wrap');
  if (!mapWrap || mapZoomLevel === 0) return null;
  return {
    fx: mapWrap.scrollWidth > 0
      ? (mapWrap.scrollLeft + mapWrap.clientWidth / 2) / mapWrap.scrollWidth : 0.5,
    fy: mapWrap.scrollHeight > 0
      ? (mapWrap.scrollTop + mapWrap.clientHeight / 2) / mapWrap.scrollHeight : 0.5,
  };
}

function restoreScroll(saved) {
  const screen = el('screen');
  if (screen) screen.scrollTop = saved.screenTop;
  const mapWrap = document.querySelector('.map-wrap');
  if (mapWrap) {
    if (centerMapOnNextRender) {
      centerMapOnNextRender = false;
      pendingMapAnchor = null;
      centerMapOnSelected(mapWrap);
    } else if (pendingMapAnchor) {
      const anchor = pendingMapAnchor;
      pendingMapAnchor = null;
      clampMapScroll(mapWrap,
        anchor.fx * mapWrap.scrollWidth - mapWrap.clientWidth / 2,
        anchor.fy * mapWrap.scrollHeight - mapWrap.clientHeight / 2);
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

function renderAlert() {
  const root = el('alert-root');
  if (!root || !state) return;
  const threats = threatenedCastles(state, data);
  if (threats.length === 0) {
    root.innerHTML = '';
    alertDismissed = { castleId: null, untilTick: -1, ratio: Infinity };
    return;
  }
  const top = threats[0];
  const dismissed = alertDismissed.castleId === top.fortressId &&
    state.war.tickCount < alertDismissed.untilTick &&
    top.ratio >= alertDismissed.ratio * 0.8;
  if (dismissed) {
    root.innerHTML = '';
    return;
  }
  root.innerHTML =
    '<div class="alert-banner" role="alert">' +
    '<span class="alert-text">⚠ ' + top.name + ' 공격받는 중' +
    '<small>수비 ' + fmt(top.defense) + ' vs 공격 ' + fmt(top.attack) +
    (threats.length > 1 ? ' · 외 ' + (threats.length - 1) + '곳' : '') +
    '</small></span>' +
    '<button class="alert-goto" data-action="alert-goto" data-castle="' +
    top.fortressId + '">바로 가기</button>' +
    '<button class="alert-dismiss" data-action="alert-dismiss" data-castle="' +
    top.fortressId + '" aria-label="긴급 알림 닫기">✕</button>' +
    '</div>';
}

export function render() {
  observeState(state, ownedCastleIds(state, data, state.playerFaction).length);
  updateHeader();
  renderAlert();
  document.body.classList.toggle('map-mode', currentTab === 'map');
  const viewKey = 'tab:' + currentTab;
  const sameView = viewKey === lastViewKey;
  const savedScroll = sameView ? captureScroll() : null;
  // 화면 HTML을 먼저 만든다. 생성 중 예외가 나도 탭 표시만 바뀌고
  // 내용은 옛 화면으로 남는 어긋남이 생기지 않는다.
  const screenHtml = currentTab === 'map' ? mapHtml()
    : currentTab === 'units' ? unitsHtml()
    : currentTab === 'home' ? homeHtml()
    : currentTab === 'train' ? trainHtml()
    : currentTab === 'more' ? moreHtml()
    : generalHtml();
  const sheetContentHtml = sheetHtml();
  for (const btn of document.querySelectorAll('#tabbar button')) {
    btn.classList.toggle('active', btn.dataset.tab === currentTab);
    if (btn.dataset.tab === 'map') {
      const count = attentionCount();
      btn.innerHTML = '<span class="tab-label">지도</span>' +
        (count > 0 ? '<span class="tab-badge">🎁' + count + '</span>' : '');
    } else if (btn.dataset.tab === 'general') {
      const count = affordableGenerals().length;
      btn.innerHTML = '<span class="tab-label">장수</span>' +
        (count > 0 ? '<span class="tab-badge">🎖' + count + '</span>' : '');
    } else if (btn.dataset.tab === 'home') {
      btn.innerHTML = '<span class="tab-label">영지</span>' +
        (state.troops <= 0 ? '<span class="tab-badge warn">병력 없음</span>' : '');
    } else if (btn.dataset.tab === 'units') {
      btn.innerHTML = '<span class="tab-label">부대</span>';
    } else if (btn.dataset.tab === 'train') {
      btn.innerHTML = '<span class="tab-label">수련</span>';
    } else if (btn.dataset.tab === 'more') {
      btn.innerHTML = '<span class="tab-label">더보기</span>';
    }
  }
  const screen = el('screen');
  screen.innerHTML = screenHtml;
  // 시트는 탭 밖(#sheet-root)에 그려 어느 탭에서든 헤더 버튼으로 열 수 있게 한다.
  const sheetRoot = el('sheet-root');
  if (sheetRoot) sheetRoot.innerHTML = sheetContentHtml;
  // 같은 화면을 다시 그릴 때는 스크롤 위치를 지키고, 화면이 바뀔 때만 맨 위로 올린다.
  if (pendingScrollSelector) {
    const targetEl = document.querySelector(pendingScrollSelector);
    pendingScrollSelector = null;
    if (targetEl) targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } else if (!sameView) {
    screen.scrollTop = 0;
    window.scrollTo(0, 0);
    // 다른 탭에서 지도로 돌아오면 확대 상태·선택 성을 그대로 살려 가운데에 둔다.
    if (currentTab === 'map' && mapZoomLevel > 0) {
      const mapWrap = document.querySelector('.map-wrap');
      if (mapWrap) centerMapOnSelected(mapWrap);
      centerMapOnNextRender = false;
      pendingMapAnchor = null;
    }
  } else if (savedScroll) {
    restoreScroll(savedScroll);
  }
  lastViewKey = viewKey;
  lastOpenSheet = openSheet;
  syncBackHistory();
}

export function tickUi() {
  updateHeader();
  const remain = el('train-remain');
  if (remain && state.training) {
    remain.textContent = Math.max(0, Math.ceil((state.training.endsAt - Date.now()) / 1000));
  }
  const dipRemain = el('dip-remain');
  const offer = state && state.war && state.war.diplomacy && state.war.diplomacy.offer;
  if (dipRemain && offer) {
    const sec = Math.max(0, Math.ceil((offer.expiresAt - Date.now()) / 1000));
    dipRemain.textContent = sec + '초';
    if (sec <= 0) render();
  }
}

function onAction(action, target) {
  playSound('click');
  if (action === 'select-castle') {
    currentTab = 'map';
    selectedCastleId = target.dataset.castle;
    if (state.uxProgress) state.uxProgress.targetSelected = true;
    openSheet = null;
    // 확대 중에는 고른 성이 가운데로 오게 지도를 옮긴다.
    if (mapZoomLevel > 0) centerMapOnNextRender = true;
    render();
  } else if (action === 'toggle-recruit-cities') {
    recruitCitiesOpen = !recruitCitiesOpen;
    render();
  } else if (action === 'select-recommended') {
    const targetId = recommendedTargetId();
    if (targetId) selectedCastleId = targetId;
    if (state.uxProgress) state.uxProgress.targetSelected = true;
    openSheet = null;
    if (mapZoomLevel > 0) centerMapOnNextRender = true;
    render();
  } else if (action === 'go-general') {
    currentTab = 'general';
    generalSection = 'recruit';
    openSheet = null;
    pendingScrollSelector = '#general-recruit';
    render();
  } else if (action === 'general-section') {
    generalSection = ['recruit', 'roster', 'collection', 'equipment'].includes(target.dataset.section)
      ? target.dataset.section : 'recruit';
    render();
  } else if (action === 'more-section') {
    moreSection = ['account', 'tutorial', 'settings', 'help']
      .includes(target.dataset.section) ? target.dataset.section : 'account';
    render();
  } else if (action === 'tutorial-step') {
    const delta = Number(target.dataset.delta) || 0;
    tutorialStep = Math.max(0, Math.min(TUTORIAL_STEPS.length - 1,
      tutorialStep + delta));
    render();
  } else if (action === 'tutorial-restart') {
    tutorialStep = 0;
    render();
  } else if (action === 'go-unit-formation') {
    currentTab = 'units';
    openSheet = null;
    pendingScrollSelector = '#unit-formation';
    render();
  } else if (action === 'dispatch-mode') {
    dispatchMode = target.dataset.mode === 'rally' ? 'rally' : 'express';
    render();
  } else if (action === 'go-home') {
    currentTab = 'home';
    openSheet = null;
    render();
  } else if (action === 'go-map-recruit') {
    currentTab = 'map';
    mapFocus = false;
    openSheet = null;
    pendingScrollSelector = '#quick-recruit';
    render();
  } else if (action === 'go-castle-panel') {
    currentTab = 'map';
    mapFocus = false;
    openSheet = null;
    pendingScrollSelector = '.castle-panel';
    render();
  } else if (action === 'toggle-map-focus') {
    mapFocus = !mapFocus;
    render();
  } else if (action === 'claim-all-rewards') {
    const result = claimAllRewards();
    if (result.count > 0) {
      showBanner('보상 ' + result.count + '개 수령: ' +
        rewardText(result.reward));
      playSound('coin');
      celebrate('reward', '🎁 보상 모두 받기 완료');
    } else {
      showBanner('받을 보상이 없다.');
    }
    hooks.save();
    render();
  } else if (action === 'recover-all-units') {
    let recovered = 0;
    const events = [];
    for (const unit of state.units) {
      if (unitBusyReason(state, data, unit.id)) continue;
      let result = null;
      if (unitMorale(unit) < UNIT_REST_MORALE_CAP) {
        result = restUnit(state, data, unit.id);
      }
      if ((!result || !result.ok) && unitTraining(unit) < 100) {
        result = trainUnit(state, data, unit.id);
      }
      if (result && result.ok) {
        recovered += 1;
        events.push(...(result.events || []));
      }
    }
    processEvents(events);
    showBanner(recovered > 0
      ? '대기 부대 ' + recovered + '개 일괄 회복 완료.'
      : '지금 회복할 수 있는 대기 부대가 없다. 행군·집결·쿨다운을 확인하자.');
    if (recovered > 0) playSound('train');
    hooks.save();
    render();
  } else if (action === 'alert-goto') {
    currentTab = 'map';
    selectedCastleId = target.dataset.castle;
    openSheet = null;
    if (mapZoomLevel > 0) centerMapOnNextRender = true;
    render();
  } else if (action === 'alert-dismiss') {
    const threat = threatenedCastles(state, data)
      .find((x) => x.fortressId === target.dataset.castle);
    alertDismissed = {
      castleId: target.dataset.castle,
      untilTick: state.war.tickCount + 12,
      ratio: threat ? threat.ratio : Infinity,
    };
    render();
  } else if (action === 'open-sheet') {
    endgameArmedChoice = null;
    if (target.dataset.sheet === 'recruit') {
      // 징병은 지도 빠른 징병 한 곳에서만 한다. 헤더 버튼은 그곳으로 이동만 한다.
      currentTab = 'map';
      mapFocus = false;
      openSheet = null;
      pendingScrollSelector = '#quick-recruit';
      render();
      return;
    }
    if (target.dataset.sheet === 'bulk' && bulkCastleId !== selectedCastleId) {
      bulkCastleId = selectedCastleId;
      bulkSelection = new Set();
      bulkTouched = false;
      bulkMode = state.units.length < 2 ? 'express' : 'rally';
    }
    openSheet = target.dataset.sheet;
    render();
  } else if (action === 'close-sheet') {
    openSheet = null;
    render();
  } else if (action === 'select-unit') {
    // 칩 탭은 선택만 한다. 목표 성 선택이 날아가지 않게 위치는 건드리지 않는다.
    selectedUnitId = target.dataset.id;
    render();
  } else if (action === 'locate-unit') {
    selectedUnitId = target.dataset.id;
    const deployment = unitDeployment(state, data, selectedUnitId);
    selectedCastleId = deployment.castleId;
    currentTab = 'map';
    openSheet = null;
    if (mapZoomLevel > 0) centerMapOnNextRender = true;
    render();
  } else if (action === 'cycle-formation') {
    if (currentTab !== 'units' && openSheet !== 'units') {
      currentTab = 'units';
      render();
      return;
    }
    const unit = selectedUnit();
    const order = ['balanced', 'assault', 'shield', 'maneuver'];
    const next = order[(order.indexOf(unit.formation || 'balanced') + 1) %
      order.length];
    const result = setUnitFormation(state, data, unit.id, next);
    if (!result.ok) { showBanner(result.error); return; }
    recordStrategyAction('free');
    showBanner(unitLabel(unit) + ' 진형 ' + result.formation.icon + ' ' +
      result.formation.name + ' · ' + result.formation.desc);
    processEvents(result.events || []);
    hooks.save();
    render();
  } else if (action === 'add-unit') {
    const free = freeGeneralKeys()[0];
    if (state.units.length >= 5) { showBanner('부대는 최대 5개까지다.'); return; }
    if (!free) { showBanner('새 부대를 맡을 장수가 없다. 먼저 등용하자.'); return; }
    const id = 'unit-' + Date.now().toString(36);
    state.units.push(Object.assign({
      id, generalKey: free.key, troopType: free.record.troopType, size: 300,
      station: homeFortress().id,
    }, newUnitCondition()));
    selectedUnitId = id;
    currentTab = 'units';
    openSheet = null;
    pendingScrollSelector = '#unit-formation';
    showBanner(unitLabel(state.units[state.units.length - 1]) + ' 편성 완료.');
    hooks.save();
    render();
  } else if (action === 'remove-unit') {
    const unit = selectedUnit();
    if (state.units.length <= 1) { showBanner('마지막 부대는 해산할 수 없다.'); return; }
    const removeBusy = unitBusyReason(state, data, unit.id);
    if (removeBusy) {
      showBanner(removeBusy + '인 부대는 해산할 수 없다. 철수·회군 먼저 하자.'); return;
    }
    state.units = state.units.filter((u) => u.id !== unit.id);
    selectedUnitId = state.units[0].id;
    hooks.save();
    render();
  } else if (action === 'unit-general') {
    if (currentTab !== 'units' && openSheet !== 'units') {
      showBanner('부대 편성은 부대 탭에서만 바꿀 수 있다.');
      currentTab = 'units';
      render();
      return;
    }
    const unit = selectedUnit();
    const generalBusy = unitBusyReason(state, data, unit.id);
    if (generalBusy) {
      showBanner(generalBusy + '인 부대는 장수를 바꿀 수 없다. 철수·회군 먼저 하자.'); return;
    }
    if (target.dataset.key === CHARACTER_KEY) {
      showBanner('군주는 부대장으로 출정하지 않는다.'); return;
    }
    if (state.units.some((u) => u.id !== unit.id && u.generalKey === target.dataset.key)) {
      showBanner('그 장수는 다른 부대 소속이다.'); return;
    }
    unit.generalKey = target.dataset.key;
    hooks.save();
    render();
  } else if (action === 'unit-type') {
    if (currentTab !== 'units' && openSheet !== 'units') {
      showBanner('부대 편성은 부대 탭에서만 바꿀 수 있다.');
      currentTab = 'units';
      render();
      return;
    }
    const unit = selectedUnit();
    const typeBusy = unitBusyReason(state, data, unit.id);
    if (typeBusy) {
      showBanner(typeBusy + '인 부대는 병종을 바꿀 수 없다. 철수·회군 먼저 하자.'); return;
    }
    const result = convertUnitTroopType(
      state, unit, target.dataset.type, state.war.tickCount, unitCapOf(unit));
    if (!result.ok) { showBanner(result.error); return; }
    const troop = troopTypeById(data, unit.troopType);
    showBanner(unitLabel(unit) + ' 병종 전환 ' + troop.icon + ' ' + troop.name +
      ' · 금 ' + fmt(result.cost) + ' · 재훈련 ' +
      (result.retrainTicks * TICK_SECONDS) + '초 뒤 파견 가능');
    hooks.save();
    render();
  } else if (action === 'endgame-faction') {
    endgameFaction = target.dataset.faction;
    endgameArmedChoice = null;
    // 새 세력 시작 장수는 계승 목록에서 뺀다.
    const startData = data.generals.find(
      (g) => g.unlock === 'start' && g.faction === endgameFaction);
    if (endgameLegacyIds && startData) endgameLegacyIds.delete(startData.id);
    render();
  } else if (action === 'endgame-legacy-toggle') {
    endgameLegacyExpanded = !endgameLegacyExpanded;
    render();
  } else if (action === 'endgame-legacy') {
    if (endgameLegacyIds === null) endgameLegacyIds = new Set();
    const id = target.dataset.id;
    if (endgameLegacyIds.has(id)) endgameLegacyIds.delete(id);
    else if (endgameLegacyIds.size >= 2) {
      showBanner('계승 장수는 최대 2명까지 고를 수 있다.'); return;
    } else endgameLegacyIds.add(id);
    endgameArmedChoice = null;
    render();
  } else if (action === 'unit-formation') {
    if (currentTab !== 'units' && openSheet !== 'units') {
      showBanner('부대 편성은 부대 탭에서만 바꿀 수 있다.');
      currentTab = 'units';
      render();
      return;
    }
    const unit = selectedUnit();
    const result = setUnitFormation(state, data, unit.id, target.dataset.formation);
    if (!result.ok) { showBanner(result.error); return; }
    recordStrategyAction('free');
    showBanner(unitLabel(unit) + ' 진형 ' + result.formation.icon + ' ' +
      result.formation.name + ' · ' + result.formation.desc);
    processEvents(result.events || []);
    hooks.save();
    render();
  } else if (action === 'castle-stance') {
    const result = setCastleStance(
      state, data, target.dataset.castle, target.dataset.stance);
    if (!result.ok) { showBanner(result.error); return; }
    recordStrategyAction('free');
    const fortress = data.fortresses.find((f) => f.id === target.dataset.castle);
    showBanner((fortress ? fortress.name : '성') + ' 운영 태세 ' +
      result.stance.icon + ' ' + result.stance.name + ' · ' + result.stance.desc);
    processEvents(result.events || []);
    hooks.save();
    render();
  } else if (action === 'wall-upgrade') {
    const result = upgradeCastleWall(state, data, target.dataset.castle);
    if (!result.ok) { showBanner(result.error); return; }
    showBanner(result.fortress.name + ' 성벽 ' + result.wallLevel +
      '단계! 받는 피해 -4% · 수비대 상한 +12% (금 -' + fmt(result.cost) + ')');
    playSound('coin');
    hooks.save();
    render();
  } else if (action === 'castle-stance-bulk') {
    const result = applyCastleStancePreset(state, data, target.dataset.preset);
    if (!result.ok) { showBanner(result.error); return; }
    recordStrategyAction('free');
    showBanner(result.preset.icon + ' ' + result.preset.name + ' · ' +
      result.changed + '곳 변경 (전선 ' + result.frontline +
      '곳 · 후방 ' + result.interior + '곳)');
    processEvents(result.events || []);
    hooks.save();
    render();
  } else if (action === 'resource-exchange') {
    const result = exchangeResources(state, target.dataset.kind,
      Number(target.dataset.times) || 1);
    if (!result.ok) { showBanner(result.error); return; }
    showBanner(result.kind === 'buy-grain'
      ? '🌾 금 ' + fmt(result.give.gold) + '으로 군량 ' +
        fmt(result.get.grain) + '을 샀다.'
      : '🌾 군량 ' + fmt(result.give.grain) + '을 팔아 금 ' +
        fmt(result.get.gold) + '을 받았다.');
    hooks.save();
    render();
  } else if (action === 'endgame-choice') {
    const choice = target.dataset.choice;
    if (choice !== 'continue' && endgameArmedChoice !== choice) {
      endgameArmedChoice = choice;
      showBanner('새 판이 시작된다. 군주·도감·장비·보석은 계승되고 병력·금·군량·관직·명성·등용은 초기화된다(시설 절반 계승). 한 번 더 누르면 실행한다.');
      render();
      return;
    }
    endgameArmedChoice = null;
    const result = chooseEndgame(state, data, choice, Date.now(), {
      faction: FACTION_INFO[endgameFaction] ? endgameFaction
        : state.playerFaction,
      legacyIds: endgameLegacyIds ? Array.from(endgameLegacyIds) : [],
    });
    endgameFaction = null;
    endgameLegacyIds = null;
    endgameLegacyExpanded = false;
    selectedUnitId = state.units[0] ? state.units[0].id : 'unit-1';
    if (!result.ok) { showBanner(result.error); return; }
    openSheet = null;
    currentTab = 'map';
    selectedCastleId = FACTION_INFO[state.playerFaction].home;
    processEvents(result.events || []);
    hooks.save();
    render();
  } else if (action === 'unit-size' || action === 'unit-size-max') {
    if (currentTab !== 'units' && openSheet !== 'units') {
      showBanner('목표 수량은 부대 탭에서만 조정할 수 있다.');
      currentTab = 'units';
      render();
      return;
    }
    const unit = selectedUnit();
    unit.size = action === 'unit-size-max'
      ? unitCapOf(unit)
      : Math.max(100, Math.min(unitCapOf(unit),
          unit.size + Number(target.dataset.delta)));
    showBanner(unitLabel(unit) + ' 편성 목표 ' + fmt(unit.size) + '명.');
    hooks.save();
    render();
  } else if (action === 'toggle-log') {
    logExpanded = !logExpanded;
    render();
  } else if (action === 'toggle-recruit-help') {
    recruitHelpOpen = !recruitHelpOpen;
    render();
  } else if (action === 'recruit-filter') {
    recruitFilter = target.dataset.filter || 'all';
    render();
  } else if (action === 'toggle-recruit-detail') {
    const id = target.dataset.id;
    if (id) {
      if (expandedRecruitIds.has(id)) expandedRecruitIds.delete(id);
      else expandedRecruitIds.add(id);
    }
    render();
  } else if (action === 'toggle-zoom') {
    // 기본 350% ↔ 500%만 오간다. 전체 맵은 별도 버튼이다.
    // 처음 확대할 때는 선택 성을 가운데로, 단계 전환 때는 보던 중심을 유지한다.
    if (mapZoomLevel === 0) {
      mapZoomLevel = 1;
      centerMapOnNextRender = true;
    } else if (mapZoomLevel === 1) {
      pendingMapAnchor = captureMapAnchor();
      mapZoomLevel = 2;
    } else {
      pendingMapAnchor = captureMapAnchor();
      mapZoomLevel = 1;
    }
    render();
  } else if (action === 'zoom-whole') {
    mapZoomLevel = 0;
    pendingMapAnchor = null;
    centerMapOnNextRender = false;
    render();
  } else if (action === 'log-view') {
    logView = target.dataset.view;
    render();
  } else if (action === 'select-train-general') {
    trainGeneralKey = target.dataset.key;
    render();
  } else if (action === 'dispatch-unit') {
    const unit = state.units.find((u) => u.id === target.dataset.unit) ||
      selectedUnit();
    selectedUnitId = unit.id;
    const record = findGeneralRecord(state, unit.generalKey) || state.general;
    const mode = target.dataset.mode === 'rally' ? 'rally' : 'express';
    const current = unitCurrentTroops(state, data, unit.id);
    const amount = Math.max(0, unit.size - current.total);
    const result = dispatchPlayer(
      state, data, target.dataset.castle, amount, unitBuff(unit), {
        memberId: 'unit:' + unit.id,
        unitId: unit.id,
        station: unit.station,
        name: unitLabel(unit) + ' (' + generalName(unit.generalKey, record) + ')',
        troopType: unit.troopType,
        formation: unit.formation || 'balanced',
        skill: generalSkill(record),
        stars: generalStars(record),
        leadership: generalEffectiveStats(state, unit.generalKey).leadership,
      }, { mode, targetSize: unit.size });
    if (result.ok) {
      recordMission(state, 'dispatch');
      if (state.uxProgress) {
        state.uxProgress.recruited = true;
        state.uxProgress.dispatched = true;
      }
      const fortress = data.fortresses.find((f) => f.id === target.dataset.castle);
      const destName = fortress ? fortress.name : '선택한 성';
      const arriveSeconds = (result.arriveTicks || 0) * TICK_SECONDS;
      showBanner(arriveSeconds > 0
        ? unitLabel(unit) + ' ' + fmt(result.troops) + '명 ' +
          (result.reinforce ? '증원 행군'
            : mode === 'rally' ? '집결 진격' : '즉시 급행') + ' 출발. ' +
          destName + '까지 약 ' + arriveSeconds + '초.'
        : unitLabel(unit) + ' ' + fmt(result.troops) + '명이 ' +
          destName + directionParticle(destName) + ' 출발했다.');
    }
    afterWarAction(result);
  } else if (action === 'bulk-mode') {
    bulkMode = target.dataset.mode === 'express' ? 'express' : 'rally';
    render();
  } else if (action === 'bulk-dispatch') {
    const fortress = data.fortresses.find((f) => f.id === selectedCastleId);
    const destName = fortress ? fortress.name : '선택한 성';
    const result = dispatchBulk(
      state, data, selectedCastleId, bulkEntries(), bulkMode);
    if (result.ok) {
      recordMission(state, 'dispatch', result.successes.length);
      if (state.uxProgress) {
        state.uxProgress.recruited = true;
        state.uxProgress.dispatched = true;
      }
      const arrivals = result.successes.map((x) => x.arriveTicks);
      showBanner(result.successes.length + '부대 ' + fmt(result.totalTroops) +
        '명 ' + destName + directionParticle(destName) + ' ' +
        (bulkMode === 'rally' ? '집결 진격' : '즉시 급행') + ' 출발. 도착 ' +
        arriveText(Math.min(...arrivals), Math.max(...arrivals)) + '.' +
        (result.failures.length > 0
          ? ' (' + result.failures.length + '부대 제외)' : ''));
      openSheet = null;
      bulkTouched = false;
      bulkSelection = new Set();
    }
    afterWarAction(result);
  } else if (action === 'request-support') {
    const result = requestSupport(state, data, target.dataset.castle);
    if (result.ok) {
      const fortress = data.fortresses.find((f) => f.id === target.dataset.castle);
      showBanner('📣 ' + (fortress ? fortress.name : '') +
        ' 지원 요청을 보냈다. AI 유저 참여 시 명성 +' + SUPPORT_FAME_PER_MEMBER + '/명.');
    }
    afterWarAction(result);
  } else if (action === 'withdraw-unit') {
    withdrawAllArmed = false;
    afterWarAction(withdrawPlayerUnit(
      state, data, target.dataset.castle, target.dataset.unit));
  } else if (action === 'withdraw-all') {
    if (!withdrawAllArmed) {
      withdrawAllArmed = true;
      showBanner('일괄철수하면 모든 부대가 지금 머물던 성에서 대기합니다. 다시 누르면 실행합니다.');
      render();
      return;
    }
    withdrawAllArmed = false;
    afterWarAction(withdrawAllPlayerUnits(state, data));
  } else if (action === 'move-base') {
    withdrawAllArmed = false;
    const result = movePlayerBase(state, data, target.dataset.castle);
    if (result.ok) playSound('victory');
    afterWarAction(result);
  } else if (action === 'set-recruit-city') {
    const result = setRecruitCastle(state, data, target.dataset.castle || null);
    if (!result.ok) {
      showBanner(result.error);
      return;
    }
    const city = data.fortresses.find((f) => f.id === result.castleId);
    const cityName = city ? city.name : '';
    showBanner(result.followsBase
      ? '징병 도시가 거점 ' + cityName + objectParticle(cityName) + ' 따라갑니다.'
      : '징병 도시를 ' + cityName + directionParticle(cityName) + ' 고정했습니다. 풀 ' +
        fmt(state.war.castles[result.castleId].recruitPool) + '에서 징병합니다.');
    hooks.save();
    render();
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
  } else if (action === 'claim-weekly') {
    const result = claimWeeklyMission(state, target.dataset.id);
    if (result.ok) {
      showBanner('주간 임무 보상: ' + rewardText(result.reward));
      playSound('coin');
    } else if (result.error) {
      showBanner(result.error);
    }
    hooks.save();
    render();
  } else if (action === 'claim-season') {
    const result = claimSeasonGoal(state, target.dataset.id);
    if (result.ok) {
      showBanner('시즌 목표 보상: ' + rewardText(result.reward));
      celebrate('season', '🏆 시즌 목표 달성!');
      playSound('fanfare');
    } else if (result.error) {
      showBanner(result.error);
    }
    hooks.save();
    render();
  } else if (action === 'claim-achievement') {
    const result = claimAchievement(state, target.dataset.id);
    if (result.ok) {
      showBanner('업적 달성: ' + result.achievement.name + ' · ' +
        rewardText(result.reward));
      celebrate('achievement', '🏅 ' + result.achievement.name);
      playSound('sparkle');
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
      showBanner(result.duplicate
        ? result.general.name + ' 중복 등용 완료! 보유 ×' + result.copies +
          ' — 별 올리기 재료로 쌓였다.'
        : result.general.name + (result.rejoin ? ' 재등용 완료! 도감 성장 그대로 돌아왔다.'
          : ' 등용 완료! 지도에서 파견 장수로 고를 수 있다.'));
      playSound('victory');
      const costText = fmt(result.cost ? result.cost.gold : result.general.costGold);
      pushHomeLog(state, result.general.name + ' 등용에 금 ' +
        costText + objectParticle(costText) + ' 썼다.');
    } else if (result.error) {
      showBanner(result.error);
    }
    hooks.save();
    render();
  } else if (action === 'draw-gacha') {
    const result = drawEquipmentGacha(state, Number(target.dataset.count) || 1,
      Math.random, target.dataset.currency);
    if (!result.ok) {
      showBanner(result.error);
      return;
    }
    hooks.save();
    render();
    openModal(equipmentGachaResultHtml(result), 'gacha');
    if (result.results.some((r) => r.item.rarity === 'epic' ||
        r.item.rarity === 'legend')) {
      celebrate('gacha', '✨ 높은 등급 장비 획득!');
      playSound('sparkle');
    } else {
      playSound('coin');
    }
  } else if (action === 'draw-general-gacha') {
    const result = drawGeneralGacha(state, data, Number(target.dataset.count) || 1,
      Math.random, target.dataset.currency);
    if (!result.ok) {
      showBanner(result.error);
      return;
    }
    hooks.save();
    render();
    openModal(generalGachaResultHtml(result), 'gacha');
    if (result.results.some((r) => r.general.rarity === 'epic' ||
        r.general.rarity === 'legend')) {
      celebrate('gacha', '✨ 영웅 장수 등장!');
      playSound('sparkle');
    } else {
      playSound('coin');
    }
  } else if (action === 'star-up' || action === 'gacha-star-up') {
    const result = starUpGeneral(state, data, target.dataset.key);
    if (!result.ok) {
      showBanner(result.error);
      return;
    }
    const record = result.record;
    const g = generalById(data, record.id);
    hooks.save();
    if (action === 'gacha-star-up') closeModal();
    currentTab = 'general';
    generalSection = String(target.dataset.key).startsWith('account:')
      ? 'collection' : 'roster';
    render();
    showBanner((g ? g.name : record.id) + ' ★' + result.stars +
      ' 달성! 전 능력치 +2, 특기도 강해졌다. (복사본 ' + result.spent +
      '개 소모, 보유 ×' + result.copies + ')');
    celebrate('star', '★' + result.stars + ' ' + (g ? g.name : record.id));
    playSound('sparkle');
  } else if (action === 'breakthrough') {
    const result = breakthroughEquipment(state, target.dataset.id);
    if (!result.ok) {
      showBanner(result.error);
      return;
    }
    hooks.save();
    render();
    showBanner(result.item.name + ' 돌파 ' + result.breakthrough +
      '단계! 보너스 +10% (복사본 ' + result.spent + '개 소모, 보유 ×' +
      result.copies + ')');
    celebrate('star', '⚔ ' + result.item.name + ' 돌파 ' +
      result.breakthrough + '단계');
    playSound('sparkle');
  } else if (action === 'convert-overflow') {
    const result = target.dataset.kind === 'equipment'
      ? convertEquipmentOverflow(state, target.dataset.key)
      : convertGeneralOverflow(state, data, target.dataset.key);
    if (!result.ok) { showBanner(result.error); return; }
    showBanner('초과 복사본 ' + result.converted + '개 → 특성 조각 ' +
      result.shards + '개 (보유 ' + fmt(result.balance) + '개)');
    playSound('sparkle');
    hooks.save();
    render();
  } else if (action === 'convert-all-overflow') {
    const result = convertAllOverflow(state, data);
    if (!result.ok) { showBanner(result.error); return; }
    showBanner('초과 복사본 ' + result.converted + '개 → 특성 조각 ' +
      result.shards + '개 (보유 ' + fmt(result.balance) + '개)');
    playSound('sparkle');
    hooks.save();
    render();
  } else if (action === 'buy-trait-point') {
    const result = buyTraitPointWithShards(state);
    if (!result.ok) { showBanner(result.error); return; }
    showBanner('시즌 특성 포인트 1점을 얻었다. 특성 화면에서 반대편 특성을 열 수 있다.');
    playSound('fanfare');
    hooks.save();
    render();
  } else if (action === 'gacha-equip') {
    const item = state.equipment.find((e) => e.id === target.dataset.id);
    if (!item) return;
    if (!item.equipped) {
      const result = equipItem(state, item.id,
        state.character ? CHARACTER_KEY : 'main');
      if (result.ok) {
        pushHomeLog(state, item.name + objectParticle(item.name) + ' 장착했다.');
      }
    }
    equipOwnerKey = item.equippedBy || equipOwnerKey;
    closeModal();
    currentTab = 'general';
    generalSection = 'equipment';
    pendingScrollSelector = '#equipment-card';
    hooks.save();
    render();
    showBanner(item.name + ' · ' + equipmentOwnerName(item.equippedBy) +
      ' 장착 중 · 보유 ×' + (item.copies || 1));
  } else if (action === 'gacha-enhance') {
    const result = enhanceEquipment(state, target.dataset.id);
    if (!result.ok) {
      showBanner(result.error);
      return;
    }
    closeModal();
    currentTab = 'general';
    generalSection = 'equipment';
    pendingScrollSelector = '#equipment-card';
    hooks.save();
    render();
    showBanner(result.leveled
      ? result.item.name + ' +' + result.item.level + ' 강화 성공!'
      : result.item.name + ' 강화 숙련도 ' + result.item.proficiency + '%');
    playSound(result.leveled ? 'victory' : 'click');
  } else if (action === 'enhance' || action === 'enhance-shards') {
    const result = enhanceEquipment(state, target.dataset.id,
      action === 'enhance-shards' ? 'shards' : undefined);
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
  } else if (action === 'upgrade-bulk') {
    const result = applyFacilityBulk(state);
    if (!result.ok) { showBanner(result.error); return; }
    const names = { market: '시장', farm: '농지', barracks: '병영' };
    const summary = result.steps
      .map((step) => names[step.kind] + ' Lv.' + step.to).join(' · ');
    pushHomeLog(state, '시설 일괄 레벨업 ' + result.steps.length + '회: ' +
      summary + ' (금 ' + fmt(result.totalCost) + ').');
    recordMission(state, 'upgrade', result.steps.length);
    showBanner('🏛 시설 ' + result.steps.length + '회 일괄 레벨업 · ' +
      summary + ' · 금 ' + fmt(result.totalCost) + ' 사용.');
    playSound('coin');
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
    // 병력은 즉시 차지 않고 징병 도시 대기열로 들어가 순차 충원된다.
    const baseCastle = state.war.castles[plan.base.id];
    baseCastle.recruitQueue = (baseCastle.recruitQueue || 0) + plan.amount;
    // 징병 도시 풀에서 먼저, 부족분은 인접한 내 성 풀에서 차감한다.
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
      '명을 징병 대기열에 넣었다. 약 ' +
      queueSeconds(baseCastle.recruitQueue, plan.base.id) +
      '초 뒤 모두 도착한다.' +
      (plan.borrowed > 0 ? ' 옆 도시에서 ' + plan.borrowed + '명이 오고 있다.' : ''));
    recordMission(state, 'recruit');
    showBanner('징병 대기열 +' + fmt(plan.amount) + '명 · 약 ' +
      queueSeconds(baseCastle.recruitQueue, plan.base.id) + '초 뒤 도착 (보유 ' +
      fmt(state.troops) + '명).');
    hooks.save();
    render();
  } else if (action === 'train') {
    const stat = target.dataset.stat;
    const count = Math.max(1, Math.min(4,
      Math.floor(Number(target.dataset.count) || 1)));
    if (state.training) {
      const busyRecord = findGeneralRecord(state, state.training.generalId || 'main');
      const remain = Math.max(0,
        Math.ceil((state.training.endsAt - Date.now()) / 1000));
      showBanner(generalName(state.training.generalId || 'main', busyRecord) +
        ' ' + STAT_NAMES[state.training.stat] + ' 수련 중 · ' + remain +
        '초 뒤 완료. 끝나면 예약할 수 있다.');
      render();
      return;
    }
    const trainRecord = findGeneralRecord(state, trainGeneralKey);
    if (trainGeneralKey === CHARACTER_KEY && trainRecord &&
        trainRecord.stats[stat] >= CHARACTER_STAT_CAP) {
      showBanner(STAT_NAMES[stat] + topicParticle(STAT_NAMES[stat]) +
        ' 상한 ' + CHARACTER_STAT_CAP + '에 닿았다.');
      return;
    }
    const cost = TRAIN_COST_GOLD * count;
    if (state.gold < cost) {
      showBanner('금이 ' + fmt(Math.ceil(cost - state.gold)) + ' 부족하다.');
      return;
    }
    state.gold -= cost;
    state.training = {
      stat,
      endsAt: Date.now() + TRAIN_SECONDS * 1000,
      generalId: trainGeneralKey,
      queue: count - 1,
    };
    if (count > 1) {
      showBanner('연속 수련 ' + count + '회 예약. ' +
        (TRAIN_SECONDS * count) + '초 뒤 숙련도 +100이 된다.');
    }
    hooks.save();
    render();
  } else if (action === 'equip-owner') {
    equipOwnerKey = target.dataset.key;
    render();
  } else if (action === 'equip-toggle') {
    const item = state.equipment.find((e) => e.id === target.dataset.id);
    if (!item) return;
    const owner = equipOwnerKey ||
      (state.character ? CHARACTER_KEY : 'main');
    const result = item.equippedBy === owner
      ? unequipItem(state, item.id)
      : equipItem(state, item.id, owner);
    if (!result.ok) { showBanner(result.error); return; }
    showBanner(item.name + (item.equipped
      ? objectParticle(item.name) + ' ' + equipmentOwnerName(owner) +
        '에게 장착했다.'
      : ' 장착을 해제했다.'));
    hooks.save();
    render();
  } else if (action === 'train-unit' || action === 'rest-unit') {
    const unit = state.units.find((u) => u.id === target.dataset.unit);
    const result = action === 'train-unit'
      ? trainUnit(state, data, target.dataset.unit)
      : restUnit(state, data, target.dataset.unit);
    if (result.ok) {
      showBanner((unit ? unitLabel(unit) : '부대') +
        (action === 'train-unit' ? ' 훈련 완료. ' : ' 휴식 완료. ') +
        conditionText(result.unit) + '.');
      playSound('train');
    }
    afterWarAction(result);
  } else if (action === 'open-character-create') {
    openCharacterCreate();
  } else if (action === 'char-alloc') {
    if (!charDraft) charDraft = defaultCharDraft();
    syncCharDraftName();
    const stat = target.dataset.stat;
    const delta = Number(target.dataset.delta) || 0;
    const spent = charDraft.alloc.force + charDraft.alloc.wits +
      charDraft.alloc.leadership;
    const next = charDraft.alloc[stat] + delta;
    if (next >= 0 && next <= CHARACTER_ALLOC_CAP &&
        spent + delta <= CHARACTER_POINT_POOL) {
      charDraft.alloc[stat] = next;
    }
    openModal(characterCreateHtml(), 'character');
  } else if (action === 'char-random-name') {
    const input = el('char-name');
    const name = CHARACTER_NAME_IDEAS[
      Math.floor(Math.random() * CHARACTER_NAME_IDEAS.length)];
    if (input) input.value = name;
    if (charDraft) charDraft.name = name;
  } else if (action === 'char-create-later') {
    syncCharDraftName();
    state.characterDeferred = true;
    closeModal();
    showBanner('더보기 탭 → 계정에서 언제든 군주를 만들 수 있다.',
      { onceKey: 'char-defer-hint' });
    hooks.save();
    render();
  } else if (action === 'char-create-confirm') {
    if (!charDraft) charDraft = defaultCharDraft();
    syncCharDraftName();
    const result = createCharacter(state, {
      name: charDraft.name,
      alloc: Object.assign({}, charDraft.alloc),
    }, Date.now());
    if (!result.ok) {
      showBanner(result.error);
      return;
    }
    charDraft = null;
    closeModal();
    showBanner('👑 군주 ' + result.character.name +
      ' 즉위! 이제 전체 부대와 징병을 지휘한다.');
    playSound('victory');
    hooks.save();
    render();
  } else if (action === 'open-settings') {
    openModal(settingsHtml(), 'settings');
  } else if (action === 'close-modal') {
    closeModal();
  } else if (action === 'modal-overlay') {
    if (currentModalKind === 'character') {
      syncCharDraftName();
      state.characterDeferred = true;
      closeModal();
      showBanner('더보기 탭 → 계정에서 언제든 군주를 만들 수 있다.',
        { onceKey: 'char-defer-hint' });
      hooks.save();
      render();
    } else {
      closeModal();
    }
  } else if (action === 'toggle-sound') {
    state.settings.sound = !state.settings.sound;
    hooks.onSoundChange(state.settings.sound);
    hooks.save();
    if (currentModalKind === 'settings') openModal(settingsHtml(), 'settings');
    else render();
  } else if (action === 'toggle-vibration') {
    state.settings.vibration = !state.settings.vibration;
    if (state.settings.vibration && navigator.vibrate) navigator.vibrate(40);
    hooks.save();
    if (currentModalKind === 'settings') openModal(settingsHtml(), 'settings');
    else render();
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
      maybePromptCharacterCreation(false);
    }
  } else if (action === 'reset-step1') {
    el('reset-area').innerHTML =
      '<p>정말 처음부터 다시 시작할까? 지금 진행은 사라진다.</p>' +
      '<button class="danger" data-action="reset-confirm">네, 지우고 다시 시작</button>' +
      '<button data-action="close-modal">취소</button>';
  } else if (action === 'select-trait') {
    const result = selectRulerTrait(state, target.dataset.trait);
    if (!result.ok) { showBanner(result.error); return; }
    showBanner('🌟 특성 ' + result.trait.name + ' 해금! (' + result.trait.desc + ')');
    playSound('sparkle');
    hooks.save();
    render();
  } else if (action === 'diplomacy-respond') {
    const result = respondDiplomacyOffer(
      state, target.dataset.decision, Date.now(), data);
    if (!result.ok) { showBanner(result.error); return; }
    recordStrategyAction();
    showBanner(result.text);
    playSound(target.dataset.decision === 'accept' ? 'coin' : 'click');
    hooks.save();
    render();
  } else if (action === 'diplomacy-betray') {
    const result = betrayDiplomacy(state, target.dataset.faction);
    if (!result.ok) { showBanner(result.error); return; }
    recordStrategyAction();
    showBanner(result.text);
    playSound('victory');
    hooks.save();
    render();
  } else if (action === 'diplomacy-summon') {
    const waitMs = diplomacySummonWaitMs(state, Date.now());
    const offer = waitMs > 0 ? null
      : maybeCreateDiplomacyOffer(state, data, Date.now(), Math.random, false);
    showBanner(offer ? '🕊 외교 사신이 도착했다. 30초 안에 결정하자.'
      : waitMs > 0
        ? '다음 사신까지 ' + Math.ceil(waitMs / 60000) +
          '분 남았다. 소환도 6분 간격을 지킨다.'
        : '지금 외교 제안을 보낼 수 있는 세력이 없다.');
    hooks.save();
    render();
  } else if (action === 'battle-tactic') {
    const result = executeBattleTactic(state, data, target.dataset.castle, target.dataset.tactic);
    if (!result.ok) { showBanner(result.error); return; }
    recordStrategyAction();
    showBanner(result.text);
    playSound('victory');
    hooks.save();
    render();
  } else if (action === 'claim-checkin') {
    const result = claimDailyCheckin(state, Date.now());
    if (!result.ok) { showBanner(result.error); return; }
    let extra = '';
    if (result.reward.bonus === 'equipment') {
      const drop = rollEquipmentDrop(state);
      if (drop.item) extra = ' · 장비 ' + drop.item.name;
    } else if (result.reward.bonus === 'general-copy') {
      const reward = grantEventGeneralReward(state, data);
      if (reward) extra = ' · 장수 ' + reward.general.name;
    }
    showBanner('📅 ' + result.day + '일차 출석 완료! 금 +' + fmt(result.reward.gold) +
      ' · 군량 +' + fmt(result.reward.grain) + ' · 명성 +' + fmt(result.reward.fame) +
      ' · 보석 +' + fmt(result.reward.gems || 0) + extra);
    celebrate('reward', '📅 ' + result.day + '일차 출석 완료!');
    playSound('fanfare');
    hooks.save();
    render();
  } else if (action === 'claim-ad-reward') {
    const result = claimAdReward(state, Date.now());
    if (!result.ok) { showBanner(result.error); return; }
    showBanner('📺 광고 보상 완료! 보석 +' + result.gems +
      ' (오늘 ' + result.remaining + '회 남음)');
    celebrate('reward', '💎 보석 +' + result.gems);
    playSound('coin');
    hooks.save();
    render();
  } else if (action === 'buy-shop-item') {
    const result = buyShopItem(state, target.dataset.id);
    if (!result.ok) { showBanner(result.error); return; }
    showBanner(result.item.icon + ' ' + result.item.name + ' 구매 완료! ' +
      result.item.desc);
    playSound('coin');
    hooks.save();
    render();
  } else if (action === 'buy-gem-pack') {
    const result = buyGemPack(state, target.dataset.id);
    showBanner(result.error);
  } else if (action === 'copy-friend-code') {
    const code = exportFriendSnapshot(state, data, Date.now());
    const ta = el('friend-my-code');
    if (ta) { ta.value = code; ta.select(); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(code).then(
        () => showBanner('내 친구 코드를 복사했다.'),
        () => showBanner('코드를 길게 눌러 복사하자.')
      );
    } else {
      showBanner('코드를 길게 눌러 복사하자.');
    }
  } else if (action === 'inspect-friend-code') {
    const input = el('friend-input-code');
    const parsed = parseFriendSnapshot(input ? input.value : '');
    if (!parsed.ok) { showBanner(parsed.error); return; }
    friendViewSnapshot = parsed.snapshot;
    showBanner('🤝 ' + parsed.snapshot.name + ' 군주의 현황을 불러왔다.');
    render();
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
  document.addEventListener('input', (event) => {
    const range = event.target.closest('[data-unit-size-range]');
    if (!range || (currentTab !== 'units' && openSheet !== 'units')) return;
    const unit = state.units.find((u) => u.id === range.dataset.unitSizeRange);
    if (!unit) return;
    unit.size = Math.max(100, Math.min(unitCapOf(unit), Number(range.value) || 100));
    const controls = range.closest('.unit-size-controls');
    if (controls) {
      const value = controls.querySelector('.unit-size-value');
      const pct = controls.querySelector('.unit-size-pct');
      if (value) value.textContent = fmt(unit.size) + '명';
      if (pct) pct.textContent = Math.round((unit.size / unitCapOf(unit)) * 100) + '%';
    }
  });
  document.addEventListener('change', (event) => {
    const range = event.target.closest('[data-unit-size-range]');
    if (range && (currentTab === 'units' || openSheet === 'units')) {
      const unit = state.units.find((u) => u.id === range.dataset.unitSizeRange);
      if (unit) {
        unit.size = Math.max(100, Math.min(unitCapOf(unit), Number(range.value) || 100));
        showBanner(unitLabel(unit) + ' 편성 목표 ' + fmt(unit.size) + '명.');
        hooks.save();
        render();
      }
      return;
    }
    const checkbox = event.target.closest('.bulk-check');
    if (!checkbox || checkbox.disabled) return;
    bulkTouched = true;
    if (checkbox.checked) bulkSelection.add(checkbox.dataset.unit);
    else bulkSelection.delete(checkbox.dataset.unit);
    playSound('click');
    render();
  });
  document.addEventListener('click', (event) => {
    const tabBtn = event.target.closest('#tabbar button');
    if (tabBtn) {
      disarmBackExit();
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
      disarmBackExit();
      onAction(actionBtn.dataset.action, actionBtn);
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (isModalOpen()) {
      event.preventDefault();
      dismissCurrentModal();
    } else if (openSheet) {
      event.preventDefault();
      openSheet = null;
      render();
    }
  });
  render();
  initBackGuard();
}

export function replaceState(newState) {
  state = newState;
  selectedCastleId = null;
  selectedUnitId = 'unit-1';
  generalSection = 'recruit';
  moreSection = 'account';
  tutorialStep = 0;
  mapFocus = false;
  mapZoomLevel = 1;
  centerMapOnNextRender = true;
  openSheet = null;
  currentModalKind = null;
  bulkSelection = new Set();
  bulkCastleId = null;
  bulkMode = 'rally';
  bulkTouched = false;
  alertDismissed = { castleId: null, untilTick: -1, ratio: Infinity };
  trainGeneralKey = 'main';
  charDraft = null;
  logExpanded = false;
  recruitHelpOpen = false;
  expandedRecruitIds = new Set();
  pendingScrollSelector = null;
}
