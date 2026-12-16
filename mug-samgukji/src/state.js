// 상태 생성·세이브/로드·normalizeState·오프라인 정산·장수단·장비.
// version 23부터 계정/판 2층 구조: account.generals에 장수 도감(별·복사본·
// 수련 스탯)을 영구 보관하고, general·roster는 이번 판 등용 상태다. 새 판에서
// 등용은 초기화되지만 도감은 남고, 계승 장수 2명까지 처음부터 데려간다.
// 장비는 equippedBy(군주 character·주장수 main·장수 id)로 소유자를 기록해
// 군주 장비(전역)와 장수 장비(무기·방어구 2슬롯)를 분리한다.
// version 22부터 통일 보상 캠페인당 1회 플래그
// (war.endgame.unificationRewardCampaign)와 견제 보상 수령 횟수
// (war.endgame.pressureRewardClaims)를 담고, tickCount보다 비정상적으로 큰
// 쿨다운 값을 잘라낸다(새 판 뒤 영구 잠금 방지).
// version 21부터 성 운영 태세(war.castles[].stance), 부대 진형(units[].formation),
// 천하통일 엔드게임(war.endgame)과 캠페인·도전 단계(campaign)를 담는다.
// version 20부터 프리미엄 재화 보석(gems)과 수익화 준비 상태
// (monetization: 광고 보상 횟수·상점 구매 수), 멀티 준비 상태
// (multiplayer: 로컬 폴백 기본)를 담는다. 옛 세이브에는 시작 보석을 준다.
// 세이브 키는 mug_samgukji_v1 그대로 쓴다. version 18부터 거점
// (baseCastleId·baseMoveCooldownUntilTick)과 징병 도시 고정
// (recruitCastleId, null이면 거점을 따라감), 멸망 세력 기록
// (war.fallenFactions)을 담는다. version 16부터 주간 이벤트 전투
// (war.event)와 확장 장수·장비를 담는다. version 15부터 부대별 병사 상한과
// 충원 행군(war.marches kind), 상한 초과분을 분리하는 예비 병력
// (reserveTroops)을 담는다. 옛 세이브의 상한 초과 보유는 예비 병력으로 옮긴다.
// version 14부터 시즌·업적·기록
// (meta)과 주간 임무(weekly), 진동 설정(settings.vibration)을 담는다.
// version 13부터 장수 별(stars)·
// 장비 돌파(breakthrough)와 장수 뽑기 천장(generalGacha)을 담는다.
// version 12부터 장수·장비 중복을
// copies로 쌓고 장비 뽑기 천장(gacha)과 전쟁 연승(winStreak)을 담는다.
// version 11부터 플레이어 캐릭터는
// 부대에 출정하지 않는 군주이며, 옛 세이브의 캐릭터 부대는 장수로 교체하거나
// 병력을 영지로 돌려 정리한다. version 10은 병력 상한 초과분을
// 보존하고 잘못 남은 부대 station을 아군 성으로 복구한다. version 9부터 플레이어 오리지널
// 캐릭터(character·characterDeferred)와 부대 사기·훈련도(units[].morale 등)를
// 담는다. version 8의 지원 요청(war.supportRequest·supportCooldownUntilTick),
// version 7의 부대
// station(머문 성)과 성 징병 대기열(recruitQueue)·행군(war.marches),
// version 6의 부대
// 편성(units)과 틱당 징병 기록(recruitTick), version 5의 안내 진행도(uxProgress),
// version 4의 장수단(roster)·장비 강화
// (level/proficiency)·일일 임무(daily)는 그대로 이어받는다. 옛 세이브는
// 자원·장수·장비를 이어받고 새 필드는 기본값으로 채운다.
import {
  accrualFor, OFFLINE_CAP_SECONDS, reserveTroopsOf, settleReserveTroops,
  TRAIN_COST_GOLD, TRAIN_SECONDS, troopCap,
} from './economy.js';
import {
  BASE_MOVE_COOLDOWN_TICKS, createWarState, ensureWeeklyEvent, FACTION_INFO,
  nearestOwnedCastleId, normalizeWar, PRESSURE_REWARD_MAX_CLAIMS, RANKS,
  SUPPORT_COOLDOWN_TICKS, unitTroopCap,
} from './war.js';
import { emptyDaily, emptyWeekly, recordMission } from './missions.js';
import { createMeta, normalizeMeta, recordMetaEvent } from './meta.js';
import {
  buffWithCondition, CHARACTER_KEY, CHARACTER_STAT_CAP, createCharacterRecord,
  newUnitCondition, normalizeCharacter, normalizeUnitCondition,
  UNIT_CONDITION_COOLDOWN_TICKS, UNIT_REST_TICKS, validateCharacterCreation,
} from './hero.js';
import { subjectParticle, topicParticle } from './text.js';
import {
  awardSeasonTraitPoints, availableSeasonTraitPoints, emptyRulerTraits,
  normalizeRulerTraits, TRAIT_TIERS, traitEffects,
} from './traits.js';
import { emptyCheckin, normalizeCheckin } from './retention.js';
import {
  emptyMonetization, EQUIPMENT_GACHA_GEM_COST,
  EQUIPMENT_GACHA_GEM_TEN_COST, GENERAL_GACHA_GEM_COST,
  GENERAL_GACHA_GEM_TEN_COST, normalizeMonetization, STARTING_GEMS,
} from './monetization.js';
import { emptyMultiplayer, normalizeMultiplayer } from './multiplayer.js';

export const SAVE_KEY = 'mug_samgukji_v1';
export const BACKUP_KEY = 'mug_samgukji_v1_backup';
export const STATE_VERSION = 24;

// 특기: 파견 전투에 반영되는 장수 고유 효과
export const SKILLS = {
  charge: { name: '돌격', desc: '공격 파견 시 버프 +6% (별마다 +1%)' },
  bulwark: { name: '수성', desc: '방어 파견 시 버프 +8% (별마다 +1%)' },
  strategy: { name: '군략', desc: '상성 불리 완화(0.7→0.85), 유리 강화(1.3→1.35), 별마다 0.01 강화' },
  valor: { name: '용맹', desc: '무력에 비례해 버프 추가(무력 100당 +10%)' },
  logistics: { name: '군수', desc: '파견 군량 비용 절반 (별마다 5%p 추가 할인)' },
};

// 장수 별 올리기: 중복 복사본을 소모해 ★1→★5. copies에는 본체가 포함되므로
// 소모 가능한 여분은 copies-1이다. 별마다 전 능력치 +2, 특기 효과 소폭 강화.
export const GENERAL_MAX_STARS = 5;
export const STAR_UP_COSTS = [1, 1, 2, 3]; // ★n→★n+1 필요 여분 복사본
export const STAR_STAT_BONUS = 2;
// 장비 돌파: 중복 장비를 소모해 0→5단계. 단계마다 보너스 +10%(강화와 곱연산).
export const EQUIPMENT_MAX_BREAKTHROUGH = 5;
export const BREAKTHROUGH_COSTS = [1, 1, 1, 2, 2];
export const BREAKTHROUGH_BONUS_PCT = 10;

export const RARITY_NAMES = { common: '일반', rare: '희귀', epic: '영웅', legend: '전설' };

// 장비 풀. rarity가 높을수록 드롭 확률이 낮고 보너스가 크다.
export const EQUIPMENT_POOL = [
  { id: 'eq-bronze-sword', name: '청동검', slot: '무기', rarity: 'common', bonus: { force: 5 } },
  { id: 'eq-iron-sword', name: '철검', slot: '무기', rarity: 'common', bonus: { force: 3 } },
  { id: 'eq-iron-armor', name: '철갑', slot: '방어구', rarity: 'common', bonus: { leadership: 4 } },
  { id: 'eq-strategy-book', name: '병법서', slot: '서책', rarity: 'common', bonus: { wits: 5 } },
  { id: 'eq-leather-boots', name: '가죽 장화', slot: '탈것', rarity: 'common', bonus: { leadership: 3 } },
  { id: 'eq-fine-horse', name: '명마', slot: '탈것', rarity: 'rare', bonus: { force: 2, leadership: 3 } },
  { id: 'eq-long-spear', name: '장창', slot: '무기', rarity: 'rare', bonus: { force: 7 } },
  { id: 'eq-scale-armor', name: '비늘갑옷', slot: '방어구', rarity: 'rare', bonus: { leadership: 6 } },
  { id: 'eq-bamboo-scroll', name: '죽간 병서', slot: '서책', rarity: 'rare', bonus: { wits: 7 } },
  { id: 'eq-steel-halberd', name: '강철 극', slot: '무기', rarity: 'epic', bonus: { force: 10, leadership: 2 } },
  { id: 'eq-mirror-armor', name: '명광갑', slot: '방어구', rarity: 'epic', bonus: { leadership: 9, force: 2 } },
  { id: 'eq-star-chart', name: '천문도', slot: '서책', rarity: 'epic', bonus: { wits: 10, leadership: 2 } },
  { id: 'eq-red-hare', name: '적토마', slot: '탈것', rarity: 'epic', bonus: { force: 4, leadership: 6 } },
  { id: 'eq-dragon-blade', name: '청룡언월도', slot: '무기', rarity: 'legend', bonus: { force: 14, leadership: 4 } },
  { id: 'eq-feather-fan', name: '백우선', slot: '서책', rarity: 'legend', bonus: { wits: 14, leadership: 4 } },
  { id: 'eq-serpent-spear', name: '장팔사모', slot: '무기', rarity: 'legend', bonus: { force: 13, wits: 2 } },
  { id: 'eq-golden-armor', name: '황금갑', slot: '방어구', rarity: 'legend', bonus: { leadership: 12, force: 4 } },
  { id: 'eq-bamboo-bow', name: '죽궁', slot: '무기', rarity: 'common', bonus: { force: 4, wits: 1 } },
  { id: 'eq-hemp-cloak', name: '삼베 망토', slot: '방어구', rarity: 'common', bonus: { leadership: 3, wits: 2 } },
  { id: 'eq-iron-fan', name: '철선', slot: '서책', rarity: 'rare', bonus: { wits: 6, force: 2 } },
  { id: 'eq-war-drum', name: '전고', slot: '탈것', rarity: 'rare', bonus: { leadership: 7 } },
  { id: 'eq-tiger-seal', name: '호부', slot: '서책', rarity: 'epic', bonus: { leadership: 8, wits: 5 } },
  { id: 'eq-black-iron-spear', name: '현철창', slot: '무기', rarity: 'epic', bonus: { force: 11, leadership: 3 } },
  { id: 'eq-jade-seal', name: '옥새', slot: '서책', rarity: 'legend', bonus: { leadership: 10, wits: 8 } },
  { id: 'eq-sky-piercer', name: '방천화극', slot: '무기', rarity: 'legend', bonus: { force: 15, leadership: 3 } },
];
const RARITY_WEIGHT = { common: 50, rare: 30, epic: 15, legend: 5 };
export const EQUIPMENT_MAX_LEVEL = 10;

// 장비 뽑기: 금으로만 돌리고 등급 확률·천장을 화면에 공개한다.
export const EQUIPMENT_GACHA_COST = 800;
export const EQUIPMENT_GACHA_TEN_COST = 7200;
export const EQUIPMENT_GACHA_RATES = {
  common: 55, rare: 30, epic: 12, legend: 3,
};
export const EQUIPMENT_GACHA_EPIC_PITY = 30;
export const EQUIPMENT_GACHA_LEGEND_PITY = 80;

