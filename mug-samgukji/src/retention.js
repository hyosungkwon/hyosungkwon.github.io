// 리텐션 장치 (6-4):
// ① 7일 연속 접속 보상 (출석 체크)
// ② 주간 리더보드 (로컬 AI 라이벌 기준 + 서버 확장 가능한 스냅샷 구조)
// ③ 친구 코드로 읽기 전용 세이브 스냅샷 공유·열람
import { effectiveNow, todayKey, weekKey } from './missions.js';
import { fameGain } from './hero.js';
import { recordMetaEvent } from './meta.js';
import { FACTION_INFO, FACTIONS, RANKS } from './war-config.js';
import { generalById } from './data.js';

// ---------- ① 7일 연속 접속 보상 ----------

export const CHECKIN_REWARDS = [
  { day: 1, label: '1일차', icon: '🪙', gold: 800, grain: 500, fame: 40, gems: 1, bonus: null },
  { day: 2, label: '2일차', icon: '🌾', gold: 1000, grain: 800, fame: 60, gems: 1, bonus: null },
  { day: 3, label: '3일차', icon: '🎖', gold: 1400, grain: 1000, fame: 100, gems: 2, bonus: null },
  { day: 4, label: '4일차', icon: '⚔', gold: 1800, grain: 1200, fame: 140, gems: 2, bonus: null },
  { day: 5, label: '5일차', icon: '🎁', gold: 2200, grain: 1500, fame: 180, gems: 3, bonus: 'equipment' },
  { day: 6, label: '6일차', icon: '👑', gold: 2800, grain: 2000, fame: 240, gems: 4, bonus: null },
  { day: 7, label: '7일차', icon: '🏆', gold: 4000, grain: 3000, fame: 400, gems: 7, bonus: 'general-copy' },
];

export function emptyCheckin() {
  return {
    streak: 0, // 현재 누적 출석 일수 (0~7)
    lastClaimDate: '', // YYYY-MM-DD
    totalClaims: 0,
  };
}

export function normalizeCheckin(raw) {
  const base = emptyCheckin();
  if (!raw || typeof raw !== 'object') return base;
  base.streak = Math.max(0, Math.min(7, Math.floor(Number(raw.streak) || 0)));
  base.lastClaimDate = typeof raw.lastClaimDate === 'string' ? raw.lastClaimDate : '';
  base.totalClaims = Math.max(0, Math.floor(Number(raw.totalClaims) || 0));
  return base;
}

function dayDiff(fromKey, toKey) {
  if (!fromKey || !toKey) return Infinity;
  const a = fromKey.split('-').map(Number);
  const b = toKey.split('-').map(Number);
  if (a.length !== 3 || b.length !== 3) return Infinity;
  const t1 = Date.UTC(a[0], a[1] - 1, a[2]);
  const t2 = Date.UTC(b[0], b[1] - 1, b[2]);
  return Math.round((t2 - t1) / (24 * 60 * 60 * 1000));
}

export function checkinStatus(state, now) {
  const checkin = state && state.checkin ? state.checkin : emptyCheckin();
  const today = todayKey(effectiveNow(state, now));
  const claimedToday = checkin.lastClaimDate === today;
  const diff = dayDiff(checkin.lastClaimDate, today);
  let nextDay;
  if (claimedToday) {
    nextDay = checkin.streak >= 7 ? 1 : checkin.streak + 1;
  } else if (diff === 1) {
    nextDay = checkin.streak >= 7 ? 1 : checkin.streak + 1;
  } else {
    nextDay = 1;
  }
  return {
    today,
    claimedToday,
    canClaim: !claimedToday,
    currentStreak: claimedToday ? checkin.streak : (diff === 1 ? checkin.streak : 0),
    nextDay,
    nextReward: CHECKIN_REWARDS[nextDay - 1],
    totalClaims: checkin.totalClaims || 0,
  };
}

export function claimDailyCheckin(state, now) {
  if (!state.checkin) state.checkin = emptyCheckin();
  const status = checkinStatus(state, now);
  if (!status.canClaim) {
    return { ok: false, error: '오늘 출석 보상은 이미 받았다.' };
  }
  const reward = status.nextReward;
  state.checkin.streak = status.nextDay;
  state.checkin.lastClaimDate = status.today;
  state.checkin.totalClaims = (state.checkin.totalClaims || 0) + 1;
  state.gold += reward.gold;
  state.gems = (state.gems || 0) + (reward.gems || 0);
  state.grain += reward.grain;
  const fame = fameGain(state, reward.fame);
  state.fame += fame;
  recordMetaEvent(state, 'fame', fame);
  return { ok: true, day: status.nextDay, reward: Object.assign({}, reward, { fame }) };
}

// ---------- ② 주간 리더보드 (로컬 라이벌 + 서버 확장 구조) ----------

const RIVAL_LORDS = [
  { name: '청풍도독', faction: 'wei', seed: 11 },
  { name: '강동소패왕', faction: 'wu', seed: 23 },
  { name: '익주선봉', faction: 'shu', seed: 37 },
  { name: '하북명장', faction: 'yuan', seed: 47 },
  { name: '백마장군', faction: 'gongsun', seed: 59 },
  { name: '서량철기', faction: 'mateng', seed: 71 },
  { name: '관중호걸', faction: 'dong', seed: 83 },
  { name: '서주태수', faction: 'tao', seed: 97 },
  { name: '적벽화공', faction: 'wu', seed: 109 },
  { name: '오호상장', faction: 'shu', seed: 127 },
  { name: '허창모사', faction: 'wei', seed: 139 },
  { name: '업성맹주', faction: 'yuan', seed: 151 },
];

