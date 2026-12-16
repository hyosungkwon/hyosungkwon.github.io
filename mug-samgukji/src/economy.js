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
  const mult = state ? incomeMultiplier(state) : 1;
  if (kind === 'market') {
    return Math.round(150 * Math.pow(1.35, level - 1) * mult);
  }
  if (kind === 'farm') {
    return Math.round(60 * Math.pow(1.35, level - 1) * mult);
  }
  if (kind === 'barracks') {
    return 1000 + 500 * (level - 1) +
      (state ? rulerEffects(state).troopCapBonus +
        traitEffects(state).troopCapBonus : 0);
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

// ---------- 병종 전환: 단가 차액 + 재훈련 ----------
// 보병 단가로 징병한 뒤 비싼 병종으로 공짜 전환하는 우회를 막는다.
// 전환 비용은 편성 목표 병력 기준 단가 차액(관직 징병 할인 적용)이고,
// 하향 전환은 환불 없이 재훈련 시간만 든다. 재훈련 중에는 파견할 수 없다.
export function troopConversionPlan(state, unit, newType, capSize) {
  if (!unit || !RECRUIT_COST_BY_TROOP[newType]) {
    return { ok: false, error: '알 수 없는 병종이다.' };
  }
  if (unit.troopType === newType) {
    return { ok: false, error: '이미 그 병종이다.' };
  }
  const size = Math.max(100, Math.floor(unit.size || 300));
  // 비용은 편성 목표가 아니라 부대 상한 기준이다. 목표를 100으로 줄여
  // 싸게 전환한 뒤 다시 늘려 비싼 병종으로 대군을 보내는 우회를 막는다.
  const costSize = Math.max(size, Math.floor(capSize || size));
  const discount = state && state.rank >= 7 ? 0.3
    : state && state.rank >= 5 ? 0.2
    : state && state.rank >= 1 ? 0.1 : 0; // RANKS recruitDiscount와 같은 값
  const diff = recruitCostGold(costSize, newType) -
    recruitCostGold(costSize, unit.troopType);
  const cost = Math.max(0, Math.ceil(diff * (1 - discount)));
  // 재훈련: 비용과 같은 부대 상한 기준 100명당 2틱(10초), 최소 6·최대 36틱.
  // 목표를 줄여 시간만 우회하지 못하게 한다.
  const retrainTicks = Math.max(6, Math.min(36,
    Math.round(costSize / 100) * 2));
  return { ok: true, cost, retrainTicks, size, costSize };
}

export function convertUnitTroopType(state, unit, newType, tick, capSize) {
  const plan = troopConversionPlan(state, unit, newType, capSize);
  if (!plan.ok) return plan;
  if (unit.retrainingUntilTick && (tick || 0) < unit.retrainingUntilTick) {
    return { ok: false, error: '재훈련 중이다. 끝나면 다시 바꿀 수 있다.' };
  }
  if ((state.gold || 0) < plan.cost) {
    return {
      ok: false,
      error: '병종 전환에 금 ' + plan.cost + '이 필요한데 ' +
        Math.ceil(plan.cost - (state.gold || 0)) + ' 부족하다.',
    };
  }
  state.gold -= plan.cost;
  unit.troopType = newType;
  unit.retrainingUntilTick = (tick || 0) + plan.retrainTicks;
  return { ok: true, cost: plan.cost, retrainTicks: plan.retrainTicks, costSize: plan.costSize };
}

// ---------- 군량 시장 교환 ----------
// 금과 군량 중 한쪽만 쌓이는 후반 불균형을 해소하는 선택지다. 유지비가
// 아니라 플레이어가 원할 때만 쓰는 교환이며, 매수·매도 가격 차이를 둬
// 왕복 교환으로 자원이 늘어나지 않는다(금 500→군량 400, 군량 500→금 350).
export const RESOURCE_EXCHANGES = {
  'buy-grain': { name: '군량 사기', give: { gold: 500 }, get: { grain: 400 } },
  'sell-grain': { name: '군량 팔기', give: { grain: 500 }, get: { gold: 350 } },
};

// times는 한 번에 여러 번 교환하는 배수(1~10). 단가·차익 구조는 그대로다.
export function exchangeResources(state, kind, times) {
  const deal = RESOURCE_EXCHANGES[kind];
  if (!deal) return { ok: false, error: '없는 교환이다.' };
  const count = Math.max(1, Math.min(10, Math.floor(times || 1)));
  const give = {};
  const get = {};
  for (const [resource, amount] of Object.entries(deal.give)) {
    give[resource] = amount * count;
  }
  for (const [resource, amount] of Object.entries(deal.get)) {
    get[resource] = amount * count;
  }
  for (const [resource, amount] of Object.entries(give)) {
    if ((state[resource] || 0) < amount) {
      const label = resource === 'gold' ? '금' : '군량';
      return {
        ok: false,
        error: label + ' ' + Math.ceil(amount - (state[resource] || 0)) +
          ' 부족해 교환할 수 없다.',
      };
    }
  }
  for (const [resource, amount] of Object.entries(give)) {
    state[resource] -= amount;
  }
  for (const [resource, amount] of Object.entries(get)) {
    state[resource] = (state[resource] || 0) + amount;
  }
  return { ok: true, kind, times: count, give, get };
}

// ---------- 시설 일괄 레벨업 ----------
// 후반에 시설 3종을 한 단계씩 누르는 반복 노동을 줄인다. 가장 싼 시설부터
// 최대 maxSteps회까지, 보유 금 안에서만 올린다. 개별 레벨업과 비용이 같다.
export const FACILITY_KINDS = ['market', 'farm', 'barracks'];
export const FACILITY_BULK_MAX_STEPS = 5;

export function facilityBulkPlan(state, maxSteps) {
  const limit = Math.max(1, Math.min(FACILITY_BULK_MAX_STEPS,
    Math.floor(maxSteps || FACILITY_BULK_MAX_STEPS)));
  const levels = {};
  for (const kind of FACILITY_KINDS) {
    levels[kind] = Math.max(1, Math.floor(state.facilities[kind] || 1));
  }
  let gold = Math.floor(state.gold || 0);
  const steps = [];
  while (steps.length < limit) {
    let best = null;
    for (const kind of FACILITY_KINDS) {
      if (levels[kind] >= FACILITY_MAX_LEVEL) continue;
      const cost = facilityUpgradeCost(kind, levels[kind]);
      if (cost <= gold && (!best || cost < best.cost)) {
        best = { kind, from: levels[kind], to: levels[kind] + 1, cost };
      }
    }
    if (!best) break;
    steps.push(best);
    levels[best.kind] = best.to;
    gold -= best.cost;
  }
  const allMaxed = FACILITY_KINDS.every(
    (kind) => levels[kind] >= FACILITY_MAX_LEVEL);
  const cheapest = FACILITY_KINDS
    .filter((kind) => levels[kind] < FACILITY_MAX_LEVEL)
    .reduce((min, kind) => Math.min(min,
      facilityUpgradeCost(kind, levels[kind])), Infinity);
  return {
    steps,
    totalCost: steps.reduce((sum, step) => sum + step.cost, 0),
    levels,
    allMaxed,
    cheapestNext: Number.isFinite(cheapest) ? cheapest : null,
  };
}

export function applyFacilityBulk(state, maxSteps) {
  const plan = facilityBulkPlan(state, maxSteps);
  if (plan.steps.length === 0) {
    return {
      ok: false,
      error: plan.allMaxed
        ? '시설이 전부 최대 단계다.'
        : '금이 ' + Math.ceil(plan.cheapestNext - (state.gold || 0)) +
          ' 부족해 일괄 레벨업할 수 없다.',
      plan,
    };
  }
  state.gold -= plan.totalCost;
  for (const kind of FACILITY_KINDS) state.facilities[kind] = plan.levels[kind];
  return { ok: true, steps: plan.steps, totalCost: plan.totalCost, plan };
}
