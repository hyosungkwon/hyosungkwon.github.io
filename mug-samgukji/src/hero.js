// 플레이어 군주 캐릭터와 부대 컨디션(사기·훈련도) 순수 로직.
import { traitEffects } from './traits.js';
// state.js·war.js·ui.js가 함께 쓰며, 순환 import를 피하려고 이 파일은
// 다른 모듈을 import하지 않는다.

// ---------- 오리지널 캐릭터 ----------

export const CHARACTER_KEY = 'character';
export const CHARACTER_BASE_STAT = 50; // 무력·지력·통솔 기본값
export const CHARACTER_POINT_POOL = 30; // 생성 시 분배할 초기 포인트
export const CHARACTER_ALLOC_CAP = 20; // 한 능력치에 몰 수 있는 최대 포인트
export const CHARACTER_STAT_CAP = 100; // 수련·레벨업으로 닿는 완만한 상한
export const CHARACTER_NAME_MAX = 8;
export const CHARACTER_SKILLS = ['valor', 'charge', 'bulwark', 'strategy', 'logistics'];
export const CHARACTER_TROOP_TYPES = ['infantry', 'cavalry', 'archer', 'strategist'];
export const STAT_KEYS = ['force', 'wits', 'leadership'];
// 군주는 부대에 직접 출정하지 않는다. 스탯은 아래 전역 효과로만 작용하며,
// 장비까지 합친 실효 스탯도 120에서 잘라 성장만으로 밸런스가 깨지지 않게 한다.
export const RULER_EFFECT_STAT_CAP = 120;
export const RULER_TROOP_CAP_PER_LEADERSHIP = 4;
export const RULER_RECRUIT_RATE_PER_LEADERSHIP = 0.002; // 통솔 1점당 +0.2%
export const RULER_POWER_RATE_PER_FORCE = 0.0008; // 무력 1점당 +0.08%
export const RULER_MARCH_RATE_PER_WITS = 0.002; // 지력 1점당 행군 +0.2%
export const RULER_FAME_RATE_PER_WITS = 0.002; // 지력 1점당 명성 +0.2%

export function sanitizeCharacterName(raw) {
  return String(raw == null ? '' : raw).trim().replace(/\s+/g, ' ');
}

