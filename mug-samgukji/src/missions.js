// 일일·주간 임무: 날짜/주가 바뀌면 초기화, 행동 기록·보상 수령.
// 시각 인자(now)는 선택이며 기본값은 Date.now()다. 테스트·오프라인 정산이
// 실제 날짜에 끌려가지 않게 기준 시각을 주입할 수 있다(2026-12-22 v44).
// 접속하면 지도 탭 맨 위에 할 일이 보이게 한다. 행동은 시즌·업적
// 기록(meta.js)에도 함께 쌓인다.
import { fameGain } from './hero.js';
import { addTroopsWithReserve } from './economy.js';
import { recordMetaEvent } from './meta.js';

export function todayKey(now) {
  const d = new Date(now);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return d.getFullYear() + '-' + mm + '-' + dd;
}

export function emptyDaily(now) {
  return {
    date: todayKey(now), progress: {}, claimed: {},
    missionIds: dailyMissionIdsFor(todayKey(now)),
  };
}

// 임무 풀: 핵심 4종은 매일 고정, 나머지는 날짜 해시로 3종이 돌아가며
// 나온다. 방어 임무처럼 적 공격이 와야만 되는 임무가 매일 전부 완료를
// 막지 않게 하기 위한 로테이션이다.
export const MISSIONS = [
  { id: 'dispatch', name: '병력 파견 3회', goal: 3, reward: { gold: 1200 } },
  { id: 'capture', name: '아군 세력 성 점령 1회', goal: 1, reward: { gold: 1000, fame: 100 } },
  { id: 'train', name: '수련 완료 2회', goal: 2, reward: { gold: 800 } },
  { id: 'recruit', name: '징병 2회', goal: 2, reward: { gold: 600, grain: 400 } },
  { id: 'upgrade', name: '시설·성벽 레벨업 1회', goal: 1, reward: { gold: 1000 } },
  { id: 'defend', name: '성 방어 성공 1회', goal: 1, reward: { gold: 800, fame: 80, grain: 300 } },
  { id: 'strategy', name: '태세·진형·전술·외교 전략 행동 1회', goal: 1, reward: { gold: 700, grain: 300 } },
  { id: 'gacha', name: '장비·장수 뽑기 1회', goal: 1, reward: { gold: 900 } },
  { id: 'recruitGeneral', name: '장수 등용·재등용 1회', goal: 1, reward: { gold: 900, fame: 60 } },
  { id: 'event', name: '주간 토벌 참여 피해 100', goal: 100, reward: { gold: 900, grain: 300 } },
];
const DAILY_CORE_IDS = ['dispatch', 'capture', 'train', 'recruit'];
const DAILY_ROTATION_IDS = ['upgrade', 'defend', 'strategy', 'gacha',
  'recruitGeneral', 'event'];