// 장수 뽑기: 자기 세력 장수(시작 장수 포함)를 랜덤으로 뽑는다. 원하는 장수를
// 확정으로 데려오는 등용(1,100~6,800금+명성)보다 싸게 돌리되 누구를 얻을지는
// 운에 맡기고, 중복은 별 재료로 쌓인다. 등급 가중치는 풀에 있는 등급끼리
// 정규화해 실제 확률을 화면에 공개한다.
export const GENERAL_GACHA_COST = 1000;
export const GENERAL_GACHA_TEN_COST = 9000;
export const GENERAL_GACHA_WEIGHTS = {
  common: 55, rare: 30, epic: 12, legend: 3,
};
export const GENERAL_GACHA_EPIC_PITY = 30;

function startGeneral(data, faction) {
  return data.generals.find((g) => g.unlock === 'start' && g.faction === faction) ||
    data.generals.find((g) => g.unlock === 'start') || data.generals[0];
}

function generalRecord(g) {
  return {
    id: g.id,
    stats: { force: g.stats.force, wits: g.stats.wits, leadership: g.stats.leadership },
    proficiency: { force: 0, wits: 0, leadership: 0 },
    troopType: g.troopType,
    copies: 1, // 중복은 사라지지 않고 별 올리기 재료로 쌓인다
    stars: 1,
  };
}

export function createNewState(data, now, factionId) {
  const playerFaction = FACTION_INFO[factionId] ? factionId : 'wu';
  const g = startGeneral(data, playerFaction);
  const home = data.fortresses.find((f) => f.id === FACTION_INFO[playerFaction].home);
  return {
    version: STATE_VERSION,
    playerFaction,
    gold: 6000,
    gems: STARTING_GEMS, // 프리미엄 재화. 뽑기·상점에서 금 대신 쓴다
    grain: 1800,
    fame: 0,
    troops: 700,
    reserveTroops: 0, // 상한을 넘어 돌아온 병력 (대기 병력이 줄면 자동 충원)
    rank: 0,
    facilities: { market: 1, farm: 1, barracks: 1, wall: 1 },
    general: generalRecord(g),
    character: null, // 군주 캐릭터. 세력 선택 직후 생성 화면에서 만든다.
    characterDeferred: false, // '나중에 하기'를 고르면 자동 안내를 다시 띄우지 않는다
    rulerTraits: emptyRulerTraits(), // 관직별 2택 1 군주 특성·시즌 특성 포인트
    checkin: emptyCheckin(), // 7일 연속 접속 보상 기록
    monetization: emptyMonetization(), // 광고 보상 횟수·상점 구매 수
    multiplayer: emptyMultiplayer(), // 멀티 준비 상태 (기본 로컬 폴백)
    campaign: { number: 1, challengeLevel: 0, startedAt: now }, // 천하통일 뒤 새 판·도전 단계
    // 계정 도감: 판이 바뀌어도 남는 장수 수집(별·복사본·수련 스탯).
    account: { generals: { [g.id]: generalRecord(g) }, shards: 0 },
    roster: [],
    training: null,
    equipment: [
      {
        id: 'eq-iron-sword', name: '철검', slot: '무기', rarity: 'common',
        bonus: { force: 3 }, equipped: true, equippedBy: 'main',
        level: 0, proficiency: 0, copies: 1,
        breakthrough: 0,
      },
    ],
    war: createWarState(data, now),
    gacha: { pityEpic: 0, pityLegend: 0, totalDraws: 0 },
    generalGacha: { pityEpic: 0, totalDraws: 0 },
    winStreak: 0,
    pendingOffline: null,
    offlineCarry: { gold: 0, grain: 0 },
    clockMaxSeen: now,
    settings: { sound: true, vibration: true },
    record: { captures: 0, losses: 0 },
    daily: emptyDaily(now),
    weekly: emptyWeekly(now),
    meta: createMeta(now),
    seenGuide: false,
    uxProgress: {
      recruited: false, dispatched: false, guideDismissed: false,
      targetSelected: false,
    },
    units: [Object.assign({
      id: 'unit-1', generalKey: 'main', troopType: g.troopType, size: 300,
      formation: 'balanced', station: FACTION_INFO[playerFaction].home,
    }, newUnitCondition())],
    recruitTick: { tick: -1, amount: 0 },
    baseCastleId: FACTION_INFO[playerFaction].home, // 거점 (징병 기본 도시)
    recruitCastleId: null, // 징병 도시 고정. null이면 거점을 따라간다
    baseMoveCooldownUntilTick: 0,
    homeLog: [(home ? home.name : '본거지') + '에 부임했다. 지도에서 병력을 보낼 성을 정하자.'],
    lastSeen: now,
  };
}

function num(value, fallback, min) {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.max(min === undefined ? 0 : min, n);
}

function normalizeGeneralRecord(raw, data, fallback) {
  const rg = raw && typeof raw === 'object' ? raw : {};
  const known = typeof rg.id === 'string' && data.generals.some((g) => g.id === rg.id);
  const base = known
    ? generalRecord(data.generals.find((g) => g.id === rg.id))
    : fallback;
  if (!base) return null;
  return {
    id: known ? rg.id : base.id,
    stats: {
      force: num(rg.stats && rg.stats.force, base.stats.force, 1),
      wits: num(rg.stats && rg.stats.wits, base.stats.wits, 1),
      leadership: num(rg.stats && rg.stats.leadership, base.stats.leadership, 1),
    },
    proficiency: {
      force: Math.min(99, num(rg.proficiency && rg.proficiency.force, 0)),
      wits: Math.min(99, num(rg.proficiency && rg.proficiency.wits, 0)),
      leadership: Math.min(99, num(rg.proficiency && rg.proficiency.leadership, 0)),
    },
    troopType: typeof rg.troopType === 'string' ? rg.troopType : base.troopType,
    copies: Math.max(1, Math.floor(num(rg.copies, base.copies || 1, 1))),
    stars: Math.min(GENERAL_MAX_STARS,
      Math.max(1, Math.floor(num(rg.stars, base.stars || 1, 1)))),
  };
}

