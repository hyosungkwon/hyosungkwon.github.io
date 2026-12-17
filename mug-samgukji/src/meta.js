// 시즌·업적·기록(로컬) 순수 로직.
// 시즌은 7일 주기다. 목표 보상은 시즌 중 직접 받거나, 시즌이 끝날 때
// 받지 않은 완료분까지 자동으로 정산해 기록(seasonHistory)에 보관한다.
// 업적·누적 기록(stats)은 시즌과 무관하게 평생 쌓인다.
import { fameGain } from './hero.js';
import { addTroopsWithReserve } from './economy.js';
import { awardSeasonTraitPoints } from './traits.js';
import {
  aiEffectiveRank, aiPersonalityOf, initialAiFame,
} from './ai-users.js';

export const SEASON_DAYS = 7;
export const SEASON_MS = SEASON_DAYS * 24 * 60 * 60 * 1000;
const HISTORY_LIMIT = 12;

export const SEASON_GOALS = [
  { id: 'captures', name: '내 부대 참여 점령 5회', goal: 5, reward: { gold: 6000, fame: 300, gems: 5 } },
  { id: 'defenses', name: '방어 성공 5회', goal: 5, reward: { gold: 5000, grain: 2000, gems: 5 } },
  { id: 'kills', name: '전공 격파 3,000명', goal: 3000, reward: { gold: 6000, fame: 400, gems: 5 } },
  { id: 'dispatch', name: '병력 파견 30회', goal: 30, reward: { gold: 4000, grain: 2000, gems: 3 } },
  { id: 'peakFame', name: '시즌 중 명성 3,000 새로 달성', goal: 3000, reward: { gold: 8000, fame: 500, gems: 8 } },
  { id: 'peakCastles', name: '시즌 중 보유 성 12곳 새로 달성', goal: 12, reward: { gold: 10000, grain: 3000, fame: 500, gems: 10 } },
  { id: 'strategy', name: '전략 행동 15회', goal: 15, reward: { gold: 7000, grain: 2500, fame: 400, gems: 8 } },
  { id: 'recruitGenerals', name: '장수 등용·재등용 3회', goal: 3, reward: { gold: 5000, fame: 300, gems: 5 } },
];
// 목표를 전부 마치면 시즌 종료 정산 때 추가로 준다.
export const SEASON_ALL_CLEAR_REWARD = { gold: 15000, grain: 5000, fame: 1000, gems: 25 };

