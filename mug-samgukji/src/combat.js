// 피해 계산·상성 계수·일기토 판정. 순수 함수만 둔다.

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

// attacker/defender: { troops, morale, force, troopType, defending }
// 반환: { damage, counter }
export function calcDamage(attacker, defender, rng) {
  const rand = typeof rng === 'function' ? rng : Math.random;
  const counter = counterMultiplier(attacker.troopType, defender.troopType);
  const moraleFactor = 0.75 + 0.25 * (Math.max(0, Math.min(100, attacker.morale)) / 100);
  const forceFactor = 0.8 + attacker.force / 250;
  const variance = 0.9 + rand() * 0.2;
  let damage = attacker.troops * 0.16 * forceFactor * counter * moraleFactor * variance;
  if (defender.defending) damage *= 0.5;
  return { damage: Math.max(1, Math.round(damage)), counter };
}

// 성문 부수기 피해
export function gateDamage(unit) {
  return Math.round(40 + unit.troops * 0.15);
}

// 일기토 승률(%): 무력 차이를 반영, 10~90%로 제한
export function duelWinChance(attackerForce, defenderForce) {
  const chance = 50 + (attackerForce - defenderForce) * 2;
  return Math.max(10, Math.min(90, chance));
}

export function rollDuel(attackerForce, defenderForce, rng) {
  const rand = typeof rng === 'function' ? rng : Math.random;
  return rand() * 100 < duelWinChance(attackerForce, defenderForce);
}