// 누락·손상 필드를 기본값으로 채우고 음수를 막는다.
export function normalizeState(raw, data, now) {
  const factionId = raw && FACTION_INFO[raw.playerFaction] ? raw.playerFaction : 'wu';
  const base = createNewState(data, now, factionId);
  if (!raw || typeof raw !== 'object') return base;
  const s = Object.assign({}, base, raw);
  s.playerFaction = factionId;
  s.gold = num(raw.gold, base.gold);
  // 보석이 없던 옛 세이브에는 시작 보석을 한 번 준다.
  s.gems = Math.floor(num(raw.gems, STARTING_GEMS));
  s.grain = num(raw.grain, base.grain);
  s.fame = Math.max(-10000, Math.floor(typeof raw.fame === 'number' && Number.isFinite(raw.fame) ? raw.fame : base.fame));
  s.rank = Math.min(RANKS.length - 1, Math.floor(num(raw.rank, 0)));
  const facilityLevel = (v) => Math.min(15,
    Math.max(1, Math.floor(num(v, 1, 1))));
  s.facilities = {
    market: facilityLevel(raw.facilities && raw.facilities.market),
    farm: facilityLevel(raw.facilities && raw.facilities.farm),
    barracks: facilityLevel(raw.facilities && raw.facilities.barracks),
    wall: facilityLevel(raw.facilities && raw.facilities.wall),
  };
  // 대기 병력은 상한까지만 담고, 넘는 만큼은 예비 병력으로 분리한다.
  // 실제 분리는 군주·시설이 확정된 뒤(normalize 끝)에서 한다.
  s.troops = Math.floor(num(raw.troops, base.troops));
  s.reserveTroops = Math.floor(num(raw.reserveTroops, 0));
  s.general = normalizeGeneralRecord(raw.general, data, base.general);
  // 군주 캐릭터 (version 9 도입, version 11부터 부대 편성 제외). 옛 세이브에는 없으므로 null로 두고
  // 접속 시 생성 화면으로 유도한다(게임을 막지 않는다).
  s.character = normalizeCharacter(raw.character);
  s.characterDeferred = Boolean(raw.characterDeferred);
  s.rulerTraits = normalizeRulerTraits(raw.rulerTraits);
  s.checkin = normalizeCheckin(raw.checkin);
  s.monetization = normalizeMonetization(raw.monetization);
  s.multiplayer = normalizeMultiplayer(raw.multiplayer);
  const rawCampaign = raw.campaign && typeof raw.campaign === 'object'
    ? raw.campaign : {};
  s.campaign = {
    number: Math.max(1, Math.floor(num(rawCampaign.number, 1, 1))),
    challengeLevel: Math.min(5,
      Math.floor(num(rawCampaign.challengeLevel, 0))),
    startedAt: num(rawCampaign.startedAt, now),
  };
  // 장수단: 아는 장수만 남기고, 중복 기록은 copies로 합쳐 쌓는다.
  // 주장수와 같은 장수가 장수단에 있으면 주장수 copies에 더한다.
  const rosterById = new Map();
  for (const record of (Array.isArray(raw.roster) ? raw.roster : [])
    .map((r) => normalizeGeneralRecord(r, data, null)).filter(Boolean)) {
    if (record.id === s.general.id) {
      s.general.copies += record.copies;
      s.general.stars = Math.max(s.general.stars || 1, record.stars || 1);
      continue;
    }
    const existing = rosterById.get(record.id);
    if (!existing) {
      rosterById.set(record.id, record);
    } else {
      existing.copies += record.copies;
      existing.stars = Math.max(existing.stars || 1, record.stars || 1);
      for (const stat of ['force', 'wits', 'leadership']) {
        existing.stats[stat] = Math.max(existing.stats[stat], record.stats[stat]);
        existing.proficiency[stat] = Math.max(
          existing.proficiency[stat], record.proficiency[stat]);
      }
    }
  }
  s.roster = Array.from(rosterById.values());
  // 계정 도감 마이그레이션: 옛 세이브는 지금 등용 중인 장수를 도감으로
  // 이관한다. 도감과 이번 판 기록이 갈라지면 더 큰 쪽(별·복사본·스탯)을 남긴다.
  const accountGenerals = {};
  const rawAccount = raw.account && typeof raw.account === 'object' &&
    raw.account.generals && typeof raw.account.generals === 'object'
    ? raw.account.generals : {};
  for (const [id, record] of Object.entries(rawAccount)) {
    const normalized = normalizeGeneralRecord(
      Object.assign({}, record, { id }), data, null);
    if (normalized) accountGenerals[id] = normalized;
  }
  for (const record of [s.general, ...s.roster]) {
    const existing = accountGenerals[record.id];
    if (!existing) {
      accountGenerals[record.id] = JSON.parse(JSON.stringify(record));
    } else {
      existing.copies = Math.max(existing.copies || 1, record.copies || 1);
      existing.stars = Math.max(existing.stars || 1, record.stars || 1);
      for (const stat of ['force', 'wits', 'leadership']) {
        existing.stats[stat] = Math.max(existing.stats[stat], record.stats[stat]);
        existing.proficiency[stat] = Math.max(
          existing.proficiency[stat], record.proficiency[stat]);
      }
      // 이번 판 기록도 도감의 성장치를 따라간다(별·복사본이 줄지 않게).
      record.copies = existing.copies;
      record.stars = existing.stars;
      for (const stat of ['force', 'wits', 'leadership']) {
        record.stats[stat] = Math.max(record.stats[stat], existing.stats[stat]);
      }
    }
  }
  s.account = {
    generals: accountGenerals,
    shards: Math.max(0, Math.floor(num(
      raw.account && raw.account.shards, 0))),
  };
  s.training =
    raw.training && typeof raw.training === 'object' && raw.training.stat && raw.training.endsAt
      ? {
          stat: raw.training.stat,
          endsAt: num(raw.training.endsAt, now),
          generalId: typeof raw.training.generalId === 'string' ? raw.training.generalId : 'main',
          // 연속 수련 예약(남은 회차). 옛 세이브에는 없어 0으로 채운다.
          queue: Math.max(0, Math.min(3, Math.floor(num(raw.training.queue, 0)))),
        }
      : null;
  const normalizedEquipment = Array.isArray(raw.equipment)
    ? raw.equipment.filter((e) => e && e.id && e.name).map((e) => ({
        id: String(e.id),
        name: String(e.name),
        slot: String(e.slot || '기타'),
        rarity: RARITY_NAMES[e.rarity] ? e.rarity : 'common',
        bonus: (() => {
          const known = EQUIPMENT_POOL.find((x) => x.id === e.id);
          if (known) return Object.assign({}, known.bonus);
          const clean = {};
          if (e.bonus && typeof e.bonus === 'object') {
            for (const k of ['force', 'wits', 'leadership']) {
              const v = Number(e.bonus[k]);
              if (Number.isFinite(v)) clean[k] = Math.max(0, Math.min(30, v));
            }
          }
          return clean;
        })(),
        equipped: Boolean(e.equipped),
        equippedBy: typeof e.equippedBy === 'string' && e.equippedBy
          ? e.equippedBy : null,
        level: Math.min(EQUIPMENT_MAX_LEVEL, Math.floor(num(e.level, 0))),
        proficiency: Math.min(99, num(e.proficiency, 0)),
        copies: Math.max(1, Math.floor(num(e.copies, 1, 1))),
        breakthrough: Math.min(EQUIPMENT_MAX_BREAKTHROUGH,
          Math.floor(num(e.breakthrough, 0))),
      }))
    : base.equipment;
  // 같은 장비가 여러 줄로 저장돼 있으면 한 줄로 합치고 copies를 더한다.
  // 강화 단계·숙련도는 가장 높은 값을, 장착 여부는 하나라도 켜졌으면 유지한다.
  const equipmentById = new Map();
  for (const item of normalizedEquipment) {
    const existing = equipmentById.get(item.id);
    if (!existing) {
      equipmentById.set(item.id, item);
    } else {
      existing.copies += item.copies;
      existing.breakthrough = Math.max(
        existing.breakthrough || 0, item.breakthrough || 0);
      existing.level = Math.max(existing.level, item.level);
      existing.proficiency = Math.max(existing.proficiency, item.proficiency);
      existing.equipped = existing.equipped || item.equipped;
      if (!existing.equippedBy && item.equippedBy) {
        existing.equippedBy = item.equippedBy;
      }
    }
  }
  s.equipment = Array.from(equipmentById.values());
  // 장비 소유자 정리: equippedBy가 없는 옛 장착 장비는 군주(없으면 주장수)
  // 장비로 이관하고, 이번 판에 없는 장수 장비는 해제한다(장비 자체는 계정 유지).
  // 같은 소유자·같은 슬롯이 겹치면 먼저 것만 장착 상태로 남긴다.
  const validOwners = new Set([
    ...(s.character ? [CHARACTER_KEY] : []),
    'main', ...s.roster.map((r) => r.id),
  ]);
  const takenSlots = new Set();
  // 같은 소유자·슬롯이 겹치면 강화·돌파가 높은 쪽을 장착 상태로 남긴다.
  s.equipment.sort((a, b) =>
    ((b.level || 0) + (b.breakthrough || 0)) -
    ((a.level || 0) + (a.breakthrough || 0)));
  for (const item of s.equipment) {
    let owner = item.equippedBy;
    if (owner === s.general.id) owner = 'main';
    if (item.equipped && !owner) owner = s.character ? CHARACTER_KEY : 'main';
    if (!item.equipped || !validOwners.has(owner)) owner = null;
    if (owner && owner !== CHARACTER_KEY && s.character &&
        !['무기', '방어구'].includes(item.slot)) {
      owner = null; // 장수는 무기·방어구 2슬롯만
    }
    const slotKey = owner ? owner + '|' + item.slot : null;
    if (slotKey && takenSlots.has(slotKey)) owner = null;
    if (slotKey && owner) takenSlots.add(slotKey);
    item.equippedBy = owner;
    item.equipped = Boolean(owner);
  }
  const rawGacha = raw.gacha && typeof raw.gacha === 'object' ? raw.gacha : {};
  s.gacha = {
    pityEpic: Math.min(EQUIPMENT_GACHA_EPIC_PITY - 1,
      Math.floor(num(rawGacha.pityEpic, 0))),
    pityLegend: Math.min(EQUIPMENT_GACHA_LEGEND_PITY - 1,
      Math.floor(num(rawGacha.pityLegend, 0))),
    totalDraws: Math.floor(num(rawGacha.totalDraws, 0)),
  };
  const rawGeneralGacha = raw.generalGacha && typeof raw.generalGacha === 'object'
    ? raw.generalGacha : {};
  s.generalGacha = {
    pityEpic: Math.min(GENERAL_GACHA_EPIC_PITY - 1,
      Math.floor(num(rawGeneralGacha.pityEpic, 0))),
    totalDraws: Math.floor(num(rawGeneralGacha.totalDraws, 0)),
  };
  s.winStreak = Math.min(99, Math.floor(num(raw.winStreak, 0)));
  // 옛 세이브에는 war가 없거나 성 구성이 다르다. 자원·장수·장비는 이어받고
  // 지도는 id가 맞는 성만 이어받는다.
  s.war = normalizeWar(raw.war, data, now);
  delete s.battle;
  s.pendingOffline = raw.pendingOffline &&
      typeof raw.pendingOffline === 'object'
    ? {
        gold: Math.floor(num(raw.pendingOffline.gold, 0)),
        grain: Math.floor(num(raw.pendingOffline.grain, 0)),
        seconds: Math.floor(num(raw.pendingOffline.seconds, 0)),
        capped: Boolean(raw.pendingOffline.capped),
        warSummary: Array.isArray(raw.pendingOffline.warSummary)
          ? raw.pendingOffline.warSummary.slice(-6).map(String) : [],
      }
    : null;
  s.offlineCarry = {
    gold: Math.min(0.999, num(raw.offlineCarry && raw.offlineCarry.gold, 0)),
    grain: Math.min(0.999, num(raw.offlineCarry && raw.offlineCarry.grain, 0)),
  };
  s.clockMaxSeen = Math.max(now, num(raw.clockMaxSeen, now));
  s.settings = {
    sound: !raw.settings || raw.settings.sound !== false,
    vibration: !raw.settings || raw.settings.vibration !== false,
  };
  s.record = {
    captures: Math.floor(num(raw.record && raw.record.captures, 0)),
    losses: Math.floor(num(raw.record && raw.record.losses, 0)),
  };
  s.daily = raw.daily && typeof raw.daily === 'object' && typeof raw.daily.date === 'string'
    ? {
        date: raw.daily.date,
        progress: raw.daily.progress && typeof raw.daily.progress === 'object'
          ? raw.daily.progress : {},
        claimed: raw.daily.claimed && typeof raw.daily.claimed === 'object'
          ? raw.daily.claimed : {},
        missionIds: Array.isArray(raw.daily.missionIds)
          ? raw.daily.missionIds.filter((id) => typeof id === 'string')
          : undefined,
      }
    : emptyDaily(now);
  s.weekly = raw.weekly && typeof raw.weekly === 'object' &&
      typeof raw.weekly.week === 'string'
    ? {
        week: raw.weekly.week,
        progress: raw.weekly.progress && typeof raw.weekly.progress === 'object'
          ? raw.weekly.progress : {},
        claimed: raw.weekly.claimed && typeof raw.weekly.claimed === 'object'
          ? raw.weekly.claimed : {},
        missionIds: Array.isArray(raw.weekly.missionIds)
          ? raw.weekly.missionIds.filter((id) => typeof id === 'string')
          : undefined,
      }
    : emptyWeekly(now);
  // 시즌·업적·기록. 옛 세이브는 기존 전적·뽑기 횟수·관직·연승으로
  // 누적 기록을 이어받고, 시즌은 지금부터 새로 시작한다.
  s.meta = normalizeMeta(raw.meta, now, {
    captures: s.record.captures,
    losses: s.record.losses,
    gacha: s.gacha.totalDraws,
    generalGacha: s.generalGacha.totalDraws,
    peakRank: s.rank,
    bestStreak: s.winStreak,
    fameEarned: Math.floor(s.fame) +
      RANKS.slice(1, s.rank + 1).reduce((sum, r) => sum + r.fameCost, 0),
  });
  // 처음 플레이 안내 진행도. 옛 세이브는 병력·전적·파견 중 부대로 추정한다.
  const rawUx = raw.uxProgress && typeof raw.uxProgress === 'object' ? raw.uxProgress : {};
  const hasPlayerContingent = Object.values(s.war.castles).some((castle) =>
    castle.attackers.concat(castle.defenders).some(
      (c) => c.memberId === 'player' || String(c.memberId).startsWith('gen:') ||
        String(c.memberId).startsWith('unit:')));
  const dispatchedBefore = Boolean(rawUx.dispatched) || hasPlayerContingent ||
    s.record.captures > 0 || Number(s.daily.progress.dispatch || 0) > 0;
  s.uxProgress = {
    recruited: Boolean(rawUx.recruited) || dispatchedBefore || s.troops > 0,
    dispatched: dispatchedBefore,
    guideDismissed: Boolean(rawUx.guideDismissed),
    targetSelected: Boolean(rawUx.targetSelected) || dispatchedBefore,
  };
  s.homeLog = Array.isArray(raw.homeLog) ? raw.homeLog.slice(-20).map(String) : base.homeLog;
  s.lastSeen = num(raw.lastSeen, now);
  // 부대 편성: 최대 5개, 장수는 한 부대에만. 없으면 주장수 1부대를 만든다.
  // station(마지막으로 머문 성)은 행군 출발점이다. 옛 세이브는 집결 중인 성,
  // 없으면 세력 본거지로 채운다.
  const validKeys = new Set(unitGenerals(s).map(({ key }) => key));
  const usedGenerals = new Set();
  const usedUnitIds = new Set();
  const homeId = FACTION_INFO[factionId].home;
  // version 11 마이그레이션: 군주는 부대장이 될 수 없다. 옛 세이브에서
  // 캐릭터가 맡던 부대는 비어 있는 장수에게 그대로 넘겨 행군·집결 병력을
  // 유지하고, 맡을 장수가 없으면 그 병력을 영지로 돌려준 뒤 슬롯을 비운다.
  const rawUnits = Array.isArray(raw.units) ? raw.units : [];
  const keptRawUnits = [];
  const keptGeneralKeys = new Set();
  for (const u of rawUnits) {
    if (!u || typeof u !== 'object' || !validKeys.has(u.generalKey) ||
        keptGeneralKeys.has(u.generalKey) || keptRawUnits.length >= 5) continue;
    keptGeneralKeys.add(u.generalKey);
    keptRawUnits.push(u);
  }
  const characterRawUnits = rawUnits.filter(
    (u) => u && typeof u === 'object' && u.generalKey === CHARACTER_KEY);
  const unusedGenerals = unitGenerals(s).filter(
    ({ key }) => !keptGeneralKeys.has(key));
  const migratedEntries = [];
  let returnedCharacterTroops = 0;
  for (const rawUnit of characterRawUnits) {
    const unitId = typeof rawUnit.id === 'string' && rawUnit.id ? rawUnit.id : null;
    const memberId = unitId ? 'unit:' + unitId : null;
    const deployedEntries = [];
    if (memberId) {
      for (const fortress of data.fortresses) {
        const castle = s.war.castles[fortress.id];
        for (const side of ['attackers', 'defenders']) {
          for (const contingent of castle[side]) {
            if (contingent.memberId === memberId) {
              deployedEntries.push({ castle, side, contingent });
            }
          }
        }
      }
    }
    const marchEntries = unitId
      ? (s.war.marches || []).filter((m) => m.unitId === unitId) : [];
    const replacement = keptRawUnits.length < 5 ? unusedGenerals.shift() : null;
    if (replacement) {
      keptGeneralKeys.add(replacement.key);
      keptRawUnits.push(Object.assign({}, rawUnit, {
        generalKey: replacement.key,
      }));
      migratedEntries.push({
        replacement,
        deployedEntries,
        marchEntries,
        condition: normalizeUnitCondition(rawUnit),
      });
    } else {
      for (const { castle, side, contingent } of deployedEntries) {
        returnedCharacterTroops += contingent.troops;
        castle[side] = castle[side].filter((c) => c !== contingent);
      }
      for (const march of marchEntries) {
        returnedCharacterTroops += march.troops;
      }
      if (marchEntries.length > 0) {
        s.war.marches = s.war.marches.filter((m) => m.unitId !== unitId);
      }
    }
  }
  if (returnedCharacterTroops > 0) s.troops += returnedCharacterTroops;
  if (characterRawUnits.length > 0 && s.character) {
    const replacementName = migratedEntries.length > 0
      ? generalDisplayName(data, migratedEntries[0].replacement) : null;
    s.homeLog.push(s.character.name + topicParticle(s.character.name) +
      ' 이제 군주로 전체 부대를 지휘한다.' +
      (replacementName
        ? ' 맡던 부대는 ' + replacementName + '에게 넘겼다.'
        : returnedCharacterTroops > 0
          ? ' 맡던 부대 병력 ' + returnedCharacterTroops + '명은 영지로 돌아왔다.'
          : ' 맡던 부대 슬롯은 비웠다.'));
    s.homeLog = s.homeLog.slice(-20);
  }
  const stationOf = (u) => {
    if (typeof u.station === 'string' && s.war.castles[u.station]) return u.station;
    const memberId = 'unit:' + u.id;
    const deployed = data.fortresses.find((f) => {
      const castle = s.war.castles[f.id];
      return castle.attackers.concat(castle.defenders)
        .some((c) => c.memberId === memberId);
    });
    return deployed ? deployed.id : homeId;
  };
  s.units = keptRawUnits
    .filter((u) => !usedGenerals.has(u.generalKey))
    .map((u, i) => {
      usedGenerals.add(u.generalKey);
      const record = findGeneralRecord(s, u.generalKey);
      let unitId = typeof u.id === 'string' && u.id ? u.id : 'unit-' + (i + 1);
      if (usedUnitIds.has(unitId)) {
        let suffix = i + 1;
        while (usedUnitIds.has('unit-' + suffix)) suffix += 1;
        unitId = 'unit-' + suffix;
      }
      usedUnitIds.add(unitId);
      const unit = {
        id: unitId,
        generalKey: u.generalKey,
        troopType: typeof u.troopType === 'string' ? u.troopType
          : (record ? record.troopType : 'infantry'),
        size: Math.max(100, Math.min(4500,
          Math.round(num(u.size, 300) / 10) * 10 || 300)),
        formation: ['balanced', 'assault', 'shield', 'maneuver']
          .includes(u.formation) ? u.formation : 'balanced',
      };
      unit.retrainingUntilTick = Math.max(0,
        Math.floor(num(u.retrainingUntilTick, 0)));
      unit.station = stationOf(Object.assign({}, u, { id: unit.id }));
      Object.assign(unit, normalizeUnitCondition(u));
      return unit;
    });
  if (s.units.length === 0) {
    s.units = [Object.assign({
      id: 'unit-1', generalKey: 'main', troopType: s.general.troopType, size: 300,
      formation: 'balanced', station: homeId,
    }, newUnitCondition())];
  }
  // 집결 중이면 그 성, 행군 중이면 출발/집결 성을 station으로 맞춘다.
  // 대기 부대의 station이 적 성이면 가장 가까운 아군 성으로 복구해
  // 다음 파견이 이유 없이 막히지 않게 한다.
  for (const unit of s.units) {
    const memberId = 'unit:' + unit.id;
    const deployed = data.fortresses.find((f) => {
      const castle = s.war.castles[f.id];
      return castle.attackers.concat(castle.defenders)
        .some((c) => c.memberId === memberId);
    });
    const march = (s.war.marches || []).find((m) => m.unitId === unit.id);
    if (deployed) unit.station = deployed.id;
    else if (march) {
      const preferred = march.phase === 'rally-wait' ? march.rally : march.from;
      unit.station = s.war.castles[preferred] &&
        s.war.castles[preferred].owner === factionId
        ? preferred : nearestOwnedCastleId(s, data, preferred, factionId);
    } else if (!s.war.castles[unit.station] ||
        s.war.castles[unit.station].owner !== factionId) {
      unit.station = nearestOwnedCastleId(s, data, unit.station, factionId);
    }
  }
  // 교체된 장수 기준으로 행군·집결 기록의 이름·특기·버프를 다시 맞춘다.
  // 병력과 위치는 그대로라 마이그레이션 중 병력이 사라지지 않는다.
  for (const migrated of migratedEntries) {
    const record = migrated.replacement.record;
    const generalData = data.generals.find((g) => g.id === record.id);
    const skill = generalData ? generalData.skill : null;
    const stats = migrated.replacement.key === 'main'
      ? effectiveStats(s) : record.stats;
    const baseFor = (defending) => {
      let buff = (RANKS[s.rank] ? RANKS[s.rank].buff : 0) +
        stats.leadership / 500;
      if (skill === 'valor') buff += stats.force / 1000;
      const starExtra = 0.01 * (generalStars(record) - 1);
      if (skill === 'charge' && !defending) buff += 0.06 + starExtra;
      if (skill === 'bulwark' && defending) buff += 0.08 + starExtra;
      return buff;
    };
    const applyEntry = (entry, defending) => {
      entry.name = generalDisplayName(data, migrated.replacement);
      entry.skill = skill;
      entry.stars = generalStars(record);
      entry.baseBuff = baseFor(defending);
      entry.conditionFactor = typeof entry.conditionFactor === 'number'
        ? entry.conditionFactor : 0;
      entry.buff = buffWithCondition(entry.baseBuff, entry.conditionFactor);
    };
    for (const { castle, side, contingent } of migrated.deployedEntries) {
      applyEntry(contingent, side === 'defenders' &&
        castle.owner === factionId);
    }
    for (const march of migrated.marchEntries) {
      applyEntry(march, s.war.castles[march.to] &&
        s.war.castles[march.to].owner === factionId);
    }
  }
  // 거점·징병 도시 (version 18). 옛 세이브는 본거지를 거점으로,
  // 징병 도시는 거점 따라가기로 시작한다.
  const validCastleId = (id) => typeof id === 'string' &&
    data.fortresses.some((f) => f.id === id) ? id : null;
  s.baseCastleId = validCastleId(raw.baseCastleId) || homeId;
  s.recruitCastleId = validCastleId(raw.recruitCastleId);
  s.baseMoveCooldownUntilTick = Math.max(0,
    Math.floor(num(raw.baseMoveCooldownUntilTick, 0)));
  s.recruitTick = raw.recruitTick && typeof raw.recruitTick === 'object'
    ? {
        tick: Math.floor(num(raw.recruitTick.tick, -1, -1)),
        amount: Math.max(0, Math.floor(num(raw.recruitTick.amount, 0))),
      }
    : { tick: -1, amount: 0 };
  // 부대 편성 병력은 부대 상한(관직·장수 통솔) 안으로 맞춘다.
  for (const unit of s.units) {
    const cap = unitTroopCap(s,
      generalEffectiveStats(s, unit.generalKey).leadership);
    unit.size = Math.max(100, Math.min(cap, unit.size));
  }
  // 상한 초과 보유 세이브 정리: 대기 병력은 상한까지, 초과분은 예비 병력으로.
  // 총병력은 그대로라 병사가 사라지지 않는다.
  const cap = troopCap(s);
  if (s.troops > cap) {
    s.reserveTroops = reserveTroopsOf(s) + (s.troops - cap);
    s.troops = cap;
  }
  settleReserveTroops(s);
  ensureWeeklyEvent(s, data, now);
  // 쿨다운 보정: 새 판(tickCount 0 리셋) 전후로 옛 틱 기준 값이 남으면
  // 거점 이동·훈련·휴식이 영구히 잠긴다. 각 쿨다운의 최대 길이만큼만 허용한다.
  const tick = s.war.tickCount || 0;
  const clampTick = (value, maxAhead) =>
    Math.min(Math.max(0, Math.floor(value || 0)), tick + maxAhead);
  s.baseMoveCooldownUntilTick = clampTick(
    s.baseMoveCooldownUntilTick, BASE_MOVE_COOLDOWN_TICKS);
  delete s.baseMoveCooldownUntil;
  for (const unit of s.units) {
    unit.nextTrainTick = clampTick(
      unit.nextTrainTick, UNIT_CONDITION_COOLDOWN_TICKS);
    unit.nextRestTick = clampTick(
      unit.nextRestTick, UNIT_CONDITION_COOLDOWN_TICKS);
    unit.restingUntilTick = clampTick(unit.restingUntilTick, UNIT_REST_TICKS);
    unit.retrainingUntilTick = clampTick(unit.retrainingUntilTick, 36);
  }
  if (s.recruitTick && s.recruitTick.tick > tick) {
    s.recruitTick = { tick: -1, amount: 0 };
  }
  s.war.supportCooldownUntilTick = clampTick(
    s.war.supportCooldownUntilTick, SUPPORT_COOLDOWN_TICKS);
  if (s.war.supportRequest) {
    s.war.supportRequest.expiresTick = clampTick(
      s.war.supportRequest.expiresTick, 36);
  }
  const dip = s.war.diplomacy;
  if (dip) {
    for (const rel of Object.values(dip.relations || {})) {
      rel.untilTick = clampTick(rel.untilTick, 90);
    }
    for (const faction of Object.keys(dip.betrayedUntil || {})) {
      dip.betrayedUntil[faction] = clampTick(dip.betrayedUntil[faction], 120);
    }
  }
  const tactics = s.war.tactics;
  if (tactics) {
    for (const castleId of Object.keys(tactics.cooldowns || {})) {
      tactics.cooldowns[castleId] = clampTick(tactics.cooldowns[castleId], 24);
    }
    for (const castleId of Object.keys(tactics.ambushBuffs || {})) {
      tactics.ambushBuffs[castleId] = clampTick(tactics.ambushBuffs[castleId], 6);
    }
  }
  // 통일·견제 보상 플래그 마이그레이션: 옛 세이브에서 이미 받은 보상은
  // 기록·수령 표시로 추정해 재수령 파밍을 막는다.
  const endgame = s.war.endgame;
  if (endgame) {
    const history = s.meta && Array.isArray(s.meta.unificationHistory)
      ? s.meta.unificationHistory : [];
    if (!endgame.unificationRewardCampaign &&
        (endgame.rewardClaimed || history.some((h) =>
          h.campaign === s.campaign.number && h.faction === s.playerFaction))) {
      endgame.unificationRewardCampaign = s.campaign.number;
      endgame.rewardClaimed = true;
    }
    endgame.pressureRewardClaims = Math.min(PRESSURE_REWARD_MAX_CLAIMS,
      Math.max(endgame.pressureRewardClaims || 0,
        endgame.pressureRewardClaimed ? 1 : 0));
    endgame.pressureCooldownUntilTick = clampTick(
      endgame.pressureCooldownUntilTick, 180);
    endgame.pressureExpiresTick = clampTick(endgame.pressureExpiresTick, 360);
  }
  // 유효하지 않은 부대 참조(중복·초과·삭제된 부대)의 집결·행군 병력은
  // 고아로 남기지 않고 예비 병력으로 돌려 총병력을 보존한다.
  {
    const validUnitIds = new Set(s.units.map((u) => u.id));
    let orphanTroops = 0;
    for (const fortress of data.fortresses) {
      const castle = s.war.castles[fortress.id];
      for (const side of ['attackers', 'defenders']) {
        castle[side] = castle[side].filter((c) => {
          const orphan = String(c.memberId).startsWith('unit:') &&
            !validUnitIds.has(String(c.memberId).slice(5));
          if (orphan) orphanTroops += c.troops || 0;
          return !orphan;
        });
      }
    }
    s.war.marches = (s.war.marches || []).filter((m) => {
      const orphan = !validUnitIds.has(m.unitId);
      if (orphan) orphanTroops += m.troops || 0;
      return !orphan;
    });
    if (orphanTroops > 0) {
      s.reserveTroops = reserveTroopsOf(s) + orphanTroops;
      settleReserveTroops(s);
    }
  }
  s.version = STATE_VERSION;
  return s;
}