// progressKey: stats의 어느 값을 진행도로 볼지. rank는 최고 관직 지수,
// peakCastles·bestStreak는 최고 기록을 그대로 쓴다.
export const ACHIEVEMENTS = [
  { id: 'capture-1', name: '첫 점령', desc: '내 부대 참여 점령 1회', key: 'captures', goal: 1, reward: { gold: 1000, gems: 3 } },
  { id: 'capture-10', name: '공성 전문가', desc: '내 부대 참여 점령 10회', key: 'captures', goal: 10, reward: { gold: 5000, fame: 200, gems: 10 } },
  { id: 'capture-30', name: '백전의 장수', desc: '내 부대 참여 점령 30회', key: 'captures', goal: 30, reward: { gold: 15000, fame: 600, gems: 20 } },
  { id: 'capture-100', name: '천하를 흔드는 깃발', desc: '내 부대 참여 점령 100회', key: 'captures', goal: 100, reward: { gold: 40000, fame: 2000, gems: 50 } },
  { id: 'defend-1', name: '첫 수성', desc: '방어 성공 1회', key: 'defenses', goal: 1, reward: { gold: 1000, gems: 3 } },
  { id: 'defend-10', name: '철벽 수비', desc: '방어 성공 10회', key: 'defenses', goal: 10, reward: { gold: 5000, grain: 2000, gems: 10 } },
  { id: 'defend-30', name: '난공불락', desc: '방어 성공 30회', key: 'defenses', goal: 30, reward: { gold: 15000, fame: 600, gems: 20 } },
  { id: 'kills-1000', name: '전공의 시작', desc: '누적 격파 1,000명', key: 'kills', goal: 1000, reward: { gold: 3000, gems: 5 } },
  { id: 'kills-10000', name: '전장의 전설', desc: '누적 격파 10,000명', key: 'kills', goal: 10000, reward: { gold: 20000, fame: 1000, gems: 30 } },
  { id: 'dispatch-50', name: '부지런한 지휘관', desc: '병력 파견 50회', key: 'dispatch', goal: 50, reward: { gold: 5000, grain: 2000, gems: 10 } },
  { id: 'gacha-10', name: '뽑기의 맛', desc: '장비·장수 뽑기 합계 10회', key: 'gachaTotal', goal: 10, reward: { gold: 2000, gems: 5 } },
  { id: 'gacha-50', name: '뽑기 장인', desc: '장비·장수 뽑기 합계 50회', key: 'gachaTotal', goal: 50, reward: { gold: 10000, fame: 300, gems: 15 } },
  { id: 'star-1', name: '별의 시작', desc: '장수 별 올리기 1회', key: 'starUps', goal: 1, reward: { gold: 2000, gems: 5 } },
  { id: 'star-5', name: '별을 모으는 자', desc: '장수 별 올리기 5회', key: 'starUps', goal: 5, reward: { gold: 10000, fame: 400, gems: 15 } },
  { id: 'break-1', name: '첫 돌파', desc: '장비 돌파 1회', key: 'breakthroughs', goal: 1, reward: { gold: 2000, gems: 5 } },
  { id: 'break-3', name: '명검의 주인', desc: '장비 돌파 3회', key: 'breakthroughs', goal: 3, reward: { gold: 8000, fame: 300, gems: 12 } },
  { id: 'rank-3', name: '태수의 자리에', desc: '관직 태수 도달', key: 'peakRank', goal: 3, reward: { gold: 5000, fame: 300, gems: 10 } },
  { id: 'rank-7', name: '주군의 자리에', desc: '관직 주군 도달', key: 'peakRank', goal: 7, reward: { gold: 30000, fame: 2000, gems: 50 } },
  { id: 'castles-10', name: '열 성의 주인', desc: '보유 성 10곳 달성', key: 'peakCastles', goal: 10, reward: { gold: 8000, grain: 3000, gems: 15 } },
  { id: 'castles-20', name: '절반의 천하', desc: '보유 성 20곳 달성', key: 'peakCastles', goal: 20, reward: { gold: 20000, fame: 1000, gems: 30 } },
  { id: 'castles-43', name: '천하통일', desc: '보유 성 43곳 달성', key: 'peakCastles', goal: 43, reward: { gold: 100000, fame: 5000, gems: 100 } },
  { id: 'streak-5', name: '5연승', desc: '전쟁 5연승 달성', key: 'bestStreak', goal: 5, reward: { gold: 4000, gems: 8 } },
  { id: 'streak-10', name: '10연승', desc: '전쟁 10연승 달성', key: 'bestStreak', goal: 10, reward: { gold: 12000, fame: 500, gems: 20 } },
  { id: 'event-1', name: '첫 토벌', desc: '주간 이벤트 토벌 1회', key: 'eventWins', goal: 1, reward: { gold: 3000, fame: 200, gems: 5 } },
  { id: 'event-4', name: '토벌 전문가', desc: '주간 이벤트 토벌 4회', key: 'eventWins', goal: 4, reward: { gold: 12000, fame: 600, gems: 15 } },
  { id: 'strategy-10', name: '판을 읽는 자', desc: '태세·진형·전술·외교 전략 행동 10회', key: 'strategyActions', goal: 10, reward: { gold: 6000, fame: 300, gems: 10 } },
  { id: 'strategy-50', name: '천하의 설계자', desc: '전략 행동 50회', key: 'strategyActions', goal: 50, reward: { gold: 18000, fame: 800, gems: 25 } },
  { id: 'check-1', name: '연합의 칼날', desc: '통일 직전 세력 견제 성공 1회', key: 'checkWins', goal: 1, reward: { gold: 15000, grain: 4000, fame: 800, gems: 20 } },
  { id: 'unify-2', name: '두 번의 천하', desc: '천하통일 2회 달성', key: 'unifications', goal: 2, reward: { gold: 60000, fame: 3000, gems: 80 } },
  { id: 'challenge-1', name: '더 높은 산', desc: '도전 단계 1 이상에서 천하통일', key: 'challengeClears', goal: 1, reward: { gold: 50000, fame: 2500, gems: 70 } },
  { id: 'recruit-general-25', name: '인재의 바다', desc: '장수 등용·재등용 누적 25회', key: 'recruitGenerals', goal: 25, reward: { gold: 15000, fame: 600, gems: 20 } },
  { id: 'event-10', name: '토벌의 명장', desc: '주간 이벤트 토벌 10회', key: 'eventWins', goal: 10, reward: { gold: 25000, fame: 1000, gems: 30 } },
  { id: 'strategy-100', name: '천하의 기수', desc: '전략 행동 100회', key: 'strategyActions', goal: 100, reward: { gold: 30000, fame: 1200, gems: 35 } },
  { id: 'unify-3', name: '세 번의 천하', desc: '천하통일 3회 달성', key: 'unifications', goal: 3, reward: { gold: 90000, fame: 4000, gems: 100 } },
  { id: 'train-50', name: '수련의 일상', desc: '수련 완료 누적 50회', key: 'train', goal: 50, reward: { gold: 12000, fame: 500, gems: 15 } },
  { id: 'upgrade-30', name: '영지의 기틀', desc: '시설 레벨업 누적 30회', key: 'upgrade', goal: 30, reward: { gold: 15000, grain: 3000, gems: 15 } },
];

