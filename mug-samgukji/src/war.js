// 전국 지도·집결 공성전: 틱 결산, 행군(집결 진격/즉시 급행), 징병 대기열,
// 점령, AI 세력원, 타겟, 채팅 대사.
// 성 43개·세력 8개. 상태 객체의 war 부분과 자원 일부를 직접 갱신하고,
// 화면에 알릴 일은 events 배열로 돌려준다.
import {
  counterMultiplier, counterMultiplierForSkill, FORMATIONS, formationMultiplier,
  formationOf, mainTroopType, powerFactor,
} from './combat.js';
import {
  addTroopsWithReserve, OFFLINE_CAP_SECONDS, poolMaxFor, poolRegenPerTick,
  recruitQueuePerTick, reserveTroopsOf, settleReserveTroops, troopCap,
} from './economy.js';
import { ensureDaily, recordMission, weekKey } from './missions.js';
import { ensureSeason, observeState, recordMetaEvent } from './meta.js';
import {
  applyBattleFatigue, applyConditionRecovery, applyMarchFatigue, applyUnitDefeat,
  applyUnitVictory, awardMerit, buffWithCondition, CAPTURE_MERIT_BY_TIER,
  clampCondition, DEFENSE_MERIT, fameGain, newUnitCondition, rulerEffects,
  unitConditionFactor,
  unitMorale,
  unitTraining, UNIT_CONDITION_COOLDOWN_TICKS, UNIT_REST_MORALE_CAP,
  UNIT_REST_MORALE_GAIN, UNIT_REST_TICKS, UNIT_REST_TRAINING_COST,
  UNIT_TRAIN_COST_GOLD, UNIT_TRAIN_GAIN, UNIT_TRAIN_MORALE_COST,
} from './hero.js';
import {
  directionParticle, objectParticle, subjectParticle, topicParticle,
} from './text.js';
import { traitEffects } from './traits.js';
import {
  activePactWith, ambushPowerMultiplier, betrayalWaitTicks, betrayDiplomacy,
  CASTLE_STANCES,
  castleStanceOf, cleanupDiplomacy,
  defaultCastleStance, diplomacyAttackMultiplier, emptyDiplomacy,
  emptyTactics, isNonAggressionActive, maybeCreateDiplomacyOffer,
  normalizeDiplomacy, normalizeTactics, terrainGarrisonRegenMultiplier,
  terrainTroopMultiplier, terrainWallMultiplier,
} from './strategy.js';
import {
  AI_PERSONALITIES, aiEffectiveRank, aiPersonalityOf, createAiUserSaved,
  normalizeAiUserSaved, recordAiUserAction,
} from './ai-users.js';
import {
  CHAT_LINES, DEFAULT_UNIT_LEADERSHIP, difficultyProfile, FACTION_INFO,
  FACTIONS, factionName, MAX_CHALLENGE_LEVEL, RANKS, UNIT_CAP_BASE,
  UNIT_CAP_PER_LEADERSHIP, UNIT_CAP_PER_RANK, WEEKLY_EVENTS,
  weeklyEventDefinition,
} from './war-config.js';
export {
  AI_PERSONALITIES, aiPersonalityOf,
  CASTLE_STANCES, castleStanceOf, DEFAULT_UNIT_LEADERSHIP, difficultyProfile,
  FACTION_INFO, FACTIONS, factionName, FORMATIONS, formationOf,
  MAX_CHALLENGE_LEVEL, RANKS, subjectParticle, UNIT_CAP_BASE,
  UNIT_CAP_PER_LEADERSHIP, UNIT_CAP_PER_RANK, WEEKLY_EVENTS,
  weeklyEventDefinition,
};

export const TICK_SECONDS = 5;

// 행군: 아군 성으로 이어진 길로만 이동하고 마지막 한 칸만 적 성을 허용한다.
// 기본 1칸당 보병·궁병·책사 15초(3틱), 기병 10초(2틱). troopTypes.json과
// 같은 값이며, 군주 지력이 전체 행군 속도를 조금 높인다.
export const MARCH_SECONDS_BY_TROOP = {
  infantry: 15, archer: 15, strategist: 15, cavalry: 10,
};
export const RALLY_WAIT_TICKS = 3; // 기본 집결 대기 (15초, 군주 지력으로 단축)

export function marchTicksPerStep(troopType, state, formation) {
  const seconds = MARCH_SECONDS_BY_TROOP[troopType] || 15;
  const baseTicks = seconds / TICK_SECONDS;
  const formationMult = formationOf(formation).marchSpeedMultiplier;
  if (!state) return baseTicks / formationMult;
  const mult = rulerEffects(state).marchSpeedMultiplier *
    traitEffects(state).marchSpeedMultiplier * formationMult;
  return baseTicks / mult;
}

export function marchDurationTicks(steps, ticksPerStep) {
  if (!steps || steps <= 0) return 0;
  return Math.max(1, Math.round(steps * ticksPerStep));
}