export function saveState(state) {
  try {
    state.lastSeen = Date.now();
    localStorage.setItem(SAVE_KEY, JSON.stringify(state));
    return true;
  } catch (err) {
    console.error('세이브 저장 실패', err);
    return false;
  }
}

// 반환: { state, recovered, isNew } — 세이브가 없으면 isNew(세력 선택 화면용),
// 손상 시 백업 키에 원본을 보관하고 새 게임으로 복구
export function loadState(data, now) {
  let rawText = null;
  try {
    rawText = localStorage.getItem(SAVE_KEY);
  } catch (err) {
    console.error('세이브 읽기 실패', err);
  }
  if (!rawText) return { state: createNewState(data, now), recovered: false, isNew: true };
  try {
    const parsed = JSON.parse(rawText);
    return { state: normalizeState(parsed, data, now), recovered: false, isNew: false };
  } catch (err) {
    console.error('세이브 손상, 백업 후 새 게임으로 복구', err);
    try {
      localStorage.setItem(BACKUP_KEY, rawText);
    } catch (backupErr) {
      console.error('백업 저장 실패', backupErr);
    }
    return { state: createNewState(data, now), recovered: true, isNew: false };
  }
}

export function clearSave() {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch (err) {
    console.error('세이브 삭제 실패', err);
  }
}

