// 병종 상성 계수. 순수 함수만 둔다. 틱 결산의 피해 계산은 war.js가 이 계수를 쓴다.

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