// 생성 입력 검증. 통과하면 { ok:true, name, stats, skill, troopType },
// 아니면 { ok:false, error }를 돌려준다. 포인트는 전부 써야 한다.
export function validateCharacterCreation(input) {
  const name = sanitizeCharacterName(input && input.name);
  if (!name) return { ok: false, error: '캐릭터 이름을 입력하자.' };
  if (name.length > CHARACTER_NAME_MAX) {
    return { ok: false, error: '이름은 ' + CHARACTER_NAME_MAX + '자까지 쓸 수 있다.' };
  }
  if (/[<>&"'`\\]/.test(name)) {
    return { ok: false, error: '이름에 < > & 따옴표 같은 특수문자는 쓸 수 없다.' };
  }
  const alloc = (input && input.alloc) || {};
  const stats = {};
  let spent = 0;
  for (const key of STAT_KEYS) {
    const value = alloc[key];
    if (!Number.isInteger(value) || value < 0 || value > CHARACTER_ALLOC_CAP) {
      return {
        ok: false,
        error: '능력치 포인트는 한 항목에 0~' + CHARACTER_ALLOC_CAP + '까지만 넣을 수 있다.',
      };
    }
    spent += value;
    stats[key] = CHARACTER_BASE_STAT + value;
  }
  if (spent !== CHARACTER_POINT_POOL) {
    return {
      ok: false,
      error: spent < CHARACTER_POINT_POOL
        ? '초기 포인트가 ' + (CHARACTER_POINT_POOL - spent) + ' 남았다. 전부 나눠 주자.'
        : '초기 포인트를 ' + (spent - CHARACTER_POINT_POOL) + ' 초과했다.',
    };
  }
  // 군주는 특기·주력 병종으로 출정하지 않는다. 옛 세이브 호환용 필드만 기본값으로 둔다.
  const skill = CHARACTER_SKILLS.includes(input && input.skill) ? input.skill : 'valor';
  const troopType = CHARACTER_TROOP_TYPES.includes(input && input.troopType)
    ? input.troopType : 'infantry';
  return { ok: true, name, stats, skill, troopType };
}

export function createCharacterRecord(validated, now) {
  return {
    id: CHARACTER_KEY,
    role: 'ruler',
    name: validated.name,
    stats: Object.assign({}, validated.stats),
    proficiency: { force: 0, wits: 0, leadership: 0 },
    troopType: validated.troopType,
    skill: validated.skill,
    merit: 0, // 누적 공훈
    level: 1,
    wins: 0, // 점령·방어 성공 횟수
    losses: 0, // 내 부대 전멸·성 상실 횟수
    createdAt: now || Date.now(),
  };
}

// 세이브에서 읽은 캐릭터를 검증·보정한다. 형식이 깨졌으면 null(미생성 취급).
export function normalizeCharacter(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = sanitizeCharacterName(raw.name);
  if (!name || name.length > CHARACTER_NAME_MAX || /[<>&"'`\\]/.test(name)) return null;
  const numOr = (v, fallback, min, max) => {
    const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
    return Math.max(min, Math.min(max, n));
  };
  const stats = {};
  const proficiency = {};
  for (const key of STAT_KEYS) {
    stats[key] = Math.floor(numOr(raw.stats && raw.stats[key],
      CHARACTER_BASE_STAT, 1, CHARACTER_STAT_CAP));
    proficiency[key] = Math.min(99, numOr(raw.proficiency && raw.proficiency[key], 0, 0, 99));
  }
  const merit = Math.max(0, Math.floor(numOr(raw.merit, 0, 0, Number.MAX_SAFE_INTEGER)));
  return {
    id: CHARACTER_KEY,
    role: 'ruler',
    name,
    stats,
    proficiency,
    troopType: CHARACTER_TROOP_TYPES.includes(raw.troopType) ? raw.troopType : 'infantry',
    skill: CHARACTER_SKILLS.includes(raw.skill) ? raw.skill : 'valor',
    merit,
    level: meritLevel(merit),
    wins: Math.max(0, Math.floor(numOr(raw.wins, 0, 0, Number.MAX_SAFE_INTEGER))),
    losses: Math.max(0, Math.floor(numOr(raw.losses, 0, 0, Number.MAX_SAFE_INTEGER))),
    createdAt: numOr(raw.createdAt, Date.now(), 0, Number.MAX_SAFE_INTEGER),
  };
}

// 공훈 → 레벨. Lv.n 도달 공훈은 50·(n-1)²이라 뒤로 갈수록 느려진다.
// (Lv2=50, Lv3=200, Lv4=450, Lv5=800, Lv10=4050)
export function meritForLevel(level) {
  const n = Math.max(1, Math.floor(level));
  return 50 * (n - 1) * (n - 1);
}

export function meritLevel(merit) {
  return 1 + Math.floor(Math.sqrt(Math.max(0, merit || 0) / 50));
}

// 다음 레벨까지 진행도 { level, merit, nextAt, remain, pct }
export function meritProgress(character) {
  const merit = Math.max(0, (character && character.merit) || 0);
  const level = meritLevel(merit);
  const currentAt = meritForLevel(level);
  const nextAt = meritForLevel(level + 1);
  return {
    level,
    merit,
    currentAt,
    nextAt,
    remain: nextAt - merit,
    pct: Math.min(100, Math.round(((merit - currentAt) / (nextAt - currentAt)) * 100)),
  };
}

function cappedRulerStat(value) {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return Math.max(0, Math.min(RULER_EFFECT_STAT_CAP, n));
}

// 군주 전역 효과의 단일 계산 지점. state.equipment의 장착 보너스까지 합친
// 실효 스탯을 쓰되, 표시와 실제 결산이 반드시 같은 값을 공유하게 한다.
// 캐릭터가 없으면 모든 효과가 중립이다.
// 캡을 적용하기 전 군주 실효 스탯(장비 강화·돌파 포함). 표시와 실제 효과가
// 같은 값을 공유하고, 120 캡 초과분은 rulerEffects에서 다른 효과로 전환한다.
export function rulerRawStats(state) {
  const character = state && state.character;
  if (!character) return { force: 0, wits: 0, leadership: 0 };
  const bonuses = { force: 0, wits: 0, leadership: 0 };
  for (const item of (state.equipment || [])) {
    if (!item || !item.equipped) continue;
    // 장수 장비(무기·방어구)는 군주 전역 효과에 들어가지 않는다.
    // equippedBy가 없는 옛 세이브 장비는 군주 장비로 본다.
    // 군주가 있으면 주장수(main) 장비는 그 장수 전용이라 전역에서 뺀다.
    if (item.equippedBy && item.equippedBy !== CHARACTER_KEY &&
        (item.equippedBy !== 'main' || state.character)) continue;
    const level = Math.max(0, Math.floor(item.level || 0));
    const breakthrough = Math.max(0, Math.floor(item.breakthrough || 0));
    // state.js의 equipmentBonus와 같은 식: 강화 +20%/레벨, 돌파 +10%/단계 곱연산.
    const factor = (1 + 0.2 * level) * (1 + 0.1 * breakthrough);
    for (const key of STAT_KEYS) {
      const base = item.bonus && typeof item.bonus[key] === 'number'
        ? item.bonus[key] : 0;
      bonuses[key] += Math.round(base * factor);
    }
  }
  const stats = {};
  for (const key of STAT_KEYS) {
    stats[key] = Math.max(0, (character.stats[key] || 0) + bonuses[key]);
  }
  return stats;
}

export function rulerEffectiveStats(state) {
  const raw = rulerRawStats(state);
  const stats = {};
  for (const key of STAT_KEYS) stats[key] = cappedRulerStat(raw[key]);
  return stats;
}

// 120 캡 초과분. 버리지 않고 완만한 전환 효과로 바꾼다.
export function rulerOverflowStats(state) {
  const raw = rulerRawStats(state);
  const overflow = {};
  for (const key of STAT_KEYS) {
    overflow[key] = Math.max(0, raw[key] - RULER_EFFECT_STAT_CAP);
  }
  return overflow;
}

export function rulerEffects(state) {
  const stats = rulerEffectiveStats(state);
  const overflow = rulerOverflowStats(state);
  // 캡 초과분 전환: 통솔 초과 1점당 충원·풀 회복 +0.1%, 무력 초과 1점당
  // 전체 전투력 +0.04%, 지력 초과 1점당 행군·명성 +0.1%. 캡 아래 효과의
  // 절반 수준이라 장비 투자가 버려지지 않으면서 폭주하지 않는다.
  const recruitMultiplier = 1 + stats.leadership * RULER_RECRUIT_RATE_PER_LEADERSHIP +
    overflow.leadership * 0.001;
  const powerMultiplier = 1 + stats.force * RULER_POWER_RATE_PER_FORCE +
    overflow.force * 0.0004;
  const marchSpeedMultiplier = 1 + stats.wits * RULER_MARCH_RATE_PER_WITS +
    overflow.wits * 0.001;
  const fameMultiplier = 1 + stats.wits * RULER_FAME_RATE_PER_WITS +
    overflow.wits * 0.001;
  return {
    hasRuler: Boolean(state && state.character),
    stats,
    rawStats: rulerRawStats(state),
    overflow,
    troopCapBonus: Math.floor(stats.leadership * RULER_TROOP_CAP_PER_LEADERSHIP),
    recruitMultiplier,
    recruitBonusPct: (recruitMultiplier - 1) * 100,
    poolRegenMultiplier: recruitMultiplier,
    powerMultiplier,
    powerBonusPct: (powerMultiplier - 1) * 100,
    marchSpeedMultiplier,
    marchBonusPct: (marchSpeedMultiplier - 1) * 100,
    // 집결 대기는 틱 단위라 임계값으로 줄인다: 기본 15초 → 지력 70에서 10초,
    // 지력 100에서 5초. 그 이상 올려도 5초 아래로는 내려가지 않는다.
    rallyWaitTicks: stats.wits >= 100 ? 1 : stats.wits >= 70 ? 2 : 3,
    fameMultiplier,
    fameBonusPct: (fameMultiplier - 1) * 100,
  };
}

// 명성 획득 보정. 표시되는 획득량과 실제 지급량이 같도록 반올림 결과를 쓴다.
export function fameGain(state, amount) {
  const base = Math.max(0, Math.floor(amount || 0));
  if (base <= 0) return 0;
  return Math.max(base, Math.round(base * rulerEffects(state).fameMultiplier *
    traitEffects(state).fameMultiplier));
}

// 공훈을 더하고 레벨이 오르면 가장 낮은 능력치 +1(상한 100).
// 반환 { gained, level, levelUps: [{ level, stat, value }] }
export function awardMerit(character, amount) {
  const gained = Math.max(0, Math.floor(amount || 0));
  const result = { gained, level: character ? character.level : 1, levelUps: [] };
  if (!character || gained <= 0) return result;
  const before = meritLevel(character.merit);
  character.merit += gained;
  const after = meritLevel(character.merit);
  for (let level = before + 1; level <= after; level += 1) {
    let lowest = null;
    for (const key of STAT_KEYS) {
      if (character.stats[key] >= CHARACTER_STAT_CAP) continue;
      if (!lowest || character.stats[key] < character.stats[lowest]) lowest = key;
    }
    if (lowest) {
      character.stats[lowest] += 1;
      result.levelUps.push({ level, stat: lowest, value: character.stats[lowest] });
    } else {
      result.levelUps.push({ level, stat: null, value: null });
    }
  }
  character.level = after;
  result.level = after;
  return result;
}

// 점령 공훈: 성 규모가 클수록 크다.
export const CAPTURE_MERIT_BY_TIER = { small: 40, medium: 50, large: 60, capital: 80 };
export const DEFENSE_MERIT = 25;

// ---------- 부대 사기·훈련도 ----------

export const MORALE_BASE = 60; // 시간 경과 시 이 값 쪽으로 서서히 회복
export const MORALE_DEFAULT = 60;
export const TRAINING_BASE = 50; // 훈련도는 이 값 쪽으로 서서히 식는다
export const TRAINING_DEFAULT = 50;
export const CONDITION_FACTOR_CAP = 0.1; // 사기+훈련도 합산 보정 상한 ±10%

export function clampCondition(value) {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : MORALE_DEFAULT;
  return Math.max(0, Math.min(100, n));
}

export function unitMorale(unit) {
  return unit && typeof unit.morale === 'number' && Number.isFinite(unit.morale)
    ? clampCondition(unit.morale) : MORALE_DEFAULT;
}

export function unitTraining(unit) {
  return unit && typeof unit.training === 'number' && Number.isFinite(unit.training)
    ? clampCondition(unit.training) : TRAINING_DEFAULT;
}

// 사기·훈련도 → 전투력 보정 배율(-0.10~+0.10).
// 사기 100이면 +6%, 0이면 -9%. 훈련도 100이면 +5%, 0이면 -5%. 합산은 ±10%로 자른다.
export function conditionFactor(morale, training) {
  const raw = (clampCondition(morale) - MORALE_BASE) * 0.0015 +
    (clampCondition(training) - TRAINING_BASE) * 0.001;
  return Math.max(-CONDITION_FACTOR_CAP, Math.min(CONDITION_FACTOR_CAP, raw));
}

export function unitConditionFactor(unit) {
  return conditionFactor(unitMorale(unit), unitTraining(unit));
}

// 기본 버프(관직+통솔+특기)에 컨디션 보정을 곱한 실효 버프.
// 표시(예상 전투력)와 실제 결산이 같은 식을 쓰도록 여기 둔다.
export function buffWithCondition(baseBuff, factor) {
  return (1 + (baseBuff || 0)) * (1 + (factor || 0)) - 1;
}

export function moraleLabel(morale) {
  const m = clampCondition(morale);
  if (m >= 85) return '🔥 충천';
  if (m >= 70) return '😤 높음';
  if (m >= 50) return '😐 보통';
  if (m >= 35) return '😟 낮음';
  return '😱 붕괴 직전';
}

export function trainingLabel(training) {
  const t = clampCondition(training);
  if (t >= 85) return '🎯 정예';
  if (t >= 70) return '💪 숙련';
  if (t >= 50) return '😐 보통';
  if (t >= 35) return '😟 미숙';
  return '😱 오합지졸';
}

// 승리: 연승이 길수록 사기 상승폭이 커진다(6→8→10→12). 훈련도도 조금 오른다.
export function applyUnitVictory(unit) {
  if (!unit) return null;
  unit.winStreak = (unit.winStreak || 0) + 1;
  unit.lossStreak = 0;
  const moraleGain = 6 + 2 * Math.min(unit.winStreak - 1, 3);
  unit.morale = clampCondition(unitMorale(unit) + moraleGain);
  unit.training = clampCondition(unitTraining(unit) + 2);
  return { moraleGain, winStreak: unit.winStreak };
}

// 패배(전멸·성 상실): 연패가 길수록 사기 하락폭이 커진다(8→10→12→14).
export function applyUnitDefeat(unit) {
  if (!unit) return null;
  unit.lossStreak = (unit.lossStreak || 0) + 1;
  unit.winStreak = 0;
  const moraleLoss = 8 + 2 * Math.min(unit.lossStreak - 1, 3);
  unit.morale = clampCondition(unitMorale(unit) - moraleLoss);
  unit.training = clampCondition(unitTraining(unit) - 3);
  return { moraleLoss, lossStreak: unit.lossStreak };
}

// 긴 행군 도착 시 사기 소폭 하락. 3칸부터 칸당 -2, 최대 -8.
export function applyMarchFatigue(unit, steps) {
  if (!unit || !steps || steps < 3) return 0;
  const loss = Math.min(8, (steps - 2) * 2);
  unit.morale = clampCondition(unitMorale(unit) - loss);
  return loss;
}

// 전투 중 틱 피로: 연속 전투가 길어지면 사기와 훈련도가 조금씩 깎인다.
export function applyBattleFatigue(unit) {
  if (!unit) return;
  unit.morale = clampCondition(unitMorale(unit) - 0.1);
  unit.training = clampCondition(unitTraining(unit) - 0.05);
}

// 비전투 틱 회복: 사기는 기본값 쪽으로, 훈련도는 기본값 쪽으로 서서히.
// 휴식 중(restingUntilTick 이내)이면 사기 회복이 6배 빠르다.
export function applyConditionRecovery(unit, tick) {
  if (!unit) return;
  const resting = typeof unit.restingUntilTick === 'number' && tick < unit.restingUntilTick;
  const moraleStep = resting ? 0.3 : 0.05;
  const morale = unitMorale(unit);
  if (morale < MORALE_BASE) unit.morale = Math.min(MORALE_BASE, morale + moraleStep);
  else if (morale > MORALE_BASE && !resting) {
    unit.morale = Math.max(MORALE_BASE, morale - 0.03);
  }
  const training = unitTraining(unit);
  if (training > TRAINING_BASE) unit.training = Math.max(TRAINING_BASE, training - 0.02);
  else if (training < TRAINING_BASE) unit.training = Math.min(TRAINING_BASE, training + 0.02);
}

// 훈련/휴식 행동 수치. 쿨다운은 틱 기준(60틱=5분).
export const UNIT_TRAIN_COST_GOLD = 100;
export const UNIT_TRAIN_GAIN = 12; // 훈련도 상승
export const UNIT_TRAIN_MORALE_COST = 2; // 훈련하면 조금 지친다
export const UNIT_REST_MORALE_GAIN = 12; // 휴식 즉시 사기 회복
export const UNIT_REST_MORALE_CAP = 90; // 휴식만으로 충천까지는 못 간다
export const UNIT_REST_TRAINING_COST = 2;
export const UNIT_REST_TICKS = 36; // 휴식 후 3분간 회복 가속
export const UNIT_CONDITION_COOLDOWN_TICKS = 60;

export function newUnitCondition() {
  return {
    morale: MORALE_DEFAULT,
    training: TRAINING_DEFAULT,
    winStreak: 0,
    lossStreak: 0,
    nextTrainTick: 0,
    nextRestTick: 0,
    restingUntilTick: 0,
  };
}

// 세이브 부대의 컨디션 필드를 검증·보정한다(옛 세이브는 기본값).
export function normalizeUnitCondition(raw) {
  const u = raw && typeof raw === 'object' ? raw : {};
  const tickOr = (v) => (typeof v === 'number' && Number.isFinite(v)
    ? Math.max(0, Math.floor(v)) : 0);
  return {
    morale: typeof u.morale === 'number' && Number.isFinite(u.morale)
      ? clampCondition(u.morale) : MORALE_DEFAULT,
    training: typeof u.training === 'number' && Number.isFinite(u.training)
      ? clampCondition(u.training) : TRAINING_DEFAULT,
    winStreak: tickOr(u.winStreak),
    lossStreak: tickOr(u.lossStreak),
    nextTrainTick: tickOr(u.nextTrainTick),
    nextRestTick: tickOr(u.nextRestTick),
    restingUntilTick: tickOr(u.restingUntilTick),
  };
}