export function exportSave(state) {
  const json = JSON.stringify(state);
  return btoa(unescape(encodeURIComponent(json)));
}

export function importSave(code, data, now) {
  const json = decodeURIComponent(escape(atob(String(code).trim())));
  const parsed = JSON.parse(json);
  return normalizeState(parsed, data, now);
}

// ---------- 장수단 ----------

// 군주 + 주장수 + 장수단을 [{ key, record, isMain, isCharacter }]로.
// key는 'character'(군주), 'main'(주장수) 또는 장수 id다. 수련 대상 목록이다.
export function allGenerals(state) {
  const list = [];
  if (state.character) {
    list.push({
      key: CHARACTER_KEY, record: state.character, isMain: false, isCharacter: true,
    });
  }
  list.push({ key: 'main', record: state.general, isMain: true, isCharacter: false });
  for (const r of state.roster) {
    list.push({ key: r.id, record: r, isMain: false, isCharacter: false });
  }
  return list;
}

// 부대장을 맡을 수 있는 장수만. 군주는 출정하지 않으므로 제외한다.
export function unitGenerals(state) {
  return allGenerals(state).filter(({ isCharacter }) => !isCharacter);
}

function generalDisplayName(data, entry) {
  const generalData = data.generals.find((g) => g.id === entry.record.id);
  return generalData ? generalData.name : entry.record.id;
}

export function findGeneralRecord(state, key) {
  if (key === CHARACTER_KEY) return state.character || null;
  if (key === 'main') return state.general;
  return state.roster.find((r) => r.id === key) || null;
}

// 군주 캐릭터 생성. 이름·포인트 분배 검증은 hero.js가 맡는다.
// 부대에는 편성하지 않고 스탯이 전체 부대·징병·행군·명성에 작용한다.
export function createCharacter(state, input, now) {
  if (state.character) return { ok: false, error: '이미 군주가 있다.' };
  const validated = validateCharacterCreation(input);
  if (!validated.ok) return validated;
  state.character = createCharacterRecord(validated, now);
  state.characterDeferred = false;
  // 군주가 없던 동안 주장수가 낀 서책·탈것은 군주 장비로 이관한다.
  // 표시(4/2)와 실제 전역 효과가 어긋나거나 재로드 때 조용히 풀리지 않게 한다.
  for (const item of state.equipment || []) {
    if (item.equippedBy === 'main' &&
        !GENERAL_EQUIPMENT_SLOTS.includes(item.slot)) {
      item.equippedBy = CHARACTER_KEY;
      item.equipped = true;
    }
  }
  pushHomeLog(state, state.character.name +
    subjectParticle(state.character.name) +
    ' 군주로 즉위했다. 이제 전체 부대와 징병을 지휘한다.');
  return { ok: true, character: state.character, unit: null };
}

export function ownsGeneral(state, generalId) {
  return state.general.id === generalId || state.roster.some((r) => r.id === generalId);
}

// 계정 도감에 수집된 장수 기록. 판이 바뀌어도 별·복사본·수련 스탯이 남는다.
export function accountGeneralRecord(state, generalId) {
  const generals = state.account && state.account.generals;
  return generals && generals[generalId] ? generals[generalId] : null;
}

export function collectedGeneral(state, generalId) {
  return Boolean(accountGeneralRecord(state, generalId));
}

// 이번 판 기록을 도감에 반영한다(별 올리기 복사본 소모 포함 현재값이 기준).
export function syncAccountGeneral(state, record) {
  if (!record || !record.id || record.id === CHARACTER_KEY) return;
  if (!state.account || typeof state.account !== 'object') {
    state.account = { generals: {} };
  }
  if (!state.account.generals) state.account.generals = {};
  state.account.generals[record.id] = JSON.parse(JSON.stringify(record));
}

export function generalCopies(state, generalId) {
  if (state.general.id === generalId) return state.general.copies || 1;
  const record = state.roster.find((r) => r.id === generalId);
  return record ? (record.copies || 1) : 0;
}

// 장수 획득 공통 처리(등용·뽑기). 이미 있으면 copies만 쌓인다. 도감에만
// 있고 이번 판에 없던 장수는 도감 기록(별·스탯) 그대로 막하에 돌아온다.
export function addGeneralCopy(state, g) {
  const duplicate = ownsGeneral(state, g.id);
  const collectedBefore = !duplicate && collectedGeneral(state, g.id);
  let record = state.general.id === g.id
    ? state.general : state.roster.find((r) => r.id === g.id);
  if (record) record.copies = (record.copies || 1) + 1;
  else {
    const collected = accountGeneralRecord(state, g.id);
    record = collected
      ? JSON.parse(JSON.stringify(collected)) : generalRecord(g);
    record.copies = (record.copies || 1) + (collected ? 1 : 0);
    state.roster.push(record);
  }
  syncAccountGeneral(state, record);
  return { record, duplicate, collectedBefore, copies: record.copies };
}

// 주간 이벤트 토벌 보상: 자기 세력 장수 1명의 복사본을 준다.
// 이미 있는 장수면 copies로 쌓여 별 올리기 재료가 된다.
export function grantEventGeneralReward(state, data, rng) {
  const pool = generalGachaPool(state, data);
  if (pool.length === 0) return null;
  const picked = pool[Math.floor((rng || Math.random)() * pool.length)];
  const added = addGeneralCopy(state, picked);
  pushHomeLog(state, '이벤트 토벌 보상으로 ' + picked.name +
    (added.duplicate ? ' 복사본을 얻었다 (보유 ×' + added.copies + ').'
      : added.collectedBefore
        ? subjectParticle(picked.name) + ' 도감에서 돌아오며 복사본도 얻었다 (보유 ×' +
          added.copies + ').'
        : subjectParticle(picked.name) + ' 막하에 들었다.'));
  return {
    general: picked, record: added.record,
    duplicate: added.duplicate, collectedBefore: added.collectedBefore,
    copies: added.copies,
  };
}

export function generalStars(record) {
  return record ? Math.min(GENERAL_MAX_STARS, Math.max(1, record.stars || 1)) : 1;
}

// 다음 별까지 필요한 여분 복사본. 최고 별이면 null.
export function starUpCost(record) {
  const stars = generalStars(record);
  return stars >= GENERAL_MAX_STARS ? null : STAR_UP_COSTS[stars - 1];
}

// 별 올리기: 여분 복사본(copies-1)을 소모한다. 본체 1개는 남는다.
export function starUpGeneral(state, data, key) {
  const accountId = String(key).startsWith('account:')
    ? String(key).slice(8) : null;
  const record = accountId
    ? accountGeneralRecord(state, accountId)
    : findGeneralRecord(state, key);
  if (!record || key === CHARACTER_KEY) {
    return { ok: false, error: '별을 올릴 장수가 아니다.' };
  }
  const need = starUpCost(record);
  const g = data.generals.find((x) => x.id === record.id);
  const name = g ? g.name : record.id;
  if (need === null) return { ok: false, error: name + topicParticle(name) + ' 이미 ★5 최고 별이다.' };
  const spare = (record.copies || 1) - 1;
  if (spare < need) {
    return {
      ok: false,
      error: name + ' ★' + (generalStars(record) + 1) + '까지 복사본 ' +
        need + '개가 필요한데 여분이 ' + spare + '개다. 등용·뽑기로 중복을 모으자.',
    };
  }
  record.copies -= need;
  record.stars = generalStars(record) + 1;
  if (accountId) {
    const inCampaign = state.general.id === accountId
      ? state.general : state.roster.find((r) => r.id === accountId);
    if (inCampaign) {
      inCampaign.copies = record.copies;
      inCampaign.stars = record.stars;
    }
  } else {
    syncAccountGeneral(state, record);
  }
  recordMetaEvent(state, 'starUp');
  pushHomeLog(state, name + ' ★' + record.stars +
    ' 달성! 전 능력치 +' + STAR_STAT_BONUS + ', 특기도 강해졌다.');
  return { ok: true, record, stars: record.stars, copies: record.copies, spent: need };
}

