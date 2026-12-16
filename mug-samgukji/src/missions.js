// 일일·주간 임무: 날짜/주가 바뀌면 초기화, 행동 기록·보상 수령.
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
  return { date: todayKey(now), progress: {}, claimed: {} };
}

export const MISSIONS = [
  { id: 'dispatch', name: '병력 파견 3회', goal: 3, reward: { gold: 1200 } },
  { id: 'capture', name: '아군 세력 성 점령 1회', goal: 1, reward: { gold: 1000, fame: 100 } },
  { id: 'train', name: '수련 완료 2회', goal: 2, reward: { gold: 800 } },
  { id: 'recruit', name: '징병 2회', goal: 2, reward: { gold: 600, grain: 400 } },
  { id: 'upgrade', name: '시설 레벨업 1회', goal: 1, reward: { gold: 1000 } },
  { id: 'defend', name: '성 방어 성공 1회', goal: 1, reward: { gold: 800, fame: 80, grain: 300 } },
  { id: 'strategy', name: '태세·진형·전술·외교 전략 행동 1회', goal: 1, reward: { gold: 700, grain: 300 } },
];
export const ALL_CLEAR_REWARD = { fame: 150, gold: 2000, gems: 3 };

// 주간 임무는 월요일 자정에 초기화된다.
export function weekKey(now) {
  const d = new Date(now);
  const monday = new Date(d.getFullYear(), d.getMonth(),
    d.getDate() - ((d.getDay() + 6) % 7));
  return todayKey(monday.getTime());
}

export function emptyWeekly(now) {
  return { week: weekKey(now), progress: {}, claimed: {} };
}

export const WEEKLY_MISSIONS = [
  { id: 'dispatch', name: '병력 파견 15회', goal: 15, reward: { gold: 6000, grain: 2000 } },
  { id: 'capture', name: '아군 세력 성 점령 5회', goal: 5, reward: { gold: 8000, fame: 500 } },
  { id: 'defend', name: '성 방어 성공 3회', goal: 3, reward: { gold: 6000, fame: 400, grain: 1500 } },
  { id: 'train', name: '수련 완료 10회', goal: 10, reward: { gold: 5000 } },
  { id: 'recruit', name: '징병 10회', goal: 10, reward: { gold: 4000, grain: 3000 } },
  { id: 'upgrade', name: '시설 레벨업 3회', goal: 3, reward: { gold: 7000 } },
  { id: 'strategy', name: '전략 행동 5회', goal: 5, reward: { gold: 6000, grain: 2000, gems: 5 } },
];
export const WEEKLY_ALL_CLEAR_REWARD = { fame: 800, gold: 12000, grain: 4000, gems: 12 };

// 기기 시계를 되돌려 날짜 보상을 반복 수령하지 못하게, 한 번 본 가장
// 늦은 시각을 기준으로 날짜를 판정한다(로컬 싱글용 최소 방어).
export function effectiveNow(state, now) {
  const t = typeof now === 'number' && Number.isFinite(now) ? now : Date.now();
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

export function ensureWeekly(state, now) {
  const eff = effectiveNow(state, now);
  if (!state.weekly || state.weekly.week !== weekKey(eff)) {
    // 기간이 끝나면 미수령 완료 보상을 버리지 않고 자동 정산한다.
    autoClaimPeriod(state, state.weekly, WEEKLY_MISSIONS,
      WEEKLY_ALL_CLEAR_REWARD);
    state.weekly = emptyWeekly(eff);
    return true;
  }
  return false;
}

export function ensureDaily(state, now) {
  const eff = effectiveNow(state, now);
  let changed = ensureWeekly(state, eff);
  if (!state.daily || state.daily.date !== todayKey(eff)) {
    autoClaimPeriod(state, state.daily, MISSIONS, ALL_CLEAR_REWARD);
    state.daily = emptyDaily(eff);
    changed = true;
  }
  return changed;
}

export function recordMission(state, id, amount, now, opts) {
  ensureDaily(state, now || Date.now());
  const delta = amount || 1;
  state.daily.progress[id] = (state.daily.progress[id] || 0) + delta;
  state.weekly.progress[id] = (state.weekly.progress[id] || 0) + delta;
  if (!opts || !opts.skipMeta) recordMetaEvent(state, id, delta);
}

export function weeklyProgress(state, mission) {
  ensureWeekly(state, Date.now());
  return Math.min(mission.goal, state.weekly.progress[mission.id] || 0);
}

export function isWeeklyDone(state, mission) {
  ensureWeekly(state, Date.now());
  return (state.weekly.progress[mission.id] || 0) >= mission.goal;
}

export function missionProgress(state, mission) {
  return Math.min(mission.goal, state.daily.progress[mission.id] || 0);
}

export function isMissionDone(state, mission) {
  return (state.daily.progress[mission.id] || 0) >= mission.goal;
}

export function claimableCount(state) {
  ensureDaily(state, Date.now());
  let count = MISSIONS.filter(
    (m) => isMissionDone(state, m) && !state.daily.claimed[m.id]).length;
  if (MISSIONS.every((m) => state.daily.claimed[m.id]) && !state.daily.claimed.all) {
    count += 1;
  }
  count += WEEKLY_MISSIONS.filter(
    (m) => isWeeklyDone(state, m) && !state.weekly.claimed[m.id]).length;
  if (WEEKLY_MISSIONS.every((m) => state.weekly.claimed[m.id]) &&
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
export function claimMission(state, id) {
  ensureDaily(state, Date.now());
  if (id === 'all') {
    if (!MISSIONS.every((m) => state.daily.claimed[m.id])) {
      return { ok: false, error: '임무를 모두 마쳐야 한다.' };
    }
    if (state.daily.claimed.all) return { ok: false, error: '이미 받았다.' };
    state.daily.claimed.all = true;
    return { ok: true, reward: grantReward(state, ALL_CLEAR_REWARD) };
  }
  const mission = MISSIONS.find((m) => m.id === id);
  if (!mission) return { ok: false, error: '없는 임무다.' };
  if (!isMissionDone(state, mission)) return { ok: false, error: '아직 끝나지 않았다.' };
  if (state.daily.claimed[id]) return { ok: false, error: '이미 받았다.' };
  state.daily.claimed[id] = true;
  return { ok: true, reward: grantReward(state, mission.reward) };
}

// 주간 임무 보상 수령. id가 'all'이면 전부 완료 보너스.
export function claimWeeklyMission(state, id) {
  ensureWeekly(state, Date.now());
  if (id === 'all') {
    if (!WEEKLY_MISSIONS.every((m) => state.weekly.claimed[m.id])) {
      return { ok: false, error: '주간 임무를 모두 마쳐야 한다.' };
    }
    if (state.weekly.claimed.all) return { ok: false, error: '이미 받았다.' };
    state.weekly.claimed.all = true;
    return { ok: true, reward: grantReward(state, WEEKLY_ALL_CLEAR_REWARD) };
  }
  const mission = WEEKLY_MISSIONS.find((m) => m.id === id);
  if (!mission) return { ok: false, error: '없는 주간 임무다.' };
  if (!isWeeklyDone(state, mission)) return { ok: false, error: '아직 끝나지 않았다.' };
  if (state.weekly.claimed[id]) return { ok: false, error: '이미 받았다.' };
  state.weekly.claimed[id] = true;
  return { ok: true, reward: grantReward(state, mission.reward) };
}
