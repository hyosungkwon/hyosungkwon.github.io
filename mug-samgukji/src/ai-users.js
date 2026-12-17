// AI 유저: 세력마다 5명씩 있는 개인 단위 참가자 정의와 기록 정규화.
// 병력 풀 숫자로만 움직이지 않게 이름·관직·성향·개인 명성·전적·주간
// 점수를 각자 갖고, 실제 파견·증원·철수 판단은 war.js가 이 성향값을 쓴다.
import { weekKey } from './missions.js';

export const AI_PERSONALITIES = {
  aggressive: {
    id: 'aggressive', name: '공격형', icon: '⚔',
    desc: '타겟 공략을 우선하고 불리해도 오래 버틴다.',
    decisionTicks: [28, 52], attackFraction: [0.34, 0.47],
    defenseFraction: [0.3, 0.42], defendChance: 0.42,
    targetChance: 0.92, reinforceChance: 0.48,
    retreatRatio: 0.34, supportChance: 0.025, chatChance: 0.42,
  },
  defensive: {
    id: 'defensive', name: '수비형', icon: '🛡',
    desc: '위협받는 아군 성 수비를 우선하고 무리한 공격은 접는다.',
    decisionTicks: [32, 60], attackFraction: [0.22, 0.34],
    defenseFraction: [0.44, 0.58], defendChance: 0.88,
    targetChance: 0.68, reinforceChance: 0.55,
    retreatRatio: 0.68, supportChance: 0.04, chatChance: 0.3,
  },
  support: {
    id: 'support', name: '지원형', icon: '📣',
    desc: '타겟·지원 요청과 이미 싸우는 아군에게 증원을 보낸다.',
    decisionTicks: [28, 54], attackFraction: [0.27, 0.39],
    defenseFraction: [0.38, 0.52], defendChance: 0.72,
    targetChance: 0.9, reinforceChance: 0.78,
    retreatRatio: 0.52, supportChance: 0.075, chatChance: 0.52,
  },
  balanced: {
    id: 'balanced', name: '균형형', icon: '⚖',
    desc: '공격과 수비를 전황에 맞춰 고르게 맡는다.',
    decisionTicks: [30, 60], attackFraction: [0.27, 0.4],
    defenseFraction: [0.36, 0.5], defendChance: 0.62,
    targetChance: 0.82, reinforceChance: 0.55,
    retreatRatio: 0.52, supportChance: 0.04, chatChance: 0.36,
  },
  mobile: {
    id: 'mobile', name: '기동형', icon: '🐎',
    desc: '자주 판단해 작은 부대를 빠르게 옮기고 필요하면 회군한다.',
    decisionTicks: [22, 42], attackFraction: [0.22, 0.34],
    defenseFraction: [0.32, 0.46], defendChance: 0.58,
    targetChance: 0.84, reinforceChance: 0.62,
    retreatRatio: 0.58, supportChance: 0.055, chatChance: 0.4,
  },
};

export function aiPersonalityOf(member) {
  return AI_PERSONALITIES[member && member.personality] ||
    AI_PERSONALITIES.balanced;
}

const INITIAL_FAME_BY_RANK = [0, 150, 450, 1100, 2400, 5200, 11000, 22000];
export const AI_RANK_FAME_THRESHOLDS = [
  200, 800, 2000, 4500, 9000, 16000, 30000, Infinity,
];

export function initialAiFame(member) {
  const rank = Math.max(0, Math.min(7, Math.floor(member.rank || 0)));
  return INITIAL_FAME_BY_RANK[rank] + Math.floor((member.poolMax || 0) / 20);
}

function nonNegativeInt(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.floor(value)) : fallback;
}

export function emptyAiWeekly(week) {
  return {
    week: typeof week === 'string' ? week : '',
    score: 0, captures: 0, defenses: 0, kills: 0,
    dispatches: 0, reinforcements: 0, withdrawals: 0,
  };
}

export function emptyAiUserStats() {
  return {
    captures: 0, defenses: 0, kills: 0, dispatches: 0,
    reinforcements: 0, withdrawals: 0, defeats: 0,
  };
}

function normalizeStats(raw) {
  const base = emptyAiUserStats();
  if (!raw || typeof raw !== 'object') return base;
  for (const key of Object.keys(base)) base[key] = nonNegativeInt(raw[key], 0);
  return base;
}

function normalizeWeekly(raw) {
  const base = emptyAiWeekly(raw && typeof raw.week === 'string' ? raw.week : '');
  if (!raw || typeof raw !== 'object') return base;
  for (const key of Object.keys(base)) {
    if (key !== 'week') base[key] = nonNegativeInt(raw[key], 0);
  }
  return base;
}