// 성 해금 장수(건업의 엄백호·장영 등)는 그 성을 보유한 동안
// 등용·뽑기 풀에 들어온다. 예전에는 획득 경로가 없어 도감 완성이 불가능했다.
export function isFortressGeneralUnlocked(state, g) {
  if (!g || !g.unlock || !g.unlock.startsWith('fortress:')) return false;
  const castleId = g.unlock.slice('fortress:'.length);
  return Boolean(state.war && state.war.castles[castleId] &&
    state.war.castles[castleId].owner === state.playerFaction);
}

// 등용 비용 계산. 이번 판에 없는 도감 장수는 재등용이라 별이 높을수록
// 비싸다(기본 비용 × (1 + 별×0.5)). 시작 장수는 기본 비용을 따로 잡는다.
export function recruitCostFor(state, g) {
  const inCampaign = ownsGeneral(state, g.id);
  const collected = accountGeneralRecord(state, g.id);
  const rejoin = !inCampaign && Boolean(collected);
  const baseGold = g.costGold > 0 ? g.costGold : 2000;
  const baseFame = (g.costFame || 0) > 0 ? g.costFame : (g.unlock === 'start' ? 200 : 0);
  const mult = rejoin ? 1 + generalStars(collected) * 0.5 : 1;
  return {
    gold: Math.ceil(baseGold * mult),
    // 명성은 관직 승급과 충돌하지 않게 재등용 배율을 최대 2배로 제한한다.
    fame: Math.ceil(baseFame * Math.min(2, mult)),
    baseGold,
    baseFame,
    mult,
    rejoin,
    duplicate: inCampaign,
    stars: collected ? generalStars(collected) : 1,
  };
}

// 등용: 금·명성을 내고 장수단에 넣는다. 이미 있는 장수도 다시 등용할 수
// 있고 중복은 copies로 쌓인다. 도감 장수는 세력이 달라도 재등용할 수 있지만,
// 아직 수집하지 못한 다른 세력 장수는 그 세력으로 새 판을 해야 모을 수 있다.
export function recruitGeneral(state, data, generalId) {
  const g = data.generals.find((x) => x.id === generalId);
  if (!g) return { ok: false, error: '등용할 수 없는 장수다.' };
  const cost = recruitCostFor(state, g);
  if (cost.duplicate) {
    const record = state.general.id === g.id
      ? state.general : state.roster.find((r) => r.id === g.id);
    if (record && generalStars(record) >= GENERAL_MAX_STARS) {
      return { ok: false, error: g.name + '은 이미 ★5라 중복 등용할 필요가 없다.' };
    }
    if (g.unlock === 'start') {
      return { ok: false, error: '시작 장수는 뽑기로 복사본을 모으자.' };
    }
    if (String(g.unlock || '').startsWith('fortress:') &&
        !isFortressGeneralUnlocked(state, g)) {
      return { ok: false, error: '해금 성을 보유한 동안에만 중복 등용할 수 있다.' };
    }
  }
  if (!cost.duplicate && !cost.rejoin) {
    if (g.unlock !== 'recruit' && !isFortressGeneralUnlocked(state, g)) {
      return { ok: false, error: '해금 성을 보유해야 등용할 수 있는 장수다.' };
    }
    if (g.faction !== state.playerFaction) {
      return {
        ok: false,
        error: '다른 세력 장수는 아직 수집하지 못했다. 새 판에서 그 세력을 골라 모으자.',
      };
    }
  }
  if (state.gold < cost.gold) {
    return { ok: false, error: '금이 ' + Math.ceil(cost.gold - state.gold) + ' 부족하다.' };
  }
  if (state.fame < cost.fame) {
    return { ok: false, error: '명성이 ' + Math.ceil(cost.fame - state.fame) + ' 부족하다.' };
  }
  state.gold -= cost.gold;
  state.fame -= cost.fame;
  if (cost.rejoin) {
    const record = JSON.parse(JSON.stringify(accountGeneralRecord(state, g.id)));
    state.roster.push(record);
    recordMetaEvent(state, 'recruitGeneral');
  recordMission(state, 'recruitGeneral', 1, Date.now(), { skipMeta: true });
    pushHomeLog(state, g.name + subjectParticle(g.name) +
      ' 다시 막하에 들었다. 도감의 ★' + generalStars(record) +
      ' 성장 그대로다.');
    return { ok: true, general: g, duplicate: false, rejoin: true, copies: record.copies, cost };
  }
  const added = addGeneralCopy(state, g);
  recordMetaEvent(state, 'recruitGeneral');
  recordMission(state, 'recruitGeneral', 1, Date.now(), { skipMeta: true });
  pushHomeLog(state, added.duplicate
    ? g.name + ' 중복 등용! 보유 ×' + added.copies +
      ' — 별 올리기 재료로 쌓였다.'
    : g.name + subjectParticle(g.name) + ' 막하에 들었다. 파견 부대를 맡길 수 있다.');
  return {
    ok: true, general: g, duplicate: added.duplicate, copies: added.copies, cost,
  };
}

// ---------- 장비 ----------

// 강화 레벨·돌파 단계 반영 보너스: 강화 단계당 +20%, 돌파 단계당 +10%를
// 곱연산한다(반올림).
export function equipmentBonus(item) {
  const scaled = {};
  const factor = (1 + 0.2 * (item.level || 0)) *
    (1 + (BREAKTHROUGH_BONUS_PCT / 100) * (item.breakthrough || 0));
  for (const key of Object.keys(item.bonus || {})) {
    const base = Number(item.bonus[key]) || 0;
    scaled[key] = Math.round(base * factor);
    // 작은 보너스는 반올림으로 돌파 1단계가 무효가 되지 않게 최소 +단계 보장.
    if (base > 0 && (item.breakthrough || 0) > 0) {
      scaled[key] = Math.max(scaled[key], base + item.breakthrough);
    }
  }
  return scaled;
}

// 다음 돌파까지 필요한 여분 복사본. 최고 단계면 null.
export function breakthroughCost(item) {
  const stage = Math.min(EQUIPMENT_MAX_BREAKTHROUGH, item.breakthrough || 0);
  return stage >= EQUIPMENT_MAX_BREAKTHROUGH ? null : BREAKTHROUGH_COSTS[stage];
}

// 장비 돌파: 여분 복사본을 소모해 보너스를 단계마다 +10% 올린다.
export function breakthroughEquipment(state, itemId) {
  const item = state.equipment.find((e) => e.id === itemId);
  if (!item) return { ok: false, error: '없는 장비다.' };
  const need = breakthroughCost(item);
  if (need === null) {
    return { ok: false, error: item.name + topicParticle(item.name) + ' 이미 돌파 최고 단계다.' };
  }
  const spare = (item.copies || 1) - 1;
  if (spare < need) {
    return {
      ok: false,
      error: item.name + ' 돌파 ' + ((item.breakthrough || 0) + 1) +
        '단계까지 복사본 ' + need + '개가 필요한데 여분이 ' + spare +
        '개다. 장비 뽑기로 중복을 모으자.',
    };
  }
  item.copies -= need;
  item.breakthrough = (item.breakthrough || 0) + 1;
  recordMetaEvent(state, 'breakthrough');
  pushHomeLog(state, item.name + ' 돌파 ' + item.breakthrough +
    '단계! 보너스가 +' + BREAKTHROUGH_BONUS_PCT + '% 더 강해졌다.');
  return {
    ok: true, item, breakthrough: item.breakthrough,
    copies: item.copies, spent: need,
  };
}

// ---------- 초과 복사본 전환 (특성 조각) ----------
// 별·돌파 경로를 다 채우고도 남는 복사본만 전환할 수 있어 성장 재료를
// 실수로 태우지 않는다. 조각은 계정에 남고 금으로는 바꾸지 못한다.
export const SHARD_BY_RARITY = { common: 1, rare: 2, epic: 4, legend: 8 };
export const TRAIT_POINT_SHARD_COST = 60;

export function accountShards(state) {
  if (!state.account) state.account = { generals: {}, shards: 0 };
  if (typeof state.account.shards !== 'number') state.account.shards = 0;
  return state.account.shards;
}

export function generalOverflowCopies(record) {
  if (!record) return 0;
  const stars = generalStars(record);
  const needed = STAR_UP_COSTS.slice(stars - 1)
    .reduce((sum, cost) => sum + cost, 0);
  return Math.max(0, (record.copies || 1) - 1 - needed);
}

export function equipmentOverflowCopies(item) {
  if (!item) return 0;
  const stage = Math.min(EQUIPMENT_MAX_BREAKTHROUGH, item.breakthrough || 0);
  const needed = BREAKTHROUGH_COSTS.slice(stage)
    .reduce((sum, cost) => sum + cost, 0);
  return Math.max(0, (item.copies || 1) - 1 - needed);
}

export function convertGeneralOverflow(state, data, key, count) {
  const accountId = String(key).startsWith('account:')
    ? String(key).slice(8) : null;
  const record = accountId
    ? accountGeneralRecord(state, accountId)
    : findGeneralRecord(state, key);
  if (!record) return { ok: false, error: '없는 장수다.' };
  const g = data.generals.find((x) => x.id === record.id);
  const overflow = generalOverflowCopies(record);
  const amount = Math.min(overflow,
    count === undefined ? overflow : Math.max(0, Math.floor(count)));
  if (amount <= 0) {
    return { ok: false, error: '전환할 초과 복사본이 없다. 별 올리기 재료는 남겨 둔다.' };
  }
  const shards = amount * (SHARD_BY_RARITY[g ? g.rarity : 'common'] || 1);
  record.copies -= amount;
  accountShards(state);
  state.account.shards += shards;
  if (accountId) {
    const inCampaign = state.general.id === accountId
      ? state.general : state.roster.find((r) => r.id === accountId);
    if (inCampaign) inCampaign.copies = record.copies;
  } else {
    syncAccountGeneral(state, record);
  }
  pushHomeLog(state, (g ? g.name : record.id) + ' 초과 복사본 ' + amount +
    '개를 특성 조각 ' + shards + '개로 바꿨다.');
  return { ok: true, converted: amount, shards, balance: state.account.shards };
}

export function convertEquipmentOverflow(state, itemId, count) {
  const item = state.equipment.find((e) => e.id === itemId);
  if (!item) return { ok: false, error: '없는 장비다.' };
  const overflow = equipmentOverflowCopies(item);
  const amount = Math.min(overflow,
    count === undefined ? overflow : Math.max(0, Math.floor(count)));
  if (amount <= 0) {
    return { ok: false, error: '전환할 초과 복사본이 없다. 돌파 재료는 남겨 둔다.' };
  }
  const shards = amount * (SHARD_BY_RARITY[item.rarity] || 1);
  item.copies -= amount;
  accountShards(state);
  state.account.shards += shards;
  pushHomeLog(state, item.name + ' 초과 복사본 ' + amount +
    '개를 특성 조각 ' + shards + '개로 바꿨다.');
  return { ok: true, converted: amount, shards, balance: state.account.shards };
}

export function convertAllOverflow(state, data) {
  let converted = 0;
  let shards = 0;
  for (const id of Object.keys(state.account.generals || {})) {
    const result = convertGeneralOverflow(state, data, 'account:' + id);
    if (result.ok) { converted += result.converted; shards += result.shards; }
  }
  for (const item of [...state.equipment]) {
    const result = convertEquipmentOverflow(state, item.id);
    if (result.ok) { converted += result.converted; shards += result.shards; }
  }
  if (converted <= 0) {
    return { ok: false, error: '전환할 초과 복사본이 없다.' };
  }
  return { ok: true, converted, shards, balance: state.account.shards };
}