const STAT_KEYS = [
  'captures', 'defenses', 'losses', 'kills', 'dispatch', 'recruit', 'train',
  'upgrade', 'gacha', 'generalGacha', 'starUps', 'breakthroughs',
  'recruitGenerals', 'fameEarned', 'peakCastles', 'peakRank', 'bestStreak',
  'eventWins', 'strategyActions', 'checkWins', 'unifications',
  'challengeClears',
];
const SEASON_PROGRESS_KEYS = [
  'captures', 'defenses', 'kills', 'dispatch', 'peakFame', 'peakCastles',
  'strategy', 'recruitGenerals',
];

// 행동 id → stats/season 키 매핑
const EVENT_MAP = {
  capture: 'captures',
  defend: 'defenses',
  loss: 'losses',
  kills: 'kills',
  dispatch: 'dispatch',
  recruit: 'recruit',
  train: 'train',
  upgrade: 'upgrade',
  gacha: 'gacha',
  generalGacha: 'generalGacha',
  starUp: 'starUps',
  breakthrough: 'breakthroughs',
  recruitGeneral: 'recruitGenerals',
  fame: 'fameEarned',
  eventWin: 'eventWins',
  strategy: 'strategyActions',
  checkWin: 'checkWins',
  unification: 'unifications',
  challengeClear: 'challengeClears',
};

function num(value, fallback) {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.max(0, n);
}

function emptyStats(seed) {
  const stats = {};
  for (const key of STAT_KEYS) stats[key] = Math.floor(num(seed && seed[key], 0));
  return stats;
}

function emptySeasonProgress() {
  const progress = {};
  for (const key of SEASON_PROGRESS_KEYS) progress[key] = 0;
  return progress;
}

export function createMeta(now, seed) {
  return {
    season: {
      number: 1,
      startedAt: now,
      endsAt: now + SEASON_MS,
      progress: emptySeasonProgress(),
      claimed: {},
      baselineFame: 0,
      baselineCastles: 0,
    },
    seasonHistory: [],
    unificationHistory: [],
    stats: emptyStats(seed),
    achievementsClaimed: {},
  };
}

