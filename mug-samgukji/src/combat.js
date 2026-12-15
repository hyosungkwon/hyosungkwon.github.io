// 병종 상성·전투력 계수. 순수 함수만 둔다. 틱 결산의 피해 계산은 war.js가 이 계수를 쓴다.

// 상성: 馬▶弓▶扇▶劍▶馬 (troopTypes.json의 beats와 같은 규칙)
export const BEATS = {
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

// 특기 '군략(strategy)'은 상성 불리를 완화하고 유리를 강화한다.
// 별이 오르면 완화·강화 폭이 별마다 0.01씩 커진다(★5에서 0.89/1.39).
// 틱 결산(war.js)과 예상 전투력 표시(ui.js)가 같은 식을 쓰도록 여기 둔다.
export function counterMultiplierForSkill(attackerType, defenderType, skill, stars) {
  const m = counterMultiplier(attackerType, defenderType);
  if (skill !== 'strategy') return m;
  const extra = 0.01 * Math.max(0, Math.min(5, stars || 1) - 1);
  return m < 1 ? 0.85 + extra : m > 1 ? 1.35 + extra : 1;
}

export function counterLabel(attackerType, defenderType) {
  const m = counterMultiplier(attackerType, defenderType);
  if (m > 1) return '상성 유리 ▲';
  if (m < 1) return '상성 불리 ▼';
  return '';
}

// 상성 배지 표시용: { mult, label, cls } — cls는 CSS 클래스 접미사(good/bad/neutral).
// enemyType이 없으면(상대 없음) null을 돌려 배지를 숨긴다.
export function counterBadge(troopType, enemyType, skill, stars) {
  if (!troopType || !enemyType) return null;
  const mult = counterMultiplierForSkill(troopType, enemyType, skill, stars);
  if (mult > 1) return { mult, label: '▲ 유리', cls: 'good' };
  if (mult < 1) return { mult, label: '▼ 불리', cls: 'bad' };
  return { mult, label: '— 보통', cls: 'neutral' };
}

// 병종 전투력 배율. 징병 단가(보병 1.0/궁병 1.2/책사 1.4/기병 1.6)에 비례해
// 금당 전투력 차이를 10% 안쪽으로 맞춘 값. troopTypes.json의 powerFactor와 같다.
export const POWER_FACTOR = {
  infantry: 1.0, archer: 1.12, strategist: 1.3, cavalry: 1.45,
};

export function powerFactor(troopType) {
  return POWER_FACTOR[troopType] || 1;
}

// 부대 진형: 출정 전에 고르고 행군·집결 중에는 바꾸지 않는다.
// 공격/방어/기동 중 하나를 얻는 대신 다른 쪽을 조금 내주는 선택이다.
export const FORMATIONS = {
  balanced: {
    id: 'balanced', name: '균형진', icon: '⚖',
    desc: '공격·방어·행군 모두 표준',
    attackMultiplier: 1, defenseMultiplier: 1, marchSpeedMultiplier: 1,
  },
  assault: {
    id: 'assault', name: '돌격진', icon: '⚔',
    desc: '공격 전투력 +10% · 방어 전투력 -8%',
    attackMultiplier: 1.10, defenseMultiplier: 0.92, marchSpeedMultiplier: 1,
  },
  shield: {
    id: 'shield', name: '방진', icon: '🛡',
    desc: '방어 전투력 +10% · 공격 전투력 -8%',
    attackMultiplier: 0.92, defenseMultiplier: 1.10, marchSpeedMultiplier: 1,
  },
  maneuver: {
    id: 'maneuver', name: '기동진', icon: '🐎',
    desc: '행군 속도 +12% · 공격·방어 전투력 -3%',
    attackMultiplier: 0.97, defenseMultiplier: 0.97, marchSpeedMultiplier: 1.12,
  },
};

export function formationOf(formation) {
  return FORMATIONS[formation] || FORMATIONS.balanced;
}

export function formationMultiplier(formation, side) {
  const def = formationOf(formation);
  return side === 'defense' ? def.defenseMultiplier : def.attackMultiplier;
}

// 집결 목록에서 병력이 가장 많은 병종(주력 병종). 수비대는 garrison으로 함께 센다.
// 상성 판정은 상대 주력 병종 기준으로 한다(틱 결산과 같은 방식).
export function mainTroopType(contingents, garrison, garrisonType) {
  const weights = {};
  for (const c of contingents || []) {
    weights[c.troopType] = (weights[c.troopType] || 0) + c.troops;
  }
  if (garrison > 0) {
    weights[garrisonType] = (weights[garrisonType] || 0) + garrison;
  }
  let best = null;
  let bestWeight = 0;
  for (const type of Object.keys(weights)) {
    if (weights[type] > bestWeight) {
      bestWeight = weights[type];
      best = type;
    }
  }
  return best;
}

// 상성·버프·병종 배율을 반영한 예상 전투력(틱당 피해에 비례하는 값).
// enemyMainType이 없으면 상성 배율 1로 계산한다.
export function effectivePower(
  troops, troopType, buff, enemyMainType, skill, stars, extraMultiplier) {
  const counter = enemyMainType
    ? counterMultiplierForSkill(troopType, enemyMainType, skill, stars) : 1;
  return troops * (1 + (buff || 0)) * powerFactor(troopType) * counter *
    (extraMultiplier || 1);
}

// 집결 목록 전체의 예상 전투력 합계. 수비대는 난이도 배율
// (options.garrisonMultiplier)이 있으면 함께 반영한다. options.side가
// 'attack'|'defense'면 각 부대 진형 배율도 틱 결산과 같은 식으로 곱한다.
export function contingentsPower(contingents, garrison, garrisonType, enemyMainType, options) {
  let sum = garrison > 0
    ? effectivePower(garrison, garrisonType, 0, enemyMainType, null) *
      (options && options.garrisonMultiplier ? options.garrisonMultiplier : 1)
    : 0;
  for (const c of contingents || []) {
    const multiplier = options && options.powerMultiplierFor
      ? options.powerMultiplierFor(c) : 1;
    const formation = options && options.side
      ? formationMultiplier(c.formation, options.side) : 1;
    sum += effectivePower(c.troops, c.troopType, c.buff, enemyMainType, c.skill,
      c.stars) * multiplier * formation;
  }
  return sum;
}

// 예상 전투력 비율로 유리/팽팽/불리를 가른다.
export function powerVerdict(myPower, enemyPower) {
  if (enemyPower <= 0) return myPower > 0 ? '유리' : '팽팽';
  const ratio = myPower / enemyPower;
  if (ratio >= 1.15) return '유리';
  if (ratio <= 0.87) return '불리';
  return '팽팽';
}