// 조각으로 시즌 특성 포인트 구매. 반대편 특성을 열 자리가 남아 있을
// 때만 팔아 포인트가 무용하게 쌓이지 않게 한다.
export function buyTraitPointWithShards(state) {
  const selected = new Set(
    (state.rulerTraits && state.rulerTraits.selected) || []);
  let dualSlots = 0;
  for (const tier of TRAIT_TIERS) {
    const picked = tier.choices.filter((c) => selected.has(c.id)).length;
    if (picked === 1) dualSlots += 1;
  }
  if (dualSlots <= availableSeasonTraitPoints(state)) {
    return {
      ok: false,
      error: '반대편 특성을 열 자리가 없거나 포인트가 이미 충분하다.',
    };
  }
  if (accountShards(state) < TRAIT_POINT_SHARD_COST) {
    return {
      ok: false,
      error: '특성 조각이 ' +
        (TRAIT_POINT_SHARD_COST - state.account.shards) + '개 모자라다.',
    };
  }
  state.account.shards -= TRAIT_POINT_SHARD_COST;
  awardSeasonTraitPoints(state, 1);
  pushHomeLog(state, '특성 조각 ' + TRAIT_POINT_SHARD_COST +
    '개로 시즌 특성 포인트 1점을 얻었다.');
  return { ok: true, balance: state.account.shards };
}

export function enhanceShardCost(item, state) {
  return Math.max(1, Math.round(enhanceCost(item, state) / 400));
}

export const GENERAL_EQUIPMENT_SLOTS = ['무기', '방어구'];

// 장비 장착: 군주는 4슬롯 전역 장비, 장수는 무기·방어구 2슬롯만. 같은
// 장비를 군주와 장수가 동시에 낄 수 없고, 같은 소유자·슬롯은 교체된다.
export function equipItem(state, itemId, ownerKey) {
  const item = state.equipment.find((e) => e.id === itemId);
  if (!item) return { ok: false, error: '없는 장비다.' };
  const owner = ownerKey || equipmentOwnerKey(state);
  if (owner === CHARACTER_KEY && !state.character) {
    return { ok: false, error: '군주를 먼저 만들자.' };
  }
  if (owner !== CHARACTER_KEY && !findGeneralRecord(state, owner)) {
    return { ok: false, error: '이번 판에 없는 장수다.' };
  }
  const isRulerSlot = owner === CHARACTER_KEY ||
    (owner === 'main' && !state.character);
  if (!isRulerSlot && !GENERAL_EQUIPMENT_SLOTS.includes(item.slot)) {
    return {
      ok: false,
      error: '장수는 무기·방어구만 장착한다. 서책·탈것은 군주 장비다.',
    };
  }
  for (const other of state.equipment) {
    if (other !== item && other.equippedBy === owner &&
        other.slot === item.slot) {
      other.equipped = false;
      other.equippedBy = null;
    }
  }
  item.equipped = true;
  item.equippedBy = owner;
  return { ok: true, item, ownerKey: owner };
}

export function unequipItem(state, itemId) {
  const item = state.equipment.find((e) => e.id === itemId);
  if (!item) return { ok: false, error: '없는 장비다.' };
  item.equipped = false;
  item.equippedBy = null;
  return { ok: true, item };
}

function statsWithEquipment(state, record, ownerKey) {
  const stats = Object.assign({}, record.stats);
  for (const item of state.equipment) {
    if (!item.equipped || item.equippedBy !== ownerKey) continue;
    const bonus = equipmentBonus(item);
    for (const key of Object.keys(bonus)) {
      if (key in stats) stats[key] += bonus[key];
    }
  }
  return stats;
}

// 장비는 군주가 장착해 전역 효과를 높인다. 군주가 아직 없으면 주장수가 대신 장착한다.
export function equipmentOwnerKey(state) {
  return state.character ? CHARACTER_KEY : 'main';
}

// 별 보너스: ★1을 넘는 별마다 전 능력치 +2.
function statsWithStars(record, stats) {
  const bonus = STAR_STAT_BONUS * (generalStars(record) - 1);
  if (bonus <= 0) return stats;
  const out = Object.assign({}, stats);
  for (const key of ['force', 'wits', 'leadership']) out[key] += bonus;
  return out;
}

// 장비·별 보너스를 반영한 주장수 능력치. 주장수 장비(무기·방어구)만 더한다.
export function effectiveStats(state) {
  return statsWithStars(state.general,
    statsWithEquipment(state, state.general, 'main'));
}

// 장비 보너스를 반영한 군주 능력치 (없으면 null). 캡 적용 전 표시값이다.
export function characterEffectiveStats(state) {
  return state.character
    ? statsWithEquipment(state, state.character, CHARACTER_KEY) : null;
}

// 한 명의 실효 능력치 (군주 장비는 전역, 장수 장비는 그 장수에게만 반영)
export function generalEffectiveStats(state, key) {
  if (key === CHARACTER_KEY) {
    return characterEffectiveStats(state) || { force: 0, wits: 0, leadership: 0 };
  }
  if (key === 'main') return effectiveStats(state);
  if (String(key).startsWith('account:')) {
    const accountRecord = accountGeneralRecord(state, String(key).slice(8));
    return accountRecord
      ? statsWithStars(accountRecord, Object.assign({}, accountRecord.stats))
      : { force: 0, wits: 0, leadership: 0 };
  }
  const record = findGeneralRecord(state, key);
  return record
    ? statsWithStars(record, statsWithEquipment(state, record, key))
    : { force: 0, wits: 0, leadership: 0 };
}

export function enhanceCost(item, state) {
  const base = Math.round(120 * Math.pow(1.55, item.level || 0));
  const discount = state ? traitEffects(state).enhanceDiscount : 0;
  return Math.max(10, Math.round(base * (1 - discount)));
}

// 장비 강화: 실패 없음, 숙련도 +25, 100에서 레벨 +1 (최대 10)
export function enhanceEquipment(state, itemId, payWith) {
  const item = state.equipment.find((e) => e.id === itemId);
  if (!item) return { ok: false, error: '없는 장비다.' };
  if (item.level >= EQUIPMENT_MAX_LEVEL) return { ok: false, error: '이미 최고 단계다.' };
  const cost = enhanceCost(item, state);
  let shardCost = 0;
  if (payWith === 'shards') {
    shardCost = enhanceShardCost(item, state);
    if (accountShards(state) < shardCost) {
      return {
        ok: false,
        error: '특성 조각이 ' + (shardCost - state.account.shards) + '개 부족하다.',
      };
    }
    state.account.shards -= shardCost;
  } else {
    if (state.gold < cost) {
      return { ok: false, error: '금이 ' + Math.ceil(cost - state.gold) + ' 부족하다.' };
    }
    state.gold -= cost;
  }
  item.proficiency = Math.min(100, (item.proficiency || 0) + 25);
  let leveled = false;
  if (item.proficiency >= 100) {
    item.proficiency = 0;
    item.level += 1;
    leveled = true;
    pushHomeLog(state, item.name + ' 강화 성공! +' + item.level + ' 단계가 됐다.');
  }
  return { ok: true, item, leveled, cost: shardCost > 0 ? 0 : cost, shardCost };
}

export function pushHomeLog(state, text) {
  state.homeLog.push(text);
  if (state.homeLog.length > 20) state.homeLog = state.homeLog.slice(-20);
}

// 접속 시 오프라인 정산(내정 수급). 적립분은 pendingOffline에 담아 [받기]로 반영하고,
// 이미 끝난 수련은 즉시 완료 처리한다. 전쟁 틱 정산은 main이 settleWar로 따로 돌린다.
// 요약이 없으면 null.
export function settleOffline(state, now) {
  const elapsedSeconds = Math.max(0, (now - state.lastSeen) / 1000);
  const accrual = accrualFor(state, elapsedSeconds, OFFLINE_CAP_SECONDS);
  let trainingCompleted = null;
  let trainingCount = 0;
  // 연속 수련 예약은 오프라인에서도 회차마다 이어져 완료된다.
  while (state.training && now >= state.training.endsAt) {
    const done = completeTraining(state);
    if (!done) break;
    // 수련 완료는 복귀일이 아니라 실제 종료 시각 구간에 귀속한다.
    recordMission(state, 'train', 1, done.completedAt || now,
      { segment: true });
    done.recorded = true;
    trainingCompleted = done;
    trainingCount += 1;
  }
  if (trainingCompleted) trainingCompleted.count = trainingCount;
  state.lastSeen = Math.max(now, state.clockMaxSeen || 0);
  state.clockMaxSeen = state.lastSeen;
  const carry = state.offlineCarry || { gold: 0, grain: 0 };
  const goldExact = accrual.gold + (carry.gold || 0);
  const grainExact = accrual.grain + (carry.grain || 0);
  const gold = Math.floor(goldExact);
  const grain = Math.floor(grainExact);
  state.offlineCarry = {
    gold: goldExact - gold,
    grain: grainExact - grain,
  };
  if (gold <= 0 && grain <= 0 && !trainingCompleted) return null;
  const summary = {
    seconds: Math.floor(accrual.seconds),
    capped: elapsedSeconds > OFFLINE_CAP_SECONDS,
    gold,
    grain,
    trainingCompleted,
  };
  if (gold > 0 || grain > 0) {
    const prev = state.pendingOffline || { gold: 0, grain: 0, seconds: 0 };
    state.pendingOffline = {
      gold: prev.gold + gold,
      grain: prev.grain + grain,
      seconds: prev.seconds + summary.seconds,
      capped: Boolean(prev.capped || summary.capped),
      warSummary: Array.isArray(prev.warSummary) ? prev.warSummary : [],
    };
  }
  return summary;
}

export function claimOffline(state) {
  if (!state.pendingOffline) return null;
  const claimed = state.pendingOffline;
  state.gold += claimed.gold;
  state.grain += claimed.grain;
  state.pendingOffline = null;
  return claimed;
}

// 수련 완료 처리. 능력치가 올랐으면 { stat, value, generalId } 반환.
// 연속 수련 예약(queue)이 남아 있으면 다음 회차가 바로 이어진다. 다음
// 회차 종료 시각은 이번 종료 시각 기준으로 잡아 오프라인 연쇄 완료가 된다.
export function completeTraining(state) {
  if (!state.training) return null;
  const { stat, generalId } = state.training;
  const queue = Math.max(0, Math.min(3,
    Math.floor(state.training.queue || 0)));
  const prevEndsAt = state.training.endsAt;
  state.training = null;
  const record = findGeneralRecord(state, generalId || 'main') || state.general;
  const isCharacter = generalId === CHARACTER_KEY && record === state.character;
  // 군주 능력치는 완만한 상한(100)이 있다. 상한에서는 숙련도만 차고
  // 더 오르지 않는다(실패 페널티 없음). 남은 예약은 선불 금을 돌려준다.
  const statCap = isCharacter ? CHARACTER_STAT_CAP : 120;
  if (record.stats[stat] >= statCap) {
    record.proficiency[stat] = 99;
    const refunded = queue * TRAIN_COST_GOLD;
    if (refunded > 0) state.gold += refunded;
    return {
      stat, value: null, capped: true, generalId: generalId || 'main',
      queuedRemaining: 0, refunded, completedAt: prevEndsAt,
    };
  }
  record.proficiency[stat] = Math.min(100, record.proficiency[stat] + 25);
  let result;
  if (record.proficiency[stat] >= 100) {
    record.proficiency[stat] = 0;
    record.stats[stat] += 1;
    record.stats[stat] = Math.min(statCap, record.stats[stat]);
    result = { stat, value: record.stats[stat], generalId: generalId || 'main' };
  } else {
    result = { stat, value: null, generalId: generalId || 'main' };
  }
  if (!isCharacter) syncAccountGeneral(state, record);
  result.completedAt = prevEndsAt;
  result.queuedRemaining = Math.max(0, queue - 1);
  result.refunded = 0;
  if (queue > 0) {
    // 군주가 이번 회차로 상한에 닿았으면 남은 예약은 환불하고 멈춘다.
    if (record.stats[stat] >= statCap) {
      result.refunded = queue * TRAIN_COST_GOLD;
      state.gold += result.refunded;
      result.queuedRemaining = 0;
    } else {
      state.training = {
        stat,
        generalId: generalId || 'main',
        endsAt: prevEndsAt + TRAIN_SECONDS * 1000,
        queue: queue - 1,
      };
    }
  }
  return result;
}

