// 병종 상성·전투력 계수. 순수 함수만 둔다. 틱 결산의 피해 계산은 war.js가 이 계수를 쓴다.

// 상성: 馬▶弓▶扇▶劍▶馬 (troopTypes.json의 beats와 같은 규칙)
const BEATS = {
  cavalry: 'archer',
  archer: 'strategist',
  strategist: 'infantry',
  infantry: 'cavalry',
};

export function counterMultiplier(attackerType, defenderType) {
  if (BEATS[attackerType] === defenderType) return 1.3;
  if (BEATS[defenderType] === attackerType) return 0.7;
  return 1.0;
}

export function counterLabel(attackerType, defenderType) {
  const m = counterMultiplier(attackerType, defenderType);
  if (m > 1) return '상성 유리 ▲';
  if (m < 1) return '상성 불리 ▼';
  return '';
}

// 병종 전투력 배율. 징병 단가(보병 1.0/궁병 1.2/책사 1.4/기병 1.6)에 비례해
// 금당 전투력 차이를 10% 안쪽으로 맞춘 값. troopTypes.json의 powerFactor와 같다.
export const POWER_FACTOR = {
  infantry: 1.0, archer: 1.12, strategist: 1.3, cavalry: 1.45,
};

export function powerFactor(troopType) {
  return POWER_FACTOR[troopType] || 1;
}