function hashStr(str) {
  let h = 2166136261;
  for (const ch of String(str)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function weeklyPlayerScore(state) {
  const w = (state && state.weekly && state.weekly.progress) || {};
  const season = (state && state.meta && state.meta.season && state.meta.season.progress) || {};
  const captures = (w.capture || 0) * 180 + (season.captures || 0) * 60;
  const defenses = (w.defend || 0) * 120;
  const dispatches = (w.dispatch || 0) * 25;
  const kills = Math.floor((season.kills || 0) * 0.25);
  const fame = Math.floor((season.peakFame || 0) * 0.5);
  return Math.max(0, captures + defenses + dispatches + kills + fame);
}

export function weeklyLeaderboard(state, now, extraEntries) {
  const week = weekKey(now);
  const myScore = weeklyPlayerScore(state);
  const myName = state.character ? state.character.name : '나 (' +
    (RANKS[state.rank] ? RANKS[state.rank].name : '종사') + ')';
  const rows = RIVAL_LORDS.map((lord) => {
    const h = hashStr(week + '|' + lord.name + '|' + lord.seed);
    const tierScale = 1 + ((state.rank || 0) * 0.25);
    const score = Math.floor((250 + (h % 2400)) * tierScale);
    const castles = 3 + (h % 12);
    return {
      name: lord.name,
      faction: lord.faction,
      score,
      castles,
      isPlayer: false,
      source: 'local',
    };
  });
  if (Array.isArray(extraEntries)) {
    for (const entry of extraEntries) {
      if (entry && typeof entry.score === 'number') rows.push(entry);
    }
  }
  const myCastles = state.war && state.war.castles
    ? Object.values(state.war.castles).filter((c) => c.owner === state.playerFaction).length
    : 0;
  rows.push({
    name: myName,
    faction: state.playerFaction,
    score: myScore,
    castles: myCastles,
    isPlayer: true,
    source: 'player',
  });
  rows.sort((a, b) => b.score - a.score || (b.isPlayer ? 1 : 0) - (a.isPlayer ? 1 : 0));
  return {
    week,
    entries: rows.map((r, i) => Object.assign({ position: i + 1 }, r)),
    myPosition: rows.findIndex((r) => r.isPlayer) + 1,
    myScore,
  };
}

// ---------- ③ 친구 코드 (읽기 전용 세이브 스냅샷 공유) ----------

const FRIEND_CODE_PREFIX = 'MUG1-';

function toBase64Url(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  const b64 = typeof btoa === 'function'
    ? btoa(binary)
    : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(code) {
  const padded = code.replace(/-/g, '+').replace(/_/g, '/') +
    '==='.slice((code.length + 3) % 4);
  if (typeof atob === 'function') {
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }
  return Buffer.from(padded, 'base64').toString('utf8');
}

export function exportFriendSnapshot(state, data, now) {
  const castles = state.war && state.war.castles
    ? Object.values(state.war.castles).filter((c) => c.owner === state.playerFaction).length
    : 0;
  const mainGeneral = state.general ? generalById(data, state.general.id) : null;
  const payload = {
    v: 1,
    at: Math.floor((now || Date.now()) / 1000),
    n: state.character ? state.character.name : (mainGeneral ? mainGeneral.name : '군주'),
    f: state.playerFaction,
    r: state.rank || 0,
    c: castles,
    g: 1 + (state.roster ? state.roster.length : 0),
    w: (state.record && state.record.captures) || 0,
    ws: state.winStreak || 0,
    fm: Math.floor(state.fame || 0),
    s: weeklyPlayerScore(state),
    sn: (state.meta && state.meta.season && state.meta.season.number) || 1,
    tr: (state.rulerTraits && state.rulerTraits.selected && state.rulerTraits.selected.length) || 0,
  };
  return FRIEND_CODE_PREFIX + toBase64Url(JSON.stringify(payload));
}

export function parseFriendSnapshot(code) {
  const trimmed = String(code || '').trim();
  if (!trimmed.startsWith(FRIEND_CODE_PREFIX)) {
    return { ok: false, error: '친구 코드는 MUG1-로 시작해야 한다.' };
  }
  try {
    const raw = JSON.parse(fromBase64Url(trimmed.slice(FRIEND_CODE_PREFIX.length)));
    if (!raw || raw.v !== 1 || !FACTION_INFO[raw.f]) {
      return { ok: false, error: '친구 코드 형식이 올바르지 않다.' };
    }
    const rankIndex = Math.max(0, Math.min(RANKS.length - 1, Math.floor(Number(raw.r) || 0)));
    return {
      ok: true,
      snapshot: {
        name: String(raw.n || '군주').slice(0, 12),
        faction: raw.f,
        factionName: FACTION_INFO[raw.f].name,
        rankIndex,
        rankName: RANKS[rankIndex].name,
        castles: Math.max(0, Math.min(43, Math.floor(Number(raw.c) || 0))),
        generals: Math.max(1, Math.min(50, Math.floor(Number(raw.g) || 1))),
        captures: Math.max(0, Math.floor(Number(raw.w) || 0)),
        winStreak: Math.max(0, Math.floor(Number(raw.ws) || 0)),
        fame: Math.max(0, Math.floor(Number(raw.fm) || 0)),
        weeklyScore: Math.max(0, Math.floor(Number(raw.s) || 0)),
        season: Math.max(1, Math.floor(Number(raw.sn) || 1)),
        traitCount: Math.max(0, Math.floor(Number(raw.tr) || 0)),
        createdAt: (Number(raw.at) || 0) * 1000,
      },
    };
  } catch {
    return { ok: false, error: '친구 코드를 해석할 수 없다. 코드를 확인하자.' };
  }
}