// 장비 획득 공통 처리. 이미 있으면 새 줄을 만들지 않고 copies만 쌓는다.
export function addEquipment(state, picked) {
  let item = state.equipment.find((e) => e.id === picked.id);
  const duplicate = Boolean(item);
  if (item) {
    item.copies = (item.copies || 1) + 1;
  } else {
    item = Object.assign({}, picked, {
      equipped: false, equippedBy: null, level: 0, proficiency: 0,
      copies: 1, breakthrough: 0,
    });
    state.equipment.push(item);
  }
  return { item, duplicate, copies: item.copies };
}

function pickWeightedEquipment(candidates, rng, weightOf) {
  const totalWeight = candidates.reduce((sum, e) => sum + weightOf(e), 0);
  let roll = (rng || Math.random)() * totalWeight;
  for (const candidate of candidates) {
    roll -= weightOf(candidate);
    if (roll < 0) return candidate;
  }
  return candidates[candidates.length - 1];
}

// 점령·방어 보상 장비 드롭. 보유 장비도 다시 나와 중복으로 쌓인다.
export function rollEquipmentDrop(state, rng) {
  const picked = pickWeightedEquipment(
    EQUIPMENT_POOL, rng, (e) => RARITY_WEIGHT[e.rarity]);
  const added = addEquipment(state, picked);
  return { item: added.item, duplicate: added.duplicate, copies: added.copies, gold: 0 };
}

function rollGachaRarity(rng) {
  let roll = (rng || Math.random)() * 100;
  for (const rarity of ['common', 'rare', 'epic', 'legend']) {
    roll -= EQUIPMENT_GACHA_RATES[rarity];
    if (roll < 0) return rarity;
  }
  return 'legend';
}

// 장비 뽑기. 금 1회 800·10회 7,200, 보석 1회 8·10회 72. 영웅 이상은
// 30회, 전설은 80회 안에 확정이고 10회 뽑기는 희귀 이상 1개를 보장한다.
// currency가 'gems'면 보석으로, 그 외에는 금으로 결제한다.
export function drawEquipmentGacha(state, count, rng, currency) {
  if (![1, 10].includes(count)) return { ok: false, error: '뽑기 횟수가 잘못됐다.' };
  const useGems = currency === 'gems';
  const cost = useGems
    ? (count === 10 ? EQUIPMENT_GACHA_GEM_TEN_COST : EQUIPMENT_GACHA_GEM_COST)
    : (count === 10 ? EQUIPMENT_GACHA_TEN_COST : EQUIPMENT_GACHA_COST);
  const balance = useGems ? (state.gems || 0) : state.gold;
  if (balance < cost) {
    return {
      ok: false,
      error: (useGems ? '보석이 ' : '금이 ') +
        Math.ceil(cost - balance) + ' 부족하다.',
    };
  }
  if (!state.gacha) state.gacha = { pityEpic: 0, pityLegend: 0, totalDraws: 0 };
  if (useGems) state.gems -= cost; else state.gold -= cost;
  const results = [];
  for (let i = 0; i < count; i += 1) {
    let rarity = rollGachaRarity(rng);
    let pity = null;
    if (state.gacha.pityLegend >= EQUIPMENT_GACHA_LEGEND_PITY - 1) {
      rarity = 'legend';
      pity = 'legend';
    } else if (state.gacha.pityEpic >= EQUIPMENT_GACHA_EPIC_PITY - 1 &&
        (rarity === 'common' || rarity === 'rare')) {
      rarity = 'epic';
      pity = 'epic';
    } else if (count === 10 && i === count - 1 &&
        results.every((r) => r.item.rarity === 'common') && rarity === 'common') {
      rarity = 'rare';
      pity = 'rare';
    }
    const candidates = EQUIPMENT_POOL.filter((e) => e.rarity === rarity);
    const picked = candidates[Math.floor((rng || Math.random)() * candidates.length)];
    const added = addEquipment(state, picked);
    if (rarity === 'legend') {
      state.gacha.pityLegend = 0;
      state.gacha.pityEpic = 0;
    } else if (rarity === 'epic') {
      state.gacha.pityEpic = 0;
      state.gacha.pityLegend += 1;
    } else {
      state.gacha.pityEpic += 1;
      state.gacha.pityLegend += 1;
    }
    state.gacha.totalDraws += 1;
    results.push({
      item: added.item, duplicate: added.duplicate, copies: added.copies, pity,
    });
  }
  const best = results.slice().sort((a, b) =>
    ['common', 'rare', 'epic', 'legend'].indexOf(b.item.rarity) -
    ['common', 'rare', 'epic', 'legend'].indexOf(a.item.rarity))[0];
  recordMetaEvent(state, 'gacha', count);
  recordMission(state, 'gacha', count, Date.now(), { skipMeta: true });
  pushHomeLog(state, '장비 뽑기 ' + count + '회 완료. 최고 등급은 ' +
    RARITY_NAMES[best.item.rarity] + ' ' + best.item.name + '이다.');
  return {
    ok: true, cost, currency: useGems ? 'gems' : 'gold', results,
    gacha: state.gacha,
  };
}

// ---------- 장수 뽑기 ----------

// 뽑기 풀: 자기 세력의 시작 장수 + 등용 가능 장수. 시작 장수도 나와야
// 주장수 별을 올릴 수 있다. 다른 세력 장수는 나오지 않는다.
export function generalGachaPool(state, data) {
  return data.generals.filter((g) => g.faction === state.playerFaction &&
    (g.unlock === 'recruit' || g.unlock === 'start' ||
      isFortressGeneralUnlocked(state, g)));
}

// 풀에 있는 등급끼리 가중치를 정규화한 실제 확률(%). 화면 공개용.
export function generalGachaRates(state, data) {
  const pool = generalGachaPool(state, data);
  const present = ['common', 'rare', 'epic', 'legend'].filter(
    (rarity) => pool.some((g) => g.rarity === rarity));
  const total = present.reduce(
    (sum, rarity) => sum + GENERAL_GACHA_WEIGHTS[rarity], 0);
  const rates = {};
  for (const rarity of present) {
    rates[rarity] = total > 0
      ? Math.round((GENERAL_GACHA_WEIGHTS[rarity] / total) * 1000) / 10 : 0;
  }
  return rates;
}

function rollGeneralGachaRarity(pool, rng) {
  const present = ['common', 'rare', 'epic', 'legend'].filter(
    (rarity) => pool.some((g) => g.rarity === rarity));
  const total = present.reduce(
    (sum, rarity) => sum + GENERAL_GACHA_WEIGHTS[rarity], 0);
  let roll = (rng || Math.random)() * total;
  for (const rarity of present) {
    roll -= GENERAL_GACHA_WEIGHTS[rarity];
    if (roll < 0) return rarity;
  }
  return present[present.length - 1];
}

// 장수 뽑기. 금 1회 1,000·10회 9,000, 보석 1회 10·10회 90. 풀에
// 영웅이 있으면 영웅 이상이 30회 안에 확정이고, 10회 뽑기는 희귀 이상
// 1명을 보장한다. currency가 'gems'면 보석으로 결제한다.
export function drawGeneralGacha(state, data, count, rng, currency) {
  if (![1, 10].includes(count)) return { ok: false, error: '뽑기 횟수가 잘못됐다.' };
  const pool = generalGachaPool(state, data);
  if (pool.length === 0) return { ok: false, error: '뽑을 장수가 없다.' };
  const useGems = currency === 'gems';
  const cost = useGems
    ? (count === 10 ? GENERAL_GACHA_GEM_TEN_COST : GENERAL_GACHA_GEM_COST)
    : (count === 10 ? GENERAL_GACHA_TEN_COST : GENERAL_GACHA_COST);
  const balance = useGems ? (state.gems || 0) : state.gold;
  if (balance < cost) {
    return {
      ok: false,
      error: (useGems ? '보석이 ' : '금이 ') +
        Math.ceil(cost - balance) + ' 부족하다.',
    };
  }
  if (!state.generalGacha) state.generalGacha = { pityEpic: 0, totalDraws: 0 };
  const hasEpic = pool.some((g) => g.rarity === 'epic' || g.rarity === 'legend');
  const hasRare = pool.some((g) => g.rarity !== 'common');
  if (useGems) state.gems -= cost; else state.gold -= cost;
  const results = [];
  for (let i = 0; i < count; i += 1) {
    let rarity = rollGeneralGachaRarity(pool, rng);
    let pity = null;
    if (hasEpic && state.generalGacha.pityEpic >= GENERAL_GACHA_EPIC_PITY - 1 &&
        rarity !== 'epic' && rarity !== 'legend') {
      rarity = pool.some((g) => g.rarity === 'epic') ? 'epic' : 'legend';
      pity = 'epic';
    } else if (count === 10 && i === count - 1 && hasRare &&
        results.every((r) => r.general.rarity === 'common') &&
        rarity === 'common') {
      rarity = pool.some((g) => g.rarity === 'rare') ? 'rare'
        : pool.some((g) => g.rarity === 'epic') ? 'epic' : 'legend';
      pity = 'rare';
    }
    const candidates = pool.filter((g) => g.rarity === rarity);
    const picked = candidates[Math.floor((rng || Math.random)() * candidates.length)];
    const added = addGeneralCopy(state, picked);
    if (rarity === 'epic' || rarity === 'legend') {
      state.generalGacha.pityEpic = 0;
    } else {
      state.generalGacha.pityEpic += 1;
    }
    state.generalGacha.totalDraws += 1;
    results.push({
      general: picked, record: added.record, duplicate: added.duplicate,
      collectedBefore: added.collectedBefore,
      copies: added.copies, pity,
    });
  }
  const best = results.slice().sort((a, b) =>
    ['common', 'rare', 'epic', 'legend'].indexOf(b.general.rarity) -
    ['common', 'rare', 'epic', 'legend'].indexOf(a.general.rarity))[0];
  recordMetaEvent(state, 'generalGacha', count);
  recordMission(state, 'gacha', count, Date.now(), { skipMeta: true });
  pushHomeLog(state, '장수 뽑기 ' + count + '회 완료. 최고 등급은 ' +
    RARITY_NAMES[best.general.rarity] + ' ' + best.general.name + '이다.');
  return {
    ok: true, cost, currency: useGems ? 'gems' : 'gold', results,
    generalGacha: state.generalGacha,
  };
}