function hashKey(text) {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

function rotatingIds(pool, key, count) {
  const start = hashKey(key) % pool.length;
  const picked = [];
  for (let i = 0; i < count; i += 1) {
    picked.push(pool[(start + i * 2) % pool.length]);
  }
  return [...new Set(picked)];
}

export function dailyMissionIdsFor(dateKey) {
  return DAILY_CORE_IDS.concat(rotatingIds(DAILY_ROTATION_IDS, dateKey, 3));
}

function missionsByIds(pool, ids, fallbackIds) {
  const valid = Array.isArray(ids)
    ? ids.filter((id) => pool.some((m) => m.id === id)) : [];
  const use = valid.length > 0 ? valid : fallbackIds;
  return use.map((id) => pool.find((m) => m.id === id)).filter(Boolean);
}

// 옛 세이브(missionIds 없음)는 기존 7종 그대로 이어받는다.
const LEGACY_DAILY_IDS = ['dispatch', 'capture', 'train', 'recruit',
  'upgrade', 'defend', 'strategy'];
export function dailyMissions(state) {
  return missionsByIds(MISSIONS, state.daily && state.daily.missionIds,
    LEGACY_DAILY_IDS);
}
export const ALL_CLEAR_REWARD = { fame: 150, gold: 2000, gems: 3 };

// 주간 임무는 월요일 자정에 초기화된다.
export function weekKey(now) {
  const d = new Date(now);
  const monday = new Date(d.getFullYear(), d.getMonth(),
    d.getDate() - ((d.getDay() + 6) % 7));
  return todayKey(monday.getTime());
}

export function emptyWeekly(now) {
  return {
    week: weekKey(now), progress: {}, claimed: {},
    missionIds: weeklyMissionIdsFor(weekKey(now)),
  };
}

export const WEEKLY_MISSIONS = [
  { id: 'dispatch', name: '병력 파견 15회', goal: 15, reward: { gold: 6000, grain: 2000 } },
  { id: 'capture', name: '아군 세력 성 점령 5회', goal: 5, reward: { gold: 8000, fame: 500 } },
  { id: 'defend', name: '성 방어 성공 3회', goal: 3, reward: { gold: 6000, fame: 400, grain: 1500 } },
  { id: 'train', name: '수련 완료 10회', goal: 10, reward: { gold: 5000 } },
  { id: 'recruit', name: '징병 10회', goal: 10, reward: { gold: 4000, grain: 3000 } },
  { id: 'upgrade', name: '시설·성벽 레벨업 3회', goal: 3, reward: { gold: 7000 } },
  { id: 'strategy', name: '전략 행동 5회', goal: 5, reward: { gold: 6000, grain: 2000, gems: 5 } },
  { id: 'gacha', name: '장비·장수 뽑기 5회', goal: 5, reward: { gold: 6000, gems: 5 } },
  { id: 'recruitGeneral', name: '장수 등용·재등용 3회', goal: 3, reward: { gold: 6000, fame: 300 } },
  { id: 'event', name: '주간 토벌 참여 피해 1,500', goal: 1500, reward: { gold: 7000, grain: 2000, gems: 5 } },
];
const WEEKLY_CORE_IDS = ['dispatch', 'capture', 'train', 'recruit', 'strategy'];
const WEEKLY_ROTATION_IDS = ['defend', 'upgrade', 'gacha', 'recruitGeneral',
  'event'];
export function weeklyMissionIdsFor(week) {
  return WEEKLY_CORE_IDS.concat(rotatingIds(WEEKLY_ROTATION_IDS, week, 2));
}
const LEGACY_WEEKLY_IDS = ['dispatch', 'capture', 'defend', 'train',
  'recruit', 'upgrade', 'strategy'];
export function weeklyMissions(state) {
  return missionsByIds(WEEKLY_MISSIONS,
    state.weekly && state.weekly.missionIds, LEGACY_WEEKLY_IDS);
}
export const WEEKLY_ALL_CLEAR_REWARD = { fame: 800, gold: 12000, grain: 4000, gems: 12 };

// 기기 시계를 되돌려 날짜 보상을 반복 수령하지 못하게, 한 번 본 가장
// 늦은 시각을 기준으로 날짜를 판정한다(로컬 싱글용 최소 방어).
export function effectiveNow(state, now, segment) {
  const t = typeof now === 'number' && Number.isFinite(now) ? now : Date.now();
  // 오프라인 구간 분할 결산(segment)은 과거 틱 시각 그대로 귀속해야 하므로
  // 시계 되돌리기 방지 기준(clockMaxSeen)을 적용하지 않는다. 구간 안에서는
  // 시각이 단조 증가해 경계 정산이 한 번씩만 일어난다.
  if (segment) return t;
  const seen = state && typeof state.clockMaxSeen === 'number'
    ? state.clockMaxSeen : 0;
  const eff = Math.max(t, seen);
  if (state) state.clockMaxSeen = eff;
  return eff;
}

function autoClaimPeriod(state, period, missions, allReward) {
  if (!period || typeof period !== 'object') return;
  period.progress = period.progress && typeof period.progress === 'object'
    ? period.progress : {};
  period.claimed = period.claimed && typeof period.claimed === 'object'
    ? period.claimed : {};
  for (const mission of missions) {
    if ((period.progress[mission.id] || 0) >= mission.goal &&
        !period.claimed[mission.id]) {
      period.claimed[mission.id] = true;
      grantReward(state, mission.reward);
    }
  }
  if (missions.every((m) => period.claimed[m.id]) && !period.claimed.all) {
    period.claimed.all = true;
    grantReward(state, allReward);
  }
}

export function ensureWeekly(state, now, segment) {
  const eff = effectiveNow(state, now, segment);
  if (!state.weekly || state.weekly.week !== weekKey(eff)) {
    // 기간이 끝나면 미수령 완료 보상을 버리지 않고 자동 정산한다.
    autoClaimPeriod(state, state.weekly,
      missionsByIds(WEEKLY_MISSIONS, state.weekly && state.weekly.missionIds,
        LEGACY_WEEKLY_IDS),
      WEEKLY_ALL_CLEAR_REWARD);
    state.weekly = emptyWeekly(eff);
    return true;
  }
  return false;
}

export function ensureDaily(state, now, segment) {
  const eff = effectiveNow(state, now, segment);
  let changed = ensureWeekly(state, eff, segment);
  if (!state.daily || state.daily.date !== todayKey(eff)) {
    autoClaimPeriod(state, state.daily,
      missionsByIds(MISSIONS, state.daily && state.daily.missionIds,
        LEGACY_DAILY_IDS), ALL_CLEAR_REWARD);
    state.daily = emptyDaily(eff);
    changed = true;
  }
  return changed;
}

export function recordMission(state, id, amount, now, opts) {
  ensureDaily(state, now || Date.now(), Boolean(opts && opts.segment));
  const delta = amount || 1;
  state.daily.progress[id] = (state.daily.progress[id] || 0) + delta;
  state.weekly.progress[id] = (state.weekly.progress[id] || 0) + delta;
  if (!opts || !opts.skipMeta) recordMetaEvent(state, id, delta);
}

export function weeklyProgress(state, mission, now) {
  ensureWeekly(state, now || Date.now());
  return Math.min(mission.goal, state.weekly.progress[mission.id] || 0);
}

export function isWeeklyDone(state, mission, now) {
  ensureWeekly(state, now || Date.now());
  return (state.weekly.progress[mission.id] || 0) >= mission.goal;
}

export function missionProgress(state, mission) {
  return Math.min(mission.goal, state.daily.progress[mission.id] || 0);
}

export function isMissionDone(state, mission) {
  return (state.daily.progress[mission.id] || 0) >= mission.goal;
}

export function claimableCount(state, now) {
  ensureDaily(state, now || Date.now());
  const daily = dailyMissions(state);
  const weekly = weeklyMissions(state);
  let count = daily.filter(
    (m) => isMissionDone(state, m) && !state.daily.claimed[m.id]).length;
  if (daily.every((m) => state.daily.claimed[m.id]) && !state.daily.claimed.all) {
    count += 1;
  }
  count += weekly.filter(
    (m) => isWeeklyDone(state, m, now) && !state.weekly.claimed[m.id]).length;
  if (weekly.every((m) => state.weekly.claimed[m.id]) &&
      !state.weekly.claimed.all) {
    count += 1;
  }
  return count;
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

// state를 주면 군주 지력 보정까지 반영한 실제 획득량을 보여준다.
// 보상 수령 결과는 이미 실제값이므로 state 없이 호출한다.
export function rewardText(reward, state) {
  const fame = reward.fame && state ? fameGain(state, reward.fame) : reward.fame;
  const parts = [];
  if (reward.gold) parts.push('금 +' + reward.gold.toLocaleString('ko-KR'));
  if (reward.gems) parts.push('보석 +' + reward.gems.toLocaleString('ko-KR'));
  if (reward.grain) parts.push('군량 +' + reward.grain.toLocaleString('ko-KR'));
  if (fame) parts.push('명성 +' + fame.toLocaleString('ko-KR'));
  if (reward.troops) parts.push('병력 +' + reward.troops.toLocaleString('ko-KR'));
  return parts.join(' · ');
}

// 임무 보상 수령. id가 'all'이면 전부 완료 보너스.
export function claimMission(state, id, now) {
  ensureDaily(state, now || Date.now());
  if (id === 'all') {
    if (!dailyMissions(state).every((m) => state.daily.claimed[m.id])) {
      return { ok: false, error: '임무를 모두 마쳐야 한다.' };
    }
    if (state.daily.claimed.all) return { ok: false, error: '이미 받았다.' };
    state.daily.claimed.all = true;
    return { ok: true, reward: grantReward(state, ALL_CLEAR_REWARD) };
  }
  const mission = dailyMissions(state).find((m) => m.id === id);
  if (!mission) return { ok: false, error: '없는 임무다.' };
  if (!isMissionDone(state, mission)) return { ok: false, error: '아직 끝나지 않았다.' };
  if (state.daily.claimed[id]) return { ok: false, error: '이미 받았다.' };
  state.daily.claimed[id] = true;
  return { ok: true, reward: grantReward(state, mission.reward) };
}

// 주간 임무 보상 수령. id가 'all'이면 전부 완료 보너스.
export function claimWeeklyMission(state, id, now) {
  ensureWeekly(state, now || Date.now());
  if (id === 'all') {
    if (!weeklyMissions(state).every((m) => state.weekly.claimed[m.id])) {
      return { ok: false, error: '주간 임무를 모두 마쳐야 한다.' };
    }
    if (state.weekly.claimed.all) return { ok: false, error: '이미 받았다.' };
    state.weekly.claimed.all = true;
    return { ok: true, reward: grantReward(state, WEEKLY_ALL_CLEAR_REWARD) };
  }
  const mission = weeklyMissions(state).find((m) => m.id === id);
  if (!mission) return { ok: false, error: '없는 주간 임무다.' };
  if (!isWeeklyDone(state, mission, now)) return { ok: false, error: '아직 끝나지 않았다.' };
  if (state.weekly.claimed[id]) return { ok: false, error: '이미 받았다.' };
  state.weekly.claimed[id] = true;
  return { ok: true, reward: grantReward(state, mission.reward) };
}