// 옛 세이브(seed에 기존 전적·뽑기 횟수·관직을 담아 넘긴다)도 기록이
// 이어지게 정규화한다. 시즌이 없으면 지금부터 1시즌을 시작한다.
export function normalizeMeta(raw, now, seed) {
  const base = createMeta(now, seed);
  if (!raw || typeof raw !== 'object') return base;
  const meta = base;
  const rawSeason = raw.season && typeof raw.season === 'object' ? raw.season : {};
  meta.season = {
    number: Math.max(1, Math.floor(num(rawSeason.number, 1))),
    startedAt: num(rawSeason.startedAt, now),
    endsAt: num(rawSeason.endsAt, now + SEASON_MS),
    progress: emptySeasonProgress(),
    claimed: rawSeason.claimed && typeof rawSeason.claimed === 'object'
      ? rawSeason.claimed : {},
    baselineFame: Math.floor(num(rawSeason.baselineFame, 0)),
    baselineCastles: Math.floor(num(rawSeason.baselineCastles, 0)),
  };
  if (meta.season.endsAt <= meta.season.startedAt) {
    meta.season.endsAt = meta.season.startedAt + SEASON_MS;
  }
  for (const key of SEASON_PROGRESS_KEYS) {
    meta.season.progress[key] = Math.floor(
      num(rawSeason.progress && rawSeason.progress[key], 0));
  }
  meta.seasonHistory = (Array.isArray(raw.seasonHistory) ? raw.seasonHistory : [])
    .filter((h) => h && typeof h === 'object')
    .slice(-HISTORY_LIMIT)
    .map((h) => ({
      number: Math.max(1, Math.floor(num(h.number, 1))),
      endedAt: num(h.endedAt, 0),
      captures: Math.floor(num(h.captures, 0)),
      defenses: Math.floor(num(h.defenses, 0)),
      kills: Math.floor(num(h.kills, 0)),
      peakCastles: Math.floor(num(h.peakCastles, 0)),
      goalsDone: Math.floor(num(h.goalsDone, 0)),
      rewardGold: Math.floor(num(h.rewardGold, 0)),
      rewardGems: Math.floor(num(h.rewardGems, 0)),
    }));
  meta.unificationHistory = (Array.isArray(raw.unificationHistory)
    ? raw.unificationHistory : [])
    .filter((h) => h && typeof h === 'object')
    .slice(-HISTORY_LIMIT)
    .map((h) => ({
      campaign: Math.max(1, Math.floor(num(h.campaign, 1))),
      faction: typeof h.faction === 'string' ? h.faction : '',
      factionName: typeof h.factionName === 'string' ? h.factionName : '',
      challengeLevel: Math.max(0, Math.floor(num(h.challengeLevel, 0))),
      tick: Math.floor(num(h.tick, 0)),
      endedAt: num(h.endedAt, 0),
      choice: typeof h.choice === 'string' ? h.choice : '',
    }));
  meta.stats = emptyStats(raw.stats && typeof raw.stats === 'object' ? raw.stats : seed);
  meta.achievementsClaimed =
    raw.achievementsClaimed && typeof raw.achievementsClaimed === 'object'
      ? raw.achievementsClaimed : {};
  return meta;
}

export function ensureMeta(state, now) {
  if (!state.meta || typeof state.meta !== 'object') {
    state.meta = createMeta(now || Date.now());
  }
  return state.meta;
}

function grantReward(state, reward) {
  const actual = Object.assign({}, reward);
  if (actual.gold) state.gold += actual.gold;
  if (actual.gems) state.gems = (state.gems || 0) + actual.gems;
  if (actual.grain) state.grain += actual.grain;
  if (actual.fame) {
    actual.fame = fameGain(state, actual.fame);
    state.fame += actual.fame;
    recordMetaEvent(state, 'fame', actual.fame);
  }
  if (actual.troops) addTroopsWithReserve(state, actual.troops);
  return actual;
}

export function seasonGoalProgress(state, goal) {
  const meta = ensureMeta(state);
  return Math.min(goal.goal, meta.season.progress[goal.id] || 0);
}

export function isSeasonGoalDone(state, goal) {
  const meta = ensureMeta(state);
  return (meta.season.progress[goal.id] || 0) >= goal.goal;
}

export function seasonClaimableCount(state) {
  const meta = ensureMeta(state);
  return SEASON_GOALS.filter(
    (g) => isSeasonGoalDone(state, g) && !meta.season.claimed[g.id]).length;
}

export function claimSeasonGoal(state, id) {
  const meta = ensureMeta(state);
  const goal = SEASON_GOALS.find((g) => g.id === id);
  if (!goal) return { ok: false, error: '없는 시즌 목표다.' };
  if (!isSeasonGoalDone(state, goal)) return { ok: false, error: '아직 끝나지 않았다.' };
  if (meta.season.claimed[id]) return { ok: false, error: '이미 받았다.' };
  meta.season.claimed[id] = true;
  return { ok: true, reward: grantReward(state, goal.reward) };
}