// 옛 세이브의 {pool,nextDecisionTick}만 있는 AI 세력원을 개인 기록을 가진
// AI 유저로 이관한다. 병력 풀은 상한보다 많아도 버리지 않는다. 출정 중
// 회복한 예비 풀에 철수 병력이 돌아오면 상한을 넘을 수 있기 때문이다.
export function normalizeAiUserSaved(member, raw, fallbackDecisionTick) {
  const saved = raw && typeof raw === 'object' ? raw : {};
  const maxRank = member.leader ? 7 : 6;
  const rank = Math.max(member.rank || 0,
    Math.min(maxRank, nonNegativeInt(saved.rank, member.rank || 0)));
  return {
    pool: typeof saved.pool === 'number' && Number.isFinite(saved.pool)
      ? Math.max(0, Math.min(member.poolMax * 3, Math.floor(saved.pool)))
      : member.poolMax,
    nextDecisionTick: nonNegativeInt(saved.nextDecisionTick,
      fallbackDecisionTick || 0),
    rank,
    fame: nonNegativeInt(saved.fame, initialAiFame(member)),
    stats: normalizeStats(saved.stats),
    weekly: normalizeWeekly(saved.weekly),
    lastAction: typeof saved.lastAction === 'string'
      ? saved.lastAction.slice(0, 40) : '대기',
    lastCastleId: typeof saved.lastCastleId === 'string'
      ? saved.lastCastleId : null,
    lastActionTick: nonNegativeInt(saved.lastActionTick, 0),
    killCarry: typeof saved.killCarry === 'number' && Number.isFinite(saved.killCarry)
      ? Math.min(0.999, Math.max(0, saved.killCarry)) : 0,
  };
}

export function createAiUserSaved(member, nextDecisionTick) {
  return normalizeAiUserSaved(member, null, nextDecisionTick);
}

const ACTION_POINTS = {
  dispatch: 25, reinforce: 35, withdraw: 8, capture: 180,
  defense: 120, support: 45,
};
const ACTION_FAME = {
  dispatch: 4, reinforce: 6, withdraw: 1, capture: 90,
  defense: 55, support: 18,
};

// 개인 전적·주간 점수·명성을 한곳에서 쌓는다. kills는 실제 격파 수라
// 점수와 명성은 완만하게 환산한다. 관직 승급 여부는 호출자가 로그를 낸다.
export function recordAiUserAction(saved, member, action, options) {
  if (!saved || !member) return null;
  const opts = options || {};
  const tickTime = typeof opts.tickTime === 'number' && Number.isFinite(opts.tickTime)
    ? opts.tickTime : Date.now();
  const week = weekKey(tickTime);
  if (!saved.weekly || saved.weekly.week !== week) {
    saved.weekly = emptyAiWeekly(week);
  }
  if (!saved.stats) saved.stats = emptyAiUserStats();
  const amount = Math.max(0, Number(opts.amount) || 0);
  let points = ACTION_POINTS[action] || 0;
  let fame = ACTION_FAME[action] || 0;
  if (action === 'dispatch') {
    saved.stats.dispatches += 1;
    saved.weekly.dispatches += 1;
  } else if (action === 'reinforce') {
    saved.stats.reinforcements += 1;
    saved.weekly.reinforcements += 1;
  } else if (action === 'withdraw') {
    saved.stats.withdrawals += 1;
    saved.weekly.withdrawals += 1;
  } else if (action === 'capture') {
    saved.stats.captures += 1;
    saved.weekly.captures += 1;
  } else if (action === 'defense') {
    saved.stats.defenses += 1;
    saved.weekly.defenses += 1;
  } else if (action === 'kills') {
    const exact = (saved.killCarry || 0) + amount;
    const whole = Math.floor(exact);
    saved.killCarry = exact - whole;
    saved.stats.kills += whole;
    saved.weekly.kills += whole;
    points = Math.floor(whole * 0.25);
    fame = Math.floor(whole * 0.02);
  } else if (action === 'support') {
    saved.stats.dispatches += 1;
    saved.weekly.dispatches += 1;
    if (opts.reinforcement) {
      saved.stats.reinforcements += 1;
      saved.weekly.reinforcements += 1;
    }
  } else if (action === 'defeat') {
    saved.stats.defeats += 1;
    points = 0;
    fame = 0;
  }
  saved.weekly.score += points;
  saved.fame = Math.max(0, Math.floor(saved.fame || 0)) + fame;
  if (opts.castleId) saved.lastCastleId = opts.castleId;
  if (typeof opts.tick === 'number') saved.lastActionTick = Math.max(0, opts.tick);
  const labels = {
    dispatch: '파견', reinforce: '증원', withdraw: '철수',
    capture: '점령 참여', defense: '방어 성공', support: '지원 응답',
    kills: '전투', defeat: '부대 전멸',
  };
  if (labels[action] && action !== 'kills') saved.lastAction = labels[action];
  const maxRank = member.leader ? 7 : 6;
  const beforeRank = Math.max(member.rank || 0,
    Math.min(maxRank, Math.floor(saved.rank ?? member.rank ?? 0)));
  let rank = beforeRank;
  while (rank < maxRank && saved.fame >= AI_RANK_FAME_THRESHOLDS[rank]) {
    rank += 1;
  }
  saved.rank = rank;
  return { points, fame, promoted: rank > beforeRank, rank, beforeRank };
}

export function aiEffectiveRank(member, saved) {
  const maxRank = member.leader ? 7 : 6;
  return Math.max(member.rank || 0,
    Math.min(maxRank, Math.floor(saved && saved.rank !== undefined
      ? saved.rank : member.rank || 0)));
}
