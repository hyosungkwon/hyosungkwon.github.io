// 내정 수급·시설 레벨업·징병·수련 비용 계산. 상태 객체를 읽기만 하는 순수 함수.
import { rulerEffects } from './hero.js';
import { traitEffects } from './traits.js';

export const OFFLINE_CAP_SECONDS = 8 * 3600;
export const TRAIN_COST_GOLD = 150;
export const TRAIN_SECONDS = 30;
export const TRAIN_PROFICIENCY_GAIN = 25;
export const RECRUIT_AMOUNT = 100;
export const RECRUIT_COST_GOLD = 300; // 보병 100명 기준 단가

// 병종별 징병 단가 배율 (보병 1.0 기준). 비싼 병종은 병력 슬롯당 전투력과
// 행군 속도(기병)로 값을 한다. troopTypes.json의 costFactor와 같은 값이다.
export const RECRUIT_COST_BY_TROOP = {
  infantry: 1.0, archer: 1.2, strategist: 1.4, cavalry: 1.6,
};

// amount명 징병 비용(금, 관직 할인 전). 병종을 안 주면 보병 단가.
export function recruitCostGold(amount, troopType) {
  const factor = RECRUIT_COST_BY_TROOP[troopType] || 1;
  return Math.ceil((RECRUIT_COST_GOLD * amount * factor) / RECRUIT_AMOUNT);
}

// 현령 관직부터 내정 수급 +10% (관직 특전) + 군주 특성 보너스
export function incomeMultiplier(state) {
  const rankMult = state.rank >= 2 ? 1.1 : 1;
  return rankMult * traitEffects(state).accrualMultiplier;
}

export const FACILITY_MAX_LEVEL = 15;

export function marketRatePerHour(state) {
  return Math.round(150 * Math.pow(1.35, state.facilities.market - 1) * incomeMultiplier(state));
}

export function farmRatePerHour(state) {
  return Math.round(60 * Math.pow(1.35, state.facilities.farm - 1) * incomeMultiplier(state));
}

export function troopCap(state) {
  return 1000 + 500 * (state.facilities.barracks - 1) +
    rulerEffects(state).troopCapBonus +
    traitEffects(state).troopCapBonus;
}

// ---------- 예비 병력 ----------
// 영지 대기 병력(state.troops)은 병력 상한까지만 담는다. 부대 복귀·보상 등으로
// 상한을 넘는 병력은 사라지지 않고 예비 병력(state.reserveTroops)으로 분리돼
// 표시되고, 대기 병력이 줄면 자동으로 채워진다. 예비 병력이 남아 있는 동안은
// 징병 공간 계산에도 포함돼 상한 초과 보유 상태로 새 징병이 쌓이지 않는다.
export function reserveTroopsOf(state) {
  const n = state ? state.reserveTroops : 0;
  return typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
}

// 대기 병력과 예비 병력을 상한에 맞게 정리한다. 장비 해제 등으로 상한 자체가
// 낮아져 대기 병력이 상한을 넘으면 초과분을 예비 병력으로 분리하고, 반대로
// 대기 병력이 상한 아래면 예비 병력에서 채운다. 총병력은 변하지 않는다.
export function settleReserveTroops(state) {
  const cap = troopCap(state);
  let reserve = reserveTroopsOf(state);
  state.troops = Math.max(0, Math.floor(state.troops || 0));
  if (state.troops > cap) {
    reserve += state.troops - cap;
    state.troops = cap;
  }
  const room = Math.max(0, cap - state.troops);
  const moved = Math.min(reserve, room);
  state.troops += moved;
  state.reserveTroops = reserve - moved;
  return moved;
}

// 병력을 받을 때 상한까지는 대기 병력에, 넘치는 만큼은 예비 병력에 넣는다.
export function addTroopsWithReserve(state, amount) {
  settleReserveTroops(state);
  const added = Math.max(0, Math.floor(amount || 0));
  if (added <= 0) return { waiting: 0, reserve: 0 };
  const room = Math.max(0, troopCap(state) - state.troops);
  const waiting = Math.min(added, room);
  const reserve = added - waiting;
  state.troops += waiting;
  state.reserveTroops = reserveTroopsOf(state) + reserve;
  return { waiting, reserve };
}

// 다음 레벨로 올리는 비용 (금)
export function facilityUpgradeCost(kind, currentLevel) {
  if (kind === 'market') return Math.round(100 * Math.pow(1.55, currentLevel - 1));
  if (kind === 'farm') return Math.round(80 * Math.pow(1.55, currentLevel - 1));
  if (kind === 'barracks') return Math.round(120 * Math.pow(1.6, currentLevel - 1));
  return Infinity;
}

export function facilityRateAt(kind, level, state) {
  if (kind === 'market') return Math.round(150 * Math.pow(1.35, level - 1));
  if (kind === 'farm') return Math.round(60 * Math.pow(1.35, level - 1));
  if (kind === 'barracks') {
    return 1000 + 500 * (level - 1) +
      (state ? rulerEffects(state).troopCapBonus : 0);
  }
  return 0;
}

// 경과 시간 기반 수급량. 상한(초)을 넘긴 시간은 잘라낸다.
export function accrualFor(state, elapsedSeconds, capSeconds) {
  const capped = Math.max(0, Math.min(elapsedSeconds, capSeconds));
  return {
    seconds: capped,
    gold: (marketRatePerHour(state) / 3600) * capped,
    grain: (farmRatePerHour(state) / 3600) * capped,
  };
}

// ---------- 징병 제한: 틱 상한 + 도시별 인구 풀 + 대기열 ----------
// 돈만으로 무한 징병이 되지 않게, 한 틱(5초)에 대기열에 넣을 수 있는 수와
// 도시마다 시간이 지나 차오르는 징병 풀을 함께 둔다. 누르면 금·풀은 즉시
// 빠지고 병력은 성 대기열에서 기본 10명당 2초(틱마다 25명) 속도로 충원된다.
// 군주 통솔이 있으면 대기열 충원과 내 성 징병 풀 회복이 함께 빨라진다.
export const RECRUIT_PER_TICK_CAP = 300;
export const RECRUIT_QUEUE_PER_TICK = 25; // 틱(5초)마다 대기열에서 도착하는 병력
export const RECRUIT_PER_SECOND = 5; // 10명당 2초
export const BORROW_GRAIN_PER_TROOP = 0.1; // 옆 도시에서 데려올 때 1명당 군량
export const POOL_MAX_BY_TIER = { small: 600, medium: 1000, large: 1600, capital: 2400 };
export const POOL_REGEN_RATE = 0.0035; // 틱당 풀 최대치 대비 회복 비율

export function poolMaxFor(fortress) {
  return POOL_MAX_BY_TIER[fortress.tier] || 1000;
}

export function recruitQueuePerTick(state) {
  return Math.floor(RECRUIT_QUEUE_PER_TICK *
    rulerEffects(state).recruitMultiplier *
    traitEffects(state).queueMultiplier);
}

export function recruitPerSecond(state) {
  return recruitQueuePerTick(state) / 5;
}

export function poolRegenPerTick(fortress, multiplier) {
  return poolMaxFor(fortress) * POOL_REGEN_RATE * (multiplier || 1);
}

export function poolRegenPerMinute(fortress, multiplier) {
  return Math.round(poolRegenPerTick(fortress, multiplier) * 12);
}