// 시즌 종료 정산: 받지 않은 완료 목표 보상 + 전부 완료 보너스를 지급하고
// 기록을 보관한 뒤 새 시즌을 연다. 오래 비워 여러 시즌이 지났으면
// 빈 시즌은 기록만 남기고 빠르게 넘긴다. 반환값은 배너용 요약 배열.
export function ensureSeason(state, now) {
  const meta = ensureMeta(state, now);
  const ended = [];
  let guard = 0;
  while (now >= meta.season.endsAt && guard < 60) {
    guard += 1;
    const season = meta.season;
    const reward = { gold: 0, grain: 0, fame: 0, gems: 0 };
    let goalsDone = 0;
    for (const goal of SEASON_GOALS) {
      if ((season.progress[goal.id] || 0) >= goal.goal) {
        goalsDone += 1;
        if (!season.claimed[goal.id]) {
          season.claimed[goal.id] = true;
          for (const key of ['gold', 'grain', 'fame', 'gems']) {
            reward[key] += goal.reward[key] || 0;
          }
        }
      }
    }
    if (goalsDone === SEASON_GOALS.length) {
      for (const key of ['gold', 'grain', 'fame', 'gems']) {
        reward[key] += SEASON_ALL_CLEAR_REWARD[key] || 0;
      }
    }
    const actual = (reward.gold || reward.grain || reward.fame || reward.gems)
      ? grantReward(state, reward) : reward;
    // 시즌 목표 3개 이상 달성 시 영구 군주 특성 포인트 +1 지급 (시즌↔영구 성장 연결).
    const traitPointsEarned = goalsDone >= 3 ? awardSeasonTraitPoints(state, 1) : 0;
    const record = {
      number: season.number,
      endedAt: season.endsAt,
      captures: season.progress.captures || 0,
      defenses: season.progress.defenses || 0,
      kills: season.progress.kills || 0,
      peakCastles: season.progress.peakCastles || 0,
      goalsDone,
      rewardGold: actual.gold || 0,
      rewardGems: actual.gems || 0,
      traitPointsEarned,
    };
    meta.seasonHistory.push(record);
    meta.seasonHistory = meta.seasonHistory.slice(-HISTORY_LIMIT);
    ended.push(Object.assign({}, record, { reward: actual }));
    meta.season = {
      number: season.number + 1,
      startedAt: season.endsAt,
      endsAt: season.endsAt + SEASON_MS,
      progress: emptySeasonProgress(),
      claimed: {},
      // 새 시즌 시작 시점 보유량을 기준선으로 둬, 이미 넘긴 상태만으로
      // 최고기록 목표가 매주 자동 완료되지 않게 한다.
      baselineFame: Math.floor(state.fame || 0),
      baselineCastles: season.progress.peakCastles || 0,
    };
  }
  return ended;
}

