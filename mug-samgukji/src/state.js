// 상태 생성·세이브/로드·normalizeState·오프라인 정산.
// 세이브 키는 mug_samgukji_v1 그대로 쓰고, version 2부터 지도·집결 상태를 담는다.
// version 1(격자 전투) 세이브는 자원·장수·장비를 이어받고 지도 상태만 새로 시작한다.
import { accrualFor, OFFLINE_CAP_SECONDS, troopCap } from './economy.js';
import { createWarState, normalizeWar, RANKS } from './war.js';

export const SAVE_KEY = 'mug_samgukji_v1';
export const BACKUP_KEY = 'mug_samgukji_v1_backup';

export const EQUIPMENT_POOL = [
  { id: 'eq-bronze-sword', name: '청동검', slot: '무기', bonus: { force: 5 } },
  { id: 'eq-iron-armor', name: '철갑', slot: '방어구', bonus: { leadership: 4 } },
  { id: 'eq-strategy-book', name: '병법서', slot: '서책', bonus: { wits: 5 } },
  { id: 'eq-fine-horse', name: '명마', slot: '탈것', bonus: { force: 2, leadership: 3 } },
  { id: 'eq-long-spear', name: '장창', slot: '무기', bonus: { force: 7 } },
  { id: 'eq-scale-armor', name: '비늘갑옷', slot: '방어구', bonus: { leadership: 6 } },
];

function startGeneral(data) {
  return data.generals.find((g) => g.unlock === 'start') || data.generals[0];
}

export function createNewState(data, now) {
  const g = startGeneral(data);
  return {
    version: 2,
    gold: 2000,
    grain: 1200,
    fame: 0,
    troops: 500,
    rank: 0,
    facilities: { market: 1, farm: 1, barracks: 1, wall: 1 },
    general: {
      id: g.id,
      stats: { force: g.stats.force, wits: g.stats.wits, leadership: g.stats.leadership },
      proficiency: { force: 0, wits: 0, leadership: 0 },
      troopType: g.troopType,
    },
    training: null,
    equipment: [
      { id: 'eq-iron-sword', name: '철검', slot: '무기', bonus: { force: 3 }, equipped: true },
    ],
    war: createWarState(data, now),
    pendingOffline: null,
    settings: { sound: true },
    record: { captures: 0, losses: 0 },
    homeLog: ['건업에 부임했다. 지도에서 병력을 보낼 성을 정하자.'],
    lastSeen: now,
  };
}

function num(value, fallback, min) {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.max(min === undefined ? 0 : min, n);
}

