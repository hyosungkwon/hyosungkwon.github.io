// 일일 임무: 날짜가 바뀌면 초기화, 행동 기록·보상 수령.
// 접속하면 지도 탭 맨 위에 할 일이 보이게 한다.
import { fameGain } from './hero.js';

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
];
export const ALL_CLEAR_REWARD = { fame: 150, gold: 2000 };

export function ensureDaily(state, now) {
  if (!state.daily || state.daily.date !== todayKey(now)) {
    state.daily = emptyDaily(now);
    return true;
  }
  return false;
}

export function recordMission(state, id, amount) {
  ensureDaily(state, Date.now());
  state.daily.progress[id] = (state.daily.progress[id] || 0) + (amount || 1);
}

export function missionProgress(state, mission) {
  return Math.min(mission.goal, state.daily.progress[mission.id] || 0);
}

export function isMissionDone(state, mission) {
  return (state.daily.progress[mission.id] || 0) >= mission.goal;
}

export function claimableCount(state) {
  let count = MISSIONS.filter(
    (m) => isMissionDone(state, m) && !state.daily.claimed[m.id]).length;
  if (MISSIONS.every((m) => state.daily.claimed[m.id]) && !state.daily.claimed.all) {
    count += 1;
  }
  return count;
}

function grantReward(state, reward) {
  const actual = Object.assign({}, reward);
  if (actual.gold) state.gold += actual.gold;
  if (actual.grain) state.grain += actual.grain;
  if (actual.fame) {
    actual.fame = fameGain(state, actual.fame);
    state.fame += actual.fame;
  }
  if (actual.troops) state.troops += actual.troops;
  return actual;
}

// state를 주면 군주 지력 보정까지 반영한 실제 획득량을 보여준다.
// 보상 수령 결과는 이미 실제값이므로 state 없이 호출한다.
export function rewardText(reward, state) {
  const fame = reward.fame && state ? fameGain(state, reward.fame) : reward.fame;
  const parts = [];
  if (reward.gold) parts.push('금 +' + reward.gold.toLocaleString('ko-KR'));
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