export function seasonRemainingText(state, now) {
  const meta = ensureMeta(state, now);
  const remainMs = Math.max(0, meta.season.endsAt - now);
  const days = Math.floor(remainMs / (24 * 60 * 60 * 1000));
  const hours = Math.floor((remainMs % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
  return days > 0 ? days + '일 ' + hours + '시간 남음' : hours + '시간 남음';
}

// 행동 기록: 누적 stats와 시즌 진행도를 함께 올린다.
// opts.castles(현재 보유 성 수)를 주면 최고 기록도 갱신한다.
export function recordMetaEvent(state, id, amount, opts) {
  const meta = ensureMeta(state);
  const key = EVENT_MAP[id];
  const delta = Math.max(0, Math.floor(amount === undefined ? 1 : amount));
  if (key && delta > 0) {
    meta.stats[key] = (meta.stats[key] || 0) + delta;
    const seasonKey = id === 'strategy' ? 'strategy' : key;
    if (SEASON_PROGRESS_KEYS.includes(seasonKey)) {
      meta.season.progress[seasonKey] =
        (meta.season.progress[seasonKey] || 0) + delta;
    }
  }
  observeState(state, opts && opts.castles);
  return meta;
}

// 최고 기록(보유 성·관직·연승·시즌 명성 보유) 갱신. 렌더·틱에서 불러도 가볍다.
export function observeState(state, castleCount) {
  const meta = ensureMeta(state);
  if (typeof castleCount === 'number' && Number.isFinite(castleCount)) {
    meta.stats.peakCastles = Math.max(meta.stats.peakCastles, castleCount);
    // 시즌 최고기록은 시작 기준선을 새로 넘겼을 때만 인정한다. 기준선과
    // 같으면 진행도는 기준선 아래로 둬 자동 완료를 막고, 넘으면 실제값을 쓴다.
    const baseCastles = meta.season.baselineCastles || 0;
    if (castleCount > baseCastles) {
      meta.season.progress.peakCastles = Math.max(
        meta.season.progress.peakCastles, castleCount);
    }
  }
  meta.stats.peakRank = Math.max(meta.stats.peakRank, state.rank || 0);
  meta.stats.bestStreak = Math.max(meta.stats.bestStreak, state.winStreak || 0);
  const fame = Math.floor(state.fame || 0);
  if (fame > (meta.season.baselineFame || 0)) {
    meta.season.progress.peakFame = Math.max(
      meta.season.progress.peakFame, fame);
  }
}

export function achievementProgress(state, achievement) {
  const meta = ensureMeta(state);
  const value = achievement.key === 'gachaTotal'
    ? (meta.stats.gacha || 0) + (meta.stats.generalGacha || 0)
    : (meta.stats[achievement.key] || 0);
  return Math.min(achievement.goal, value);
}

export function isAchievementDone(state, achievement) {
  return achievementProgress(state, achievement) >= achievement.goal;
}

export function achievementClaimableCount(state) {
  const meta = ensureMeta(state);
  return ACHIEVEMENTS.filter(
    (a) => isAchievementDone(state, a) && !meta.achievementsClaimed[a.id]).length;
}

export function claimAchievement(state, id) {
  const meta = ensureMeta(state);
  const achievement = ACHIEVEMENTS.find((a) => a.id === id);
  if (!achievement) return { ok: false, error: '없는 업적이다.' };
  if (!isAchievementDone(state, achievement)) {
    return { ok: false, error: '아직 달성하지 못했다.' };
  }
  if (meta.achievementsClaimed[id]) return { ok: false, error: '이미 받았다.' };
  meta.achievementsClaimed[id] = true;
  return { ok: true, achievement, reward: grantReward(state, achievement.reward) };
}

// 세력별 현황: 보유 성 수와 성에 머문 총병력(수비대+집결 병력).
export function factionStandings(state, data, factionIds) {
  return factionIds.map((faction) => {
    let castles = 0;
    let troops = 0;
    for (const fortress of data.fortresses) {
      const castle = state.war.castles[fortress.id];
      if (!castle || castle.owner !== faction) continue;
      castles += 1;
      troops += castle.garrison || 0;
      for (const c of castle.attackers.concat(castle.defenders)) {
        troops += c.troops || 0;
      }
    }
    return { faction, castles, troops: Math.floor(troops) };
  }).sort((a, b) => (b.castles - a.castles) || (b.troops - a.troops));
}

// 누적 명성 순위: AI 유저 40명은 각자 쌓은 개인 명성과 전적을 쓰고,
// 플레이어는 실제 누적 획득 명성을 쓴다. 옛 세이브는 초기 개인 명성으로
// 이관되므로 순위가 갑자기 비지 않는다.
export function fameRanking(state, data, ranks, playerName) {
  const cumulative = [0];
  for (let i = 1; i < ranks.length; i += 1) {
    cumulative[i] = cumulative[i - 1] + (ranks[i].fameCost || 0);
  }
  const meta = ensureMeta(state);
  const rows = data.members.map((member) => {
    const saved = state.war && state.war.members
      ? state.war.members[member.id] : null;
    const personality = aiPersonalityOf(member);
    return {
      id: member.id,
      name: member.name,
      faction: member.faction,
      rank: aiEffectiveRank(member, saved),
      personality: personality.id,
      personalityName: personality.name,
      personalityIcon: personality.icon,
      fame: saved && typeof saved.fame === 'number'
        ? Math.floor(saved.fame) : initialAiFame(member),
      stats: saved && saved.stats ? saved.stats : null,
      weeklyScore: saved && saved.weekly ? saved.weekly.score || 0 : 0,
      isAi: true,
      isPlayer: false,
    };
  });
  rows.push({
    name: playerName || '나',
    faction: state.playerFaction,
    rank: state.rank || 0,
    fame: Math.max(meta.stats.fameEarned || 0,
      Math.floor(state.fame || 0)),
    isAi: false,
    isPlayer: true,
  });
  rows.sort((a, b) => b.fame - a.fame);
  rows.forEach((row, i) => { row.place = i + 1; });
  return rows;
}