// 누락·손상 필드를 기본값으로 채우고 음수를 막는다.
export function normalizeState(raw, data, now) {
  const base = createNewState(data, now);
  if (!raw || typeof raw !== 'object') return base;
  const s = Object.assign({}, base, raw);
  s.gold = num(raw.gold, base.gold);
  s.grain = num(raw.grain, base.grain);
  s.fame = num(raw.fame, base.fame);
  s.rank = Math.min(RANKS.length - 1, Math.floor(num(raw.rank, 0)));
  s.facilities = {
    market: Math.max(1, Math.floor(num(raw.facilities && raw.facilities.market, 1, 1))),
    farm: Math.max(1, Math.floor(num(raw.facilities && raw.facilities.farm, 1, 1))),
    barracks: Math.max(1, Math.floor(num(raw.facilities && raw.facilities.barracks, 1, 1))),
    wall: Math.max(1, Math.floor(num(raw.facilities && raw.facilities.wall, 1, 1))),
  };
  s.troops = Math.min(troopCap(s), Math.floor(num(raw.troops, base.troops)));
  const rg = raw.general && typeof raw.general === 'object' ? raw.general : {};
  s.general = {
    id: typeof rg.id === 'string' ? rg.id : base.general.id,
    stats: {
      force: num(rg.stats && rg.stats.force, base.general.stats.force, 1),
      wits: num(rg.stats && rg.stats.wits, base.general.stats.wits, 1),
      leadership: num(rg.stats && rg.stats.leadership, base.general.stats.leadership, 1),
    },
    proficiency: {
      force: Math.min(99, num(rg.proficiency && rg.proficiency.force, 0)),
      wits: Math.min(99, num(rg.proficiency && rg.proficiency.wits, 0)),
      leadership: Math.min(99, num(rg.proficiency && rg.proficiency.leadership, 0)),
    },
    troopType: typeof rg.troopType === 'string' ? rg.troopType : base.general.troopType,
  };
  s.training =
    raw.training && typeof raw.training === 'object' && raw.training.stat && raw.training.endsAt
      ? { stat: raw.training.stat, endsAt: num(raw.training.endsAt, now) }
      : null;
  s.equipment = Array.isArray(raw.equipment)
    ? raw.equipment.filter((e) => e && e.id && e.name).map((e) => ({
        id: String(e.id),
        name: String(e.name),
        slot: String(e.slot || '기타'),
        bonus: e.bonus && typeof e.bonus === 'object' ? e.bonus : {},
        equipped: Boolean(e.equipped),
      }))
    : base.equipment;
  // version 1 세이브에는 war가 없다. 자원·장수·장비는 이어받고 지도는 새로 시작한다.
  s.war = normalizeWar(raw.war, data, now);
  delete s.battle;
  s.pendingOffline =
    raw.pendingOffline && typeof raw.pendingOffline === 'object' ? raw.pendingOffline : null;
  s.settings = { sound: !raw.settings || raw.settings.sound !== false };
  s.record = {
    captures: Math.floor(num(raw.record && raw.record.captures, 0)),
    losses: Math.floor(num(raw.record && raw.record.losses, 0)),
  };
  s.homeLog = Array.isArray(raw.homeLog) ? raw.homeLog.slice(-20).map(String) : base.homeLog;
  s.lastSeen = num(raw.lastSeen, now);
  s.version = 2;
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

// 반환: { state, recovered } — 손상 시 백업 키에 원본을 보관하고 새 게임으로 복구
export function loadState(data, now) {
  let rawText = null;
  try {
    rawText = localStorage.getItem(SAVE_KEY);
  } catch (err) {
    console.error('세이브 읽기 실패', err);
  }
  if (!rawText) return { state: createNewState(data, now), recovered: false };
  try {
    const parsed = JSON.parse(rawText);
    return { state: normalizeState(parsed, data, now), recovered: false };
  } catch (err) {
    console.error('세이브 손상, 백업 후 새 게임으로 복구', err);
    try {
      localStorage.setItem(BACKUP_KEY, rawText);
    } catch (backupErr) {
      console.error('백업 저장 실패', backupErr);
    }
    return { state: createNewState(data, now), recovered: true };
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

// 장비 보너스를 반영한 장수 능력치
export function effectiveStats(state) {
  const stats = Object.assign({}, state.general.stats);
  for (const item of state.equipment) {
    if (!item.equipped) continue;
    for (const key of Object.keys(item.bonus || {})) {
      if (key in stats) stats[key] += Number(item.bonus[key]) || 0;
    }
  }
  return stats;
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
  if (state.training && now >= state.training.endsAt) {
    trainingCompleted = completeTraining(state);
  }
  state.lastSeen = now;
  const gold = Math.floor(accrual.gold);
  const grain = Math.floor(accrual.grain);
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

// 수련 완료 처리. 능력치가 올랐으면 { stat, value } 반환.
export function completeTraining(state) {
  if (!state.training) return null;
  const stat = state.training.stat;
  state.training = null;
  state.general.proficiency[stat] = Math.min(
    100,
    state.general.proficiency[stat] + 25
  );
  if (state.general.proficiency[stat] >= 100) {
    state.general.proficiency[stat] = 0;
    state.general.stats[stat] += 1;
    return { stat, value: state.general.stats[stat] };
  }
  return { stat, value: null };
}

// 점령 보상 장비 드롭. 이미 가진 장비는 제외하고 무작위로 1개.
export function rollEquipmentDrop(state) {
  const owned = new Set(state.equipment.map((e) => e.id));
  const candidates = EQUIPMENT_POOL.filter((e) => !owned.has(e.id));
  if (candidates.length === 0) return null;
  const picked = candidates[Math.floor(Math.random() * candidates.length)];
  const item = Object.assign({}, picked, { equipped: false });
  state.equipment.push(item);
  return item;
}