// 부대별 병사 상한: 기본 200 + 관직 단계마다 100 + 부대장 통솔 1점당 4.
// 편성 병력·파견·충원 모두 이 상한을 넘지 않는다. 예: 종사·통솔 70 장수는
// 480명, 자사·통솔 66 장수는 860명, 주군·통솔 82 장수는 1,230명까지 맡는다.
export function unitTroopCap(state, leadership) {
  const lead = typeof leadership === 'number' && Number.isFinite(leadership)
    ? Math.max(0, leadership) : DEFAULT_UNIT_LEADERSHIP;
  const raw = UNIT_CAP_BASE + UNIT_CAP_PER_RANK * (state.rank || 0) +
    UNIT_CAP_PER_LEADERSHIP * lead + traitEffects(state).unitCapBonus;
  return Math.max(100, Math.round(raw / 10) * 10);
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function hashText(text) {
  let hash = 2166136261;
  for (const ch of String(text)) {
    hash ^= ch.codePointAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function weekBounds(now) {
  const week = weekKey(now);
  const [year, month, day] = week.split('-').map(Number);
  const startedAt = new Date(year, month - 1, day).getTime();
  return { week, startedAt, endsAt: startedAt + WEEK_MS };
}

function chooseWeeklyEventCastle(state, data, week, definition) {
  const reachableEnemies = reachableCastleIds(state, data, state.playerFaction)
    .filter((id) => state.war.castles[id].owner !== state.playerFaction);
  const enemies = data.fortresses
    .filter((f) => state.war.castles[f.id].owner !== state.playerFaction)
    .map((f) => f.id);
  const owned = ownedCastleIds(state, data, state.playerFaction);
  const candidates = reachableEnemies.length > 0 ? reachableEnemies
    : enemies.length > 0 ? enemies : owned;
  if (candidates.length === 0) return data.fortresses[0].id;
  const index = hashText(week + '|' + state.playerFaction + '|' + definition.id) %
    candidates.length;
  return candidates[index];
}

function createWeeklyEvent(state, data, now) {
  const bounds = weekBounds(now);
  const weekNumber = Math.floor(bounds.startedAt / WEEK_MS);
  const definition = WEEKLY_EVENTS[
    ((weekNumber % WEEKLY_EVENTS.length) + WEEKLY_EVENTS.length) %
      WEEKLY_EVENTS.length];
  const difficulty = difficultyProfile(state);
  const troops = Math.round((definition.baseTroops +
    difficulty.rank * 220 + Math.min(900, (difficulty.season - 1) * 150)) / 10) * 10;
  return {
    id: definition.id,
    week: bounds.week,
    castleId: chooseWeeklyEventCastle(state, data, bounds.week, definition),
    troops,
    maxTroops: troops,
    buff: 0.05 + difficulty.rank * 0.02,
    startedAt: bounds.startedAt,
    endsAt: bounds.endsAt,
    playerDamage: 0,
    killCarry: 0,
    completed: false,
    rewarded: false,
  };
}

// 이번 주 이벤트가 없거나 주가 바뀌었으면 새로 연다. 아직 싸우지 않았는데
// 길이 끊겨 닿을 수 없게 된 이벤트는 닿을 수 있는 성으로 옮긴다.
export function ensureWeeklyEvent(state, data, now) {
  if (!state.war) return { event: null, changed: false, expired: null };
  const currentWeek = weekKey(now);
  const existing = state.war.event;
  if (!existing || existing.week !== currentWeek) {
    const expired = existing && !existing.completed ? existing : null;
    state.war.event = createWeeklyEvent(state, data, now);
    return { event: state.war.event, changed: true, expired };
  }
  if (!existing.completed && (existing.playerDamage || 0) <= 0) {
    const castle = state.war.castles[existing.castleId];
    const engaged = castle && castle.attackers.concat(castle.defenders)
      .some(isPlayerContingent);
    const marching = (state.war.marches || [])
      .some((march) => march.to === existing.castleId);
    const reachable = ownedCastleIds(state, data, state.playerFaction)
      .some((id) => id === existing.castleId ||
        findMarchPath(state, data, state.playerFaction, id, existing.castleId));
    if (!engaged && !marching && !reachable) {
      existing.castleId = chooseWeeklyEventCastle(
        state, data, existing.week, weeklyEventDefinition(existing.id));
    }
  }
  return { event: existing, changed: false, expired: null };
}

export function weeklyEventRemainingText(event, now) {
  if (!event) return '';
  const remainMs = Math.max(0, event.endsAt - now);
  const days = Math.floor(remainMs / (24 * 60 * 60 * 1000));
  const hours = Math.floor((remainMs % (24 * 60 * 60 * 1000)) /
    (60 * 60 * 1000));
  const minutes = Math.floor((remainMs % (60 * 60 * 1000)) / (60 * 1000));
  if (days > 0) return days + '일 ' + hours + '시간 남음';
  if (hours > 0) return hours + '시간 ' + minutes + '분 남음';
  return minutes + '분 남음';
}

export function weeklyEventReward(state, event) {
  const definition = weeklyEventDefinition(event && event.id);
  const difficulty = difficultyProfile(state);
  const rewardMult = difficulty.warRewardMultiplier;
  return {
    gold: Math.round((definition.reward.gold + difficulty.rank * 500) *
      rewardMult * traitEffects(state).warGoldMultiplier),
    grain: Math.round((definition.reward.grain + difficulty.rank * 150) * rewardMult),
    fame: Math.round((definition.reward.fame + difficulty.rank * 40) * rewardMult),
    gems: 12 + difficulty.rank * 2,
  };
}

// 주간 이벤트 예상 전투력: 실제 토벌 결산과 같은 보정(진형·특성·지형·
// 군주·도전 단계)을 써서 표시와 결과가 어긋나지 않게 한다.
export function weeklyEventForecast(state, data) {
  const event = state.war && state.war.event;
  if (!event || event.completed) return null;
  const fortress = data.fortresses.find((f) => f.id === event.castleId);
  const castle = state.war.castles[event.castleId];
  if (!fortress || !castle) return null;
  const definition = weeklyEventDefinition(event.id);
  const participants = castle.attackers.map((c) => ({ c, side: 'attack' }))
    .concat(castle.defenders.map((c) => ({ c, side: 'defense' })))
    .filter(({ c }) => c.faction === state.playerFaction && c.troops > 0);
  const traits = traitEffects(state);
  let playerPower = 0;
  let allyPower = 0;
  for (const { c, side } of participants) {
    const power = c.troops * (1 + c.buff) *
      counterMultiplierForSkill(c.troopType, definition.troopType,
        c.skill, c.stars) * powerFactor(c.troopType) *
      terrainTroopMultiplier(fortress.id, c.troopType) *
      formationMultiplier(c.formation, side) *
      rulerPowerMultiplierFor(state, c) *
      (isPlayerContingent(c)
        ? (side === 'defense'
          ? traits.defensePowerMultiplier : traits.attackPowerMultiplier)
        : 1);
    if (isPlayerContingent(c)) playerPower += power;
    else allyPower += power * 0.5;
  }
  const participantMain = mainTroopType(participants.map(({ c }) => c), 0, 'infantry');
  const eventPower = event.troops * (1 + (event.buff || 0)) * (0.03 / DAMAGE_RATE) *
    counterMultiplier(definition.troopType, participantMain) *
    powerFactor(definition.troopType) *
    terrainTroopMultiplier(fortress.id, definition.troopType) *
    difficultyProfile(state).garrisonPowerMultiplier;
  return {
    playerPower: Math.round(playerPower + allyPower),
    myPower: Math.round(playerPower),
    eventPower: Math.round(eventPower),
    participants: participants.length,
  };
}

const DAMAGE_RATE = 0.035; // 집결 병력의 틱당 피해 비율
const GARRISON_DAMAGE_RATE = 0.035; // 성 수비대의 틱당 피해 비율
export const WALL_FACTOR = 0.65; // 성벽 덕에 수비 측이 받는 피해 감소 (예상 전투력 표시도 같은 값)
// 성별 성벽 업그레이드(후반 금 싱크): 단계마다 공격 피해 추가 감소와
// 수비대 상한 증가. 유지비가 아니라 일회성 투자다.
export const WALL_MAX_LEVEL = 5;
export const WALL_DAMAGE_REDUCTION_PER_LEVEL = 0.04;
export const WALL_GARRISON_BONUS_PER_LEVEL = 0.12;
export function wallLevelOf(castle) {
  return Math.min(WALL_MAX_LEVEL, Math.max(0,
    Math.floor((castle && castle.wallLevel) || 0)));
}
export function wallFactorFor(castle) {
  return WALL_FACTOR * (1 - WALL_DAMAGE_REDUCTION_PER_LEVEL * wallLevelOf(castle));
}
export function garrisonMaxFor(fortress, castle) {
  return Math.round(fortress.garrisonMax *
    (1 + WALL_GARRISON_BONUS_PER_LEVEL * wallLevelOf(castle)));
}
export function wallUpgradeCost(fortress, castle) {
  const level = wallLevelOf(castle);
  if (level >= WALL_MAX_LEVEL) return null;
  const tierBase = { small: 6000, medium: 9000, large: 14000, capital: 22000 };
  // v44: 1.9^단계는 4~5단계가 한 판 총 약탈 수입을 넘어 사실상 도달
  // 불가였다(작은 성 총 158,500금). 1.6^단계로 낮춰 후반 싱크는 유지하되
  // 5단계까지 닿을 수 있게 한다(작은 성 총 94,900금).
  return Math.round((tierBase[fortress.tier] || 9000) *
    Math.pow(1.6, level) / 100) * 100;
}
export function upgradeCastleWall(state, data, castleId) {
  const fortress = data.fortresses.find((f) => f.id === castleId);
  const castle = fortress && state.war.castles[castleId];
  if (!fortress || !castle) return { ok: false, error: '없는 성이다.' };
  if (castle.owner !== state.playerFaction) {
    return { ok: false, error: '내 성만 성벽을 올릴 수 있다.' };
  }
  const cost = wallUpgradeCost(fortress, castle);
  if (cost === null) return { ok: false, error: '성벽이 이미 최고 단계다.' };
  if (state.gold < cost) {
    return { ok: false, error: '금이 ' + (cost - state.gold).toLocaleString('ko-KR') + ' 모자라다.' };
  }
  state.gold -= cost;
  castle.wallLevel = wallLevelOf(castle) + 1;
  recordMission(state, 'upgrade', 1);
  pushLog(state, null, fortress.name + ' 성벽을 ' + castle.wallLevel +
    '단계로 올렸다. 금 -' + cost.toLocaleString('ko-KR') + '.', true);
  return { ok: true, fortress, castle, cost, wallLevel: castle.wallLevel };
}
// 전투 기여 누적: 점령·방어 보상을 막차 태그 전액이 아니라 실제 피해
// 기여율에 비례하게(하한 20%) 나누기 위한 기록이다.
export function emptyBattleContribution() {
  return { atkPlayer: 0, atkTotal: 0, defPlayer: 0, defTotal: 0 };
}
function normalizeBattleContribution(raw) {
  const base = emptyBattleContribution();
  if (!raw || typeof raw !== 'object') return base;
  for (const key of Object.keys(base)) {
    base[key] = typeof raw[key] === 'number' && Number.isFinite(raw[key])
      ? Math.max(0, raw[key]) : 0;
  }
  return base;
}
export function contributionShareFactor(share) {
  if (!(share > 0)) return 0;
  return 0.2 + 0.8 * Math.min(1, share);
}
const GARRISON_REGEN_RATE = 0.004; // 비전투 시 수비대 회복 (최대치 대비/틱)
const POOL_REGEN_RATE = 0.0015; // AI 세력원 병력 풀 회복 (최대치 대비/틱)
const RETURN_RATE = 0.08; // 비전투 시 집결 방어군의 귀환 비율/틱
export const DISPATCH_GRAIN_PER_TROOP = 0.2; // 파견 군량 비용 (병력 1명당)
// 거점: 징병 기본 도시. 거점 성은 징병 풀 회복과
// 징병 대기열 충원이 25% 빠르다. 전방·대도시로 옮기면 충원이 빠르고
// 파견 거리가 줄지만, 공격받기 쉬운 곳이면 거점을 잃을 위험도 커진다.
export const BASE_MOVE_COST_GOLD = 500;
export const BASE_MOVE_COOLDOWN_TICKS = 120; // 10분
export const BASE_POOL_REGEN_BONUS = 1.25;
export const BASE_QUEUE_BONUS = 1.25;

function fmt(n) {
  return Math.floor(n).toLocaleString('ko-KR');
}

export const DOMINANCE_CASTLES = 35; // 43성 중 35성부터 연합 견제
export const PRESSURE_DURATION_TICKS = 360; // 견제 임무 30분
export const PRESSURE_COOLDOWN_TICKS = 180; // 견제 재발동 간격 15분
export const PRESSURE_REWARD_MAX_CLAIMS = 3; // 캠페인당 견제 보상 수령 상한
export const PRESSURE_REWARD_FACTORS = [1, 0.6, 0.3]; // 회차별 체감 배율

export function emptyEndgame() {
  return {
    status: 'none', // none | pending | ruling | resistance
    winner: null,
    achievedTick: 0,
    rewardClaimed: false,
    unificationRewardCampaign: 0, // 통일 보상을 받은 캠페인 번호 (캠페인당 1회)
    choice: '',
    pressureFaction: null,
    pressureStartedTick: 0,
    pressureExpiresTick: 0,
    pressureCooldownUntilTick: 0,
    pressureRewardClaimed: false,
    pressureRewardClaims: 0, // 캠페인 누적 견제 보상 수령 횟수
    lastDividendTick: 0,
    resistanceAidTick: -9999, // 계속 저항 의병 보충 마지막 지급 틱(미지급 -9999)
  };
}

function normalizeEndgame(raw) {
  const base = emptyEndgame();
  if (!raw || typeof raw !== 'object') return base;
  base.status = ['pending', 'ruling', 'resistance'].includes(raw.status)
    ? raw.status : 'none';
  base.winner = FACTIONS.includes(raw.winner) ? raw.winner : null;
  base.achievedTick = Math.max(0, Math.floor(Number(raw.achievedTick) || 0));
  base.rewardClaimed = Boolean(raw.rewardClaimed);
  base.unificationRewardCampaign = Math.max(0,
    Math.floor(Number(raw.unificationRewardCampaign) || 0));
  base.choice = typeof raw.choice === 'string' ? raw.choice : '';
  base.pressureFaction = FACTIONS.includes(raw.pressureFaction)
    ? raw.pressureFaction : null;
  base.pressureStartedTick = Math.max(0,
    Math.floor(Number(raw.pressureStartedTick) || 0));
  base.pressureExpiresTick = Math.max(0,
    Math.floor(Number(raw.pressureExpiresTick) || 0));
  base.pressureCooldownUntilTick = Math.max(0,
    Math.floor(Number(raw.pressureCooldownUntilTick) || 0));
  base.pressureRewardClaimed = Boolean(raw.pressureRewardClaimed);
  base.pressureRewardClaims = Math.min(PRESSURE_REWARD_MAX_CLAIMS,
    Math.max(base.pressureRewardClaimed ? 1 : 0,
      Math.floor(Number(raw.pressureRewardClaims) || 0)));
  base.lastDividendTick = Math.max(0,
    Math.floor(Number(raw.lastDividendTick) || 0));
  base.resistanceAidTick = raw.resistanceAidTick === undefined
    ? -9999 : Math.max(-9999, Math.floor(Number(raw.resistanceAidTick) || 0));
  if (base.status !== 'none' && !base.winner) base.status = 'none';
  return base;
}

export function createWarState(data, now) {
  const castles = {};
  for (const f of data.fortresses) {
    castles[f.id] = {
      owner: f.owner,
      garrison: f.garrisonMax,
      recruitPool: poolMaxFor(f),
      recruitQueue: 0,
      stance: defaultCastleStance(f),
      wallLevel: 0,
      battle: emptyBattleContribution(),
      attackers: [],
      defenders: [],
      history: [],
    };
  }
  const members = {};
  for (const m of data.members) {
    members[m.id] = createAiUserSaved(
      m, 6 + Math.floor(Math.random() * 18));
  }
  const factionTargets = {};
  for (const faction of FACTIONS) factionTargets[faction] = null;
  return {
    castles,
    members,
    marches: [],
    aiMarches: [],
    factionTargets,
    playerSetTarget: false,
    supportRequest: null,
    supportCooldownUntilTick: 0,
    rewardLedger: {
      goldCarry: 0, fameCarry: 0, pendingGold: 0, pendingFame: 0, pendingKills: 0,
    },
    lastTickAt: now,
    tickCount: 0,
    warLog: ['천하가 여덟 세력으로 갈라져 있다. 지도를 보고 병력을 보낼 성을 정하자.'],
    chatLog: [],
    event: null,
    unified: false,
    endgame: emptyEndgame(),
    fallenFactions: {}, // 성을 모두 잃은 세력 (멸망 공지를 한 번만 내기 위한 기록)
    diplomacy: emptyDiplomacy(), // 휴전·동맹·배신 외교 상태
    tactics: emptyTactics(), // 야습·기습 전술 쿨다운 및 버프
  };
}

function mergeContingents(list) {
  const merged = [];
  for (const contingent of list) {
    const existing = merged.find((c) => c.memberId === contingent.memberId);
    if (existing) existing.troops += contingent.troops;
    else merged.push(contingent);
  }
  return merged;
}

// 세이브에서 읽은 war 상태를 검증·보정한다. 형식이 깨졌으면 새로 만든다.
// 옛 세이브(12성·4세력)의 성·세력원 상태는 id가 맞는 것만 이어받고 나머지는 기본값이다.
export function normalizeWar(raw, data, now) {
  if (!raw || typeof raw !== 'object' || !raw.castles || typeof raw.castles !== 'object') {
    return createWarState(data, now);
  }
  const war = createWarState(data, now);
  for (const f of data.fortresses) {
    const c = raw.castles[f.id];
    if (!c || typeof c !== 'object') continue;
    const clean = (list) => (Array.isArray(list) ? list : [])
      .filter((x) => x && typeof x.troops === 'number' && x.troops > 0 && FACTIONS.includes(x.faction))
      .map((x) => ({
        memberId: String(x.memberId || 'unknown'),
        name: String(x.name || '무명 부대'),
        faction: x.faction,
        troops: Math.floor(x.troops),
        troopType: String(x.troopType || 'infantry'),
        buff: typeof x.buff === 'number' && Number.isFinite(x.buff) ? x.buff : 0,
        // baseBuff는 컨디션(사기·훈련도) 보정 전 버프. 옛 세이브는 buff를 그대로 쓴다.
        baseBuff: typeof x.baseBuff === 'number' && Number.isFinite(x.baseBuff)
          ? x.baseBuff
          : (typeof x.buff === 'number' && Number.isFinite(x.buff) ? x.buff : 0),
        conditionFactor: typeof x.conditionFactor === 'number' &&
          Number.isFinite(x.conditionFactor) ? x.conditionFactor : 0,
        skill: typeof x.skill === 'string' ? x.skill : null,
        stars: Math.min(5, Math.max(1, Math.floor(
          typeof x.stars === 'number' && Number.isFinite(x.stars) ? x.stars : 1))),
        formation: FORMATIONS[x.formation] ? x.formation : 'balanced',
      }));
    war.castles[f.id] = {
      owner: FACTIONS.includes(c.owner) ? c.owner : f.owner,
      recruitPool: Math.max(0, Math.min(poolMaxFor(f),
        typeof c.recruitPool === 'number' && Number.isFinite(c.recruitPool)
          ? c.recruitPool : poolMaxFor(f))),
      recruitQueue: Math.max(0, Math.floor(
        typeof c.recruitQueue === 'number' && Number.isFinite(c.recruitQueue)
          ? c.recruitQueue : 0)),
      garrison: Math.max(0, Math.min(garrisonMaxFor(f, c),
        typeof c.garrison === 'number' && Number.isFinite(c.garrison) ? Math.floor(c.garrison) : f.garrisonMax)),
      stance: CASTLE_STANCES[c.stance] ? c.stance : defaultCastleStance(f),
      wallLevel: Math.min(WALL_MAX_LEVEL, Math.max(0, Math.floor(
        typeof c.wallLevel === 'number' && Number.isFinite(c.wallLevel)
          ? c.wallLevel : 0))),
      battle: normalizeBattleContribution(c.battle),
      protectedUntilTick: Math.max(0, Math.floor(
        typeof c.protectedUntilTick === 'number' &&
        Number.isFinite(c.protectedUntilTick) ? c.protectedUntilTick : 0)),
      attackers: mergeContingents(clean(c.attackers)),
      defenders: mergeContingents(clean(c.defenders)),
      history: Array.isArray(c.history) ? c.history.slice(-5).map(String) : [],
    };
  }
  for (const m of data.members) {
    const saved = raw.members && raw.members[m.id];
    if (saved && typeof saved === 'object') {
      war.members[m.id] = normalizeAiUserSaved(
        m, saved, war.members[m.id].nextDecisionTick);
    }
  }
  // 행군 중인 내 부대와 AI 세력원. 형식이 깨진 항목은 버리고, 남은 틱은
  // 그대로 이어받는다. AI 행군은 내 병력 검산과 섞이지 않게 따로 둔다.
  const castleIds = new Set(data.fortresses.map((f) => f.id));
  const normalizeMarches = (rawList, requireUnit) =>
    (Array.isArray(rawList) ? rawList : [])
    .filter((m) => m && typeof m === 'object' &&
      (requireUnit ? m.unitId : m.memberId) &&
      castleIds.has(m.from) && castleIds.has(m.to) &&
      typeof m.troops === 'number' && m.troops > 0)
    .map((m, i) => {
      const path = Array.isArray(m.path)
        ? m.path.filter((id) => castleIds.has(id)) : [];
      const legPath = Array.isArray(m.legPath)
        ? m.legPath.filter((id) => castleIds.has(id)) : [];
      const numOr = (v, fallback) =>
        (typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : fallback);
      return {
        id: typeof m.id === 'string' && m.id ? m.id : 'march-' + (i + 1),
        // kind: 'march' 본대 행군 | 'reinforce' 이미 집결한 부대로 가는 충원 행군
        kind: m.kind === 'reinforce' ? 'reinforce' : 'march',
        ai: !requireUnit,
        unitId: requireUnit ? String(m.unitId) : null,
        memberId: String(m.memberId || ('unit:' + m.unitId)),
        name: String(m.name || '내 부대'),
        faction: FACTIONS.includes(m.faction) ? m.faction : 'wu',
        troops: Math.floor(m.troops),
        troopType: String(m.troopType || 'infantry'),
        buff: typeof m.buff === 'number' && Number.isFinite(m.buff) ? m.buff : 0,
        baseBuff: typeof m.baseBuff === 'number' && Number.isFinite(m.baseBuff)
          ? m.baseBuff
          : (typeof m.buff === 'number' && Number.isFinite(m.buff) ? m.buff : 0),
        conditionFactor: typeof m.conditionFactor === 'number' &&
          Number.isFinite(m.conditionFactor) ? m.conditionFactor : 0,
        skill: typeof m.skill === 'string' ? m.skill : null,
        stars: Math.min(5, Math.max(1, Math.floor(
          typeof m.stars === 'number' && Number.isFinite(m.stars) ? m.stars : 1))),
        formation: FORMATIONS[m.formation] ? m.formation : 'balanced',
        leadership: typeof m.leadership === 'number' &&
          Number.isFinite(m.leadership) ? m.leadership : null,
        targetSize: typeof m.targetSize === 'number' &&
          Number.isFinite(m.targetSize) && m.targetSize > 0
          ? Math.floor(m.targetSize) : null,
        from: m.from,
        rally: castleIds.has(m.rally) ? m.rally : null,
        to: m.to,
        path: path.length > 0 ? path : [m.from, m.to],
        mode: m.mode === 'rally' ? 'rally' : 'express',
        phase: ['rally-wait', 'blocked'].includes(m.phase) ? m.phase : 'march',
        blockedReason: typeof m.blockedReason === 'string' ? m.blockedReason : '',
        leg: m.leg === 2 ? 2 : 1,
        legPath: legPath.length > 0 ? legPath : [m.from, m.to],
        legStartTick: numOr(m.legStartTick, 0),
        legEndTick: numOr(m.legEndTick, 0),
        departAtTick: numOr(m.departAtTick, 0),
        rallyDepartAtTick: numOr(m.rallyDepartAtTick, 0),
        arriveAtTick: numOr(m.arriveAtTick, 0),
        ticksPerStep: typeof m.ticksPerStep === 'number' &&
          Number.isFinite(m.ticksPerStep) && m.ticksPerStep > 0
          ? m.ticksPerStep : null,
        rallyWaitTicks: typeof m.rallyWaitTicks === 'number' &&
          Number.isFinite(m.rallyWaitTicks)
          ? Math.max(1, Math.floor(m.rallyWaitTicks)) : RALLY_WAIT_TICKS,
      };
    });
  war.marches = normalizeMarches(raw.marches, true);
  war.aiMarches = normalizeMarches(raw.aiMarches, false);
  // 같은 부대 본대 행군이 중복 저장됐으면 병력을 합쳐 사라지지 않게 한다.
  // 충원 행군은 여러 건이 동시에 갈 수 있어 그대로 둔다.
  war.marches = war.marches.reduce((merged, march) => {
    const existing = march.kind === 'reinforce' ? null
      : merged.find((m) => m.unitId === march.unitId && m.kind !== 'reinforce');
    if (existing) existing.troops += march.troops;
    else merged.push(march);
    return merged;
  }, []);
  for (const faction of FACTIONS) {
    const target = raw.factionTargets && raw.factionTargets[faction];
    war.factionTargets[faction] =
      typeof target === 'string' && war.castles[target] ? target : null;
  }
  war.playerSetTarget = Boolean(raw.playerSetTarget);
  // 지원 요청 (version 8). 옛 세이브에는 없으므로 기본값(null·0)으로 채운다.
  const rawSupport = raw.supportRequest;
  war.supportRequest =
    rawSupport && typeof rawSupport === 'object' &&
    typeof rawSupport.castleId === 'string' && war.castles[rawSupport.castleId]
      ? {
          castleId: rawSupport.castleId,
          kind: rawSupport.kind === 'defense' ? 'defense' : 'attack',
          requestedTick: Math.max(0, Math.floor(rawSupport.requestedTick || 0)),
          expiresTick: Math.max(0, Math.floor(rawSupport.expiresTick || 0)),
          joinedMemberIds: Array.isArray(rawSupport.joinedMemberIds)
            ? rawSupport.joinedMemberIds.map(String).slice(0, 10) : [],
          fameEarned: Math.max(0, Math.floor(rawSupport.fameEarned || 0)),
        }
      : null;
  war.supportCooldownUntilTick = Math.max(0,
    Math.floor(raw.supportCooldownUntilTick || 0));
  const rawLedger = raw.rewardLedger && typeof raw.rewardLedger === 'object'
    ? raw.rewardLedger : {};
  const ledgerNum = (v) => typeof v === 'number' && Number.isFinite(v)
    ? Math.max(0, v) : 0;
  war.rewardLedger = {
    goldCarry: Math.min(0.999, ledgerNum(rawLedger.goldCarry)),
    fameCarry: Math.min(0.999, ledgerNum(rawLedger.fameCarry)),
    pendingGold: Math.floor(ledgerNum(rawLedger.pendingGold)),
    pendingFame: Math.floor(ledgerNum(rawLedger.pendingFame)),
    pendingKills: Math.floor(ledgerNum(rawLedger.pendingKills)),
  };
  war.lastTickAt = typeof raw.lastTickAt === 'number' && Number.isFinite(raw.lastTickAt)
    ? raw.lastTickAt : now;
  war.tickCount = Math.max(0, Math.floor(raw.tickCount || 0));
  war.warLog = Array.isArray(raw.warLog) ? raw.warLog.slice(-40).map(String) : war.warLog;
  war.chatLog = Array.isArray(raw.chatLog)
    ? raw.chatLog.slice(-30).filter((x) => x && x.text)
      .map((x) => ({ who: String(x.who || ''), text: String(x.text) }))
    : [];

  const rawEvent = raw.event && typeof raw.event === 'object' ? raw.event : null;
  if (rawEvent && WEEKLY_EVENTS.some((event) => event.id === rawEvent.id) &&
      war.castles[rawEvent.castleId] && typeof rawEvent.week === 'string') {
    const maxTroops = Math.max(1, Math.floor(
      typeof rawEvent.maxTroops === 'number' && Number.isFinite(rawEvent.maxTroops)
        ? rawEvent.maxTroops : 1));
    war.event = {
      id: rawEvent.id,
      week: rawEvent.week,
      castleId: rawEvent.castleId,
      troops: Math.max(0, Math.min(maxTroops, Math.floor(
        typeof rawEvent.troops === 'number' && Number.isFinite(rawEvent.troops)
          ? rawEvent.troops : maxTroops))),
      maxTroops,
      buff: typeof rawEvent.buff === 'number' && Number.isFinite(rawEvent.buff)
        ? Math.max(0, rawEvent.buff) : 0.05,
      startedAt: typeof rawEvent.startedAt === 'number' &&
        Number.isFinite(rawEvent.startedAt) ? rawEvent.startedAt : now,
      endsAt: typeof rawEvent.endsAt === 'number' &&
        Number.isFinite(rawEvent.endsAt) ? rawEvent.endsAt : now + WEEK_MS,
      playerDamage: Math.max(0,
        typeof rawEvent.playerDamage === 'number' &&
          Number.isFinite(rawEvent.playerDamage) ? rawEvent.playerDamage : 0),
      killCarry: Math.min(0.999, Math.max(0,
        typeof rawEvent.killCarry === 'number' &&
          Number.isFinite(rawEvent.killCarry) ? rawEvent.killCarry : 0)),
      completed: Boolean(rawEvent.completed),
      rewarded: Boolean(rawEvent.rewarded),
    };
    if (war.event.troops <= 0) war.event.completed = true;
  }
  war.unified = Boolean(raw.unified);
  war.endgame = normalizeEndgame(raw.endgame);
  war.fallenFactions = {};
  if (raw.fallenFactions && typeof raw.fallenFactions === 'object') {
    for (const faction of FACTIONS) {
      if (raw.fallenFactions[faction]) war.fallenFactions[faction] = true;
    }
  }
  war.diplomacy = normalizeDiplomacy(raw.diplomacy);
  war.tactics = normalizeTactics(raw.tactics);
  return war;
}

export function castleTotals(castle) {
  const attack = castle.attackers.reduce((sum, c) => sum + c.troops, 0);
  const defense = castle.garrison + castle.defenders.reduce((sum, c) => sum + c.troops, 0);
  return { attack, defense };
}

export function isPlayerContingent(c) {
  return c.memberId === 'player' || String(c.memberId).startsWith('gen:') ||
    String(c.memberId).startsWith('unit:');
}

export function playerContingents(castle) {
  return castle.attackers.concat(castle.defenders).filter(isPlayerContingent);
}

export function playerContingent(castle) {
  return playerContingents(castle)[0] || null;
}

// 장수가 지금 어느 성에 배치됐는지 (없으면 null)
export function generalCastleId(state, data, memberId) {
  // 부대(unit:)로 파견된 장수도 배치 중으로 본다.
  const key = memberId === 'player' ? 'main'
    : String(memberId).startsWith('gen:') ? String(memberId).slice(4) : null;
  const ids = new Set([memberId]);
  if (key && Array.isArray(state.units)) {
    for (const unit of state.units) {
      if (unit.generalKey === key) ids.add('unit:' + unit.id);
    }
  }
  for (const fortress of data.fortresses) {
    const castle = state.war.castles[fortress.id];
    if (castle.attackers.concat(castle.defenders).some((c) => ids.has(c.memberId))) {
      return fortress.id;
    }
  }
  return null;
}

// 부대가 지금 어느 성에 집결 중인지 (없으면 null)
export function unitCastleId(state, data, unitId) {
  return generalCastleId(state, data, 'unit:' + unitId);
}

// 부대 본대가 지금 행군 중이면 그 행군 기록 (없으면 null).
// 충원 행군(kind: 'reinforce')은 본대 행군이 아니므로 여기서는 제외한다.
export function unitMarch(state, unitId) {
  return (state.war.marches || [])
    .find((m) => m.unitId === unitId && m.kind !== 'reinforce') || null;
}

// 이미 집결한 부대로 가고 있는 충원 행군 목록. 도착 전에는 전투력에 안 들어간다.
export function unitReinforcements(state, unitId) {
  return (state.war.marches || [])
    .filter((m) => m.unitId === unitId && m.kind === 'reinforce');
}

// 편성 변경·해산·훈련·휴식을 막아야 하는 부대 상태. 본대가 전멸하고
// 증원 행군만 남아도 부대는 아직 전장에 묶여 있다.
export function unitBusyReason(state, data, unitId) {
  if (unitMarch(state, unitId)) return '행군 중';
  const reinforcements = unitReinforcements(state, unitId);
  if (reinforcements.length > 0) {
    const troops = reinforcements.reduce((sum, m) => sum + m.troops, 0);
    return '증원 ' + fmt(troops) + '명 이동 중';
  }
  const at = unitCastleId(state, data, unitId);
  if (at) {
    const castle = state.war.castles[at];
    return castle && castleTotals(castle).attack > 0 ? '전투 중' : '집결 중';
  }
  return '';
}

// 부대가 지금 맡고 있는 병력: 집결 중인 실제 병력 + 본대 행군 + 오고 있는
// 충원 병력. 편성 목표와 부대 상한 판정은 이 합계로 한다.
export function unitCurrentTroops(state, data, unitId) {
  let deployed = 0;
  let castleId = null;
  for (const fortress of data.fortresses) {
    const castle = state.war.castles[fortress.id];
    const contingent = castle.attackers.concat(castle.defenders)
      .find((c) => c.memberId === 'unit:' + unitId);
    if (contingent) { deployed = contingent.troops; castleId = fortress.id; break; }
  }
  const reinforcements = unitReinforcements(state, unitId);
  const reinforcing = reinforcements.reduce((sum, m) => sum + m.troops, 0);
  const march = unitMarch(state, unitId);
  const marching = march ? march.troops : 0;
  return {
    deployed, reinforcing, reinforcements, marching, march, castleId,
    total: deployed + reinforcing + marching,
  };
}

// 내 거점 성: 플레이어가 정한 거점(baseCastleId)이 내 성이면 그곳,
// 아니면 세력 본거지, 그것도 잃었으면 거점/본거지에서 가장 가까운 내 성.
// 전 성을 잃었으면 본거지(되찾을 목표)를 돌려준다.
export function playerHomeCastleId(state, data) {
  const home = FACTION_INFO[state.playerFaction].home;
  const chosen = state.baseCastleId;
  if (chosen && state.war.castles[chosen] &&
      state.war.castles[chosen].owner === state.playerFaction) return chosen;
  if (state.war.castles[home] &&
      state.war.castles[home].owner === state.playerFaction) return home;
  return nearestOwnedCastleId(state, data, chosen || home);
}

// 거점 이동: 내 성 중에서만 고를 수 있고 금 비용과 10분 쿨다운이 있다.
// 징병 도시를 따로 고정하지 않았으면 징병 도시도 거점을 따라간다.
export function movePlayerBase(state, data, castleId) {
  const fortress = data.fortresses.find((f) => f.id === castleId);
  const castle = state.war.castles[castleId];
  if (!fortress || !castle) return { ok: false, error: '없는 성이다.' };
  if (castle.owner !== state.playerFaction) {
    return { ok: false, error: '내 성으로만 거점을 옮길 수 있다.' };
  }
  const currentId = playerHomeCastleId(state, data);
  if (castleId === currentId) return { ok: false, error: '이미 그 성이 거점이다.' };
  const cooldown = Math.max(0,
    (state.baseMoveCooldownUntilTick || 0) - state.war.tickCount);
  if (cooldown > 0) {
    return { ok: false, error: '거점 이동 쿨다운 ' +
      Math.ceil(cooldown * TICK_SECONDS / 60) + '분 남았다.' };
  }
  if (state.gold < BASE_MOVE_COST_GOLD) {
    return { ok: false, error: '거점 이동 금 ' +
      fmt(BASE_MOVE_COST_GOLD - state.gold) + ' 부족.' };
  }
  const previous = data.fortresses.find((f) => f.id === currentId);
  state.gold -= BASE_MOVE_COST_GOLD;
  state.baseCastleId = castleId;
  state.baseMoveCooldownUntilTick = state.war.tickCount + BASE_MOVE_COOLDOWN_TICKS;
  const events = [];
  pushLog(state, events, '거점을 ' + (previous ? previous.name : '이전 거점') +
    '에서 ' + fortress.name + directionParticle(fortress.name) +
    ' 옮겼다. 징병 기본 도시가 ' +
    fortress.name + subjectParticle(fortress.name) +
    ' 되고, 이 성의 징병 풀 회복·대기열 충원이 25% 빨라진다.', true);
  events.push({ type: 'banner', text: '🏠 거점 이동: ' + fortress.name });
  return { ok: true, castleId, events };
}

// 징병 도시: 따로 고정(recruitCastleId)했으면 그 성, 아니면 거점을 따른다.
// 예전처럼 풀이 많은 성으로 몰래 바뀌지 않아 어디서 징병하는지 항상 보인다.
export function recruitCastleId(state, data) {
  const pinned = state.recruitCastleId;
  if (pinned && state.war.castles[pinned] &&
      state.war.castles[pinned].owner === state.playerFaction) return pinned;
  const homeId = playerHomeCastleId(state, data);
  return state.war.castles[homeId] &&
    state.war.castles[homeId].owner === state.playerFaction ? homeId : null;
}

export function setRecruitCastle(state, data, castleId) {
  if (!castleId) {
    state.recruitCastleId = null;
    const home = data.fortresses.find(
      (f) => f.id === playerHomeCastleId(state, data));
    return { ok: true, castleId: home ? home.id : null, followsBase: true,
      events: [] };
  }
  const fortress = data.fortresses.find((f) => f.id === castleId);
  if (!fortress || !state.war.castles[castleId] ||
      state.war.castles[castleId].owner !== state.playerFaction) {
    return { ok: false, error: '내 성만 징병 도시로 정할 수 있다.' };
  }
  state.recruitCastleId = castleId;
  return { ok: true, castleId, followsBase: false, events: [] };
}

// 성 운영 태세 변경. 내 성만 바꿀 수 있고, 전투 중에도 바꿀 수 있어
// 공격받는 전방 성을 수성으로 돌리거나 후방 성을 징병으로 돌리는 판단이 된다.
export function setCastleStance(state, data, castleId, stanceId) {
  const fortress = data.fortresses.find((f) => f.id === castleId);
  const castle = state.war.castles[castleId];
  const stance = CASTLE_STANCES[stanceId];
  if (!fortress || !castle || !stance) {
    return { ok: false, error: '없는 성이나 태세다.' };
  }
  if (castle.owner !== state.playerFaction) {
    return { ok: false, error: '내 성의 운영 태세만 바꿀 수 있다.' };
  }
  if (castle.stance === stanceId) {
    return { ok: false, error: '이미 ' + stance.name + ' 태세다.' };
  }
  castle.stance = stanceId;
  const events = [];
  pushLog(state, events, fortress.name + ' 운영 태세를 ' + stance.icon + ' ' +
    stance.name + directionParticle(stance.name) + ' 바꿨다. ' + stance.desc + '.', true);
  return { ok: true, castleId, stance, events };
}

// 전선/후방 분류: 적 성에 인접한 내 성이 전선, 나머지가 후방이다.
// 중반 이후 성이 늘면 태세를 하나씩 바꾸는 반복 노동이 되므로 일괄 프리셋을 둔다.
export function castleStanceGroups(state, data) {
  const frontline = [];
  const interior = [];
  for (const fortress of data.fortresses) {
    const castle = state.war.castles[fortress.id];
    if (!castle || castle.owner !== state.playerFaction) continue;
    const isFrontline = fortress.neighbors.some((id) =>
      state.war.castles[id] &&
      state.war.castles[id].owner !== state.playerFaction);
    (isFrontline ? frontline : interior).push(fortress.id);
  }
  return { frontline, interior };
}

export const CASTLE_STANCE_PRESETS = {
  frontline: { name: '전선 수성·후방 징병', icon: '🧭' },
  fortress: { name: '전 성 수성', icon: '🏯' },
  recruit: { name: '전 성 징병', icon: '🪖' },
  balanced: { name: '전 성 균형', icon: '⚖' },
};

// 태세 일괄 프리셋. 이미 그 태세인 성은 건드리지 않고 바뀐 수만 센다.
// 전선 프리셋은 전선=수성, 후방=징병으로 한 번에 정리한다.
export function applyCastleStancePreset(state, data, presetId) {
  const preset = CASTLE_STANCE_PRESETS[presetId];
  if (!preset) return { ok: false, error: '없는 태세 프리셋이다.' };
  const groups = castleStanceGroups(state, data);
  const plan = presetId === 'frontline'
    ? [
      ...groups.frontline.map((id) => [id, 'fortress']),
      ...groups.interior.map((id) => [id, 'recruit']),
    ]
    : [...groups.frontline, ...groups.interior].map((id) => [id, presetId]);
  if (!plan.length) return { ok: false, error: '태세를 바꿀 내 성이 없다.' };
  let changed = 0;
  for (const [castleId, stanceId] of plan) {
    const castle = state.war.castles[castleId];
    if (castle.stance !== stanceId) {
      castle.stance = stanceId;
      changed += 1;
    }
  }
  if (!changed) {
    return { ok: false, error: '이미 ' + preset.name + ' 상태다.' };
  }
  const events = [];
  pushLog(state, events, '성 운영 태세 일괄 적용: ' + preset.icon + ' ' +
    preset.name + ' · ' + changed + '곳 변경 (전선 ' +
    groups.frontline.length + '곳 · 후방 ' + groups.interior.length +
    '곳).', true);
  return {
    ok: true, preset, changed,
    frontline: groups.frontline.length, interior: groups.interior.length,
    events,
  };
}

// 부대 진형 변경. 행군·집결 중에는 바꿀 수 없어 출정 전 선택이 의미를 갖는다.
export function setUnitFormation(state, data, unitId, formationId) {
  const unit = unitById(state, unitId);
  const formation = FORMATIONS[formationId];
  if (!unit || !formation) return { ok: false, error: '없는 부대나 진형이다.' };
  const busy = unitBusyReason(state, data, unitId);
  if (busy) {
    return {
      ok: false,
      error: busy + '인 부대는 진형을 바꿀 수 없다. 철수·회군 먼저 하자.',
    };
  }
  if ((unit.formation || 'balanced') === formationId) {
    return { ok: false, error: '이미 ' + formation.name + '이다.' };
  }
  unit.formation = formationId;
  const events = [];
  pushLog(state, events, '부대 진형을 ' + formation.icon + ' ' + formation.name +
    directionParticle(formation.name) + ' 바꿨다. ' + formation.desc + '.');
  return { ok: true, unit, formation, events };
}

// 기준 성에서 가장 가까운 아군 성. 전 성을 잃었으면 본거지를 돌려준다.
// 철수·회군·전멸 뒤 부대가 적 성에 station으로 남아 다음 이동이 막히지 않게 쓴다.
export function nearestOwnedCastleId(state, data, fromId, faction) {
  const ownerFaction = faction || state.playerFaction;
  const fortressOf = (id) => data.fortresses.find((f) => f.id === id);
  const start = fortressOf(fromId) ? fromId : FACTION_INFO[ownerFaction].home;
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length > 0) {
    const id = queue.shift();
    if (state.war.castles[id] && state.war.castles[id].owner === ownerFaction) {
      return id;
    }
    const fortress = fortressOf(id);
    if (!fortress) continue;
    for (const neighbor of fortress.neighbors) {
      if (seen.has(neighbor)) continue;
      seen.add(neighbor);
      queue.push(neighbor);
    }
  }
  return FACTION_INFO[ownerFaction].home;
}

// 대기 부대의 station이 적 성이면 실제 출발점으로 쓸 아군 성을 돌려준다.
export function effectiveStation(state, data, unit) {
  if (!unit) return FACTION_INFO[state.playerFaction].home;
  const deployment = unitDeployment(state, data, unit.id);
  if (deployment.kind !== 'station') return deployment.castleId;
  return state.war.castles[unit.station] &&
    state.war.castles[unit.station].owner === state.playerFaction
    ? unit.station : nearestOwnedCastleId(state, data, unit.station);
}

function resetUnitStation(state, data, unitId, preferredId) {
  const unit = unitById(state, unitId);
  if (!unit) return null;
  unit.station = preferredId && state.war.castles[preferredId] &&
    state.war.castles[preferredId].owner === state.playerFaction
    ? preferredId
    : nearestOwnedCastleId(state, data, preferredId || unit.station);
  return unit.station;
}

// 부대 위치 정규화: 성 소유가 바뀌는 모든 경로(온라인·오프라인 점령/상실,
// 협정 만료, 옛 세이브 불러오기) 뒤에 부대 station과 집결 편을 실제 상태에
// 맞춘다. 규칙은 하나다.
// - 집결 중인 부대는 그 성이 station이고, 편은 소유·협정 기준으로 정한다
//   (내 성·협정 성이면 수비, 아니면 공격). 잘못된 편에 남은 기록은
//   병력을 그대로 옮겨 바로잡는다.
// - 행군 중인 부대는 집결지/출발지가 아군 성일 때만 그곳, 아니면
//   가장 가까운 아군 성이 station이다.
// - 대기 부대(집결·본대 행군 없음)의 station은 반드시 아군 성이다.
//   머물던 성을 빼앗기면 가장 가까운 아군 성으로 옮겨 대기한다.
//   전 성을 잃었으면 본거지(되찾을 목표)를 돌려준다.
export function normalizeUnitStations(state, data) {
  if (!Array.isArray(state.units) || !state.war || !state.war.castles) return;
  for (const unit of state.units) {
    const memberId = 'unit:' + unit.id;
    let deployedCastleId = null;
    for (const fortress of data.fortresses) {
      const castle = state.war.castles[fortress.id];
      if (!castle) continue;
      const defendingSide = castle.owner === state.playerFaction ||
        pactBetween(state, castle.owner, state.playerFaction);
      const wantSide = defendingSide ? 'defenders' : 'attackers';
      const otherSide = defendingSide ? 'attackers' : 'defenders';
      const misplaced = castle[otherSide]
        .filter((c) => c.memberId === memberId);
      if (misplaced.length > 0) {
        castle[otherSide] = castle[otherSide]
          .filter((c) => c.memberId !== memberId);
        for (const contingent of misplaced) {
          contingent.faction = state.playerFaction;
          addContingent(castle[wantSide], contingent);
        }
      }
      if (castle[wantSide].some((c) => c.memberId === memberId)) {
        deployedCastleId = fortress.id;
      }
    }
    if (deployedCastleId) {
      unit.station = deployedCastleId;
      continue;
    }
    const march = unitMarch(state, unit.id);
    if (march) {
      const preferred = march.phase === 'rally-wait' ? march.rally : march.from;
      unit.station = preferred && state.war.castles[preferred] &&
        state.war.castles[preferred].owner === state.playerFaction
        ? preferred
        : nearestOwnedCastleId(state, data, preferred || unit.station);
      continue;
    }
    if (!state.war.castles[unit.station] ||
        state.war.castles[unit.station].owner !== state.playerFaction) {
      unit.station = nearestOwnedCastleId(state, data, unit.station);
    }
  }
}

// 돌아온 병력은 상한까지 영지 대기 병력에 합치고, 넘는 만큼은 예비 병력으로
// 분리한다. 병사가 사라지지는 않지만 대기 병력이 상한을 넘겨 표시되지도 않는다.
function returnTroops(state, amount) {
  const returned = Math.max(0, Math.floor(amount || 0));
  addTroopsWithReserve(state, returned);
  return returned;
}

// 부대의 실제 위치와 실제 병력. unit.size는 편성 목표일 뿐 실제 병력이 아니다.
// 집결 중인 부대는 충원 행군이 오고 있어도 위치는 집결 성으로 보고,
// 충원 병력은 reinforcing으로 따로 돌려준다(도착 전 전투력 제외).
export function unitDeployment(state, data, unitId) {
  const unit = unitById(state, unitId);
  const current = unitCurrentTroops(state, data, unitId);
  const reinforcing = current.reinforcing;
  const nextReinforcement = current.reinforcements.length > 0
    ? current.reinforcements.reduce((a, b) =>
        (a.arriveAtTick <= b.arriveAtTick ? a : b))
    : null;
  for (const fortress of data.fortresses) {
    const castle = state.war.castles[fortress.id];
    const contingent = castle.attackers.concat(castle.defenders)
      .find((c) => c.memberId === 'unit:' + unitId);
    if (contingent) {
      return {
        kind: castle.owner === state.playerFaction ? 'defending' : 'attacking',
        castleId: fortress.id,
        currentCastleId: fortress.id,
        troops: contingent.troops,
        contingent,
        reinforcing,
        nextReinforcement,
        station: unit ? unit.station : fortress.id,
      };
    }
  }
  const march = unitMarch(state, unitId);
  if (march) {
    return {
      kind: march.phase === 'blocked' ? 'blocked'
        : march.phase === 'rally-wait' ? 'rally-wait' : 'march',
      castleId: march.to,
      currentCastleId: march.phase === 'rally-wait' ? march.rally : march.from,
      troops: march.troops,
      march,
      reinforcing,
      nextReinforcement,
      station: unit ? unit.station : march.from,
    };
  }
  // 대기 부대는 아군 성에서만 대기한다. station이 적 성으로 남은 옛 상태가
  // 화면에 그대로 뜨지 않게 실제 출발점(가장 가까운 아군 성)으로 보여준다.
  const station = unit && state.war.castles[unit.station] &&
      state.war.castles[unit.station].owner === state.playerFaction
    ? unit.station
    : nearestOwnedCastleId(state, data, unit ? unit.station : null);
  return {
    kind: 'station', castleId: station, currentCastleId: station,
    troops: 0, reinforcing, nextReinforcement, station,
  };
}

// 화면 숫자 검산용: 영지 대기 + 예비 + 행군(충원 포함) + 집결 = 내 전체 병력.
export function playerTroopTotals(state, data) {
  settleReserveTroops(state);
  const marching = (state.war.marches || [])
    .reduce((sum, m) => sum + m.troops, 0);
  const reinforcing = (state.war.marches || [])
    .filter((m) => m.kind === 'reinforce')
    .reduce((sum, m) => sum + m.troops, 0);
  let deployed = 0;
  for (const fortress of data.fortresses) {
    deployed += playerContingents(state.war.castles[fortress.id])
      .reduce((sum, c) => sum + c.troops, 0);
  }
  const reserve = reserveTroopsOf(state);
  return {
    waiting: state.troops,
    reserve,
    marching,
    reinforcing,
    deployed,
    total: state.troops + reserve + marching + deployed,
  };
}

// 내 부대가 집결 중이거나 행군 중인 성 수 (파견 성 수 상한 판정용)
export function playerCastleCount(state, data) {
  const engaged = new Set(
    data.fortresses
      .filter((f) => playerContingents(state.war.castles[f.id]).length > 0)
      .map((f) => f.id));
  for (const march of state.war.marches || []) engaged.add(march.to);
  return engaged.size;
}

export function ownedCastleIds(state, data, faction) {
  return data.fortresses.filter((f) => state.war.castles[f.id].owner === faction).map((f) => f.id);
}

// 파견 가능한 성: 아군 성 + 아군 성과 인접한 성.
// 전 성을 잃은 플레이어 세력은 본거지와 그 이웃으로 재기를 노릴 수 있다.
export function reachableCastleIds(state, data, faction) {
  const owned = ownedCastleIds(state, data, faction);
  if (owned.length === 0) {
    if (faction !== state.playerFaction) return [];
    const home = data.fortresses.find((f) => f.id === FACTION_INFO[faction].home);
    return home ? [home.id].concat(home.neighbors) : [];
  }
  const reachable = new Set(owned);
  for (const id of owned) {
    const fortress = data.fortresses.find((f) => f.id === id);
    for (const neighbor of fortress.neighbors) reachable.add(neighbor);
  }
  return Array.from(reachable);
}

// 행군 경로 탐색(BFS): 중간 성은 아군 성만 지나고, 마지막 한 칸만 적 성을
// 허용한다. 출발 성이 이미 빼앗겼어도 출발점에서는 길을 찾을 수 있다.
// 반환: [출발, ..., 목표] 성 id 배열, 길이 없으면 null.
export function findMarchPath(state, data, faction, fromId, toId) {
  if (fromId === toId) return [fromId];
  const fortressOf = (id) => data.fortresses.find((f) => f.id === id);
  if (!fortressOf(fromId) || !fortressOf(toId)) return null;
  const prev = new Map([[fromId, null]]);
  const queue = [fromId];
  while (queue.length > 0) {
    const id = queue.shift();
    const fortress = fortressOf(id);
    for (const neighbor of fortress.neighbors) {
      if (neighbor === toId) {
        const path = [toId];
        let cursor = id;
        while (cursor) { path.unshift(cursor); cursor = prev.get(cursor); }
        return path;
      }
      if (prev.has(neighbor)) continue;
      if (state.war.castles[neighbor].owner !== faction) continue;
      prev.set(neighbor, id);
      queue.push(neighbor);
    }
  }
  return null;
}

// 부대 station에서 목표 성까지의 행군 계획. UI 표시와 dispatchPlayer가 함께 쓴다.
// rally(집결지)는 목표 직전의 아군 성, 목표가 아군 성이면 목표 자체다.
export function marchPlan(state, data, faction, fromId, toId, troopType, formation) {
  const path = findMarchPath(state, data, faction, fromId, toId);
  if (!path) return null;
  const steps = path.length - 1;
  const ticksPerStep = faction === state.playerFaction
    ? marchTicksPerStep(troopType, state, formation)
    : marchTicksPerStep(troopType, null, formation);
  const rallyWaitTicks = rulerEffects(state).rallyWaitTicks;
  const rally = steps === 0 ? toId
    : state.war.castles[toId].owner === faction ? toId : path[path.length - 2];
  const rallyIndex = path.indexOf(rally);
  const leg1Steps = rallyIndex;
  const leg2Steps = steps - rallyIndex;
  const leg1Ticks = marchDurationTicks(leg1Steps, ticksPerStep);
  const leg2Ticks = marchDurationTicks(leg2Steps, ticksPerStep);
  return {
    path,
    steps,
    ticksPerStep,
    rally,
    rallyWaitTicks,
    leg1Steps,
    leg2Steps,
    leg1Ticks,
    leg2Ticks,
    expressTicks: marchDurationTicks(steps, ticksPerStep),
    rallyTicks: leg1Ticks + rallyWaitTicks + leg2Ticks,
  };
}

// 충원 행군 계획: 이미 집결한 부대에 병력을 더 보낼 때, 병력은 목표 성에서
// 가장 가까운 아군 성(공급 거점)에서 출발해 이동 시간만큼 걸려 도착한다.
// 목표가 내 성이면 인접한 아군 성에서 오고, 길이 없거나 고립됐으면 목표
// 성 자체에서 최소 1칸만큼의 준비·이동 시간을 둔다. 즉시 합류는 없다.
export function reinforcementPlan(state, data, faction, toId, troopType, formation) {
  const fortressOf = (id) => data.fortresses.find((f) => f.id === id);
  const target = fortressOf(toId);
  if (!target) return null;
  const ticksPerStep = faction === state.playerFaction
    ? marchTicksPerStep(troopType, state, formation)
    : marchTicksPerStep(troopType, null, formation);
  // 공급 거점 후보: 목표에 인접한 아군 성 중 행군 경로가 가장 짧은 곳.
  let best = null;
  for (const neighborId of target.neighbors) {
    if (!state.war.castles[neighborId] ||
        state.war.castles[neighborId].owner !== faction) continue;
    const plan = marchPlan(state, data, faction, neighborId, toId, troopType, formation);
    if (plan && (!best || plan.steps < best.plan.steps)) {
      best = { origin: neighborId, plan };
    }
  }
  if (best) {
    return {
      origin: best.origin,
      path: best.plan.path,
      steps: best.plan.steps,
      ticksPerStep,
      ticks: marchDurationTicks(best.plan.steps, ticksPerStep),
    };
  }
  // 인접 아군 성이 없으면 가장 가까운 아군 성에서 길을 찾는다.
  const nearest = nearestOwnedCastleId(state, data, toId, faction);
  if (nearest !== toId) {
    const plan = marchPlan(state, data, faction, nearest, toId, troopType, formation);
    if (plan) {
      return {
        origin: nearest,
        path: plan.path,
        steps: plan.steps,
        ticksPerStep,
        ticks: marchDurationTicks(plan.steps, ticksPerStep),
      };
    }
  }
  return {
    origin: toId,
    path: [toId, toId],
    steps: 1,
    ticksPerStep,
    ticks: marchDurationTicks(1, ticksPerStep),
  };
}

function pushLog(state, events, text, major) {
  state.war.warLog.push(text);
  if (state.war.warLog.length > 40) state.war.warLog = state.war.warLog.slice(-40);
  if (events) events.push({ type: 'log', text, major: Boolean(major) });
}

function pushChat(state, events, who, text) {
  state.war.chatLog.push({ who, text });
  if (state.war.chatLog.length > 30) state.war.chatLog = state.war.chatLog.slice(-30);
  events.push({ type: 'chat', who, text });
}

function pickLine(lines, rng) {
  return lines[Math.floor((rng || Math.random)() * lines.length)];
}

function allyMembers(data, faction) {
  return data.members.filter((m) => m.faction === faction && !m.leader);
}

function randomAllyChat(state, data, lines, rng) {
  const members = allyMembers(data, state.playerFaction);
  if (members.length === 0) return null;
  const member = members[Math.floor((rng || Math.random)() * members.length)];
  return { who: aiDisplayName(member), text: pickLine(lines, rng) };
}

function memberById(data, id) {
  return data.members.find((m) => m.id === id) || null;
}

function leaderOf(data, faction) {
  return data.members.find((m) => m.faction === faction && m.leader) || null;
}

export function aiDisplayName(member) {
  const personality = aiPersonalityOf(member);
  return member.name + ' · ' + personality.icon + ' ' + personality.name;
}

function aiSaved(state, member) {
  if (!state.war.members) state.war.members = {};
  if (!state.war.members[member.id]) {
    state.war.members[member.id] = createAiUserSaved(
      member, state.war.tickCount + 6);
  }
  return state.war.members[member.id];
}

function recordAiAction(state, data, member, action, options, events, quiet) {
  const saved = aiSaved(state, member);
  const result = recordAiUserAction(saved, member, action, {
    ...(options || {}),
    tick: state.war.tickCount,
  });
  if (result && result.promoted) {
    const rank = RANKS[result.rank];
    pushLog(state, events, '🎖 AI 유저 ' + aiDisplayName(member) +
      subjectParticle(member.name) + ' ' + rank.name + '(' + rank.hanja +
      ')' + directionParticle(rank.name) + ' 승급했다. 개인 명성 ' +
      fmt(saved.fame) + '.', member.faction === state.playerFaction);
    if (!quiet && member.faction === state.playerFaction) {
      pushChat(state, events, member.name,
        rank.name + '의 자리에 올랐다. 더 큰 전장을 맡겠다.');
    }
  }
  return result;
}

// AI 유저 한 명의 현재 배치. 한 번에 한 성만 맡고, 같은 성으로 가는
// 행군은 증원으로 본다. 다른 성에 또 쪼개 보내지 않아 개인 단위가 보인다.
export function aiDeployment(state, data, memberId) {
  const contingents = [];
  for (const fortress of data.fortresses) {
    const castle = state.war.castles[fortress.id];
    for (const side of ['attackers', 'defenders']) {
      for (const contingent of castle[side]) {
        if (contingent.memberId === memberId) {
          contingents.push({ castleId: fortress.id, side, contingent });
        }
      }
    }
  }
  const marches = (state.war.aiMarches || [])
    .filter((march) => march.memberId === memberId);
  const deployedTroops = contingents.reduce(
    (sum, row) => sum + row.contingent.troops, 0);
  const marchingTroops = marches.reduce((sum, march) => sum + march.troops, 0);
  const castleId = contingents.length > 0 ? contingents[0].castleId
    : marches.length > 0 ? marches[0].to : null;
  return {
    contingents, marches, deployedTroops, marchingTroops, castleId,
    total: deployedTroops + marchingTroops,
  };
}

// 화면 표시용 AI 유저 40명 명단. 저장된 개인 기록과 실제 배치·행군을
// 합쳐 이름·관직·성향·병력·상태를 한 번에 돌려준다.
export function aiUserRoster(state, data) {
  return data.members.map((member) => {
    const saved = aiSaved(state, member);
    const deployment = aiDeployment(state, data, member.id);
    const personality = aiPersonalityOf(member);
    const rank = aiEffectiveRank(member, saved);
    const castle = deployment.castleId
      ? data.fortresses.find((f) => f.id === deployment.castleId) : null;
    let status = '대기 · 병력 모으는 중';
    if (deployment.contingents.length > 0) {
      const side = deployment.contingents[0].side;
      const totals = castleTotals(state.war.castles[deployment.castleId]);
      status = (castle ? castle.name : '전장') + ' ' +
        (side === 'attackers' ? '공격 중' : '수비 중') +
        (totals.attack > 0 ? ' · 전투 중' : ' · 집결 중');
    } else if (deployment.marches.length > 0) {
      const remain = Math.max(0,
        (Math.min(...deployment.marches.map((m) => m.arriveAtTick)) -
          state.war.tickCount) * TICK_SECONDS);
      status = (castle ? castle.name : '목표 성') + ' 행군 중 · 도착 ' +
        remain + '초';
    } else if (state.war.fallenFactions &&
        state.war.fallenFactions[member.faction]) {
      status = '세력 멸망 · 흩어짐';
    }
    return {
      member, saved, personality, rank,
      rankName: RANKS[rank].name,
      pool: Math.floor(saved.pool || 0),
      deployedTroops: deployment.deployedTroops,
      marchingTroops: deployment.marchingTroops,
      totalTroops: Math.floor(saved.pool || 0) + deployment.total,
      castleId: deployment.castleId,
      castleName: castle ? castle.name : null,
      status,
      fame: Math.floor(saved.fame || 0),
      stats: saved.stats,
      weekly: saved.weekly,
      lastAction: saved.lastAction || '대기',
    };
  });
}

function aiFraction(range, rng) {
  return range[0] + (range[1] - range[0]) * rng();
}

function scheduleAiDecision(state, member, minTicks, maxTicks, rng) {
  const saved = aiSaved(state, member);
  const span = Math.max(0, maxTicks - minTicks);
  const tick = state.war.tickCount + minTicks +
    Math.floor((rng || Math.random)() * (span + 1));
  saved.nextDecisionTick = Math.min(saved.nextDecisionTick || tick, tick);
  return saved.nextDecisionTick;
}

// 플레이어가 타겟이나 지원 요청을 정하면 아군 AI 유저 전원의 다음 판단을
// 성향 순서대로 앞당긴다. 타겟 자체는 바꾸지 않으므로 플레이어 결정을
// 덮지 않고, 각자 파견·증원·철수 중 하나로 반응한다.
function scheduleFactionAiReaction(state, data, castleId, kind) {
  const delayByPersonality = kind === 'support'
    ? { support: 1, mobile: 2, defensive: 3, aggressive: 4, balanced: 5 }
    : { support: 1, aggressive: 2, mobile: 3, balanced: 5, defensive: 8 };
  const allies = data.members.filter((m) => m.faction === state.playerFaction);
  allies.forEach((member, index) => {
    const base = delayByPersonality[member.personality] || 5;
    scheduleAiDecision(state, member, base + index, base + index + 2);
    const saved = aiSaved(state, member);
    saved.lastCastleId = castleId;
  });
  return allies;
}

function addContingent(list, contingent) {
  const existing = list.find((c) => c.memberId === contingent.memberId);
  if (existing) {
    existing.troops += contingent.troops;
    if (typeof contingent.baseBuff === 'number') {
      existing.baseBuff = contingent.baseBuff;
      existing.conditionFactor = contingent.conditionFactor || 0;
      existing.buff = contingent.buff;
    } else {
      existing.buff = Math.max(existing.buff, contingent.buff);
    }
    if (contingent.skill) existing.skill = contingent.skill;
    if (contingent.stars) existing.stars = contingent.stars;
    if (contingent.troopType) existing.troopType = contingent.troopType;
    if (typeof contingent.leadership === 'number') {
      existing.leadership = contingent.leadership;
    }
    if (FORMATIONS[contingent.formation]) {
      existing.formation = contingent.formation;
    }
  } else {
    list.push(contingent);
  }
}

// ---------- 플레이어 행동 ----------

// 파견 군량 단가(병력 1명당). 관직 할인과 군수 특기를 반영한다.
// 군수는 기본 절반, 별마다 5%p씩 더 깎아 ★5에서 30%까지 내려간다.
export function dispatchGrainRate(state, skill, stars) {
  let rate = DISPATCH_GRAIN_PER_TROOP * (1 - RANKS[state.rank].grainDiscount) *
    (1 - traitEffects(state).grainDiscount);
  if (skill === 'logistics') {
    rate *= Math.max(0.3, 0.5 - 0.05 * (Math.min(5, Math.max(1, stars || 1)) - 1));
  }
  return rate;
}

export function playerBuff(state, effectiveLeadership) {
  return RANKS[state.rank].buff + effectiveLeadership / 500;
}

// ---------- 부대 컨디션·군주 공훈 ----------

export function unitById(state, unitId) {
  return Array.isArray(state.units)
    ? state.units.find((u) => u.id === unitId) || null : null;
}

function unitOfContingent(state, contingent) {
  if (!contingent || !String(contingent.memberId).startsWith('unit:')) return null;
  return unitById(state, String(contingent.memberId).slice(5));
}

// 사기·훈련도가 바뀌면 집결·행군 중인 내 부대 버프를 다시 계산한다.
// 표시(예상 전투력)와 실제 결산이 어긋나지 않게 틱마다 부른다.
export function refreshPlayerBuffs(state, data) {
  const recordOf = (unit) => unit.generalKey === 'main'
    ? state.general
    : (state.roster || []).find((r) => r.id === unit.generalKey) || null;
  const effective = (unit, record) => {
    const stats = Object.assign({}, record.stats);
    const starBonus = 2 * (Math.min(5, Math.max(1, record.stars || 1)) - 1);
    for (const key of ['force', 'wits', 'leadership']) stats[key] += starBonus;
    for (const item of state.equipment || []) {
      if (!item.equipped || item.equippedBy !== unit.generalKey) continue;
      const factor = (1 + 0.2 * (item.level || 0)) *
        (1 + 0.1 * (item.breakthrough || 0));
      for (const key of Object.keys(item.bonus || {})) {
        if (!(key in stats)) continue;
        const base = Number(item.bonus[key]) || 0;
        let bonus = Math.round(base * factor);
        if (base > 0 && (item.breakthrough || 0) > 0) {
          bonus = Math.max(bonus, base + item.breakthrough);
        }
        stats[key] += bonus;
      }
    }
    return stats;
  };
  const refresh = (entry, unit, defending) => {
    if (!unit) return;
    const record = recordOf(unit);
    if (record) {
      const stats = effective(unit, record);
      const general = data.generals.find((g) => g.id === record.id);
      const skill = general ? general.skill : entry.skill;
      const stars = Math.min(5, Math.max(1, record.stars || 1));
      let baseBuff = RANKS[state.rank].buff + stats.leadership / 500;
      if (skill === 'valor') baseBuff += stats.force / 1000;
      const starExtra = 0.01 * (stars - 1);
      if (skill === 'charge' && !defending) baseBuff += 0.06 + starExtra;
      if (skill === 'bulwark' && defending) baseBuff += 0.08 + starExtra;
      entry.baseBuff = baseBuff;
      entry.skill = skill || null;
      entry.stars = stars;
      entry.leadership = stats.leadership;
      entry.troopType = unit.troopType;
      entry.formation = unit.formation || entry.formation || 'balanced';
    } else if (typeof entry.baseBuff !== 'number' ||
        !Number.isFinite(entry.baseBuff)) {
      entry.baseBuff = entry.buff || 0;
    }
    entry.conditionFactor = unitConditionFactor(unit);
    entry.buff = buffWithCondition(entry.baseBuff, entry.conditionFactor);
  };
  for (const fortress of data.fortresses) {
    const castle = state.war.castles[fortress.id];
    for (const c of castle.attackers) refresh(c, unitOfContingent(state, c), false);
    for (const c of castle.defenders) {
      refresh(c, unitOfContingent(state, c),
        castle.owner === state.playerFaction);
    }
  }
  for (const march of state.war.marches || []) {
    const target = state.war.castles[march.to];
    refresh(march, unitById(state, march.unitId),
      Boolean(target && target.owner === state.playerFaction));
  }
}

// 승리한 내 부대들의 사기 상승. 같은 부대는 한 번만 센다.
function applyVictoryToContingents(state, contingents) {
  const seen = new Set();
  for (const c of contingents) {
    const unit = unitOfContingent(state, c);
    if (!unit || seen.has(unit.id)) continue;
    seen.add(unit.id);
    applyUnitVictory(unit);
  }
}

// 전쟁 보상 배율: 연승 1회당 +5%(최대 +50%), 참여한 내 부대 평균
// 사기가 기본 60보다 높으면 최대 +4%, 낮으면 최대 -3%까지 반영한다.
export function warRewardMultiplier(state, contingents) {
  const units = [];
  const seen = new Set();
  for (const c of contingents || []) {
    const unit = unitOfContingent(state, c);
    if (unit && !seen.has(unit.id)) {
      seen.add(unit.id);
      units.push(unit);
    }
  }
  const avgMorale = units.length > 0
    ? units.reduce((sum, unit) => sum + unitMorale(unit), 0) / units.length : 60;
  const moraleBonus = Math.max(-0.03, Math.min(0.04, (avgMorale - 60) / 1000));
  return 1 + Math.min(0.5, Math.max(0, state.winStreak || 0) * 0.05) + moraleBonus;
}

function isBonusCastle(state, fortressId) {
  return state.war.factionTargets[state.playerFaction] === fortressId ||
    Boolean(state.war.supportRequest &&
      state.war.supportRequest.castleId === fortressId);
}

function supportJoinedCount(state, fortressId) {
  const req = state.war.supportRequest;
  return req && req.castleId === fortressId ? req.joinedMemberIds.length : 0;
}

function flushKillRewardLog(state, events, force) {
  const ledger = state.war.rewardLedger;
  if (!ledger || (ledger.pendingGold <= 0 && ledger.pendingFame <= 0)) return;
  if (!force && state.war.tickCount % 12 !== 0) return;
  pushLog(state, events, '전공 보상 누적: 적 ' + fmt(ledger.pendingKills) +
    '명 격파 · 금 +' + fmt(ledger.pendingGold) + ' · 명성 +' +
    fmt(ledger.pendingFame) + '.', true);
  ledger.pendingGold = 0;
  ledger.pendingFame = 0;
  ledger.pendingKills = 0;
}

const MERIT_STAT_NAMES = { force: '무력', wits: '지력', leadership: '통솔' };

// 군주는 출정하지 않으므로, 내 부대가 참여한 점령·방어 승리에서 공훈을 준다.
// 레벨업하면 로그·배너로 알린다.
function awardCharacterMerit(state, events, contingents, amount, reason, quiet) {
  const character = state.character;
  if (!character) return null;
  const present = contingents.some(isPlayerContingent);
  if (!present) return null;
  character.wins = (character.wins || 0) + 1;
  const result = awardMerit(character, amount);
  pushLog(state, events, '군주 ' + character.name + ' 공훈 +' + result.gained + ' (' + reason +
    ', 누적 ' + character.merit + ' · Lv.' + character.level + ').', true);
  for (const up of result.levelUps) {
    pushLog(state, events, '군주 ' + character.name + ' 레벨 업! Lv.' + up.level +
      (up.stat
        ? ' · ' + MERIT_STAT_NAMES[up.stat] + ' +1 → ' + up.value + '.'
        : ' · 능력치가 모두 상한이다.'), true);
    if (!quiet) {
      events.push({
        type: 'banner',
        text: '군주 ' + character.name + ' Lv.' + up.level + ' 달성!' +
          (up.stat ? ' ' + MERIT_STAT_NAMES[up.stat] + ' +1' : ''),
      });
      events.push({ type: 'sound', name: 'victory' });
    }
  }
  return result;
}

// 부대 훈련: 대기 중일 때만. 훈련도 +12, 사기 -2, 금 100, 쿨다운 5분.
export function trainUnit(state, data, unitId) {
  const unit = unitById(state, unitId);
  if (!unit) return { ok: false, error: '없는 부대다.' };
  const busyTrain = unitBusyReason(state, data, unitId);
  if (busyTrain && busyTrain !== '집결 중' && busyTrain !== '전투 중') {
    return { ok: false, error: busyTrain + '인 부대는 훈련할 수 없다. 철수하거나 도착을 기다리자.' };
  }
  const at = unitCastleId(state, data, unitId);
  if (at) {
    const castle = state.war.castles[at];
    if (castleTotals(castle).attack > 0) {
      return { ok: false, error: '전투 중인 부대는 훈련할 수 없다. 철수하거나 전투가 끝나야 한다.' };
    }
    return { ok: false, error: '집결 중인 부대는 훈련할 수 없다. 먼저 철수시키자.' };
  }
  const tick = state.war.tickCount;
  if (tick < (unit.nextTrainTick || 0)) {
    return {
      ok: false,
      error: '훈련은 ' + ((unit.nextTrainTick - tick) * TICK_SECONDS) + '초 뒤에 다시 할 수 있다.',
    };
  }
  if (unitTraining(unit) >= 100) return { ok: false, error: '훈련도가 이미 최고다.' };
  if (state.gold < UNIT_TRAIN_COST_GOLD) {
    return { ok: false, error: '금이 ' + Math.ceil(UNIT_TRAIN_COST_GOLD - state.gold) + ' 부족하다.' };
  }
  state.gold -= UNIT_TRAIN_COST_GOLD;
  const gain = Math.round(UNIT_TRAIN_GAIN * traitEffects(state).conditionMultiplier);
  unit.training = clampCondition(unitTraining(unit) + gain);
  unit.morale = clampCondition(unitMorale(unit) - UNIT_TRAIN_MORALE_COST);
  unit.nextTrainTick = tick + UNIT_CONDITION_COOLDOWN_TICKS;
  const events = [];
  pushLog(state, events, '부대가 훈련을 마쳤다. 훈련도 ' + Math.round(unit.training) +
    ' · 사기 ' + Math.round(unit.morale) + '.');
  return { ok: true, unit, events };
}

// 부대 휴식: 대기 중일 때만. 사기 +12(최대 90), 훈련도 -2, 이후 3분 회복 가속.
export function restUnit(state, data, unitId) {
  const unit = unitById(state, unitId);
  if (!unit) return { ok: false, error: '없는 부대다.' };
  const busyRest = unitBusyReason(state, data, unitId);
  if (busyRest && busyRest !== '집결 중' && busyRest !== '전투 중') {
    return { ok: false, error: busyRest + '인 부대는 쉴 수 없다. 철수하거나 도착을 기다리자.' };
  }
  const at = unitCastleId(state, data, unitId);
  if (at) {
    const castle = state.war.castles[at];
    if (castleTotals(castle).attack > 0) {
      return { ok: false, error: '전투 중인 부대는 쉴 수 없다. 철수하거나 전투가 끝나야 한다.' };
    }
    return { ok: false, error: '집결 중인 부대는 쉴 수 없다. 먼저 철수시키자.' };
  }
  const tick = state.war.tickCount;
  if (tick < (unit.nextRestTick || 0)) {
    return {
      ok: false,
      error: '휴식은 ' + ((unit.nextRestTick - tick) * TICK_SECONDS) + '초 뒤에 다시 할 수 있다.',
    };
  }
  if (unitMorale(unit) >= UNIT_REST_MORALE_CAP) {
    return { ok: false, error: '사기가 이미 높다. 휴식으로는 더 오르지 않는다.' };
  }
  const restGain = Math.round(UNIT_REST_MORALE_GAIN * traitEffects(state).conditionMultiplier);
  unit.morale = Math.min(UNIT_REST_MORALE_CAP, unitMorale(unit) + restGain);
  unit.training = clampCondition(unitTraining(unit) - UNIT_REST_TRAINING_COST);
  unit.nextRestTick = tick + UNIT_CONDITION_COOLDOWN_TICKS;
  unit.restingUntilTick = tick + UNIT_REST_TICKS;
  const events = [];
  pushLog(state, events, '부대가 쉬며 전열을 가다듬었다. 사기 ' +
    Math.round(unit.morale) + ' · 훈련도 ' + Math.round(unit.training) + '.');
  return { ok: true, unit, events };
}

// generalRef: { memberId, name, troopType, skill, unitId, station, leadership }
// — 파견 부대를 맡을 장수. leadership은 부대 상한 계산에 쓴다.
// buff는 관직+통솔 기본 버프, 특기 보너스는 공격/방어에 따라 여기서 더한다.
// options.mode: 'express'(즉시 급행, 기본) | 'rally'(집결 진격: 집결지에서
// 기본 3틱 대기 후 같은 집결지의 내 부대와 함께 출발). 병력은 station에서
// 아군 성 길을 따라 행군해 도착 틱에 attackers/defenders에 합류한다.
// 목표가 머문 성이어도 즉시 합류하지 않는다. 이미 집결한 부대, 머문 성에
// 새로 배치하는 부대 모두 공급 거점에서 출발하는 충원 행군으로 처리돼 이동
// 시간이 걸리고 도착 전에는 전투력에 들어가지 않는다.
// unit.size는 이번에 보낼 양이 아니라 부대 편성 목표 총원이다. 집결·본대
// 행군·충원 행군 합계가 편성 목표와 부대 상한을 넘지 않는다.
export function dispatchPlayer(state, data, castleId, amount, buff, generalRef, options) {
  const faction = state.playerFaction;
  const fortress = data.fortresses.find((f) => f.id === castleId);
  const castle = state.war.castles[castleId];
  if (!fortress || !castle) return { ok: false, error: '없는 성이다.' };
  const ref = generalRef || { memberId: 'player', name: '내 부대', troopType: state.general.troopType, skill: null };
  const unit = ref.unitId && Array.isArray(state.units)
    ? state.units.find((u) => u.id === ref.unitId) : null;
  let station = (unit && unit.station) || ref.station ||
    FACTION_INFO[faction].home;
  // 철수·전멸 뒤 적 성에 station이 남은 옛 세이브는 가장 가까운 아군 성으로
  // 복구한다. 집결·행군 중인 부대는 아래 검사에서 따로 막힌다.
  if (unit && !unitMarch(state, unit.id) &&
      !unitCastleId(state, data, unit.id) &&
      (!state.war.castles[station] ||
        state.war.castles[station].owner !== faction)) {
    station = resetUnitStation(state, data, unit.id, station);
  }
  if (unit && unitMarch(state, unit.id)) {
    return {
      ok: false,
      error: ref.name + topicParticle(ref.name) +
        ' 행군 중이다. 회군시키거나 도착을 기다리자.',
    };
  }
  if (unit && unit.retrainingUntilTick &&
      state.war.tickCount < unit.retrainingUntilTick) {
    const seconds = (unit.retrainingUntilTick - state.war.tickCount) *
      TICK_SECONDS;
    return {
      ok: false,
      error: ref.name + topicParticle(ref.name) + ' 병종 재훈련 중이다. 약 ' +
        seconds + '초 뒤 파견할 수 있다.',
    };
  }
  const elsewhere = generalCastleId(state, data, ref.memberId);
  if (elsewhere && elsewhere !== castleId) {
    const other = data.fortresses.find((f) => f.id === elsewhere);
    return {
      ok: false,
      error: ref.name + topicParticle(ref.name) + ' ' +
        (other ? other.name : '다른 성') +
        '에 배치돼 있다. 먼저 철수시키자.',
    };
  }
  // 이미 목표 성에 집결했거나 목표가 머문 성이면 충원 행군, 아니면
  // station에서 출발하는 본대 행군이다. 어느 경로도 즉시 합류하지 않는다.
  const current = unit ? unitCurrentTroops(state, data, unit.id)
    : { deployed: 0, reinforcing: 0, marching: 0, total: 0, castleId: null, reinforcements: [] };
  const reinforcementElsewhere = (current.reinforcements || [])
    .find((m) => m.to !== castleId);
  if (reinforcementElsewhere) {
    const other = data.fortresses.find((f) => f.id === reinforcementElsewhere.to);
    const otherName = other ? other.name : '다른 성';
    return {
      ok: false,
      error: ref.name + ' 충원 병력이 ' + otherName + directionParticle(otherName) +
        ' 가는 중이다. 도착하거나 철수한 뒤 다시 보내자.',
    };
  }
  const formation = FORMATIONS[ref.formation] ? ref.formation
    : unit && FORMATIONS[unit.formation] ? unit.formation : 'balanced';
  const initialPlan = marchPlan(
    state, data, faction, station, castleId, ref.troopType, formation);
  const reinforcing = current.castleId === castleId ||
    (current.reinforcements || []).some((m) => m.to === castleId) ||
    Boolean(initialPlan && initialPlan.steps === 0);
  const plan = reinforcing ? null : initialPlan;
  const supplyPlan = reinforcing
    ? reinforcementPlan(state, data, faction, castleId, ref.troopType, formation)
    : null;
  if (!reinforcing && !plan) {
    const stationFortress = data.fortresses.find((f) => f.id === station);
    return {
      ok: false,
      error: (stationFortress ? stationFortress.name + '에서 ' : '') + fortress.name +
        '까지 아군 성으로 이어진 길이 없다. 중간 성을 차지하거나 가까운 아군 성으로 철수하자.',
    };
  }
  const rank = RANKS[state.rank];
  const alreadyMine = playerContingents(castle)
    .reduce((sum, c) => sum + c.troops, 0);
  const marchingMine = (state.war.marches || [])
    .filter((m) => m.to === castleId)
    .reduce((sum, m) => sum + m.troops, 0);
  const engagedHere = alreadyMine + marchingMine > 0;
  if (!engagedHere && playerCastleCount(state, data) >= rank.maxCastles) {
    return {
      ok: false,
      error: rank.name + ' 관직으로는 ' + rank.maxCastles +
        '곳까지만 파견할 수 있다. 관직을 올리거나 다른 성에서 철수하자.',
    };
  }
  const cap = rank.dispatchCap;
  const room = cap - alreadyMine - marchingMine;
  // 편성 목표와 부대 상한: 집결 + 본대 행군 + 충원 행군까지 합쳐 넘기지 않는다.
  const unitCap = unit ? unitTroopCap(state, ref.leadership) : Infinity;
  const targetSize = unit
    ? Math.max(100, Math.min(unitCap, Math.floor(
      options && typeof options.targetSize === 'number'
        ? options.targetSize : unit.size || 300)))
    : Infinity;
  const unitRoom = unit ? unitCap - current.total : Infinity;
  const targetRoom = unit ? targetSize - current.total : Infinity;
  settleReserveTroops(state);
  const available = state.troops + reserveTroopsOf(state);
  const requestedTroops = Math.min(
    Math.floor(amount), available, room, unitRoom, targetRoom);
  if (requestedTroops < 1) {
    return {
      ok: false,
      error: targetRoom < 1
        ? ref.name + ' 편성 목표 ' + fmt(targetSize) + '명에 이미 닿았다. 지금 ' +
          fmt(current.total) + '명(집결 ' + fmt(current.deployed) +
          (current.marching > 0 ? ' + 행군 ' + fmt(current.marching) : '') +
          (current.reinforcing > 0
            ? ' + 충원 중 ' + fmt(current.reinforcing) : '') +
          ')이라 더 보낼 수 없다. 편성 인원을 늘리자.'
        : unitRoom < 1
          ? ref.name + ' 부대 상한 ' + fmt(unitCap) + '명에 닿았다. 지금 ' +
            fmt(current.total) + '명이라 더 보낼 수 없다. 관직·장수 통솔을 올리자.'
          : room < 1
            ? rank.name + ' 관직으로는 이 성에 ' + fmt(cap) + '명까지만 보낼 수 있다.'
            : '보낼 병력이 없다. 지도에서 먼저 징병하자.',
    };
  }
  const grainRate = dispatchGrainRate(state, ref.skill, ref.stars);
  let dispatchTroops = requestedTroops;
  let grainCost = Math.ceil(dispatchTroops * grainRate);
  if (state.grain < grainCost) {
    dispatchTroops = Math.floor(state.grain / grainRate);
    if (dispatchTroops < 1) {
      return { ok: false, error: '군량이 부족해 1명도 보낼 수 없다.' };
    }
    grainCost = Math.ceil(dispatchTroops * grainRate);
  }
  const troops = dispatchTroops;
  // 휴전·동맹 상대 성으로 파견하면 협정을 깨는 배신으로 처리한다.
  // 협정이 유지된 채 공격되는 일이 없게 파견 확정 시점에 파기·패널티를 적용한다.
  let betrayal = null;
  if (castle.owner !== faction && activePactWith(state, castle.owner)) {
    betrayal = betrayDiplomacy(state, castle.owner);
    if (!betrayal.ok) return { ok: false, error: betrayal.error };
  }
  // 대기 병력에서 먼저 빼고 모자라면 예비 병력에서 빼되, 빠진 대기 병력은
  // 예비 병력으로 다시 채워 상한 표시가 어긋나지 않게 한다.
  const fromWaiting = Math.min(troops, state.troops);
  state.troops -= fromWaiting;
  state.reserveTroops = reserveTroopsOf(state) - (troops - fromWaiting);
  settleReserveTroops(state);
  state.grain -= grainCost;
  const defending = castle.owner === faction;
  // baseBuff = 관직+통솔(+용맹) 버프에 공격/방어 특기를 더한 값.
  // 실제 버프는 여기에 부대 사기·훈련도 보정(±10%)을 곱한다.
  let baseBuff = buff;
  const starExtra = 0.01 * (Math.min(5, Math.max(1, ref.stars || 1)) - 1);
  if (ref.skill === 'charge' && !defending) baseBuff += 0.06 + starExtra;
  if (ref.skill === 'bulwark' && defending) baseBuff += 0.08 + starExtra;
  const conditionFactor = unit ? unitConditionFactor(unit) : 0;
  const finalBuff = buffWithCondition(baseBuff, conditionFactor);
  const events = [];
  if (betrayal && betrayal.ok) {
    pushLog(state, events, '⚔ 배신 파견: ' + betrayal.text, true);
    events.push({ type: 'banner', text: '⚔ 협정 파기! 배신으로 처리됐다 · 명성 -' +
      betrayal.fameLoss });
  }
  const mode = reinforcing ? 'express'
    : options && options.mode === 'rally' ? 'rally' : 'express';
  const tick = state.war.tickCount;
  if (!Array.isArray(state.war.marches)) state.war.marches = [];
  const marchId = 'march-' + tick + '-' + (unit ? unit.id : 'player') +
    '-' + state.war.marches.length;
  // 충원: 공급 거점에서 출발해 이동 시간 뒤에 합류한다. 도착 전에는
  // 집결 병력·전투력에 포함되지 않는다.
  if (reinforcing) {
    const march = {
      id: marchId,
      kind: 'reinforce',
      unitId: unit ? unit.id : null,
      memberId: ref.memberId,
      name: ref.name,
      faction,
      troops,
      troopType: ref.troopType,
      buff: finalBuff,
      baseBuff,
      conditionFactor,
      skill: ref.skill || null,
      stars: Math.min(5, Math.max(1, ref.stars || 1)),
      formation,
      leadership: typeof ref.leadership === 'number' ? ref.leadership : null,
      targetSize: unit ? targetSize : null,
      from: supplyPlan.origin,
      rally: null,
      to: castleId,
      path: supplyPlan.path,
      mode: 'express',
      phase: 'march',
      leg: 2,
      legPath: supplyPlan.path,
      legStartTick: tick,
      legEndTick: tick + supplyPlan.ticks,
      departAtTick: tick,
      rallyDepartAtTick: 0,
      arriveAtTick: tick + supplyPlan.ticks,
      ticksPerStep: supplyPlan.ticksPerStep,
      rallyWaitTicks: rulerEffects(state).rallyWaitTicks,
    };
    state.war.marches.push(march);
    const originFortress = data.fortresses.find((f) => f.id === supplyPlan.origin);
    const arriveSeconds = supplyPlan.ticks * TICK_SECONDS;
    if (unit && current.castleId !== castleId) unit.station = castleId;
    const originName = originFortress ? originFortress.name : '공급 거점';
    pushLog(state, events, ref.name + ' 증원 병력 ' + fmt(troops) + '명이 ' +
      originName + objectParticle(originName) + ' 떠나 ' +
      fortress.name + directionParticle(fortress.name) + ' 향한다. 약 ' + arriveSeconds +
      '초 뒤 합류한다(지금 집결 ' + fmt(current.deployed) + '명 · 편성 목표 ' +
      fmt(targetSize) + '명).');
    return {
      ok: true, troops, grainCost, events, march, betrayal,
      arriveTicks: supplyPlan.ticks, reinforce: true, unitCap, targetSize,
    };
  }
  const rallyIndex = plan.path.indexOf(plan.rally);
  let march;
  if (mode === 'rally') {
    const arriveRallyTick = tick + plan.leg1Ticks;
    // 같은 집결지·같은 목표를 기다리는 내 부대가 있으면 출발 틱을 맞춘다.
    const waiting = (state.war.marches || []).filter(
      (m) => m.mode === 'rally' && m.leg === 1 &&
        m.rally === plan.rally && m.to === castleId);
    const rallyDepartAtTick = Math.max(
      arriveRallyTick + plan.rallyWaitTicks,
      ...waiting.map((m) => m.rallyDepartAtTick));
    // 먼저 와 있던 부대도 출발 틱을 맞춰 함께 나가게 한다.
    for (const m of waiting) {
      m.rallyDepartAtTick = rallyDepartAtTick;
      m.arriveAtTick = rallyDepartAtTick + marchDurationTicks(
        m.path.length - 1 - m.path.indexOf(m.rally),
        m.ticksPerStep || marchTicksPerStep(m.troopType, state));
    }
    march = {
      id: marchId,
      kind: 'march',
      unitId: unit ? unit.id : null,
      memberId: ref.memberId,
      name: ref.name,
      faction,
      troops,
      troopType: ref.troopType,
      buff: finalBuff,
      baseBuff,
      conditionFactor,
      skill: ref.skill || null,
      stars: Math.min(5, Math.max(1, ref.stars || 1)),
      formation,
      leadership: typeof ref.leadership === 'number' ? ref.leadership : null,
      targetSize: unit ? targetSize : null,
      from: station,
      rally: plan.rally,
      to: castleId,
      path: plan.path,
      mode,
      phase: plan.leg1Steps === 0 ? 'rally-wait' : 'march',
      leg: 1,
      legPath: plan.path.slice(0, rallyIndex + 1),
      legStartTick: tick,
      legEndTick: arriveRallyTick,
      departAtTick: tick,
      rallyDepartAtTick,
      arriveAtTick: rallyDepartAtTick + plan.leg2Ticks,
      ticksPerStep: plan.ticksPerStep,
      rallyWaitTicks: plan.rallyWaitTicks,
    };
  } else {
    march = {
      id: marchId,
      kind: 'march',
      unitId: unit ? unit.id : null,
      memberId: ref.memberId,
      name: ref.name,
      faction,
      troops,
      troopType: ref.troopType,
      buff: finalBuff,
      baseBuff,
      conditionFactor,
      skill: ref.skill || null,
      stars: Math.min(5, Math.max(1, ref.stars || 1)),
      formation,
      leadership: typeof ref.leadership === 'number' ? ref.leadership : null,
      targetSize: unit ? targetSize : null,
      from: station,
      rally: null,
      to: castleId,
      path: plan.path,
      mode,
      phase: 'march',
      leg: 2,
      legPath: plan.path,
      legStartTick: tick,
      legEndTick: tick + plan.expressTicks,
      departAtTick: tick,
      rallyDepartAtTick: 0,
      arriveAtTick: tick + plan.expressTicks,
      ticksPerStep: plan.ticksPerStep,
      rallyWaitTicks: plan.rallyWaitTicks,
    };
  }
  state.war.marches.push(march);
  const stationFortress = data.fortresses.find((f) => f.id === station);
  const arriveSeconds = (march.arriveAtTick - tick) * TICK_SECONDS;
  const stationName = stationFortress ? stationFortress.name : '';
  pushLog(state, events, mode === 'rally'
    ? ref.name + ' 병력 ' + fmt(troops) + '명이 ' +
      (stationName ? stationName + objectParticle(stationName) + ' 떠나 ' : '') +
      fortress.name + directionParticle(fortress.name) +
      ' 집결 진격을 시작했다. 약 ' + arriveSeconds + '초 뒤 도착한다.'
    : ref.name + ' 병력 ' + fmt(troops) + '명이 ' +
      (stationName ? stationName + objectParticle(stationName) + ' 떠나 ' : '') +
      fortress.name + directionParticle(fortress.name) +
      ' 급행 행군을 시작했다. 약 ' + arriveSeconds + '초 뒤 도착한다.');
  return {
    ok: true, troops, grainCost, events, march, betrayal,
    arriveTicks: march.arriveAtTick - tick,
  };
}


// ---------- 일괄 파견 ----------

// 여러 부대를 한 성으로 한 번에 보내는 계획. 상태를 바꾸지 않는 순수 계산이라
// 시트 미리보기와 실제 실행이 같은 수치를 쓴다.
// entries: [{ unitId, name, troopType, skill, station, size, buff, selected,
//   leadership }] — leadership은 부대 상한 계산에 쓴다.
// 병력·군량·파견 상한·부대 상한은 선택한 부대 순서대로 나눠 배정한다. 배정이
// 모자란 부대는 편성 병력보다 적게(부분 파견) 나가거나 사유와 함께 빠진다.
// 이미 이 성에 집결한 부대는 충원 행군으로 배정돼 도착 시간이 따로 계산된다.
// blocked가 있는 부대는 체크박스 자체를 비활성화할 사유(행군 중·길 없음 등)다.
export function planBulkDispatch(state, data, castleId, entries, mode) {
  const faction = state.playerFaction;
  const fortress = data.fortresses.find((f) => f.id === castleId);
  const castle = state.war.castles[castleId];
  const rank = RANKS[state.rank];
  const dispatchMode = mode === 'rally' ? 'rally' : 'express';
  if (!fortress || !castle) {
    return {
      ok: false, error: '없는 성이다.', rows: [], totalTroops: 0, totalGrain: 0,
      okCount: 0, minArriveTicks: null, maxArriveTicks: null, mode: dispatchMode,
    };
  }
  const myTroops = playerContingents(castle).reduce((sum, c) => sum + c.troops, 0);
  const marchingMine = (state.war.marches || [])
    .filter((m) => m.to === castleId)
    .reduce((sum, m) => sum + m.troops, 0);
  const engagedHere = myTroops + marchingMine > 0;
  const castleLimitReached = !engagedHere &&
    playerCastleCount(state, data) >= rank.maxCastles;
  const pactWaitTicks = castle.owner !== faction
    ? betrayalWaitTicks(state, castle.owner) : 0;
  let troopsLeft = Math.floor(state.troops) + reserveTroopsOf(state);
  let grainLeft = Math.floor(state.grain);
  let roomLeft = rank.dispatchCap - myTroops - marchingMine;
  const rows = entries.map((entry) => {
    const unit = unitById(state, entry.unitId);
    const station = unit ? effectiveStation(state, data, unit)
      : entry.station || FACTION_INFO[faction].home;
    const current = unitCurrentTroops(state, data, entry.unitId);
    const formation = FORMATIONS[entry.formation] ? entry.formation
      : unit && FORMATIONS[unit.formation] ? unit.formation : 'balanced';
    const initialPlan = marchPlan(
      state, data, faction, station, castleId, entry.troopType, formation);
    const reinforcing = current.castleId === castleId ||
      (current.reinforcements || []).some((m) => m.to === castleId) ||
      Boolean(initialPlan && initialPlan.steps === 0);
    const supplyPlan = reinforcing
      ? reinforcementPlan(state, data, faction, castleId, entry.troopType, formation)
      : null;
    const plan = reinforcing ? null : initialPlan;
    const at = unitCastleId(state, data, entry.unitId);
    const unitCap = unitTroopCap(state, entry.leadership);
    const targetSize = Math.max(100, Math.min(unitCap,
      Math.floor(entry.size || (unit ? unit.size : 300) || 300)));
    const unitRoom = unitCap - current.total;
    const targetRoom = targetSize - current.total;
    const reinforcementElsewhere = (current.reinforcements || [])
      .find((m) => m.to !== castleId);
    let blocked = '';
    if (pactWaitTicks > 0) {
      blocked = '협정 유지 중 — 배신 파견은 ' + (pactWaitTicks * TICK_SECONDS) +
        '초 뒤 가능';
    } else if (unit && unit.retrainingUntilTick &&
        state.war.tickCount < unit.retrainingUntilTick) {
      blocked = '병종 재훈련 중 — 약 ' +
        ((unit.retrainingUntilTick - state.war.tickCount) * TICK_SECONDS) +
        '초 뒤 가능';
    } else if (!reinforcing && !plan) blocked = fortress.name + '까지 아군 성 길 없음';
    else if (unitMarch(state, entry.unitId)) {
      const march = unitMarch(state, entry.unitId);
      blocked = march.phase === 'blocked'
        ? march.blockedReason + ' — 회군 먼저' : '행군 중 — 회군 먼저';
    } else if (reinforcementElsewhere) {
      const other = data.fortresses.find((f) => f.id === reinforcementElsewhere.to);
      const otherName = other ? other.name : '다른 성';
      blocked = otherName + directionParticle(otherName) + ' 충원 중 — 도착·철수 먼저';
    }
    else if (at && at !== castleId) {
      const other = data.fortresses.find((f) => f.id === at);
      blocked = (other ? other.name : '다른 성') + ' 집결 중 — 철수 먼저';
    } else if (targetRoom < 1) {
      blocked = '편성 목표 ' + fmt(targetSize) + '명 도달 (지금 ' +
        fmt(current.total) + '명)';
    } else if (unitRoom < 1) {
      blocked = '부대 상한 ' + fmt(unitCap) + '명 도달 (지금 ' +
        fmt(current.total) + '명)';
    } else if (castleLimitReached) {
      blocked = '파견 성 수 상한 ' + rank.maxCastles + '곳';
    } else if (troopsLeft < 1) blocked = '병력 없음 — 징병 필요';
    else if (roomLeft < 1) blocked = '파견 상한 도달';
    else if (state.grain < 1) blocked = '군량 없음';
    const row = {
      unitId: entry.unitId,
      name: entry.name,
      troopType: entry.troopType,
      skill: entry.skill || null,
      stars: Math.min(5, Math.max(1, entry.stars || 1)),
      formation,
      station,
      size: targetSize,
      targetSize,
      leadership: entry.leadership,
      unitCap,
      currentTroops: current.total,
      deployedTroops: current.deployed,
      marchingTroops: current.marching,
      reinforcingTroops: current.reinforcing,
      reinforce: reinforcing,
      supplyPlan,
      buff: entry.buff || 0,
      morale: unitById(state, entry.unitId)
        ? Math.round(unitMorale(unitById(state, entry.unitId))) : null,
      training: unitById(state, entry.unitId)
        ? Math.round(unitTraining(unitById(state, entry.unitId))) : null,
      conditionFactor: unitById(state, entry.unitId)
        ? unitConditionFactor(unitById(state, entry.unitId)) : 0,
      selected: Boolean(entry.selected) && !blocked,
      blocked,
      ok: false,
      reason: blocked,
      troops: 0,
      grainCost: 0,
      plan,
      arriveTicks: reinforcing ? supplyPlan.ticks
        : plan
          ? (dispatchMode === 'rally' ? plan.rallyTicks : plan.expressTicks)
          : null,
    };
    if (blocked || !entry.selected) {
      if (!blocked && !entry.selected) row.reason = '선택 안 함';
      return row;
    }
    const rate = dispatchGrainRate(state, entry.skill, entry.stars);
    const affordable = Math.floor(grainLeft / rate);
    const wanted = Math.min(targetRoom, unitRoom);
    const troops = Math.min(wanted, troopsLeft, roomLeft, affordable);
    if (troops < 1) {
      row.reason = troopsLeft < 1 ? '병력 부족 — 앞 부대에 배정됨'
        : roomLeft < 1 ? '파견 상한 — 앞 부대에 배정됨'
        : '군량 부족 — 앞 부대에 배정됨';
      return row;
    }
    row.ok = true;
    row.reason = troops < wanted
      ? '편성 목표까지 ' + fmt(wanted) + '명 중 일부만'
      : reinforcing ? '증원 행군' : '';
    row.troops = troops;
    row.grainCost = Math.ceil(troops * rate);
    troopsLeft -= troops;
    grainLeft -= row.grainCost;
    roomLeft -= troops;
    return row;
  });
  // 집결 진격 도착 시각: 같은 집결지로 가는 부대는 가장 늦은 부대에 맞춰
  // 함께 출발하므로, 미리보기도 그 동기화를 반영한다.
  if (dispatchMode === 'rally') {
    const tick = state.war.tickCount;
    const groups = new Map();
    for (const row of rows) {
      if (!row.ok || !row.plan) continue;
      const key = row.plan.rally;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    }
    for (const [rally, group] of groups) {
      const waiting = (state.war.marches || []).filter(
        (m) => m.mode === 'rally' && m.leg === 1 &&
          m.rally === rally && m.to === castleId);
      let departTick = Math.max(0, ...waiting.map((m) => m.rallyDepartAtTick));
      for (const row of group) {
        const arriveRallyTick = tick + row.plan.leg1Ticks;
        departTick = Math.max(departTick,
          arriveRallyTick + row.plan.rallyWaitTicks);
      }
      for (const row of group) {
        row.arriveTicks = departTick + row.plan.leg2Ticks - tick;
      }
    }
  } else {
    for (const row of rows) {
      if (row.ok && row.plan) row.arriveTicks = row.plan.expressTicks;
    }
  }
  const okRows = rows.filter((row) => row.ok);
  const pact = castle.owner !== faction && activePactWith(state, castle.owner)
    ? castle.owner : null;
  const arrivals = okRows.map((row) => row.arriveTicks);
  return {
    ok: okRows.length > 0,
    error: okRows.length > 0 ? '' : '보낼 수 있는 부대가 없다.',
    rows,
    mode: dispatchMode,
    okCount: okRows.length,
    totalTroops: okRows.reduce((sum, row) => sum + row.troops, 0),
    totalGrain: okRows.reduce((sum, row) => sum + row.grainCost, 0),
    minArriveTicks: arrivals.length > 0 ? Math.min(...arrivals) : null,
    maxArriveTicks: arrivals.length > 0 ? Math.max(...arrivals) : null,
    betrayalFaction: pact,
    betrayalWaitTicks: pactWaitTicks,
  };
}

// 계획대로 부대를 차례로 파견한다. 계획 수치를 그대로 넘기므로 미리보기와
// 실제 차감(병력·군량)이 어긋나지 않는다.
export function dispatchBulk(state, data, castleId, entries, mode) {
  const plan = planBulkDispatch(state, data, castleId, entries, mode);
  const startTick = state.war.tickCount;
  const successes = [];
  const failures = [];
  const events = [];
  for (const row of plan.rows) {
    if (!row.selected) continue;
    if (!row.ok) {
      failures.push({ unitId: row.unitId, name: row.name, error: row.reason });
      continue;
    }
    const result = dispatchPlayer(state, data, castleId, row.troops, row.buff, {
      memberId: 'unit:' + row.unitId,
      unitId: row.unitId,
      station: row.station,
      name: row.name,
      troopType: row.troopType,
      skill: row.skill,
      stars: row.stars,
      formation: row.formation,
      leadership: row.leadership,
    }, { mode: plan.mode, targetSize: row.targetSize });
    if (result.ok) {
      successes.push({
        unitId: row.unitId, name: row.name, troops: result.troops,
        grainCost: result.grainCost, arriveTicks: result.arriveTicks || 0,
      });
      events.push(...result.events);
    } else {
      failures.push({ unitId: row.unitId, name: row.name, error: result.error });
    }
  }
  // 집결 진격은 뒤 부대가 출발 틱을 밀 수 있어 최종 행군 기록으로 도착을 다시 잰다.
  for (const success of successes) {
    const march = unitMarch(state, success.unitId) ||
      unitReinforcements(state, success.unitId)
        .filter((m) => m.departAtTick === startTick)
        .sort((a, b) => b.arriveAtTick - a.arriveAtTick)[0];
    if (march) success.arriveTicks = Math.max(0, march.arriveAtTick - startTick);
  }
  return {
    ok: successes.length > 0,
    error: successes.length > 0 ? '' : (plan.error || '일괄 파견에 실패했다.'),
    plan,
    successes,
    failures,
    events,
    totalTroops: successes.reduce((sum, x) => sum + x.troops, 0),
    totalGrain: successes.reduce((sum, x) => sum + x.grainCost, 0),
  };
}

export function withdrawPlayer(state, data, castleId) {
  const fortress = data.fortresses.find((f) => f.id === castleId);
  const castle = state.war.castles[castleId];
  if (!fortress || !castle) return { ok: false, error: '없는 성이다.' };
  let returned = 0;
  const returnedUnits = [];
  // 이 성으로 행군 중인 내 부대는 회군시켜 병력을 즉시 돌려받는다.
  state.war.marches = (state.war.marches || []).filter((m) => {
    if (m.to !== castleId) return true;
    returned += m.troops;
    returnedUnits.push({ unitId: m.unitId, from: m.from });
    return false;
  });
  for (const listName of ['attackers', 'defenders']) {
    castle[listName] = castle[listName].filter((c) => {
      if (!isPlayerContingent(c)) return true;
      returned += c.troops;
      if (String(c.memberId).startsWith('unit:')) {
        returnedUnits.push({ unitId: String(c.memberId).slice(5), from: castleId });
      }
      return false;
    });
  }
  if (returned < 1) return { ok: false, error: '이 성에 내 병력이 없다.' };
  returnTroops(state, returned);
  for (const item of returnedUnits) {
    resetUnitStation(state, data, item.unitId, item.from);
  }
  const events = [];
  pushLog(state, events, fortress.name + '에서 병력 ' + fmt(returned) +
    '명을 거둬들여 영지 병력에 합쳤다.');
  return { ok: true, returned, events };
}

// 부대 단위 철수: 해당 부대 병력만 거둬들인다.
// 행군 중인 부대는 회군으로 처리해 병력이 즉시 영지로 돌아온다(군량은 환불 없음).
// 오고 있던 충원 행군도 함께 회군시켜 병력이 사라지거나 뒤늦게 합류하지 않게 한다.
export function withdrawPlayerUnit(state, data, castleId, unitId) {
  const fortress = data.fortresses.find((f) => f.id === castleId);
  const castle = state.war.castles[castleId];
  if (!fortress || !castle) return { ok: false, error: '없는 성이다.' };
  const recallReinforcements = () => {
    let recalled = 0;
    state.war.marches = (state.war.marches || []).filter((m) => {
      if (m.unitId !== unitId || m.kind !== 'reinforce') return true;
      recalled += m.troops;
      return false;
    });
    return recalled;
  };
  const march = unitMarch(state, unitId);
  if (march) {
    state.war.marches = state.war.marches.filter((m) => m.id !== march.id);
    const recalled = recallReinforcements();
    returnTroops(state, march.troops + recalled);
    const stationId = resetUnitStation(state, data, unitId,
      march.phase === 'rally-wait' ? march.rally : march.from);
    const station = data.fortresses.find((f) => f.id === stationId);
    const target = data.fortresses.find((f) => f.id === march.to);
    const events = [];
    const stationName = station ? station.name : '아군 성';
    pushLog(state, events, march.name + subjectParticle(march.name) + ' ' +
      (target ? target.name : '목표 성') +
      ' 행군을 멈추고 회군했다. 병력 ' + fmt(march.troops + recalled) + '명이 ' +
      stationName + directionParticle(stationName) + ' 돌아와 영지 병력에 합쳐졌다.');
    return { ok: true, returned: march.troops + recalled, events, recalled: true };
  }
  const memberId = 'unit:' + unitId;
  let returned = 0;
  for (const listName of ['attackers', 'defenders']) {
    castle[listName] = castle[listName].filter((c) => {
      if (c.memberId !== memberId) return true;
      returned += c.troops;
      return false;
    });
  }
  const recalled = recallReinforcements();
  if (returned + recalled < 1) {
    return { ok: false, error: '이 성에 그 부대가 없다.' };
  }
  returnTroops(state, returned + recalled);
  const stationId = resetUnitStation(state, data, unitId, castleId);
  const station = data.fortresses.find((f) => f.id === stationId);
  const events = [];
  pushLog(state, events, fortress.name + '에서 부대 병력 ' + fmt(returned) +
    '명을 거둬들여 ' + (station ? station.name : '아군 성') +
    ' 대기 병력에 합쳤다.' +
    (recalled > 0
      ? ' 오던 충원 병력 ' + fmt(recalled) + '명도 함께 돌아왔다.' : ''));
  return { ok: true, returned: returned + recalled, events };
}

// 일괄철수: 집결·행군 중인 모든 부대를 한 번에 거둬들인다. 병력은 영지
// 대기/예비 병력으로 합쳐지고, 부대 station은 지금 머물던 성에 그대로
// 남는다(함락한 성·수비하던 성에서 대기). 행군 중 부대는 출발한 성으로
// 회군하고, 아직 함락하지 못한 적 성 공격 부대는 가장 가까운 아군 성에
// 대기한다. 거점(예: 성도)으로 강제 이동하지 않는다.
export function withdrawAllPlayerUnits(state, data) {
  const events = [];
  let returned = 0;
  let units = 0;
  for (const unit of state.units || []) {
    const deployment = unitDeployment(state, data, unit.id);
    const hasTroops = deployment.troops > 0 || deployment.reinforcing > 0 ||
      Boolean(unitMarch(state, unit.id));
    if (!hasTroops) continue;
    const result = withdrawPlayerUnit(state, data, deployment.castleId, unit.id);
    if (!result.ok) continue;
    returned += result.returned || 0;
    units += 1;
    events.push(...(result.events || []));
  }
  if (units === 0) {
    return { ok: false, error: '철수할 부대가 없다. 모든 부대가 대기 중이다.' };
  }
  pushLog(state, events, '일괄철수: ' + units + '개 부대 병력 ' + fmt(returned) +
    '명을 거둬들였다. 부대는 지금 머물던 성에 그대로 대기하며 ' +
    '다음 출정을 기다린다.', true);
  events.push({ type: 'banner',
    text: '↩ 일괄철수 완료 · ' + units + '부대 ' + fmt(returned) + '명 복귀' });
  return { ok: true, units, returned, events };
}

// 타겟(또는 지원 요청) 성에 지금 참여 중인 세력원 수와 집결 병력 합계.
// 세력원은 AI 동맹 부대만 세고, 내 병력과 행군 중 병력은 따로 돌려준다.
export function targetParticipation(state, data, castleId) {
  const castle = state.war.castles[castleId];
  if (!castle) {
    return {
      memberCount: 0, memberTroops: 0, myTroops: 0, marchingTroops: 0,
      allyMarchingCount: 0, allyMarchingTroops: 0, totalTroops: 0,
    };
  }
  const side = castle.owner === state.playerFaction
    ? castle.defenders : castle.attackers;
  const allies = side.filter(
    (c) => c.faction === state.playerFaction && !isPlayerContingent(c));
  const memberTroops = allies.reduce((sum, c) => sum + c.troops, 0);
  const myTroops = side.filter(isPlayerContingent)
    .reduce((sum, c) => sum + c.troops, 0);
  const marchingTroops = (state.war.marches || [])
    .filter((m) => m.to === castleId)
    .reduce((sum, m) => sum + m.troops, 0);
  const allyMarches = (state.war.aiMarches || [])
    .filter((m) => m.to === castleId && m.faction === state.playerFaction);
  const allyMarchingTroops = allyMarches
    .reduce((sum, m) => sum + m.troops, 0);
  return {
    memberCount: allies.length,
    memberTroops,
    myTroops,
    marchingTroops,
    allyMarchingCount: allyMarches.length,
    allyMarchingTroops,
    totalTroops: memberTroops + myTroops + marchingTroops + allyMarchingTroops,
  };
}

export function setFactionTarget(state, data, castleId) {
  const rank = RANKS[state.rank];
  if (!rank.canSetTarget) {
    return { ok: false, error: '세력 타겟은 태수 관직부터 지정할 수 있다. 지금은 주군의 지시를 따르자.' };
  }
  const fortress = data.fortresses.find((f) => f.id === castleId);
  const castle = state.war.castles[castleId];
  if (!fortress || !castle) return { ok: false, error: '없는 성이다.' };
  if (castle.owner === state.playerFaction) return { ok: false, error: '이미 우리 성이다.' };
  if (activePactWith(state, castle.owner)) {
    return { ok: false, error: '협정 상대 성은 타겟으로 지정할 수 없다. 먼저 협정을 깨야 한다.' };
  }
  state.war.factionTargets[state.playerFaction] = castleId;
  state.war.playerSetTarget = true;
  const events = [];
  const allies = scheduleFactionAiReaction(state, data, castleId, 'target');
  const joined = targetParticipation(state, data, castleId);
  pushChat(state, events, '나 (' + rank.name + ')',
    '다음 타겟은 ' + fortress.name + '이다. 병력을 모아라.' +
    (joined.memberCount > 0
      ? ' 지금 세력원 ' + joined.memberCount + '명·병력 ' +
        fmt(joined.memberTroops) + '명이 집결해 있다.'
      : ''));
  const responder = allies.find((m) => m.personality === 'support') ||
    allies.find((m) => m.personality === 'aggressive') || allies[0];
  if (responder) {
    pushChat(state, events, aiDisplayName(responder),
      pickLine(CHAT_LINES.targetResponse)
        .replace('{castle}', fortress.name));
  }
  pushLog(state, events, '세력 타겟이 ' + fortress.name +
    directionParticle(fortress.name) +
    ' 정해졌다. 아군 AI 유저 5명이 성향 순서대로 반응한다.', true);
  return { ok: true, events, participation: joined };
}


// ---------- 지원 요청 ----------

// 타겟 성을 세력에 공유해 AI 세력원의 참여를 부른다. 참여 1명당 명성 보너스.
// 한 번에 한 성만, 마감(36틱=3분) 뒤에도 쿨다운(72틱=6분, 요청 시점 기준)이
// 있어 명성을 무한히 캘 수 없다. 태수 이상이면 세력 타겟도 함께 지정된다.
export const SUPPORT_FAME_PER_MEMBER = 20;
export const SUPPORT_DURATION_TICKS = 36;
export const SUPPORT_COOLDOWN_TICKS = 72;
export const SUPPORT_RESPONSE_CHANCE = 0.035; // 세력원 1명·틱당 응답 확률

export function supportStatus(state) {
  const tick = state.war.tickCount;
  return {
    active: state.war.supportRequest || null,
    cooldownRemainingTicks: Math.max(0,
      (state.war.supportCooldownUntilTick || 0) - tick),
  };
}

export function requestSupport(state, data, castleId) {
  const fortress = data.fortresses.find((f) => f.id === castleId);
  const castle = state.war.castles[castleId];
  if (!fortress || !castle) return { ok: false, error: '없는 성이다.' };
  const tick = state.war.tickCount;
  const active = state.war.supportRequest;
  if (active) {
    const activeFortress = data.fortresses.find((f) => f.id === active.castleId);
    return {
      ok: false,
      error: active.castleId === castleId
        ? '이미 이 성에 지원 요청 중이다. 세력원이 모이는 중이다.'
        : (activeFortress ? activeFortress.name : '다른 성') +
          ' 지원 요청이 진행 중이다. 마감 뒤에 다시 요청하자.',
    };
  }
  const cooldown = (state.war.supportCooldownUntilTick || 0) - tick;
  if (cooldown > 0) {
    return {
      ok: false,
      error: '지원 요청은 ' + (cooldown * TICK_SECONDS) + '초 뒤에 다시 보낼 수 있다.',
    };
  }
  const defending = castle.owner === state.playerFaction;
  if (!defending && activePactWith(state, castle.owner)) {
    return { ok: false, error: '협정 상대 성에는 지원 요청을 보낼 수 없다. 먼저 협정을 깨야 한다.' };
  }
  if (defending && castleTotals(castle).attack <= 0) {
    return { ok: false, error: '공격받는 중이 아닌 우리 성에는 지원 요청이 필요 없다.' };
  }
  if (!defending &&
      !reachableCastleIds(state, data, state.playerFaction).includes(castleId)) {
    return {
      ok: false,
      error: fortress.name + '까지 아군 성으로 이어진 길이 없다. 이웃 성부터 차지하자.',
    };
  }
  const rank = RANKS[state.rank];
  state.war.supportRequest = {
    castleId,
    kind: defending ? 'defense' : 'attack',
    requestedTick: tick,
    expiresTick: tick + SUPPORT_DURATION_TICKS,
    joinedMemberIds: [],
    fameEarned: 0,
  };
  state.war.supportCooldownUntilTick = tick + SUPPORT_COOLDOWN_TICKS;
  if (!defending && rank.canSetTarget) {
    state.war.factionTargets[state.playerFaction] = castleId;
    state.war.playerSetTarget = true;
  }
  scheduleFactionAiReaction(state, data, castleId, 'support');
  const events = [];
  pushChat(state, events, '나 (' + rank.name + ')', defending
    ? '📣 지원 요청: ' + fortress.name + subjectParticle(fortress.name) +
      ' 공격받고 있다. 수비를 도와달라. 참여하는 세력원에게는 명성으로 보답하겠다.'
    : '📣 지원 요청: ' + fortress.name + ' 공략에 힘을 보태 달라. ' +
      '참여하는 세력원에게는 명성으로 보답하겠다.');
  pushLog(state, events, fortress.name + '에 지원 요청을 보냈다. ' +
    (SUPPORT_DURATION_TICKS * TICK_SECONDS) + '초 동안 세력원이 참여하면 1명당 명성 +' +
    fameGain(state, SUPPORT_FAME_PER_MEMBER) + '.', true);
  return { ok: true, events, request: state.war.supportRequest };
}

// 틱마다 지원 요청 응답·마감을 처리한다. aiTick보다 먼저 불러, 응답한
// 세력원이 같은 틱에 일반 판단으로 또 파견하지 않게 한다.
function processSupportRequests(state, data, events, quiet, rng, tickTime) {
  const req = state.war.supportRequest;
  if (!req) return;
  const fortress = data.fortresses.find((f) => f.id === req.castleId);
  const castle = state.war.castles[req.castleId];
  const tick = state.war.tickCount;
  const finish = (text) => {
    state.war.supportRequest = null;
    if (text) pushLog(state, events, text, true);
  };
  if (!fortress || !castle) { finish(null); return; }
  const joinedCount = req.joinedMemberIds.length;
  if (req.kind === 'attack' && castle.owner === state.playerFaction) {
    finish('지원 요청한 ' + fortress.name + objectParticle(fortress.name) +
      ' 얻었다. 참여한 세력원 ' +
      joinedCount + '명, 명성 +' + req.fameEarned + '.');
    return;
  }
  if (req.kind === 'defense' && castle.owner !== state.playerFaction) {
    finish(fortress.name + ' 지원 요청은 성을 내주며 끝났다. 참여한 세력원 ' +
      joinedCount + '명, 명성 +' + req.fameEarned + '.');
    return;
  }
  if (req.kind === 'defense' && castleTotals(castle).attack <= 0) {
    finish(fortress.name + ' 공격이 물러나 지원 요청이 끝났다. 참여한 세력원 ' +
      joinedCount + '명, 명성 +' + req.fameEarned + '.');
    return;
  }
  if (tick > req.expiresTick) {
    finish(joinedCount > 0
      ? fortress.name + ' 지원 요청이 마감됐다. 참여한 세력원 ' + joinedCount +
        '명, 명성 +' + req.fameEarned + '.'
      : fortress.name + ' 지원 요청이 응답 없이 마감됐다.');
    return;
  }
  if (req.kind === 'attack' &&
      !reachableCastleIds(state, data, state.playerFaction).includes(req.castleId)) {
    return; // 길이 끊긴 동안은 응답이 오지 않고 마감만 기다린다
  }
  const allies = data.members.filter((m) => m.faction === state.playerFaction);
  for (const member of allies) {
    if (req.joinedMemberIds.includes(member.id)) continue;
    const personality = aiPersonalityOf(member);
    const kindBonus = req.kind === 'defense'
      ? (member.personality === 'defensive' || member.personality === 'support'
        ? 1.35 : 0.85)
      : (member.personality === 'aggressive' || member.personality === 'support'
        ? 1.3 : 0.85);
    const chance = Math.max(SUPPORT_RESPONSE_CHANCE * 0.7,
      personality.supportChance * kindBonus);
    if ((rng || Math.random)() >= chance) continue;
    const deployment = aiDeployment(state, data, member.id);
    if (deployment.castleId && deployment.castleId !== req.castleId) {
      // 다른 성을 맡은 AI 유저는 병력을 쪼개지 않는다. 지원·기동·수비형은
      // 먼저 철수해 다음 판단에서 지원 성으로 재배치할 수 있다.
      const redeployChance = member.personality === 'support' ? 0.72
        : member.personality === 'mobile' ? 0.62
          : req.kind === 'defense' && member.personality === 'defensive'
            ? 0.58 : 0.22;
      if ((rng || Math.random)() < redeployChance) {
        aiWithdraw(state, data, member, deployment.castleId, events, quiet, {
          reason: '지원 요청 재배치', tickTime, rng, redeploy: true,
        });
      }
      continue;
    }
    const fraction = aiFraction(req.kind === 'defense'
      ? personality.defenseFraction : personality.attackFraction, rng || Math.random);
    // aiDispatch의 자체 로그·채팅은 끄고 지원 참여 소식으로 대신한다.
    const dispatched = aiDispatch(state, data, member, req.castleId, fraction,
      events, true, { action: 'support', rng, tickTime });
    if (!dispatched) continue;
    const troops = dispatched.troops;
    req.joinedMemberIds.push(member.id);
    const gainedFame = fameGain(state, SUPPORT_FAME_PER_MEMBER);
    req.fameEarned += gainedFame;
    state.fame += gainedFame;
    recordMetaEvent(state, 'fame', gainedFame);
    const saved = state.war.members[member.id];
    if (saved) {
      saved.nextDecisionTick = Math.max(saved.nextDecisionTick, tick + 30);
    }
    pushChat(state, events, aiDisplayName(member), req.kind === 'defense'
      ? fortress.name + ' 수비를 돕겠다. 지금 간다.'
      : pickLine(CHAT_LINES.support, rng));
    pushLog(state, events, '📣 AI 유저 ' + aiDisplayName(member) +
      subjectParticle(member.name) +
      ' 지원 요청에 응해 ' + fortress.name + directionParticle(fortress.name) +
      ' 병력 ' + fmt(troops) +
      '명을 보냈다. 약 ' + (dispatched.arriveTicks * TICK_SECONDS) +
      '초 뒤 도착한다. 명성 +' + gainedFame + '.', true);
    if (!quiet) {
      events.push({
        type: 'banner',
        text: '지원 참여: ' + aiDisplayName(member) + ' · 명성 +' + gainedFame,
      });
    }
  }
  if (req.joinedMemberIds.length >= allies.length) {
    finish(fortress.name + ' 지원 요청에 세력원 전원이 참여했다. 명성 +' +
      req.fameEarned + '.');
  }
}

// 공격받고 있는 내 성 목록, 위급한 순(수비/공격 비율이 낮고 공격 병력이 큰 순).
export function threatenedCastles(state, data) {
  return data.fortresses
    .filter((f) => state.war.castles[f.id].owner === state.playerFaction)
    .map((f) => {
      const castle = state.war.castles[f.id];
      const totals = castleTotals(castle);
      return {
        fortressId: f.id,
        name: f.name,
        attack: totals.attack,
        defense: totals.defense,
        garrison: castle.garrison,
        ratio: totals.attack > 0 ? totals.defense / totals.attack : Infinity,
      };
    })
    .filter((x) => x.attack > 0)
    .sort((a, b) => (a.ratio - b.ratio) || (b.attack - a.attack));
}

export function promoteRank(state, data) {
  const next = RANKS[state.rank + 1];
  if (!next) return { ok: false, error: '이미 주군의 자리에 올랐다.' };
  if (state.fame < next.fameCost) {
    return { ok: false, error: '명성이 ' + fmt(next.fameCost - state.fame) + ' 부족하다.' };
  }
  state.fame -= next.fameCost;
  state.rank += 1;
  observeState(state);
  const events = [];
  pushLog(state, events, '관직이 ' + next.name + '(' + next.hanja + ')' +
    directionParticle(next.name) + ' 올랐다. 깃발이 한 단계 높아졌다.', true);
  const leader = leaderOf(data, state.playerFaction);
  if (leader) {
    pushChat(state, events, aiDisplayName(leader), next.name + '의 자리에 오르다니, 기대가 크다.');
  }
  return { ok: true, rank: next, events };
}

// ---------- AI와 틱 결산 ----------

function weakestAdjacentEnemy(state, data, faction, preferredOwner) {
  const reachable = reachableCastleIds(state, data, faction);
  // v44: 성이 1~2개 남은 세력은 타겟 우선순위를 크게 낮춰 조기 전멸을
  // 늦춘다. 연합 견제(preferredOwner)처럼 명시된 압박은 예외다.
  const ownerCounts = {};
  for (const c of Object.values(state.war.castles)) {
    ownerCounts[c.owner] = (ownerCounts[c.owner] || 0) + 1;
  }
  let best = null;
  let bestScore = Infinity;
  for (const id of reachable) {
    const castle = state.war.castles[id];
    if (castle.owner === faction) continue;
    // 불가침 상대는 타겟 후보에서 뺀다 (내 세력→협정 상대, 협정 상대→내 성).
    if (faction === state.playerFaction &&
        isNonAggressionActive(state, castle.owner)) continue;
    if (castle.owner === state.playerFaction &&
        isNonAggressionActive(state, faction)) continue;
    if (preferredOwner && castle.owner !== preferredOwner) continue;
    if (castle.protectedUntilTick && state.war.tickCount < castle.protectedUntilTick) continue;
    const fortress = data.fortresses.find((f) => f.id === id);
    const weakPenalty = preferredOwner ? 0
      : (ownerCounts[castle.owner] || 0) <= 1 ? 6000
      : (ownerCounts[castle.owner] || 0) <= 2 ? 2500 : 0;
    const score = castleTotals(castle).defense +
      (fortress.tier === 'capital' ? 1500 : 0) + weakPenalty;
    if (score < bestScore) {
      bestScore = score;
      best = id;
    }
  }
  return best;
}

function refreshFactionTarget(state, data, faction, events, quiet) {
  const war = state.war;
  const current = war.factionTargets[faction];
  const currentValid = current && war.castles[current] &&
    war.castles[current].owner !== faction &&
    !(faction === state.playerFaction &&
      isNonAggressionActive(state, war.castles[current].owner)) &&
    !(war.castles[current].owner === state.playerFaction &&
      isNonAggressionActive(state, faction)) &&
    reachableCastleIds(state, data, faction).includes(current);
  // 플레이어가 직접 찍은 타겟은 AI가 덮지 않는다. 단 도달 불가능해지면 다시 정한다.
  if (currentValid && faction === state.playerFaction && war.playerSetTarget &&
      RANKS[state.rank].canSetTarget) return;
  const pressure = war.endgame && war.endgame.pressureFaction &&
    war.tickCount < war.endgame.pressureExpiresTick
    ? war.endgame.pressureFaction : null;
  const pressureTarget = pressure && pressure !== faction
    ? weakestAdjacentEnemy(state, data, faction, pressure) : null;
  if (currentValid && war.tickCount % 90 !== 0 &&
      (!pressureTarget || current === pressureTarget)) return;
  const next = pressureTarget || weakestAdjacentEnemy(state, data, faction);
  if (!next || next === current) {
    if (!next) war.factionTargets[faction] = null;
    return;
  }
  war.factionTargets[faction] = next;
  if (faction === state.playerFaction) war.playerSetTarget = false;
  const fortress = data.fortresses.find((f) => f.id === next);
  const leader = leaderOf(data, faction);
  if (faction === state.playerFaction) {
    pushLog(state, events,
      '세력 타겟이 ' + fortress.name + directionParticle(fortress.name) +
      ' 옮겨졌다. 북소리가 방향을 바꾼다.', true);
    if (!quiet && leader) {
      pushChat(state, events, aiDisplayName(leader),
        pickLine(CHAT_LINES.target)
          .replace('{castle}', fortress.name)
          .replace('{obj}', objectParticle(fortress.name)));
    }
  }
}

// AI 유저도 즉시 합류하지 않는다. 가장 가까운 아군 공급 거점에서 출발해
// 병종별 행군 시간 뒤에 도착하고, 도착 전에는 집결 병력·전투력에 들어가지
// 않는다. 한 명은 한 성만 맡으며 같은 성에 더 보내는 것만 증원으로 친다.
export function aiDispatch(state, data, member, castleId, fraction, events, quiet, options) {
  const opts = options || {};
  const rng = opts.rng || Math.random;
  const saved = aiSaved(state, member);
  const castle = state.war.castles[castleId];
  const fortress = data.fortresses.find((f) => f.id === castleId);
  if (!castle || !fortress) return null;
  const deployment = aiDeployment(state, data, member.id);
  if (deployment.castleId && deployment.castleId !== castleId) return null;
  // 불가침 협정 중에는 상대 AI도, 내 세력원도 협정 상대를 공격하러 가지 않는다.
  if (castle.owner !== member.faction &&
      ((member.faction === state.playerFaction &&
        isNonAggressionActive(state, castle.owner)) ||
       (castle.owner === state.playerFaction &&
        isNonAggressionActive(state, member.faction)))) return null;
  const troops = Math.floor(saved.pool * fraction);
  if (troops < 100) return null;
  const defending = castle.owner === member.faction ||
    pactBetween(state, castle.owner, member.faction);
  const personality = aiPersonalityOf(member);
  // 성향은 판단과 이동으로 드러내고 진형 보정은 기존 균형·기동진만 써서
  // 개인화가 장기 쏠림을 키우지 않게 한다.
  const formation = member.personality === 'mobile' ||
      member.troopType === 'cavalry' ? 'maneuver' : 'balanced';
  const plan = reinforcementPlan(
    state, data, member.faction, castleId, member.troopType, formation);
  if (!plan || plan.ticks < 1) return null;
  saved.pool -= troops;
  const difficultyBonus = difficultyProfile(state).aiPowerMultiplier - 1;
  const effectiveRank = aiEffectiveRank(member, saved);
  const buff = RANKS[effectiveRank].buff + 0.05 +
    (member.faction === state.playerFaction && state.rank >= 6 ? 0.05 : 0) +
    (member.faction === state.playerFaction
      ? difficultyBonus * 0.5
      : castle.owner === state.playerFaction ? difficultyBonus : 0);
  if (!Array.isArray(state.war.aiMarches)) state.war.aiMarches = [];
  const tick = state.war.tickCount;
  const reinforcement = deployment.total > 0;
  const march = {
    id: 'ai-march-' + tick + '-' + member.id + '-' + state.war.aiMarches.length,
    kind: reinforcement ? 'reinforce' : 'march',
    ai: true,
    unitId: null,
    memberId: member.id,
    name: member.name + ' 부대',
    faction: member.faction,
    troops,
    troopType: member.troopType,
    buff,
    baseBuff: buff,
    conditionFactor: 0,
    skill: null,
    stars: 1,
    formation,
    leadership: null,
    targetSize: null,
    from: plan.origin,
    rally: null,
    to: castleId,
    path: plan.path,
    mode: 'express',
    phase: 'march',
    leg: 2,
    legPath: plan.path,
    legStartTick: tick,
    legEndTick: tick + plan.ticks,
    departAtTick: tick,
    rallyDepartAtTick: 0,
    arriveAtTick: tick + plan.ticks,
    ticksPerStep: plan.ticksPerStep,
    rallyWaitTicks: RALLY_WAIT_TICKS,
  };
  state.war.aiMarches.push(march);
  const action = opts.action || (reinforcement ? 'reinforce' : 'dispatch');
  recordAiAction(state, data, member, action, {
    castleId, tickTime: opts.tickTime, reinforcement,
  }, events, quiet);
  if (!quiet && member.faction === state.playerFaction &&
      rng() < personality.chatChance) {
    pushChat(state, events, aiDisplayName(member),
      pickLine(reinforcement ? CHAT_LINES.reinforce : CHAT_LINES.dispatch, rng));
  }
  if (!quiet && (member.faction === state.playerFaction ||
      castleId === state.war.factionTargets[state.playerFaction] ||
      castle.owner === state.playerFaction)) {
    const origin = data.fortresses.find((f) => f.id === plan.origin);
    pushLog(state, events, 'AI 유저 ' + aiDisplayName(member) +
      subjectParticle(member.name) + ' 병력 ' + fmt(troops) + '명을 ' +
      (reinforcement ? '증원으로 ' : '') + '이끌고 ' +
      (origin ? origin.name + objectParticle(origin.name) + ' 떠나 ' : '') +
      fortress.name + (defending ? ' 수성으로 향한다. 약 ' : ' 공략으로 향한다. 약 ') +
      (plan.ticks * TICK_SECONDS) + '초 뒤 도착한다.');
  }
  return {
    troops, march, arriveTicks: plan.ticks, origin: plan.origin,
    reinforcement,
  };
}

// AI 유저 철수: 집결 병력과 같은 성으로 가는 행군을 모두 예비 풀로
// 되돌린다. 병력은 사라지지 않으며 다음 판단에서 재배치할 수 있다.
export function aiWithdraw(state, data, member, castleId, events, quiet, options) {
  const opts = options || {};
  const rng = opts.rng || Math.random;
  const saved = aiSaved(state, member);
  const deployment = aiDeployment(state, data, member.id);
  const targetCastleId = castleId || deployment.castleId;
  if (!targetCastleId || deployment.castleId !== targetCastleId) return null;
  let returned = 0;
  const castle = state.war.castles[targetCastleId];
  if (castle) {
    for (const side of ['attackers', 'defenders']) {
      castle[side] = castle[side].filter((contingent) => {
        if (contingent.memberId !== member.id) return true;
        returned += contingent.troops;
        return false;
      });
    }
  }
  state.war.aiMarches = (state.war.aiMarches || []).filter((march) => {
    if (march.memberId !== member.id || march.to !== targetCastleId) return true;
    returned += march.troops;
    return false;
  });
  if (returned <= 0) return null;
  saved.pool += returned;
  recordAiAction(state, data, member, 'withdraw', {
    castleId: targetCastleId, tickTime: opts.tickTime,
  }, events, quiet);
  const personality = aiPersonalityOf(member);
  saved.nextDecisionTick = state.war.tickCount + (opts.redeploy
    ? 2 + Math.floor(rng() * 5)
    : Math.max(8, Math.floor(personality.decisionTicks[0] * 0.6)));
  const fortress = data.fortresses.find((f) => f.id === targetCastleId);
  const reason = opts.reason || '전열 정비';
  if (!quiet && member.faction === state.playerFaction &&
      rng() < personality.chatChance) {
    pushChat(state, events, aiDisplayName(member),
      pickLine(CHAT_LINES.withdraw, rng));
  }
  if (!quiet && (member.faction === state.playerFaction ||
      targetCastleId === state.war.factionTargets[state.playerFaction] ||
      (castle && castle.owner === state.playerFaction))) {
    pushLog(state, events, 'AI 유저 ' + aiDisplayName(member) +
      subjectParticle(member.name) + ' ' +
      (fortress ? fortress.name : '전장') + '에서 병력 ' + fmt(returned) +
      '명을 철수시켰다. (' + reason + ')');
  }
  return { returned, castleId: targetCastleId, reason };
}

function aiThreatenedCastles(state, data, faction) {
  return data.fortresses
    .filter((f) => {
      if (state.war.castles[f.id].owner !== faction) return false;
      const totals = castleTotals(state.war.castles[f.id]);
      return totals.attack > 0 && totals.defense < totals.attack * 1.3;
    })
    .sort((a, b) => {
      const at = castleTotals(state.war.castles[a.id]);
      const bt = castleTotals(state.war.castles[b.id]);
      return (at.defense / Math.max(1, at.attack)) -
        (bt.defense / Math.max(1, bt.attack)) || bt.attack - at.attack;
    });
}

function aiTick(state, data, events, quiet, rng, tickTime) {
  const war = state.war;
  for (const faction of FACTIONS) refreshFactionTarget(state, data, faction, events, quiet);
  for (const member of data.members) {
    // 멸망한 AI 세력은 부활하지 않는다. 플레이어 세력 동맹은 재기를 돕는다.
    if (member.faction !== state.playerFaction &&
        war.fallenFactions && war.fallenFactions[member.faction]) continue;
    const saved = aiSaved(state, member);
    const personality = aiPersonalityOf(member);
    // AI 병력 회복의 절반은 도시 징병 풀에서 나온다 (플레이어 몫 25%는 남겨 둔다).
    // 전부 풀에 묶으면 영토를 잃은 세력이 회복도 못 해 눈덩이가 굴러간다.
    const regenMultiplier = member.faction === state.playerFaction
      ? 1 + (difficultyProfile(state).aiRegenMultiplier - 1) * 0.5
      : difficultyProfile(state).aiRegenMultiplier;
    // v44: 성이 적은 세력은 병력 회복을 높여 조기 전멸 눈덩이를 늦춘다.
    // (3일 무개입 시뮬레이션에서 약세 세력이 0~1성까지 밀리는 경계 확인)
    const ownedForRegen = ownedCastleIds(state, data, member.faction).length;
    const weakRegenBonus = ownedForRegen <= 3 ? 1.6
      : ownedForRegen <= 5 ? 1.25 : 1;
    const desired = Math.min(member.poolMax - saved.pool,
      member.poolMax * POOL_REGEN_RATE * regenMultiplier * weakRegenBonus);
    if (desired > 0) {
      let drawn = 0;
      const poolShare = desired * 0.5;
      const sources = data.fortresses
        .filter((f) => war.castles[f.id].owner === member.faction)
        .sort((a, b) => war.castles[b.id].recruitPool - war.castles[a.id].recruitPool);
      for (const f of sources) {
        if (drawn >= poolShare) break;
        const castle = war.castles[f.id];
        const usable = Math.max(0, castle.recruitPool - poolMaxFor(f) * 0.25);
        const take = Math.min(usable, poolShare - drawn);
        castle.recruitPool -= take;
        drawn += take;
      }
      saved.pool += desired * 0.5 + drawn;
    }
    if (war.tickCount < saved.nextDecisionTick) continue;
    saved.nextDecisionTick = war.tickCount + personality.decisionTicks[0] +
      Math.floor(rng() * (personality.decisionTicks[1] -
        personality.decisionTicks[0] + 1));
    const threatened = aiThreatenedCastles(state, data, member.faction);
    const deployment = aiDeployment(state, data, member.id);
    const target = war.factionTargets[member.faction];
    const support = member.faction === state.playerFaction
      ? war.supportRequest : null;

    if (deployment.castleId) {
      const castleId = deployment.castleId;
      const castle = war.castles[castleId];
      const totals = castleTotals(castle);
      const side = deployment.contingents.length > 0
        ? deployment.contingents[0].side : null;
      const urgentThreat = threatened.find((f) => f.id !== castleId &&
        castleTotals(war.castles[f.id]).defense <
          castleTotals(war.castles[f.id]).attack * 0.85);
      let withdrawReason = '';
      if (deployment.contingents.length === 0) {
        // 행군 목적지가 이미 안전해졌거나 협정 상대가 되면 회군한다.
        const destinationSafe = castle.owner === member.faction &&
          totals.attack <= 0;
        const pactTarget = castle.owner !== member.faction &&
          pactBetween(state, castle.owner, member.faction);
        if (destinationSafe || pactTarget) withdrawReason = '목적지 상황 종료';
      } else if (side === 'attackers' && totals.defense > 0) {
        const odds = totals.attack / Math.max(1, totals.defense);
        let threshold = personality.retreatRatio;
        // 플레이어가 직접 찍은 타겟과 지원 요청 성은 쉽게 접지 않는다.
        if (member.faction === state.playerFaction && war.playerSetTarget &&
            castleId === target) threshold = Math.min(threshold, 0.3);
        if (support && support.castleId === castleId) {
          threshold = Math.min(threshold, 0.35);
        }
        if (odds < threshold && rng() < 0.78) {
          withdrawReason = '불리한 공성전';
        }
      }
      if (!withdrawReason && urgentThreat &&
          ['defensive', 'support', 'mobile'].includes(member.personality) &&
          !(support && support.castleId === castleId) &&
          rng() < (member.personality === 'defensive' ? 0.72 : 0.52)) {
        withdrawReason = '아군 성 긴급 수비 재배치';
      }
      if (!withdrawReason && target && castleId !== target &&
          side === 'attackers' &&
          ['support', 'aggressive'].includes(member.personality) &&
          reachableCastleIds(state, data, member.faction).includes(target) &&
          totals.attack < totals.defense * 0.85 && rng() < 0.42) {
        withdrawReason = '세력 타겟 합류 재배치';
      }
      if (withdrawReason) {
        aiWithdraw(state, data, member, castleId, events, quiet, {
          reason: withdrawReason, tickTime, rng,
          redeploy: Boolean(urgentThreat || target),
        });
        continue;
      }
      // 같은 성에 머물면 성향에 따라 증원을 보낸다. 이미 우세한 전투에는
      // 지원형만 조금 보태고, 나머지는 예비 병력을 아낀다.
      const battleActive = totals.attack > 0;
      const ownSideTroops = side === 'attackers' ? totals.attack : totals.defense;
      const enemyTroops = side === 'attackers' ? totals.defense : totals.attack;
      const needsHelp = battleActive &&
        ownSideTroops < enemyTroops * 1.25;
      // 지원형은 이미 우세한 전투에도 조금 보탠다(주석과 코드 일치, v44).
      // 단 압도적 우세(1.6배 이상)에서는 예비 병력을 아낀다.
      const supportTopUp = member.personality === 'support' && battleActive &&
        ownSideTroops < enemyTroops * 1.6;
      if (saved.pool >= 180 && (needsHelp || supportTopUp ||
          castleId === target ||
          (support && support.castleId === castleId)) &&
          rng() < personality.reinforceChance) {
        const baseFraction = castle.owner === member.faction
          ? personality.defenseFraction : personality.attackFraction;
        aiDispatch(state, data, member, castleId,
          aiFraction(baseFraction, rng) * 0.45, events, quiet,
          { rng, tickTime });
      }
      continue;
    }

    const ownedCount = ownedCastleIds(state, data, member.faction).length;
    const threatenedCastle = threatened[0];
    if (threatenedCastle) {
      // 성이 적을수록 남은 성을 지키는 쪽으로 기울어 전멸 쏠림을 늦춘다.
      const defendChance = Math.min(0.96, personality.defendChance *
        (ownedCount <= 3 ? 1.35 : ownedCount <= 5 ? 1.12 : 1));
      if (rng() < defendChance) {
        aiDispatch(state, data, member, threatenedCastle.id,
          aiFraction(personality.defenseFraction, rng), events, quiet,
          { rng, tickTime });
        continue;
      }
    }
    if (target && reachableCastleIds(state, data, member.faction).includes(target)) {
      const targetCastle = war.castles[target];
      const targetOwnerCount = ownedCastleIds(state, data, targetCastle.owner).length;
      // v44: 3일 무개입 시뮬레이션에서 도겸·마등이 1~3성까지 밀려
      // 약세 보호 기준을 2성 이하에서 3성 이하로 넓혔다.
      const weakTarget = targetOwnerCount <= 3 && ownedCount >= 8;
      const targetChance = personality.targetChance * (weakTarget ? 0.45 : 1);
      if (!(targetCastle && targetCastle.owner === state.playerFaction &&
          isNonAggressionActive(state, member.faction)) &&
          rng() < targetChance) {
        // 타겟이 이미 크게 우세하면 공격·기동형은 옆 전선을 새로 연다.
        // 다만 이미 약해진 세력의 마지막 성들을 한꺼번에 노리지는 않는다.
        const totals = castleTotals(targetCastle);
        const crowded = totals.attack > totals.defense * 1.9;
        let secondary = crowded &&
          ['aggressive', 'mobile'].includes(member.personality)
          ? weakestAdjacentEnemy(state, data, member.faction) : null;
        if (secondary && ownedCount >= 8 &&
            ownedCastleIds(state, data, war.castles[secondary].owner).length <= 2) {
          secondary = null;
        }
        aiDispatch(state, data, member,
          secondary && secondary !== target ? secondary : target,
          aiFraction(personality.attackFraction, rng) * (weakTarget ? 0.7 : 1),
          events, quiet, { rng, tickTime });
        continue;
      }
    }
    // 타겟이 없거나 닿지 않으면 공격·기동형만 스스로 약한 이웃 성을 노린다.
    if (['aggressive', 'mobile'].includes(member.personality) && rng() < 0.34) {
      const secondary = weakestAdjacentEnemy(state, data, member.faction);
      if (secondary && !(ownedCount >= 8 &&
          ownedCastleIds(state, data, war.castles[secondary].owner).length <= 2)) {
        aiDispatch(state, data, member, secondary,
          aiFraction(personality.attackFraction, rng), events, quiet,
          { rng, tickTime });
      }
    }
  }
}

// 피해량을 병력 비율대로 나눠 적용하고, 쓰러진 부대 이름을 돌려준다.
function applyDamage(contingents, damage) {
  const total = contingents.reduce((sum, c) => sum + c.troops, 0);
  const fallen = [];
  if (total <= 0 || damage <= 0) return fallen;
  for (const c of contingents) {
    const share = Math.round(damage * (c.troops / total));
    c.troops = Math.max(0, c.troops - share);
    if (c.troops <= 0) fallen.push(c);
  }
  return fallen;
}

// 세력이 성을 모두 잃으면 전체 공지(배너+세력 채팅+로그)를 낸다.
// AI 세력은 잔존 부대가 흩어지고 부활하지 않는다. 플레이어 세력은
// 병사를 다시 모아 본거지부터 되찾는 재기가 가능하다.
function announceFactionFall(state, data, faction, events, quiet) {
  if (!state.war.fallenFactions) state.war.fallenFactions = {};
  if (state.war.fallenFactions[faction]) return;
  state.war.fallenFactions[faction] = true;
  const name = factionName(faction);
  const isPlayer = faction === state.playerFaction;
  if (!isPlayer) {
    for (const f of data.fortresses) {
      const c = state.war.castles[f.id];
      c.attackers = c.attackers.filter((x) => x.faction !== faction);
      c.defenders = c.defenders.filter((x) => x.faction !== faction);
    }
    state.war.aiMarches = (state.war.aiMarches || [])
      .filter((m) => m.faction !== faction);
    state.war.factionTargets[faction] = null;
    for (const member of data.members) {
      if (member.faction === faction && state.war.members[member.id]) {
        state.war.members[member.id].pool = 0;
      }
    }
  }
  pushLog(state, events, '📣 천하 공지: ' + name + '군이 성을 모두 잃고 멸망했다.' +
    (isPlayer
      ? ' 그러나 흩어진 병사를 다시 모아 본거지부터 되찾을 수 있다.'
      : ' 잔존 부대는 흩어졌고 다시 일어나지 않는다.'), true);
  pushChat(state, events, '전령',
    name + '군이 멸망했다. 천하의 판도가 다시 짜인다.');
  if (!quiet) {
    events.push({ type: 'banner',
      text: '📣 ' + name + '군 멸망! 성을 모두 잃었다.' });
    events.push({ type: 'sound', name: isPlayer ? 'defeat' : 'victory' });
  }
}

// ---------- 천하통일 엔드게임 ----------

export function factionCastleCounts(state, data) {
  const counts = {};
  for (const faction of FACTIONS) counts[faction] = 0;
  for (const f of data.fortresses) {
    const owner = state.war.castles[f.id] && state.war.castles[f.id].owner;
    if (counts[owner] !== undefined) counts[owner] += 1;
  }
  return counts;
}

export function dominantFaction(state, data) {
  const counts = factionCastleCounts(state, data);
  let faction = null;
  let castles = -1;
  for (const f of FACTIONS) {
    if (counts[f] > castles) { faction = f; castles = counts[f]; }
  }
  return { faction, castles, total: data.fortresses.length, counts };
}

function ensureEndgame(state) {
  if (!state.war.endgame || typeof state.war.endgame !== 'object') {
    state.war.endgame = emptyEndgame();
  }
  return state.war.endgame;
}

export function endgameStatus(state, data) {
  const dominant = dominantFaction(state, data);
  const endgame = ensureEndgame(state);
  const pressureActive = Boolean(endgame.pressureFaction &&
    state.war.tickCount < endgame.pressureExpiresTick);
  const playerCastles = dominant.counts[state.playerFaction] || 0;
  return {
    ...dominant,
    endgame,
    playerCastles,
    remainingCastles: Math.max(0, dominant.total - playerCastles),
    // 선두 세력이 연합 견제(35성)까지 몇 성 남았는지. 이미 넘었으면 0.
    pressureIn: Math.max(0, DOMINANCE_CASTLES - dominant.castles),
    aliveFactions: FACTIONS.filter((f) => dominant.counts[f] > 0).length,
    pressureActive,
    pressureRemainingTicks: pressureActive
      ? endgame.pressureExpiresTick - state.war.tickCount : 0,
    campaign: state.campaign || { number: 1, challengeLevel: 0 },
  };
}

function updateUnificationHistoryChoice(state, choice) {
  const history = state.meta && state.meta.unificationHistory;
  if (!Array.isArray(history) || !history.length) return;
  const last = history[history.length - 1];
  if (last.campaign === (state.campaign && state.campaign.number || 1)) {
    last.choice = choice;
  }
}

function markUnification(state, data, winner, events, quiet) {
  const endgame = ensureEndgame(state);
  if (endgame.winner === winner &&
      ['pending', 'ruling', 'resistance'].includes(endgame.status)) {
    return false;
  }
  const isPlayer = winner === state.playerFaction;
  const campaignNumber = state.campaign && state.campaign.number || 1;
  // 통일 보상은 캠페인당 1회만: 성을 잃었다 재통일해도 다시 지급하지 않는다.
  const alreadyRewarded =
    endgame.unificationRewardCampaign === campaignNumber;
  endgame.status = 'pending';
  endgame.winner = winner;
  endgame.achievedTick = state.war.tickCount;
  endgame.rewardClaimed = alreadyRewarded;
  endgame.choice = '';
  endgame.pressureFaction = null;
  endgame.pressureExpiresTick = 0;
  endgame.pressureRewardClaimed = false;
  endgame.lastDividendTick = state.war.tickCount;
  state.war.unified = isPlayer;
  if (!state.meta) state.meta = { unificationHistory: [] };
  if (!Array.isArray(state.meta.unificationHistory)) {
    state.meta.unificationHistory = [];
  }
  const alreadyRecorded = state.meta.unificationHistory.some(
    (h) => h.campaign === campaignNumber && h.faction === winner);
  if (!alreadyRecorded) {
    state.meta.unificationHistory.push({
      campaign: campaignNumber,
      faction: winner,
      factionName: factionName(winner),
      challengeLevel: state.campaign && state.campaign.challengeLevel || 0,
      tick: state.war.tickCount,
      endedAt: Date.now(),
      choice: '',
    });
    state.meta.unificationHistory = state.meta.unificationHistory.slice(-20);
  }
  let rewardText = '';
  if (isPlayer && alreadyRewarded) {
    rewardText = ' 통일 보상은 이번 판에서 이미 받았다.';
  }
  if (isPlayer && !alreadyRewarded) {
    const fame = fameGain(state, 5000);
    state.fame += fame;
    state.gold += 50000;
    state.grain += 10000;
    state.gems = (state.gems || 0) + 100;
    endgame.rewardClaimed = true;
    endgame.unificationRewardCampaign = campaignNumber;
    rewardText = ' 통일 보상 금 50,000·군량 10,000·명성 ' + fmt(fame) +
      '·보석 100을 받았다.';
    recordMetaEvent(state, 'unification', 1);
    if ((state.campaign && state.campaign.challengeLevel || 0) > 0) {
      recordMetaEvent(state, 'challengeClear', 1);
    }
  }
  pushLog(state, events, '👑 천하통일! ' + factionName(winner) +
    '군이 성 ' + data.fortresses.length + '곳을 모두 차지했다.' + rewardText +
    ' 이제 계속 통치할지, 새 판을 시작할지 고를 수 있다.', true);
  pushChat(state, events, '전령', factionName(winner) +
    '군이 천하를 통일했다. 성문마다 같은 깃발이 올랐다.');
  if (!quiet) {
    events.push({ type: 'banner', text: '👑 천하통일! ' +
      factionName(winner) + '군이 전 성을 차지했다.' });
    events.push({ type: 'celebrate' });
    events.push({ type: 'sound', name: isPlayer ? 'victory' : 'defeat' });
    events.push({ type: 'endgame', winner });
  }
  return true;
}

function startPressure(state, data, leader, events, quiet) {
  const endgame = ensureEndgame(state);
  endgame.pressureFaction = leader;
  endgame.pressureStartedTick = state.war.tickCount;
  endgame.pressureExpiresTick = state.war.tickCount + PRESSURE_DURATION_TICKS;
  endgame.pressureRewardClaimed = false;
  const leaderCount = factionCastleCounts(state, data)[leader];
  const isPlayerLeader = leader === state.playerFaction;
  pushLog(state, events, '⚔ 연합 견제: ' + factionName(leader) + '군이 성 ' +
    leaderCount + '곳으로 천하통일에 다가섰다. 다른 세력들이 약한 국경 성을 노린다.' +
    (isPlayerLeader
      ? ' 불가침 세력은 약속을 지키지만, 나머지는 국경을 압박한다.'
      : ' 선두 세력에게서 성을 빼앗으면 견제 보상을 받는다.'), true);
  pushChat(state, events, '전령', factionName(leader) +
    '군의 기세가 천하를 덮고 있다. 연합 견제가 시작됐다.');
  if (!quiet) {
    events.push({ type: 'banner', text: '⚔ 연합 견제! ' + factionName(leader) +
      '군 ' + leaderCount + '/' + data.fortresses.length + '성' });
    events.push({ type: 'sound', name: 'alert' });
  }
  for (const faction of FACTIONS) {
    if (faction === leader) continue;
    if (faction === state.playerFaction && state.war.playerSetTarget &&
        RANKS[state.rank].canSetTarget) continue;
    const target = weakestAdjacentEnemy(state, data, faction, leader);
    if (target) state.war.factionTargets[faction] = target;
  }
}

// 계속 저항 소프트락 방지: 성이 없고 병력이 거의 없으면 의병이 모여
// 최소 병력을 채운다. 반복 파밍을 막기 위해 30분 간격을 둔다.
export function ensureResistanceAid(state, data, events, quiet) {
  const endgame = ensureEndgame(state);
  if (endgame.status !== 'resistance' ||
      endgame.winner === state.playerFaction) return 0;
  if (ownedCastleIds(state, data, state.playerFaction).length > 0) return 0;
  const total = playerTroopTotals(state, data).total;
  if (total >= 300) return 0;
  const tick = state.war.tickCount || 0;
  if (tick - endgame.resistanceAidTick < 360) return 0;
  const aid = 800 - total;
  addTroopsWithReserve(state, aid);
  endgame.resistanceAidTick = tick;
  if (events) {
    pushLog(state, events, '⚔ 흩어졌던 의병 ' + fmt(aid) +
      '명이 다시 모였다. 본거지부터 되찾아 보자.', true);
    if (!quiet) {
      events.push({ type: 'banner', text: '⚔ 의병 ' + fmt(aid) + '명 집결!' });
    }
  }
  return aid;
}

export function updateEndgame(state, data, events, quiet) {
  const endgame = ensureEndgame(state);
  const dominant = dominantFaction(state, data);
  if (dominant.castles >= dominant.total) {
    markUnification(state, data, dominant.faction, events, quiet);
  } else if (['pending', 'ruling', 'resistance'].includes(endgame.status) &&
      endgame.winner) {
    const winnerCount = dominant.counts[endgame.winner] || 0;
    if (winnerCount < dominant.total) {
      const wasPlayer = endgame.winner === state.playerFaction;
      endgame.status = 'none';
      endgame.winner = null;
      // rewardClaimed·unificationRewardCampaign은 유지해 재통일 보상 파밍을 막는다.
      endgame.choice = '';
      if (wasPlayer) state.war.unified = false;
      pushLog(state, events, '통일 질서가 흔들린다. 성이 다시 갈라져 천하 쟁탈이 이어진다.', true);
      if (!quiet) events.push({ type: 'banner', text: '⚔ 통일 질서가 흔들린다. 쟁탈이 다시 시작됐다.' });
    }
  }

  if (dominant.castles >= DOMINANCE_CASTLES &&
      dominant.castles < dominant.total) {
    if (endgame.pressureFaction === dominant.faction &&
        state.war.tickCount >= endgame.pressureExpiresTick) {
      endgame.pressureFaction = null;
      endgame.pressureExpiresTick = 0;
      endgame.pressureCooldownUntilTick =
        state.war.tickCount + PRESSURE_COOLDOWN_TICKS;
      pushLog(state, events, '연합 견제가 일단락됐다. 선두 세력이 여전히 강하면 다시 연합이 모인다.', true);
    } else if (!endgame.pressureFaction &&
        state.war.tickCount >= endgame.pressureCooldownUntilTick) {
      startPressure(state, data, dominant.faction, events, quiet);
    }
  } else if (endgame.pressureFaction &&
      (dominant.castles < DOMINANCE_CASTLES - 3 ||
        dominant.faction !== endgame.pressureFaction)) {
    endgame.pressureFaction = null;
    endgame.pressureExpiresTick = 0;
    endgame.pressureCooldownUntilTick =
      state.war.tickCount + PRESSURE_COOLDOWN_TICKS;
    pushLog(state, events, '선두 세력의 기세가 꺾여 연합 견제가 풀렸다.', true);
  }

  if (endgame.status === 'ruling' &&
      endgame.winner === state.playerFaction &&
      dominant.counts[state.playerFaction] >= dominant.total &&
      state.war.tickCount - endgame.lastDividendTick >= 1440) {
    endgame.lastDividendTick = state.war.tickCount;
    state.gold += 5000;
    state.grain += 2000;
    state.gems = (state.gems || 0) + 5;
    pushLog(state, events, '👑 통일 배당: 금 5,000·군량 2,000·보석 5를 받았다.', true);
    if (!quiet) {
      events.push({ type: 'banner', text: '👑 통일 배당 금 5,000·군량 2,000·보석 5' });
    }
  }
  ensureResistanceAid(state, data, events, quiet);
}

// 새 판: 계정 성장(군주·장수 도감·장비·보석·기록·특성)은 영구 유지하고,
// 판 성장(지도·병력·금·군량·관직·명성·장수 등용)은 초기화한다. 시설은
// 절반 계승한다. 세력을 바꿀 수 있고, 도감 장수 중 계승 장수 2명까지
// 처음부터 데려간다(나머지는 재등용). options: { faction, legacyIds }
function startNewCampaign(state, data, now, challengeDelta, choice, options) {
  const opts = options && typeof options === 'object' ? options : {};
  const previous = state.campaign || { number: 1, challengeLevel: 0 };
  updateUnificationHistoryChoice(state, choice);
  // 도감 동기화: 지금 등용 중인 장수의 성장치를 도감에 남긴다.
  if (!state.account || typeof state.account !== 'object') {
    state.account = { generals: {} };
  }
  if (!state.account.generals) state.account.generals = {};
  for (const record of [state.general, ...(state.roster || [])]) {
    if (record && record.id) {
      state.account.generals[record.id] = JSON.parse(JSON.stringify(record));
    }
  }
  const faction = FACTION_INFO[opts.faction] ? opts.faction : state.playerFaction;
  state.playerFaction = faction;
  const home = FACTION_INFO[faction].home;
  const startData = data.generals.find(
    (g) => g.unlock === 'start' && g.faction === faction) || data.generals[0];
  const recordFromAccount = (g) => {
    const collected = state.account.generals[g.id];
    if (collected) return JSON.parse(JSON.stringify(collected));
    return {
      id: g.id,
      stats: { force: g.stats.force, wits: g.stats.wits, leadership: g.stats.leadership },
      proficiency: { force: 0, wits: 0, leadership: 0 },
      troopType: g.troopType, copies: 1, stars: 1,
    };
  };
  state.general = recordFromAccount(startData);
  state.account.generals[startData.id] =
    JSON.parse(JSON.stringify(state.general));
  const legacyIds = (Array.isArray(opts.legacyIds) ? opts.legacyIds : [])
    .filter((id, index, list) => id !== startData.id &&
      list.indexOf(id) === index && state.account.generals[id] &&
      data.generals.some((g) => g.id === id))
    .slice(0, 2);
  state.roster = legacyIds.map((id) =>
    JSON.parse(JSON.stringify(state.account.generals[id])));
  state.campaign = {
    number: Math.max(1, Math.floor(previous.number || 1)) + 1,
    challengeLevel: Math.max(0, Math.min(MAX_CHALLENGE_LEVEL,
      Math.floor(previous.challengeLevel || 0) + challengeDelta)),
    startedAt: now || Date.now(),
  };
  // 판 성장 초기화 (시설만 절반 계승)
  state.gold = 6000;
  state.grain = 1800;
  state.fame = 0;
  state.rank = 0;
  state.troops = 700;
  state.reserveTroops = 0;
  const facilities = state.facilities || {};
  state.facilities = {
    market: Math.max(1, Math.round((facilities.market || 1) / 2)),
    farm: Math.max(1, Math.round((facilities.farm || 1) / 2)),
    barracks: Math.max(1, Math.round((facilities.barracks || 1) / 2)),
    wall: Math.max(1, Math.round((facilities.wall || 1) / 2)),
  };
  state.training = null;
  state.winStreak = 0;
  state.pendingOffline = null;
  state.strategyActionCooldownUntilTick = 0;
  if (state.uxProgress) {
    state.uxProgress.recruited = false;
    state.uxProgress.dispatched = false;
    state.uxProgress.targetSelected = false;
  }
  state.recruitTick = { tick: -1, amount: 0 };
  delete state.lastRecruitTick;
  state.baseCastleId = home;
  state.baseMoveCooldownUntilTick = 0;
  delete state.baseMoveCooldownUntil;
  state.recruitCastleId = null;
  // 부대 재편성: 주장수 + 계승 장수. 병력은 시작 병력 700명에서 파견한다.
  const unitGenerals = [
    { key: 'main', record: state.general },
    ...state.roster.map((record) => ({ key: record.id, record })),
  ];
  state.units = unitGenerals.map(({ key, record }, index) => Object.assign({
    id: 'unit-' + (index + 1),
    generalKey: key,
    troopType: record.troopType || 'infantry',
    size: 300,
    formation: 'balanced',
    station: home,
    retrainingUntilTick: 0,
  }, newUnitCondition()));
  // 이번 판에 없는 장수 장비는 해제한다(장비 자체는 계정에 남는다).
  const campaignOwners = new Set([
    'character', 'main', ...state.roster.map((r) => r.id),
  ]);
  for (const item of state.equipment || []) {
    if (item.equippedBy && !campaignOwners.has(item.equippedBy)) {
      item.equipped = false;
      item.equippedBy = null;
    }
  }
  state.war = createWarState(data, now || Date.now());
  ensureWeeklyEvent(state, data, now || Date.now());
  observeState(state);
  const legacyNames = state.roster.map((record) => {
    const g = data.generals.find((x) => x.id === record.id);
    return g ? g.name : record.id;
  });
  const events = [];
  pushLog(state, events, '새 판 ' + state.campaign.number + '번째 천하 쟁탈이 ' +
    factionName(faction) + '군으로 시작됐다. 도전 단계 ' +
    state.campaign.challengeLevel +
    ' · 군주·도감·장비·보석은 계승되고 병력·금·군량·관직·명성은 초기화됐다.' +
    (legacyNames.length > 0
      ? ' 계승 장수 ' + legacyNames.join('·') + subjectParticle(legacyNames[legacyNames.length - 1]) +
        ' 처음부터 함께한다.'
      : ' 나머지 장수는 도감에서 재등용할 수 있다.'), true);
  events.push({ type: 'banner', text: '🏯 ' + state.campaign.number +
    '번째 판 시작 · ' + factionName(faction) + '군 · 도전 단계 ' +
    state.campaign.challengeLevel });
  events.push({ type: 'celebrate' });
  return {
    ok: true, choice, campaign: state.campaign, faction,
    legacyIds, events,
  };
}

export function chooseEndgame(state, data, choice, now, options) {
  const endgame = ensureEndgame(state);
  if (!['pending', 'ruling', 'resistance'].includes(endgame.status) ||
      !endgame.winner) {
    return { ok: false, error: '아직 천하통일 선택지가 열리지 않았다.' };
  }
  const isPlayerWinner = endgame.winner === state.playerFaction;
  if (choice === 'continue') {
    endgame.status = isPlayerWinner ? 'ruling' : 'resistance';
    endgame.choice = 'continue';
    updateUnificationHistoryChoice(state, 'continue');
    const events = [];
    pushLog(state, events, isPlayerWinner
      ? '계속 통치를 택했다. 2시간마다 통일 배당을 받고, 기록에서 언제든 새 판을 시작할 수 있다.'
      : '계속 저항을 택했다. 흩어진 병사를 모아 본거지부터 되찾아 보자.', true);
    if (!isPlayerWinner) ensureResistanceAid(state, data, events, false);
    events.push({ type: 'banner', text: isPlayerWinner
      ? '👑 계속 통치 · 2시간마다 통일 배당' : '⚔ 계속 저항 · 본거지부터 되찾자' });
    return { ok: true, choice, events };
  }
  if (choice === 'new-campaign') {
    return startNewCampaign(state, data, now, 0, choice, options);
  }
  if (choice === 'challenge') {
    if (isPlayerWinner &&
        (state.campaign && state.campaign.challengeLevel || 0) >=
          MAX_CHALLENGE_LEVEL) {
      return { ok: false, error: '이미 최고 도전 단계다. 새 판으로 다시 시작하자.' };
    }
    return startNewCampaign(state, data, now, isPlayerWinner ? 1 : -1, choice, options);
  }
  return { ok: false, error: '알 수 없는 선택이다.' };
}


// 협정 관계 판정: 외교 협정은 플레이어와 AI 세력 사이에만 있다.
// 동맹/휴전 상대는 내 성을 공격하지 않고 수성에 합류하며,
// 점령 뒤에도 협정 상대끼리는 같은 성에서 계속 싸우지 않는다.
function pactBetween(state, a, b) {
  if (a === b) return true;
  if (a === state.playerFaction) return Boolean(activePactWith(state, b));
  if (b === state.playerFaction) return Boolean(activePactWith(state, a));
  return false;
}

function captureCastle(state, data, fortress, castle, events, quiet, tickTime) {
  const byFaction = {};
  for (const c of castle.attackers) {
    byFaction[c.faction] = (byFaction[c.faction] || 0) + c.troops;
  }
  const winner = Object.keys(byFaction).sort((a, b) => byFaction[b] - byFaction[a])[0];
  const previousOwner = castle.owner;
  castle.owner = winner;
  // 성을 잃으면 그 성 징병 대기열은 소멸한다(낸 금은 돌아오지 않는다).
  if ((castle.recruitQueue || 0) > 0) {
    if (previousOwner === state.playerFaction) {
      pushLog(state, events, fortress.name + ' 징병 대기열 ' +
        fmt(castle.recruitQueue) + '명이 성을 잃어 흩어졌다.', true);
    }
    castle.recruitQueue = 0;
  }
  castle.recruitPool = Math.floor((castle.recruitPool || 0) * 0.5);
  castle.stance = defaultCastleStance(fortress);
  // 점령하면 성벽은 절반으로 깎인다(재투자 싱크 + 역공 부담 완화).
  castle.wallLevel = Math.ceil(wallLevelOf(castle) / 2);
  castle.garrison = Math.floor(garrisonMaxFor(fortress, castle) * 0.4);
  castle.protectedUntilTick = state.war.tickCount + 120;
  const remainingAttackers = [];
  for (const c of castle.attackers) {
    // 승자와 협정 관계인 공격군은 점령 직후 수성 측으로 합류한다.
    // 다자 전투에서 동맹끼리 성을 두고 계속 싸우는 일을 막는다.
    if (c.faction === winner || pactBetween(state, winner, c.faction)) {
      castle.defenders.push(c);
    } else remainingAttackers.push(c);
  }
  castle.attackers = remainingAttackers;
  // 옛 소유자 편에서 지키던 협정 세력 부대는 승자와 싸우지 않고 물러난다.
  castle.defenders = castle.defenders.filter((c) => {
    if (c.faction === winner || !pactBetween(state, winner, c.faction)) return true;
    if (state.war.members[c.memberId]) {
      state.war.members[c.memberId].pool += c.troops;
    }
    return false;
  });
  const playerPresent = castle.defenders.some(isPlayerContingent);
  if (winner === state.playerFaction) {
    for (const c of castle.defenders) {
      if (String(c.memberId).startsWith('unit:')) {
        setUnitStation(state, String(c.memberId).slice(5), fortress.id);
      }
    }
  }
  pushLog(state, events,
    fortress.name + '의 성문이 열렸다. ' + factionName(winner) +
    '군 깃발이 성루에 올랐다. ' + factionName(previousOwner) + '군 수비대는 흩어졌다.', true);
  castle.history = (castle.history || []).concat(
    [factionName(winner) + '군이 ' + factionName(previousOwner) + '군에게서 점령']).slice(-5);
  for (const contingent of castle.defenders) {
    const member = memberById(data, contingent.memberId);
    if (member && (contingent.faction === winner ||
        pactBetween(state, winner, contingent.faction))) {
      recordAiAction(state, data, member, 'capture', {
        castleId: fortress.id, tickTime,
      }, events, quiet);
    }
  }
  const captureBattle = castle.battle;
  castle.battle = emptyBattleContribution();
  castle._captureBattle = captureBattle;
  if (state.war.fallenFactions && state.war.fallenFactions[winner]) {
    delete state.war.fallenFactions[winner];
    pushLog(state, events, factionName(winner) +
      '군이 성을 되찾아 다시 일어섰다.', true);
  }
  if (previousOwner !== winner &&
      ownedCastleIds(state, data, previousOwner).length === 0) {
    announceFactionFall(state, data, previousOwner, events, quiet);
  }
  if (!quiet && winner === state.playerFaction) {
    const leader = leaderOf(data, winner);
    if (leader) {
      pushChat(state, events, aiDisplayName(leader),
        fortress.name + objectParticle(fortress.name) + ' 얻었다. ' +
        pickLine(CHAT_LINES.capture));
    }
    const cheer = randomAllyChat(state, data, CHAT_LINES.capture);
    if (cheer && Math.random() < 0.6) pushChat(state, events, cheer.who, cheer.text);
  }
  if (!quiet && previousOwner === state.playerFaction) {
    const leader = leaderOf(data, previousOwner);
    if (leader) {
      pushChat(state, events, aiDisplayName(leader),
        fortress.name + objectParticle(fortress.name) + ' 내줬다. ' +
        pickLine(CHAT_LINES.loss));
    }
  }
  if (winner === state.playerFaction) {
    // 점령에 참여한 내 부대는 사기 상승, 군주는 공훈도 얻는다.
    applyVictoryToContingents(state, castle.defenders);
    awardCharacterMerit(state, events, castle.defenders,
      CAPTURE_MERIT_BY_TIER[fortress.tier] || 40, fortress.name + ' 점령', quiet);
    if (playerPresent) state.winStreak = Math.min(99, (state.winStreak || 0) + 1);
    const lootGrainByTier = { small: 500, medium: 800, large: 1200, capital: 2000 };
    const bonusCastle = playerPresent && isBonusCastle(state, fortress.id);
    const joined = playerPresent ? supportJoinedCount(state, fortress.id) : 0;
    // 직접 참여하지 않은 세력 점령은 작은 몫만 받는다. AI끼리 성이
    // 오가는 것만으로 금이 무한히 쌓이지 않게 하기 위해서다.
    // 기여율 비례: 전투 피해 기여가 기준이고, 전투 없이 점령한 경우만
    // 잔존 병력 비율로 본다. 하한 20%라 막차 태그도 몫은 받되 전액은 아니다.
    const battle = castle._captureBattle || castle.battle || emptyBattleContribution();
    const winnerTroops = castle.defenders
      .filter((c) => c.faction === winner)
      .reduce((sum, c) => sum + c.troops, 0);
    const playerTroops = castle.defenders.filter(isPlayerContingent)
      .reduce((sum, c) => sum + c.troops, 0);
    const captureShare = battle.atkTotal > 0
      ? battle.atkPlayer / battle.atkTotal
      : (winnerTroops > 0 ? playerTroops / winnerTroops : 0);
    delete castle._captureBattle;
    const shareFactor = playerPresent
      ? contributionShareFactor(captureShare) : 0;
    const rewardFactor = playerPresent
      ? warRewardMultiplier(state, castle.defenders) * (bonusCastle ? 1.25 : 1) *
        difficultyProfile(state).warRewardMultiplier * shareFactor
      : 0.005;
    const goldMult = playerPresent ? traitEffects(state).warGoldMultiplier : 1;
    const gold = Math.floor(fortress.reward.gold * rewardFactor * goldMult) + joined * 100;
    const grain = Math.floor((lootGrainByTier[fortress.tier] || 500) *
      rewardFactor);
    let fame = playerPresent
      ? Math.floor(fortress.reward.fame * rewardFactor) + joined * 10
      : Math.floor(fortress.reward.fame * 0.005);
    if (state.rank >= RANKS.length - 1) fame = Math.floor(fame * 1.2); // 주군 특전
    fame = fameGain(state, fame); // 군주 지력 보정
    state.gold += gold;
    state.grain += grain;
    state.fame += fame;
    if (playerPresent) {
      state.record.captures = (state.record.captures || 0) + 1;
    }
    // 일일·주간 임무는 '아군 세력 점령'이라 세력 점령을 세지만,
    // 시즌·업적·누적 기록은 내 부대 참여 점령만 센다.
    recordMission(state, 'capture', 1, tickTime || Date.now(),
      { skipMeta: !playerPresent, segment: Boolean(tickTime) });
    recordMetaEvent(state, 'fame', fame, {
      castles: ownedCastleIds(state, data, state.playerFaction).length,
    });
    pushLog(state, events, fortress.name + ' 점령 약탈: 금 +' + fmt(gold) +
      ' · 군량 +' + fmt(grain) + ' · 명성 +' + fmt(fame) +
      (playerPresent ? ' · ' + state.winStreak + '연승 보상 ×' +
        rewardFactor.toFixed(2) + ' · 내 기여 ' +
        Math.round(captureShare * 100) + '%' : ' · 세력 점령 몫') +
      (bonusCastle ? ' · 타겟/지원 보너스 포함' : '') + '.', true);
    flushKillRewardLog(state, events, true);
    const endgame = ensureEndgame(state);
    if (playerPresent && previousOwner === endgame.pressureFaction &&
        state.war.tickCount < endgame.pressureExpiresTick &&
        !endgame.pressureRewardClaimed) {
      endgame.pressureRewardClaimed = true;
      endgame.pressureFaction = null;
      endgame.pressureExpiresTick = 0;
      endgame.pressureCooldownUntilTick =
        state.war.tickCount + PRESSURE_COOLDOWN_TICKS;
      // 견제 보상은 캠페인당 최대 3회, 회차마다 체감한다(반복 파밍 차단).
      const claims = endgame.pressureRewardClaims || 0;
      if (claims < PRESSURE_REWARD_MAX_CLAIMS) {
        const factor = PRESSURE_REWARD_FACTORS[claims] || 0;
        endgame.pressureRewardClaims = claims + 1;
        const rewardGold = Math.floor(12000 * factor);
        const rewardGrain = Math.floor(4000 * factor);
        const rewardGems = Math.floor(20 * factor);
        state.gold += rewardGold;
        state.grain += rewardGrain;
        const checkFame = fameGain(state, Math.floor(800 * factor));
        state.fame += checkFame;
        state.gems = (state.gems || 0) + rewardGems;
        recordMetaEvent(state, 'checkWin', 1);
        pushLog(state, events, '⚔ 연합 견제 성공! 선두 세력에게서 ' + fortress.name +
          objectParticle(fortress.name) + ' 빼앗아 금 ' + fmt(rewardGold) +
          '·군량 ' + fmt(rewardGrain) + '·명성 ' + fmt(checkFame) +
          '·보석 ' + rewardGems + '을 받았다. (이번 판 견제 보상 ' +
          endgame.pressureRewardClaims + '/' + PRESSURE_REWARD_MAX_CLAIMS + '회)', true);
        if (!quiet) {
          events.push({ type: 'banner', text: '⚔ 연합 견제 성공! 보석 +' + rewardGems });
          events.push({ type: 'celebrate', kind: 'check', text: '⚔ 연합 견제 성공!' });
        }
      } else {
        pushLog(state, events, '⚔ 연합 견제 성공! 다만 이번 판 견제 보상은 ' +
          PRESSURE_REWARD_MAX_CLAIMS + '회를 모두 받아 더 지급되지 않는다.', true);
        if (!quiet) {
          events.push({ type: 'banner', text: '⚔ 연합 견제 성공! (보상 상한 도달)' });
        }
      }
    }
    events.push({
      type: 'banner',
      text: fortress.name + ' 점령! 금 +' + fmt(gold) + ' · 군량 +' +
        fmt(grain) + ' · 명성 +' + fmt(fame),
    });
    events.push({ type: 'sound', name: 'victory' });
    if (playerPresent) {
      events.push({ type: 'celebrate', kind: 'capture', text: '🏯 ' + fortress.name + ' 점령!' });
      if (captureShare >= 0.5 || Math.random() < 0.3 + 0.7 * captureShare) {
        events.push({ type: 'equipment-drop', fortressId: fortress.id });
      }
    }
  } else if (previousOwner === state.playerFaction) {
    state.winStreak = 0;
    state.record.losses = (state.record.losses || 0) + 1;
    recordMetaEvent(state, 'loss');
    events.push({
      type: 'banner',
      text: fortress.name + objectParticle(fortress.name) + ' 빼앗겼다…',
    });
    events.push({ type: 'sound', name: 'defeat' });
    if (ownedCastleIds(state, data, state.playerFaction).length === 0) {
      const totalsNow = playerTroopTotals(state, data);
      const militia = Math.max(0, 800 - totalsNow.total);
      if (militia > 0) addTroopsWithReserve(state, militia);
      const home = data.fortresses.find(
        (f) => f.id === FACTION_INFO[state.playerFaction].home);
      const homeName = home ? home.name : '본거지';
      pushLog(state, events,
        '모든 성을 잃었다. 그러나 흩어졌던 병사 800명이 다시 모였다. ' +
        homeName + '부터 되찾자.', true);
      const leader = leaderOf(data, state.playerFaction);
      if (!quiet && leader) {
        pushChat(state, events, aiDisplayName(leader),
          '아직 끝나지 않았다. ' + homeName + directionParticle(homeName) + ' 다시 간다.');
      }
    }
  }
  // 소유가 바뀐 성에 대기 중이던 내 부대는 가장 가까운 아군 성으로
  // 옮겨 대기한다. 오프라인 정산 중 성을 빼앗겨도 적 도시에 남지 않는다.
  normalizeUnitStations(state, data);
}

// (captureCastle 끝에서 기여 기록 초기화는 아래 battleTick 진입 시 처리)
// 점령·상실 직후 부대 위치 정규화는 captureCastle 반환 전에 한다.

// 내 부대 전투력에는 군주 무력 전역 배율을 곱한다. 예상 전투력 표시와
// 틱 피해 결산이 이 배율을 함께 쓰도록 한곳에서 계산한다.
export function rulerPowerMultiplierFor(state, contingent) {
  return isPlayerContingent(contingent)
    ? rulerEffects(state).powerMultiplier : 1;
}

function battleTick(state, data, fortress, castle, events, quiet, tickTime) {
  // 협정 세력이 내 성 공격군에 섞여 있으면 수성 합류로 돌리고,
  // 내가 공격하는 성을 협정 세력이 지키고 있으면 물러나게 한다.
  // (협정 체결·점령·도착 경로가 어긋나도 동맹끼리 피해를 주고받지 않는다.)
  if (castle.owner === state.playerFaction) {
    const allies = castle.attackers.filter((c) =>
      pactBetween(state, castle.owner, c.faction));
    if (allies.length > 0) {
      castle.attackers = castle.attackers.filter((c) => !allies.includes(c));
      castle.defenders.push(...allies);
    }
  } else if (castle.attackers.some(isPlayerContingent)) {
    // 협정 상대 성을 공격 중이면 배신 경로에서 협정이 먼저 파기되므로
    // 여기서는 수비 측 협정 부대만 정리한다.
    castle.defenders = castle.defenders.filter((c) => {
      if (!activePactWith(state, c.faction)) return true;
      if (state.war.members[c.memberId]) {
        state.war.members[c.memberId].pool += c.troops;
      }
      return false;
    });
  }
  const totals = castleTotals(castle);
  if (totals.attack <= 0) {
    const eventHere = state.war.event && !state.war.event.completed &&
      state.war.event.castleId === fortress.id &&
      castle.defenders.some(isPlayerContingent);
    // 비전투: 수비대 회복, 집결 방어군 귀환. 이벤트 토벌 중인 내 부대는 남는다.
    if (castle.garrison < garrisonMaxFor(fortress, castle)) {
      const regenMultiplier = (castle.owner === state.playerFaction
        ? 1 : difficultyProfile(state).garrisonRegenMultiplier) *
        terrainGarrisonRegenMultiplier(fortress.id) *
        castleStanceOf(castle).garrisonRegenMultiplier;
      const want = Math.ceil(
        garrisonMaxFor(fortress, castle) * GARRISON_REGEN_RATE * regenMultiplier);
      const drawn = Math.min(want, Math.floor((castle.recruitPool || 0) * 2),
        garrisonMaxFor(fortress, castle) - castle.garrison);
      if (drawn > 0) {
        castle.garrison += drawn;
        castle.recruitPool -= drawn * 0.5;
      }
    }
    for (const c of castle.defenders) {
      if (eventHere && isPlayerContingent(c)) continue;
      // 잔여 병력이 적어도 최소 1명씩, 25명 이하면 한 번에 전부 돌아온다.
      // 예전에는 12명 이하가 floor 계산으로 영원히 남아 부대가 묶였다.
      const back = c.troops <= 25
        ? c.troops : Math.max(1, Math.floor(c.troops * RETURN_RATE));
      if (back < 1) continue;
      c.troops -= back;
      if (isPlayerContingent(c)) {
        returnTroops(state, back);
        if (c.troops <= 0 && String(c.memberId).startsWith('unit:')) {
          resetUnitStation(state, data, String(c.memberId).slice(5), fortress.id);
        }
      } else if (state.war.members[c.memberId]) {
        state.war.members[c.memberId].pool += back;
      }
    }
    castle.defenders = castle.defenders.filter((c) => c.troops > 0);
    castle.battle = emptyBattleContribution();
    return;
  }
  if (totals.defense <= 0) {
    captureCastle(state, data, fortress, castle, events, quiet, tickTime);
    return;
  }
  // 연속 전투 피로: 이 성에서 싸우는 내 부대는 틱마다 사기가 조금씩 깎인다.
  for (const c of castle.attackers.concat(castle.defenders)) {
    const unit = unitOfContingent(state, c);
    if (unit) applyBattleFatigue(unit);
  }
  const defMain = mainTroopType(castle.defenders, castle.garrison, fortress.garrisonType);
  const atkMain = mainTroopType(castle.attackers, 0, 'infantry');
  const counterFor = (c, enemyMain) =>
    counterMultiplierForSkill(c.troopType, enemyMain, c.skill, c.stars);
  // 병종 전투력 배율(powerFactor)을 상성·버프와 함께 곱한다.
  // 비싼 병종일수록 같은 병력으로 세게 치고, 상성 폭(1.3/0.7)이 그 위를 덮는다.
  const traits = traitEffects(state);
  const ambushMult = ambushPowerMultiplier(state, fortress.id);
  const dipAtkMult = diplomacyAttackMultiplier(state, castle.owner);
  let atkDamage = 0;
  let playerAtkDamage = 0;
  const damageByContingent = new Map();
  for (const c of castle.attackers) {
    const isPlayer = isPlayerContingent(c);
    const damage = c.troops * DAMAGE_RATE * (1 + c.buff) *
      counterFor(c, defMain) * powerFactor(c.troopType) *
      terrainTroopMultiplier(fortress.id, c.troopType) *
      formationMultiplier(c.formation, 'attack') *
      rulerPowerMultiplierFor(state, c) *
      (isPlayer ? traits.attackPowerMultiplier * dipAtkMult * ambushMult : 1);
    atkDamage += damage;
    damageByContingent.set(c, damage);
    if (isPlayer) playerAtkDamage += damage;
  }
  let defDamage = castle.garrison * GARRISON_DAMAGE_RATE *
    counterMultiplier(fortress.garrisonType, atkMain) *
    powerFactor(fortress.garrisonType) *
    terrainTroopMultiplier(fortress.id, fortress.garrisonType) *
    (castle.owner === state.playerFaction
      ? 1 : difficultyProfile(state).garrisonPowerMultiplier);
  let playerDefDamage = 0;
  let contingentDefDamage = 0;
  for (const c of castle.defenders) {
    const isPlayer = isPlayerContingent(c);
    const damage = c.troops * DAMAGE_RATE * (1 + c.buff) *
      counterFor(c, atkMain) * powerFactor(c.troopType) *
      terrainTroopMultiplier(fortress.id, c.troopType) *
      formationMultiplier(c.formation, 'defense') *
      rulerPowerMultiplierFor(state, c) *
      (isPlayer ? traits.defensePowerMultiplier * ambushMult : 1);
    defDamage += damage;
    contingentDefDamage += damage;
    damageByContingent.set(c, damage);
    if (isPlayer) playerDefDamage += damage;
  }
  const rawAtkDamage = atkDamage;
  const rawDefDamage = defDamage;
  if (!castle.battle) castle.battle = emptyBattleContribution();
  castle.battle.atkPlayer += playerAtkDamage;
  castle.battle.atkTotal += rawAtkDamage;
  castle.battle.defPlayer += playerDefDamage;
  // 방어 기여율은 수비대를 빼고 집결 방어군끼리만 비교한다.
  castle.battle.defTotal += contingentDefDamage;
  atkDamage = Math.max(1, Math.round(atkDamage * wallFactorFor(castle) *
    terrainWallMultiplier(fortress.id)));
  defDamage = Math.max(1, Math.round(defDamage *
    castleStanceOf(castle).defenseMultiplier));

  // 수비 측 피해: 수비대와 집결 방어군에 비율 배분
  const garrisonShare = Math.round(atkDamage * (castle.garrison / totals.defense));
  castle.garrison = Math.max(0, castle.garrison - garrisonShare);
  const fallenDefenders = applyDamage(castle.defenders, atkDamage - garrisonShare);
  const fallenAttackers = applyDamage(castle.attackers, defDamage);
  castle.defenders = castle.defenders.filter((c) => c.troops > 0);
  castle.attackers = castle.attackers.filter((c) => c.troops > 0);

  const playerInvolved = Boolean(playerContingent(castle)) ||
    fallenAttackers.concat(fallenDefenders).some(isPlayerContingent);
  const watched = playerInvolved || castle.owner === state.playerFaction ||
    state.war.factionTargets[state.playerFaction] === fortress.id;
  if (!quiet && watched && state.war.tickCount % 4 === 0) {
    pushLog(state, events,
      fortress.name + ' 성벽 아래에서 함성과 쇳소리가 뒤섞인다. 수비 ' +
      fmt(Math.max(0, totals.defense - atkDamage)) + ' · 공격 ' +
      fmt(Math.max(0, totals.attack - defDamage)) + '이 남았다.');
  }
  if (state.character &&
      fallenAttackers.concat(fallenDefenders).some(isPlayerContingent)) {
    state.character.losses = (state.character.losses || 0) + 1;
  }
  for (const fallen of fallenAttackers.concat(fallenDefenders)) {
    if (isPlayerContingent(fallen)) {
      state.winStreak = 0;
      // 전멸한 부대는 연패가 쌓이고 사기가 크게 떨어진다.
      const fallenUnit = unitOfContingent(state, fallen);
      if (fallenUnit) resetUnitStation(state, data, fallenUnit.id, fortress.id);
      let moraleNote = '';
      if (fallenUnit) {
        const defeat = applyUnitDefeat(fallenUnit);
        moraleNote = ' 사기 -' + defeat.moraleLoss + ' (연패 ' + defeat.lossStreak + ').';
      }
      pushLog(state, events,
        fallen.name + subjectParticle(fallen.name) + ' ' + fortress.name +
        ' 앞에서 무너졌다. 깃발이 진흙에 떨어진다.' + moraleNote, true);
      events.push({
        type: 'banner',
        text: fortress.name + '에서 ' + fallen.name +
          subjectParticle(fallen.name) + ' 전멸했다.',
      });
    } else {
      const member = memberById(data, fallen.memberId);
      if (member) {
        recordAiAction(state, data, member, 'defeat', {
          castleId: fortress.id, tickTime,
        }, events, quiet);
      }
      if (!quiet && watched) {
        pushLog(state, events,
          (member ? 'AI 유저 ' + aiDisplayName(member) : fallen.name) +
          subjectParticle(fallen.name) + ' ' + fortress.name + ' 앞에서 무너졌다.');
      }
    }
  }

  const after = castleTotals(castle);
  // 전공 보상: 실제 적 손실 중 내 부대 피해 기여분만큼 금·명성을 준다.
  // 소수점은 rewardLedger에 이월해 작은 전투에서도 보상이 사라지지 않는다.
  const defenseLoss = Math.max(0, totals.defense - after.defense);
  const attackLoss = Math.max(0, totals.attack - after.attack);
  const playerKills =
    (rawAtkDamage > 0 ? defenseLoss * (playerAtkDamage / rawAtkDamage) : 0) +
    (rawDefDamage > 0 ? attackLoss * (playerDefDamage / rawDefDamage) : 0);
  for (const [contingent, damage] of damageByContingent) {
    const member = memberById(data, contingent.memberId);
    if (!member || damage <= 0) continue;
    const isAttacker = castle.attackers.includes(contingent) ||
      fallenAttackers.includes(contingent);
    const kills = isAttacker
      ? (rawAtkDamage > 0 ? defenseLoss * (damage / rawAtkDamage) : 0)
      : (rawDefDamage > 0 ? attackLoss * (damage / rawDefDamage) : 0);
    if (kills > 0) {
      recordAiAction(state, data, member, 'kills', {
        amount: kills, castleId: fortress.id, tickTime,
      }, events, quiet);
    }
  }
  if (playerKills > 0) {
    if (!state.war.rewardLedger) {
      state.war.rewardLedger = {
        goldCarry: 0, fameCarry: 0, pendingGold: 0, pendingFame: 0, pendingKills: 0,
      };
    }
    const ledger = state.war.rewardLedger;
    const participating = castle.attackers.concat(castle.defenders)
      .filter(isPlayerContingent);
    const factor = warRewardMultiplier(state, participating) *
      (isBonusCastle(state, fortress.id) ? 1.25 : 1) *
      difficultyProfile(state).warRewardMultiplier;
    const goldExact = ledger.goldCarry + playerKills * 0.8 * factor;
    const fameExact = ledger.fameCarry + playerKills * 0.02 * factor;
    const goldGain = Math.floor(goldExact);
    const fameBaseGain = Math.floor(fameExact);
    const fameGainActual = fameGain(state, fameBaseGain);
    ledger.goldCarry = goldExact - goldGain;
    ledger.fameCarry = fameExact - fameBaseGain;
    ledger.pendingGold += goldGain;
    ledger.pendingFame += fameGainActual;
    ledger.pendingKills += Math.round(playerKills);
    state.gold += goldGain;
    state.fame += fameGainActual;
    recordMetaEvent(state, 'kills', Math.round(playerKills));
    if (fameGainActual > 0) recordMetaEvent(state, 'fame', fameGainActual);
    flushKillRewardLog(state, events, false);
  }
  if (after.defense <= 0 && after.attack > 0) {
    captureCastle(state, data, fortress, castle, events, quiet, tickTime);
  } else if (after.attack <= 0) {
    pushLog(state, events,
      fortress.name + '의 공격군이 물러났다. 성벽 위에서 승리의 북이 울린다.',
      castle.owner === state.playerFaction);
    castle.history = (castle.history || []).concat(['공격군을 물리치고 수성 성공']).slice(-5);
    const resolvedBattle = castle.battle;
    castle.battle = emptyBattleContribution();
    castle._defenseBattle = resolvedBattle;
    if (resolvedBattle && resolvedBattle.defTotal > 0) {
      for (const contingent of castle.defenders) {
        const member = memberById(data, contingent.memberId);
        if (member && contingent.faction === castle.owner) {
          recordAiAction(state, data, member, 'defense', {
            castleId: fortress.id, tickTime,
          }, events, quiet);
        }
      }
    }
    if (castle.owner === state.playerFaction &&
        castle.defenders.some(isPlayerContingent)) {
      // 방어 성공: 참여한 내 부대 사기 상승, 군주는 공훈 획득.
      applyVictoryToContingents(state, castle.defenders);
      awardCharacterMerit(state, events, castle.defenders, DEFENSE_MERIT,
        fortress.name + ' 방어 성공', quiet);
      state.winStreak = Math.min(99, (state.winStreak || 0) + 1);
      const defenseBase = {
        small: { gold: 400, grain: 250, fame: 40 },
        medium: { gold: 650, grain: 400, fame: 60 },
        large: { gold: 900, grain: 600, fame: 80 },
        capital: { gold: 1400, grain: 900, fame: 120 },
      }[fortress.tier] || { gold: 400, grain: 250, fame: 40 };
      const bonusCastle = isBonusCastle(state, fortress.id);
      const joined = supportJoinedCount(state, fortress.id);
      const defBattle = castle._defenseBattle || castle.battle || emptyBattleContribution();
      delete castle._defenseBattle;
      const defenseShare = defBattle.defTotal > 0
        ? defBattle.defPlayer / defBattle.defTotal : 1;
      const rewardFactor = warRewardMultiplier(state, castle.defenders) *
        (bonusCastle ? 1.25 : 1) * contributionShareFactor(defenseShare);
      const defenseGold = Math.floor(defenseBase.gold * rewardFactor *
        traitEffects(state).warGoldMultiplier) + joined * 100;
      const defenseGrain = Math.floor(defenseBase.grain * rewardFactor);
      const defenseFame = fameGain(state,
        Math.floor(defenseBase.fame * rewardFactor) + joined * 10);
      state.gold += defenseGold;
      state.grain += defenseGrain;
      state.fame += defenseFame;
      recordMetaEvent(state, 'fame', defenseFame);
      pushLog(state, events, fortress.name + ' 방어 보상: 금 +' +
        fmt(defenseGold) + ' · 군량 +' + fmt(defenseGrain) + ' · 명성 +' +
        fmt(defenseFame) + ' · ' + state.winStreak + '연승 보상 ×' +
        rewardFactor.toFixed(2) + ' · 내 기여 ' +
        Math.round(defenseShare * 100) + '%' +
        (bonusCastle ? ' · 타겟/지원 보너스 포함' : '') + '.', true);
      flushKillRewardLog(state, events, true);
      events.push({
        type: 'banner',
        text: fortress.name + ' 방어 성공! 금 +' + fmt(defenseGold) +
          ' · 군량 +' + fmt(defenseGrain) + ' · 명성 +' + defenseFame,
      });
      events.push({ type: 'sound', name: 'victory' });
      events.push({ type: 'celebrate', kind: 'defense', text: '🛡 ' + fortress.name + ' 방어 성공!' });
      events.push({ type: 'defense-success', fortressId: fortress.id });
      recordMission(state, 'defend', 1, tickTime || Date.now(),
        { segment: Boolean(tickTime) });
      if (!quiet) {
        const cheer = randomAllyChat(state, data, CHAT_LINES.defense);
        if (cheer) pushChat(state, events, cheer.who, cheer.text);
      }
      if (Math.random() < 0.1 + 0.35 * defenseShare) {
        events.push({ type: 'equipment-drop', fortressId: fortress.id });
      }
    }
  }
}


// 주간 이벤트 토벌전: 내 부대가 이벤트 성에 있으면 성 전투와 별도로
// 이벤트 부대와 피해를 주고받는다. 같은 세력 세력원은 절반만 기여하고,
// 내 부대가 없으면 이벤트는 진행되지 않아 AI가 보상을 가로채지 않는다.
function processWeeklyEventBattle(state, data, events, quiet, tickTime) {
  const event = state.war.event;
  if (!event || event.completed || event.troops <= 0) return;
  const fortress = data.fortresses.find((f) => f.id === event.castleId);
  const castle = state.war.castles[event.castleId];
  if (!fortress || !castle) return;
  const definition = weeklyEventDefinition(event.id);
  const sided = castle.attackers.map((c) => ({ c, side: 'attack' }))
    .concat(castle.defenders.map((c) => ({ c, side: 'defense' })))
    .filter(({ c }) => c.faction === state.playerFaction && c.troops > 0);
  const participants = sided.map(({ c }) => c);
  const playerParticipants = participants.filter(isPlayerContingent);
  if (playerParticipants.length === 0) return;

  const eventTraits = traitEffects(state);
  let playerDamage = 0;
  let allyDamage = 0;
  const allyDamageByContingent = new Map();
  for (const { c, side } of sided) {
    const damage = c.troops * DAMAGE_RATE * (1 + c.buff) *
      counterMultiplierForSkill(c.troopType, definition.troopType,
        c.skill, c.stars) *
      powerFactor(c.troopType) *
      terrainTroopMultiplier(fortress.id, c.troopType) *
      formationMultiplier(c.formation, side) *
      rulerPowerMultiplierFor(state, c) *
      (isPlayerContingent(c)
        ? (side === 'defense'
          ? eventTraits.defensePowerMultiplier
          : eventTraits.attackPowerMultiplier)
        : 1);
    if (isPlayerContingent(c)) playerDamage += damage;
    else {
      allyDamage += damage * 0.5;
      allyDamageByContingent.set(c, damage * 0.5);
    }
  }
  const totalDamage = playerDamage + allyDamage;
  const eventLoss = Math.min(event.troops, Math.max(1, Math.round(totalDamage)));
  const actualPlayerDamage = totalDamage > 0
    ? eventLoss * (playerDamage / totalDamage) : 0;
  event.troops = Math.max(0, event.troops - eventLoss);
  event.playerDamage = (event.playerDamage || 0) + actualPlayerDamage;
  for (const [contingent, damage] of allyDamageByContingent) {
    const member = memberById(data, contingent.memberId);
    if (member && totalDamage > 0) {
      recordAiAction(state, data, member, 'kills', {
        amount: eventLoss * (damage / totalDamage),
        castleId: fortress.id, tickTime,
      }, events, quiet);
    }
  }
  const killExact = (event.killCarry || 0) + actualPlayerDamage;
  const kills = Math.floor(killExact);
  event.killCarry = killExact - kills;
  if (kills > 0) {
    recordMetaEvent(state, 'kills', kills);
    recordMission(state, 'event', kills, tickTime || Date.now(),
      { skipMeta: true, segment: Boolean(tickTime) });
  }

  const participantMain = mainTroopType(participants, 0, 'infantry');
  const eventDamage = Math.max(1, Math.round(
    (event.troops + eventLoss) * 0.03 * (1 + (event.buff || 0)) *
      counterMultiplier(definition.troopType, participantMain) *
      powerFactor(definition.troopType) *
      terrainTroopMultiplier(fortress.id, definition.troopType) *
      difficultyProfile(state).garrisonPowerMultiplier));
  const fallen = applyDamage(participants, eventDamage);
  if (fallen.length > 0) {
    castle.attackers = castle.attackers.filter((c) => c.troops > 0);
    castle.defenders = castle.defenders.filter((c) => c.troops > 0);
    for (const c of fallen) {
      if (isPlayerContingent(c)) {
        state.winStreak = 0;
        const unit = unitOfContingent(state, c);
        let moraleNote = '';
        if (unit) {
          resetUnitStation(state, data, unit.id, fortress.id);
          const defeat = applyUnitDefeat(unit);
          moraleNote = ' 사기 -' + defeat.moraleLoss +
            ' (연패 ' + defeat.lossStreak + ').';
        }
        pushLog(state, events,
          c.name + subjectParticle(c.name) + ' ' + definition.name +
          ' 전투에서 무너졌다.' + moraleNote, true);
        events.push({
          type: 'banner',
          text: definition.name + '에서 ' + c.name +
            subjectParticle(c.name) + ' 전멸했다.',
        });
      } else {
        const member = memberById(data, c.memberId);
        if (member) {
          recordAiAction(state, data, member, 'defeat', {
            castleId: fortress.id, tickTime,
          }, events, quiet);
        }
        if (!quiet) {
          pushLog(state, events,
            (member ? 'AI 유저 ' + aiDisplayName(member) : c.name) +
            subjectParticle(c.name) + ' ' + definition.name +
            ' 전투에서 물러났다.');
        }
      }
    }
  }

  if (!quiet && state.war.tickCount % 4 === 0 && event.troops > 0) {
    pushLog(state, events,
      definition.icon + ' ' + definition.name + ': ' + fortress.name +
      '에서 토벌 중. 이벤트 부대 ' + fmt(event.troops) + '/' +
      fmt(event.maxTroops) + '명 남았다.');
  }
  if (event.troops > 0) return;

  event.completed = true;
  const contributed = (event.playerDamage || 0) >=
    Math.max(1, event.maxTroops * 0.05);
  if (!contributed || event.rewarded) return;
  event.rewarded = true;
  const reward = weeklyEventReward(state, event);
  const fame = fameGain(state, reward.fame);
  state.gold += reward.gold;
  state.gems = (state.gems || 0) + (reward.gems || 0);
  state.grain += reward.grain;
  state.fame += fame;
  state.winStreak = Math.min(99, (state.winStreak || 0) + 1);
  applyVictoryToContingents(state, playerParticipants);
  awardCharacterMerit(state, events, playerParticipants, 80,
    definition.name + ' 토벌', quiet);
  recordMetaEvent(state, 'eventWin', 1, {
    castles: ownedCastleIds(state, data, state.playerFaction).length,
  });
  recordMetaEvent(state, 'fame', fame);
  pushLog(state, events,
    definition.icon + ' ' + definition.name + ' 토벌 완료! 금 +' +
    fmt(reward.gold) + ' · 군량 +' + fmt(reward.grain) + ' · 명성 +' +
    fmt(fame) + ' · 보석 +' + fmt(reward.gems) +
    ' · 장비와 장수 복사본도 전리품으로 얻었다.', true);
  events.push({
    type: 'banner',
    text: definition.name + ' 토벌 완료! 금 +' + fmt(reward.gold) +
      ' · 군량 +' + fmt(reward.grain) + ' · 명성 +' + fmt(fame) +
      ' · 보석 +' + fmt(reward.gems),
  });
  events.push({ type: 'sound', name: 'victory' });
  events.push({
    type: 'celebrate', kind: 'event',
    text: definition.icon + ' ' + definition.name + ' 토벌 완료!',
  });
  events.push({ type: 'equipment-drop', fortressId: fortress.id });
  events.push({ type: 'general-copy', fortressId: fortress.id });
}

function briefingChat(state, data, events) {
  const leader = leaderOf(data, state.playerFaction);
  if (!leader) return;
  const owned = ownedCastleIds(state, data, state.playerFaction);
  const threatened = data.fortresses.filter(
    (f) => state.war.castles[f.id].owner === state.playerFaction &&
      castleTotals(state.war.castles[f.id]).attack > 0);
  const targetId = state.war.factionTargets[state.playerFaction];
  const target = targetId ? data.fortresses.find((f) => f.id === targetId) : null;
  let text = '전황 보고. 우리 성 ' + owned.length + '곳';
  if (threatened.length > 0) {
    const names = threatened.map((f) => f.name).join('·');
    text += ', ' + names + subjectParticle(names) + ' 공격받고 있다';
  }
  if (target) text += '. 타겟은 ' + target.name + '이다';
  text += '.';
  pushChat(state, events, aiDisplayName(leader), text);
}


// 징병 대기열 소진: 내 성마다 기본 틱당 25명씩 병력이 도착한다(10명당 2초).
// 군주 통솔이 있으면 충원 속도가 빨라진다.
// 병력 상한에 닿으면 대기열은 멈춰 있다가 자리가 나면 이어서 도착한다.
function processRecruitQueues(state, data, events, quiet) {
  for (const fortress of data.fortresses) {
    const castle = state.war.castles[fortress.id];
    if (!castle.recruitQueue || castle.recruitQueue <= 0) continue;
    if (castle.owner !== state.playerFaction) { castle.recruitQueue = 0; continue; }
    const room = Math.max(0, troopCap(state) - state.troops);
    const perTick = Math.floor(recruitQueuePerTick(state) *
      (fortress.id === playerHomeCastleId(state, data) ? BASE_QUEUE_BONUS : 1) *
      castleStanceOf(castle).queueMultiplier);
    const delivered = Math.min(perTick, castle.recruitQueue, room);
    if (delivered <= 0) continue;
    castle.recruitQueue -= delivered;
    state.troops += delivered;
    if (!quiet && castle.recruitQueue <= 0) {
      pushLog(state, events, fortress.name + ' 징병 대기열이 모두 도착했다. 보유 병력 ' +
        fmt(state.troops) + '명.');
    }
  }
}

function setUnitStation(state, unitId, castleId) {
  if (!unitId || !Array.isArray(state.units)) return;
  const unit = state.units.find((u) => u.id === unitId);
  if (unit) unit.station = castleId;
}


function marchSegment(state, march) {
  const path = Array.isArray(march.legPath) && march.legPath.length > 0
    ? march.legPath : march.path;
  if (!path || path.length < 2) return null;
  const elapsed = Math.max(0, state.war.tickCount - march.legStartTick);
  const ticksPerStep = march.ticksPerStep ||
    marchTicksPerStep(march.troopType, state);
  const index = Math.min(path.length - 2,
    Math.floor(elapsed / ticksPerStep));
  return { path, index, from: path[index], to: path[index + 1] };
}

// 행군 중 중간 성을 빼앗기면 우회로를 찾고, 없으면 그 자리에서 대기한다.
// 마지막 한 칸인 목표 성은 적 성이어도 공격하러 들어갈 수 있다.
function marchBlocker(state, data, march) {
  if (march.phase === 'rally-wait') {
    const rallyCastle = state.war.castles[march.rally];
    const rallyIndex = march.path.indexOf(march.rally);
    const leg2Steps = march.path.length - 1 - rallyIndex;
    if (rallyCastle && rallyCastle.owner !== march.faction && leg2Steps > 1) {
      return march.rally;
    }
    return null;
  }
  const segment = marchSegment(state, march);
  if (!segment || segment.to === march.to) return null;
  const castle = state.war.castles[segment.to];
  return castle && castle.owner !== march.faction ? segment.to : null;
}

function tryRerouteMarch(state, data, march, events, quiet) {
  const segment = marchSegment(state, march);
  const current = march.phase === 'rally-wait'
    ? march.rally : (segment ? segment.from : march.from);
  const newPath = findMarchPath(state, data, march.faction, current, march.to);
  if (!newPath || newPath.length < 2) return false;
  const tick = state.war.tickCount;
  const ticksPerStep = march.ticksPerStep ||
    marchTicksPerStep(march.troopType, state);
  march.ticksPerStep = ticksPerStep;
  const oldIndex = march.path.indexOf(current);
  march.path = (oldIndex >= 0 ? march.path.slice(0, oldIndex + 1) : [current])
    .concat(newPath.slice(1));
  march.mode = 'express';
  march.rally = null;
  march.phase = 'march';
  march.leg = 2;
  march.legPath = newPath;
  march.legStartTick = tick;
  march.legEndTick = tick + marchDurationTicks(newPath.length - 1, ticksPerStep);
  march.arriveAtTick = march.legEndTick;
  march.blockedReason = '';
  if (!quiet) {
    const target = data.fortresses.find((f) => f.id === march.to);
    pushLog(state, events, march.name + subjectParticle(march.name) +
      ' 끊긴 길을 피해 ' +
      newPath.map((id) => {
        const f = data.fortresses.find((x) => x.id === id);
        return f ? f.name : id;
      }).join('→') + ' 길로 우회한다. ' +
      (target ? target.name : '목표 성') + ' 도착이 늦어진다.', true);
  }
  return true;
}

// 행군 도착 처리: 집결지 도착 → 대기 → 함께 출발 → 목표 합류.
// battleTick보다 먼저 돌려 도착한 부대가 그 틱 전투부터 충원되게 한다.
function processMarchList(state, data, events, quiet, listName) {
  if (!Array.isArray(state.war[listName]) || state.war[listName].length === 0) return;
  const tick = state.war.tickCount;
  const remaining = [];
  for (const march of state.war[listName]) {
    const fortressOf = (id) => data.fortresses.find((f) => f.id === id);
    const blockerId = marchBlocker(state, data, march);
    if (blockerId) {
      if (tryRerouteMarch(state, data, march, events, quiet)) {
        remaining.push(march);
        continue;
      }
      const blocker = fortressOf(blockerId);
      const wasBlocked = march.phase === 'blocked';
      march.phase = 'blocked';
      march.blockedReason = (blocker ? blocker.name : '중간 성') +
        (march.ai ? ' 길이 끊겨 대기 중' : ' 길이 끊겨 대기 중 — 길을 되찾거나 회군하자');
      // 대기한 만큼 도착 시각을 밀어 위치 보간이 앞으로 튀지 않게 한다.
      march.legStartTick += 1;
      march.legEndTick += 1;
      march.arriveAtTick += 1;
      if (march.rallyDepartAtTick) march.rallyDepartAtTick += 1;
      if (!quiet && !wasBlocked) {
        pushLog(state, events, march.name + subjectParticle(march.name) +
          ' ' + march.blockedReason + '.', true);
      }
      remaining.push(march);
      continue;
    }
    if (march.phase === 'blocked') {
      march.phase = 'march';
      march.blockedReason = '';
      if (!quiet) {
        pushLog(state, events, march.name + subjectParticle(march.name) +
          ' 길이 열려 다시 행군한다.', true);
      }
    }
    // 1구간(집결지까지) 도착 → 집결 대기
    if (march.mode === 'rally' && march.leg === 1 && march.phase === 'march' &&
        tick >= march.legEndTick) {
      march.phase = 'rally-wait';
      setUnitStation(state, march.unitId, march.rally);
      const rallyFortress = fortressOf(march.rally);
      if (!quiet) {
        pushLog(state, events, march.name + subjectParticle(march.name) + ' ' +
          (rallyFortress ? rallyFortress.name : '집결지') +
          '에 도착해 집결을 기다린다. 출발까지 ' +
          Math.max(0, (march.rallyDepartAtTick - tick) * TICK_SECONDS) + '초.');
      }
    }
    // 집결 대기 종료 → 2구간 출발 (집결지를 빼앗겼으면 즉시 출발)
    if (march.mode === 'rally' && march.phase === 'rally-wait') {
      const rallyCastle = state.war.castles[march.rally];
      const rallyLost = rallyCastle && rallyCastle.owner !== march.faction;
      if (tick >= march.rallyDepartAtTick || rallyLost) {
        const rallyIndex = march.path.indexOf(march.rally);
        const leg2Steps = march.path.length - 1 - rallyIndex;
        march.leg = 2;
        march.phase = 'march';
        march.legPath = march.path.slice(rallyIndex);
        march.legStartTick = tick;
        march.legEndTick = tick + marchDurationTicks(leg2Steps,
          march.ticksPerStep || marchTicksPerStep(march.troopType, state));
        march.arriveAtTick = march.legEndTick;
        if (!quiet && leg2Steps > 0) {
          const target = fortressOf(march.to);
          const targetName = target ? target.name : '목표 성';
          pushLog(state, events, march.name + subjectParticle(march.name) +
            ' 집결을 마치고 ' +
            targetName + directionParticle(targetName) + ' 함께 출발했다.');
        }
      }
    }
    // 최종 도착 → attackers/defenders 합류 (도착 시점 소유 기준)
    if (march.phase === 'march' && march.leg === 2 && tick >= march.arriveAtTick) {
      const castle = state.war.castles[march.to];
      const fortress = fortressOf(march.to);
      const defending = castle.owner === march.faction ||
        pactBetween(state, castle.owner, march.faction);
      const isReinforce = march.kind === 'reinforce';
      // 도착 시 편성 목표·부대 상한을 넘는 만큼은 합류하지 않고 예비 병력으로
      // 돌아간다(행군 중 편성을 낮췄거나 옛 세이브 병력이 많을 때의 안전장치).
      let joinedTroops = march.troops;
      let overflow = 0;
      if (march.unitId) {
        const cap = unitTroopCap(state,
          typeof march.leadership === 'number' ? march.leadership : undefined);
        const unit = unitById(state, march.unitId);
        const targetSize = Math.min(
          typeof march.targetSize === 'number' ? march.targetSize : cap,
          unit ? unit.size : cap);
        const limit = Math.min(cap, Math.max(100, targetSize || cap));
        const existing = castle.attackers.concat(castle.defenders)
          .find((c) => c.memberId === march.memberId);
        const room = Math.max(0, limit - (existing ? existing.troops : 0));
        joinedTroops = Math.min(march.troops, room);
        overflow = march.troops - joinedTroops;
        if (overflow > 0) returnTroops(state, overflow);
      }
      // 긴 행군(3칸 이상)은 도착 시 사기가 소폭 떨어진다. 충원은 제외한다.
      const marchUnit = unitById(state, march.unitId);
      const fatigue = marchUnit && !isReinforce
        ? applyMarchFatigue(marchUnit, march.path.length - 1) : 0;
      if (joinedTroops > 0) {
        addContingent(defending ? castle.defenders : castle.attackers, {
          memberId: march.memberId,
          name: march.name,
          faction: march.faction,
          troops: joinedTroops,
          troopType: march.troopType,
          buff: march.buff,
          baseBuff: typeof march.baseBuff === 'number' ? march.baseBuff : march.buff,
          conditionFactor: march.conditionFactor || 0,
          skill: march.skill || null,
          stars: march.stars || 1,
          formation: march.formation || 'balanced',
          leadership: march.leadership,
        });
      }
      if (fatigue > 0) march.fatigueNote = ' 긴 행군으로 사기 -' + fatigue + '.';
      if (!isReinforce) setUnitStation(state, march.unitId, march.to);
      if (isReinforce) {
        pushLog(state, events, march.name + ' 증원 병력 ' + fmt(joinedTroops) +
          '명이 ' + (fortress ? fortress.name : '목표 성') + '에 도착해 합류했다.' +
          (overflow > 0
            ? ' 편성 목표를 넘은 ' + fmt(overflow) + '명은 예비 병력으로 돌아갔다.'
            : ''), !quiet);
      } else {
        pushLog(state, events, (defending
          ? march.name + ' 병력 ' + fmt(joinedTroops) + '명이 ' +
            (fortress ? fortress.name : '목표 성') + ' 수성에 합류했다.'
          : march.name + ' 병력 ' + fmt(joinedTroops) + '명이 ' +
            (fortress ? fortress.name : '목표 성') + ' 성문 앞에 도착했다. 함성이 터진다.' +
            (march.fatigueNote || '')) +
          (overflow > 0
            ? ' 편성 목표를 넘은 ' + fmt(overflow) + '명은 예비 병력으로 돌아갔다.'
            : ''),
          !quiet);
      }
      continue;
    }
    remaining.push(march);
  }
  state.war[listName] = remaining;
}

function processMarches(state, data, events, quiet) {
  processMarchList(state, data, events, quiet, 'marches');
  processMarchList(state, data, events, quiet, 'aiMarches');
}

function tickOnce(state, data, events, quiet, rng, tickTime) {
  state.war.tickCount += 1;
  settleReserveTroops(state);
  const poolMultiplier = rulerEffects(state).poolRegenMultiplier *
    traitEffects(state).poolRegenMultiplier;
  const baseId = playerHomeCastleId(state, data);
  for (const fortress of data.fortresses) {
    const castle = state.war.castles[fortress.id];
    const multiplier = (castle.owner === state.playerFaction
      ? poolMultiplier * (fortress.id === baseId ? BASE_POOL_REGEN_BONUS : 1)
      : 1) * castleStanceOf(castle).poolRegenMultiplier;
    castle.recruitPool = Math.min(poolMaxFor(fortress),
      (castle.recruitPool || 0) + poolRegenPerTick(fortress, multiplier));
  }
  processRecruitQueues(state, data, events, quiet);
  processMarches(state, data, events, quiet);
  processWeeklyEventBattle(state, data, events, quiet, tickTime);
  // 컨디션 회복: 행군·전투 중이 아닌 부대는 사기가 기본값 쪽으로 돌아온다.
  if (Array.isArray(state.units)) {
    const busy = new Set((state.war.marches || []).map((m) => m.unitId));
    for (const fortress of data.fortresses) {
      const castle = state.war.castles[fortress.id];
      if (castleTotals(castle).attack <= 0) continue;
      for (const c of castle.attackers.concat(castle.defenders)) {
        const unit = unitOfContingent(state, c);
        if (unit) busy.add(unit.id);
      }
    }
    for (const unit of state.units) {
      if (!busy.has(unit.id)) applyConditionRecovery(unit, state.war.tickCount);
    }
  }
  refreshPlayerBuffs(state, data);
  processSupportRequests(state, data, events, quiet, rng, tickTime);
  aiTick(state, data, events, quiet, rng, tickTime);
  if (!quiet && state.war.tickCount % 90 === 0) briefingChat(state, data, events);
  if (!quiet && state.war.tickCount % 54 === 27) {
    const chatter = randomAllyChat(state, data, CHAT_LINES.idle, rng);
    if (chatter) pushChat(state, events, chatter.who, chatter.text);
  }
  for (const fortress of data.fortresses) {
    battleTick(state, data, fortress, state.war.castles[fortress.id], events, quiet, tickTime);
  }
  // 승패로 바뀐 사기를 집결 버프에 바로 반영해 표시와 결산이 어긋나지 않게 한다.
  refreshPlayerBuffs(state, data);
  updateEndgame(state, data, events, quiet);
  // 틱 중 성 소유가 바뀌었으면(점령·상실) 대기 부대가 적 성에 남지 않게
  // station과 집결 편을 실제 상태에 맞춘다. 오프라인 정산도 같은 틱을
  // 돌리므로 온라인·오프라인 규칙이 갈라지지 않는다.
  normalizeUnitStations(state, data);
  settleReserveTroops(state);
}

// 마지막 결산 시각부터 경과한 만큼 틱을 한꺼번에 결산한다.
// capSeconds를 넘긴 시간은 버린다(오프라인 상한 8시간과 같은 식).
export function settleWar(state, data, now, capSeconds, rngFn) {
  const cap = capSeconds === undefined ? OFFLINE_CAP_SECONDS : capSeconds;
  const elapsedSeconds = Math.max(0, (now - state.war.lastTickAt) / 1000);
  const cappedSeconds = Math.min(elapsedSeconds, cap);
  const ticks = Math.floor(cappedSeconds / TICK_SECONDS);
  const events = [];
  if (ticks <= 0) {
    // 결산할 틱이 없어도 깨진 부대 위치는 바로잡아 화면에 적 성 대기가
    // 뜨지 않게 한다(옛 세이브·가져온 세이브 복구).
    normalizeUnitStations(state, data);
    return { ticks: 0, events, capped: elapsedSeconds > cap };
  }
  const quiet = ticks > 24; // 오래 비운 결산은 큰 사건만 남긴다
  // rngFn은 테스트에서 시드를 고정해 장기 시뮬레이션 흔들림을 없애는 용도다.
  const rng = rngFn || Math.random;
  // 구간 분할 귀속: 틱마다 그 틱의 시뮬레이션 시각으로 날짜·주·시즌·
  // 주간 이벤트 경계를 먼저 넘긴 뒤 결산한다. 오프라인 구간에서 일어난
  // 점령·방어가 복귀일 임무에 쌓이거나 지난 시즌에 남지 않는다.
  const startTickAt = state.war.lastTickAt;
  for (let i = 0; i < ticks; i += 1) {
    const tickTime = startTickAt + (i + 1) * TICK_SECONDS * 1000;
    ensureSeason(state, tickTime);
    ensureWeeklyEvent(state, data, tickTime);
    ensureDaily(state, tickTime, true);
    tickOnce(state, data, events, quiet, rng, tickTime);
  }
  state.war.lastTickAt += ticks * TICK_SECONDS * 1000;
  if (elapsedSeconds > cap) state.war.lastTickAt = now; // 상한을 넘긴 시간은 버린다
  cleanupDiplomacy(state, now);
  // 협정 만료로 편이 어긋난 집결 부대까지 실제 상태에 맞춘다.
  normalizeUnitStations(state, data);
  if (!quiet) maybeCreateDiplomacyOffer(state, data, now, rng);
  return { ticks, events, capped: elapsedSeconds > cap };
}
