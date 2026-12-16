// 전투·외교 전략성 (6-3):
// ① 성 특성(관문·수로·산성·평원) — 지형별 수비·병종 보정
// ② 외교 30초 결정 카드(휴전·동맹·배신) — AI 세력과의 단기 외교
// ③ 야습·기습 전술 선택지 — 전투 중 쿨다운 소규모 전술 행동
import { FACTION_INFO, FACTIONS, factionName } from './war-config.js';
import { directionParticle, objectParticle } from './text.js';
import { fameGain } from './hero.js';
import { recordMetaEvent } from './meta.js';
import { recordMission } from './missions.js';

// ---------- ① 성 특성 (지형) ----------

export const CASTLE_TERRAINS = {
  gate: {
    id: 'gate', name: '관문', icon: '⛩',
    desc: '요충 관문 · 수비 피해 경감 +12% · 수비대 회복 +15%',
    wallFactorBonus: 0.88, // 공격 측 피해에 곱해져 수비 측 피해 -12%
    garrisonRegenMult: 1.15,
    troopMult: {},
  },
  river: {
    id: 'river', name: '수로', icon: '🌊',
    desc: '강변 수로 · 궁병·책사 전투력 +10% · 기병 -8%',
    wallFactorBonus: 1,
    garrisonRegenMult: 1,
    troopMult: { archer: 1.10, strategist: 1.10, cavalry: 0.92 },
  },
  mountain: {
    id: 'mountain', name: '산성', icon: '⛰',
    desc: '험준 산성 · 수비 피해 경감 +10% · 보병 전투력 +8%',
    wallFactorBonus: 0.90,
    garrisonRegenMult: 1.08,
    troopMult: { infantry: 1.08 },
  },
  plain: {
    id: 'plain', name: '평원', icon: '🌾',
    desc: '개활 평원 · 기병 전투력 +8%',
    wallFactorBonus: 1,
    garrisonRegenMult: 1,
    troopMult: { cavalry: 1.08 },
  },
};

const TERRAIN_BY_CASTLE = {
  // 관문 (전략 요충·관방)
  hongnong: 'gate', wan: 'gate', hapbi: 'gate', yeongan: 'gate',
  sangdang: 'gate', jinyang: 'gate', bukpyeong: 'gate', yangpyeong: 'gate',
  yeokgyeong: 'gate',
  // 수로 (장강·회수·강남 수운)
  geoneop: 'river', hoegye: 'river', sisang: 'river', gangha: 'river',
  gangneung: 'river', yangyang: 'river', jangsa: 'river', habi: 'river',
  // 산성 (파촉·서량·산악)
  seongdo: 'mountain', hanjung: 'mountain', sangyong: 'mountain',
  gangju: 'mountain', cheonsu: 'mountain', anjeong: 'mountain',
  muwi: 'mountain', seoryang: 'mountain', gyeyang: 'mountain',
};

export function castleTerrain(castleId) {
  const key = TERRAIN_BY_CASTLE[castleId] || 'plain';
  return CASTLE_TERRAINS[key] || CASTLE_TERRAINS.plain;
}

export function terrainTroopMultiplier(castleId, troopType) {
  const terrain = castleTerrain(castleId);
  return (terrain.troopMult && terrain.troopMult[troopType]) || 1;
}

export function terrainWallMultiplier(castleId) {
  return castleTerrain(castleId).wallFactorBonus || 1;
}

export function terrainGarrisonRegenMultiplier(castleId) {
  return castleTerrain(castleId).garrisonRegenMult || 1;
}

// ---------- 성 운영 태세 ----------
// 내 성마다 균형·수성·징병 중 하나를 고른다. 전방 성은 수성으로 버티고,
// 후방 큰 성은 징병으로 병력을 공급하는 식의 선택이 생긴다. 적 성 태세는
// 성 패널에 정찰 정보로 보여줘 공략 판단에 쓸 수 있게 한다.
export const CASTLE_STANCES = {
  balanced: {
    id: 'balanced', name: '균형', icon: '⚖',
    desc: '수비·징병 모두 표준',
    defenseMultiplier: 1, garrisonRegenMultiplier: 1,
    poolRegenMultiplier: 1, queueMultiplier: 1,
  },
  fortress: {
    id: 'fortress', name: '수성', icon: '🏯',
    desc: '수비 전투력 +8% · 수비대 회복 +25% · 징병 풀 회복 -20%',
    defenseMultiplier: 1.08, garrisonRegenMultiplier: 1.25,
    poolRegenMultiplier: 0.8, queueMultiplier: 1,
  },
  recruit: {
    id: 'recruit', name: '징병', icon: '🪖',
    desc: '징병 풀 회복 +30% · 대기열 충원 +25% · 수비 전투력 -5%',
    defenseMultiplier: 0.95, garrisonRegenMultiplier: 1,
    poolRegenMultiplier: 1.3, queueMultiplier: 1.25,
  },
};

export function castleStanceOf(castle) {
  const id = castle && typeof castle === 'object' ? castle.stance : castle;
  return CASTLE_STANCES[id] || CASTLE_STANCES.balanced;
}

export function defaultCastleStance(fortress) {
  if (!fortress) return 'balanced';
  if (fortress.tier === 'capital') return 'fortress';
  return 'balanced';
}

// ---------- ② 외교 (휴전·동맹·배신 — 30초 결정 카드) ----------

export const DIPLOMACY_OFFER_MS = 30 * 1000; // 30초 결정 제한
export const DIPLOMACY_INTERVAL_MS = 360 * 1000; // 6분마다 새 외교 사신 도착 (거절 명성·예물 파밍 방지, 2026-12-15)
export const TRUCE_DURATION_TICKS = 60; // 5분
export const ALLY_DURATION_TICKS = 90; // 7.5분
export const BETRAY_COOLDOWN_TICKS = 120; // 10분
export const ALLY_ATTACK_BONUS = 0.06; // 동맹 유지 중 제3세력 공격력 +6% (진형·태세와 겹쳐 과해지지 않게 조정)
export const TRUCE_TRIBUTE_GOLD = 180;
export const BETRAY_SPOILS_GOLD = 450;
export const BETRAY_FAME_PENALTY = 40;
export const BETRAY_MIN_HOLD_TICKS = 24; // 협정 유지 2분 전 배신 금지
export const REJECT_FAME_BONUS = 8;

export function emptyDiplomacy() {
  return {
    relations: {}, // { [factionId]: { status: 'truce' | 'ally', untilTick } }
    offer: null, // { id, faction, kind, issuedAt, expiresAt, goldBonus }
    lastOfferAt: 0,
    betrayedUntil: {}, // { [factionId]: untilTick }
  };
}

export function normalizeDiplomacy(raw) {
  const base = emptyDiplomacy();
  if (!raw || typeof raw !== 'object') return base;
  if (raw.relations && typeof raw.relations === 'object') {
    for (const faction of FACTIONS) {
      const r = raw.relations[faction];
      if (r && (r.status === 'truce' || r.status === 'ally') &&
          typeof r.untilTick === 'number') {
        base.relations[faction] = {
          status: r.status,
          untilTick: Math.floor(r.untilTick),
          acceptedTick: Math.max(0, Math.floor(Number(r.acceptedTick) || 0)),
          goldBonus: Math.max(0, Math.floor(Number(r.goldBonus) || 0)),
        };
      }
    }
  }
  if (raw.offer && typeof raw.offer === 'object' && FACTION_INFO[raw.offer.faction]) {
    base.offer = {
      id: String(raw.offer.id || 'dip-0'),
      faction: raw.offer.faction,
      kind: raw.offer.kind === 'ally' ? 'ally' : 'truce',
      issuedAt: Number(raw.offer.issuedAt) || 0,
      expiresAt: Number(raw.offer.expiresAt) || 0,
      goldBonus: Math.max(0, Math.floor(Number(raw.offer.goldBonus) || 0)),
    };
  }
  base.lastOfferAt = Math.max(0, Number(raw.lastOfferAt) || 0);
  if (raw.betrayedUntil && typeof raw.betrayedUntil === 'object') {
    for (const faction of FACTIONS) {
      const until = Number(raw.betrayedUntil[faction]);
      if (Number.isFinite(until) && until > 0) base.betrayedUntil[faction] = Math.floor(until);
    }
  }
  return base;
}

export function activePactWith(state, faction) {
  const dip = state && state.war && state.war.diplomacy;
  if (!dip || !dip.relations) return null;
  const rel = dip.relations[faction];
  if (!rel) return null;
  const tick = (state.war && state.war.tickCount) || 0;
  if (tick >= rel.untilTick) return null;
  return rel;
}

export function isNonAggressionActive(state, faction) {
  return Boolean(activePactWith(state, faction));
}

export function diplomacyAttackMultiplier(state, targetFaction) {
  const dip = state && state.war && state.war.diplomacy;
  if (!dip || !dip.relations) return 1;
  const tick = (state.war && state.war.tickCount) || 0;
  let hasActiveAlly = false;
  for (const [faction, rel] of Object.entries(dip.relations)) {
    if (rel && rel.status === 'ally' && tick < rel.untilTick &&
        faction !== targetFaction && faction !== state.playerFaction) {
      hasActiveAlly = true;
      break;
    }
  }
  return hasActiveAlly ? 1 + ALLY_ATTACK_BONUS : 1;
}

export function cleanupDiplomacy(state, now) {
  if (!state.war) return;
  if (!state.war.diplomacy) state.war.diplomacy = emptyDiplomacy();
  const dip = state.war.diplomacy;
  const tick = state.war.tickCount || 0;
  for (const faction of Object.keys(dip.relations)) {
    if (!dip.relations[faction] || tick >= dip.relations[faction].untilTick) {
      delete dip.relations[faction];
    }
  }
  if (dip.offer && now >= dip.offer.expiresAt) {
    dip.offer = null;
  }
}

// 다음 사신까지 남은 시간(ms). 소환 버튼 표시와 파밍 차단이 같은 값을 쓴다.
export function diplomacySummonWaitMs(state, now) {
  const dip = state && state.war && state.war.diplomacy;
  if (!dip || !dip.lastOfferAt) return 0;
  return Math.max(0, DIPLOMACY_INTERVAL_MS - (now - dip.lastOfferAt));
}

// 사신 소환(force)도 6분 간격을 우회하지 못한다. 거절 명성·배신 금을
// 소환 반복으로 파밍할 수 없게 간격 검사는 항상 적용한다.
export function maybeCreateDiplomacyOffer(state, data, now, rng, force) {
  cleanupDiplomacy(state, now);
  const dip = state.war.diplomacy;
  if (dip.offer) return null;
  if (diplomacySummonWaitMs(state, now) > 0) return null;
  const tick = state.war.tickCount || 0;
  const candidates = FACTIONS.filter((f) => {
    if (f === state.playerFaction) return false;
    if (state.war.fallenFactions && state.war.fallenFactions[f]) return false;
    if (activePactWith(state, f)) return false;
    if (dip.betrayedUntil && (dip.betrayedUntil[f] || 0) > tick) return false;
    return data.fortresses.some((fort) => state.war.castles[fort.id].owner === f);
  });
  if (candidates.length === 0) return null;
  const rand = rng || Math.random;
  const faction = candidates[Math.floor(rand() * candidates.length)];
  const kind = rand() < 0.5 ? 'truce' : 'ally';
  dip.offer = {
    id: 'dip-' + now + '-' + faction,
    faction,
    kind,
    issuedAt: now,
    expiresAt: now + DIPLOMACY_OFFER_MS,
    goldBonus: kind === 'truce' ? TRUCE_TRIBUTE_GOLD : 0,
  };
  dip.lastOfferAt = now;
  return dip.offer;
}

// 협정 체결 시 상대 AI가 내 성으로 보내던 행군·공격 집결을 철수시킨다.
// 병력은 세력원 풀로 돌아가 사라지지 않는다(풀 상한을 알면 그 안에서).
export function withdrawPactOpponentForces(state, faction, data) {
  let withdrawn = 0;
  const poolMaxOf = (memberId) => {
    const member = data && data.members
      ? data.members.find((m) => m.id === memberId) : null;
    return member ? member.poolMax : Infinity;
  };
  const returnToPool = (memberId, troops) => {
    const saved = state.war.members && state.war.members[memberId];
    if (saved) saved.pool = Math.min(poolMaxOf(memberId), saved.pool + troops);
    withdrawn += troops;
  };
  state.war.aiMarches = (state.war.aiMarches || []).filter((march) => {
    const target = state.war.castles[march.to];
    const attackingMe = march.faction === faction && target &&
      target.owner === state.playerFaction;
    const myAllyAttackingPact = march.faction === state.playerFaction &&
      target && target.owner === faction;
    if (!attackingMe && !myAllyAttackingPact) return true;
    returnToPool(march.memberId, march.troops);
    return false;
  });
  for (const castle of Object.values(state.war.castles)) {
    castle.attackers = castle.attackers.filter((c) => {
      const attackingMe = c.faction === faction &&
        castle.owner === state.playerFaction;
      const isMine = c.memberId === 'player' ||
        String(c.memberId).startsWith('unit:') ||
        String(c.memberId).startsWith('gen:');
      const myAllyAttackingPact = !isMine &&
        c.faction === state.playerFaction && castle.owner === faction;
      if (!attackingMe && !myAllyAttackingPact) return true;
      returnToPool(c.memberId, c.troops);
      return false;
    });
  }
  const target = state.war.factionTargets &&
    state.war.factionTargets[faction];
  if (target && state.war.castles[target] &&
      state.war.castles[target].owner === state.playerFaction) {
    state.war.factionTargets[faction] = null;
  }
  const myTarget = state.war.factionTargets &&
    state.war.factionTargets[state.playerFaction];
  if (myTarget && state.war.castles[myTarget] &&
      state.war.castles[myTarget].owner === faction &&
      !state.war.playerSetTarget) {
    state.war.factionTargets[state.playerFaction] = null;
  }
  return withdrawn;
}

export function respondDiplomacyOffer(state, decision, now, data) {
  cleanupDiplomacy(state, now);
  const dip = state.war.diplomacy;
  const offer = dip.offer;
  if (!offer) return { ok: false, error: '지금 응답할 외교 제안이 없다.' };
  const name = factionName(offer.faction) + '군';
  dip.offer = null;
  if (decision === 'accept') {
    const duration = offer.kind === 'ally' ? ALLY_DURATION_TICKS : TRUCE_DURATION_TICKS;
    dip.relations[offer.faction] = {
      status: offer.kind,
      untilTick: (state.war.tickCount || 0) + duration,
      acceptedTick: state.war.tickCount || 0,
      goldBonus: offer.goldBonus || 0,
    };
    if (offer.goldBonus > 0) state.gold += offer.goldBonus;
    const withdrawn = withdrawPactOpponentForces(state, offer.faction, data);
    const label = offer.kind === 'ally' ? '동맹' : '휴전';
    const text = name + '과 ' + label + objectParticle(label) + ' 맺었다.' +
      (offer.goldBonus > 0 ? ' 화친 예물 금 +' + offer.goldBonus + '.' :
        ' 제3세력 공격 시 전투력 +6%가 붙는다.') +
      (withdrawn > 0
        ? ' 상대 공격 부대 ' + withdrawn.toLocaleString('ko-KR') +
          '명이 철수했다.'
        : '');
    return {
      ok: true, status: offer.kind, faction: offer.faction, withdrawn, text,
    };
  }
  const fame = fameGain(state, REJECT_FAME_BONUS);
  state.fame += fame;
  recordMetaEvent(state, 'fame', fame);
  const text = name + '의 외교 제안을 당당히 거절했다. 명성 +' + fame + '.';
  return { ok: true, status: 'rejected', faction: offer.faction, text };
}

// 협정을 깨기까지 남은 틱. 0이면 지금 배신할 수 있다.
export function betrayalWaitTicks(state, faction) {
  const pact = activePactWith(state, faction);
  if (!pact) return 0;
  const tick = (state.war && state.war.tickCount) || 0;
  return Math.max(0, BETRAY_MIN_HOLD_TICKS - (tick - (pact.acceptedTick || 0)));
}

export function betrayDiplomacy(state, faction) {
  if (!state.war || !state.war.diplomacy) {
    return { ok: false, error: '배신할 외교 협정이 없다.' };
  }
  const pact = activePactWith(state, faction);
  if (!pact) return { ok: false, error: '그 세력과 맺은 협정이 없다.' };
  const dip = state.war.diplomacy;
  const tick = state.war.tickCount || 0;
  // 수락 직후 배신 파밍 방지: 협정 유지 2분(24틱) 전에는 배신할 수 없고,
  // 이후에도 받은 예물은 반환하며 명성은 부채까지 허용해 패널티가 사라지지 않는다.
  const waitTicks = betrayalWaitTicks(state, faction);
  if (waitTicks > 0) {
    return {
      ok: false,
      error: '협정을 맺은 지 얼마 안 돼 바로 깰 수 없다. ' +
        (waitTicks * 5) + '초 뒤에 가능하다.',
    };
  }
  delete dip.relations[faction];
  dip.betrayedUntil[faction] = tick + BETRAY_COOLDOWN_TICKS;
  const tributeReturned = Math.min(state.gold, pact.goldBonus || 0);
  state.gold += BETRAY_SPOILS_GOLD - tributeReturned;
  state.fame -= BETRAY_FAME_PENALTY;
  for (const unit of state.units || []) {
    unit.morale = Math.min(100, (typeof unit.morale === 'number' ? unit.morale : 60) + 10);
  }
  const name = factionName(faction) + '군';
  return {
    ok: true,
    faction,
    gold: BETRAY_SPOILS_GOLD - tributeReturned,
    tributeReturned,
    fameLoss: BETRAY_FAME_PENALTY,
    text: name + '과의 협정을 깨고 기습을 감행했다! 금 +' +
      (BETRAY_SPOILS_GOLD - tributeReturned) +
      (tributeReturned > 0 ? ' (예물 ' + tributeReturned + ' 반환)' : '') +
      ' · 전 부대 사기 +10 · 명성 -' + BETRAY_FAME_PENALTY + '.',
  };
}

// ---------- ③ 야습·기습 소규모 전술 선택지 ----------

export const TACTIC_COOLDOWN_TICKS = 24; // 성별 2분 쿨다운
export const NIGHT_RAID_GRAIN = 160;
export const AMBUSH_GOLD = 120;
export const AMBUSH_GRAIN = 120;
export const AMBUSH_DURATION_TICKS = 6; // 30초
export const AMBUSH_POWER_BONUS = 0.15;

export function emptyTactics() {
  return {
    cooldowns: {}, // { [castleId]: untilTick }
    ambushBuffs: {}, // { [castleId]: untilTick }
  };
}

export function normalizeTactics(raw) {
  const base = emptyTactics();
  if (!raw || typeof raw !== 'object') return base;
  for (const key of ['cooldowns', 'ambushBuffs']) {
    if (raw[key] && typeof raw[key] === 'object') {
      for (const [castleId, tick] of Object.entries(raw[key])) {
        if (Number.isFinite(Number(tick)) && Number(tick) > 0) {
          base[key][castleId] = Math.floor(Number(tick));
        }
      }
    }
  }
  return base;
}

export function ambushPowerMultiplier(state, castleId) {
  const tactics = state && state.war && state.war.tactics;
  if (!tactics || !tactics.ambushBuffs) return 1;
  const until = tactics.ambushBuffs[castleId] || 0;
  const tick = (state.war && state.war.tickCount) || 0;
  return tick < until ? 1 + AMBUSH_POWER_BONUS : 1;
}

export function tacticCooldownRemaining(state, castleId) {
  const tactics = state && state.war && state.war.tactics;
  if (!tactics || !tactics.cooldowns) return 0;
  const tick = (state.war && state.war.tickCount) || 0;
  return Math.max(0, (tactics.cooldowns[castleId] || 0) - tick);
}

export function executeBattleTactic(state, data, castleId, kind, rng) {
  if (!state.war.tactics) state.war.tactics = emptyTactics();
  const fortress = data.fortresses.find((f) => f.id === castleId);
  const castle = state.war.castles[castleId];
  if (!fortress || !castle) return { ok: false, error: '없는 성이다.' };
  const isPlayerIn = (list) => (list || []).some((c) =>
    c.memberId === 'player' || String(c.memberId).startsWith('unit:') ||
    String(c.memberId).startsWith('gen:'));
  const attacking = isPlayerIn(castle.attackers);
  const defending = isPlayerIn(castle.defenders);
  if (!attacking && !defending) {
    return { ok: false, error: '내 부대가 이 성에 집결해 있어야 전술을 쓸 수 있다.' };
  }
  const cd = tacticCooldownRemaining(state, castleId);
  if (cd > 0) {
    return { ok: false, error: '전술 재사용까지 ' + (cd * 5) + '초 남았다.' };
  }
  const tick = state.war.tickCount || 0;
  // 전술 개념 분리: 야습은 공격 중일 때 적을 즉시 치는 행동,
  // 기습 매복은 수비 중일 때 성문 앞에 매복해 전투력을 올리는 행동이다.
  // 쿨다운은 성별 공유(2분)라 둘을 번갈아 연달아 쓸 수 없다.
  if (kind === 'night-raid') {
    if (!attacking) {
      return { ok: false, error: '야습은 내 부대가 이 성을 공격 중일 때만 쓸 수 있다. 수비 중에는 기습 매복을 쓰자.' };
    }
    if (state.grain < NIGHT_RAID_GRAIN) {
      return { ok: false, error: '군량이 ' + Math.ceil(NIGHT_RAID_GRAIN - state.grain) + ' 부족하다.' };
    }
    // 협정 세력 부대는 야습 대상에서 제외한다(동맹을 치는 우회 차단).
    const enemyTargets = castle.defenders.filter((c) =>
      !activePactWith(state, c.faction));
    const enemyTroops = enemyTargets.reduce((s, c) => s + c.troops, 0) +
      castle.garrison;
    if (enemyTroops <= 0) {
      return { ok: false, error: '야습할 적 병력이 없다.' };
    }
    state.grain -= NIGHT_RAID_GRAIN;
    state.war.tactics.cooldowns[castleId] = tick + TACTIC_COOLDOWN_TICKS;
    const roll = (rng || Math.random)();
    const success = roll >= 0.2;
    const ratio = success ? 0.06 : 0.02; // 진형·태세 보정과 겹쳐도 한 번에 무너지지 않게 조정
    let inflicted = 0;
    if (castle.garrison > 0) {
      const loss = Math.min(castle.garrison, Math.max(10, Math.round(castle.garrison * ratio)));
      castle.garrison -= loss;
      inflicted += loss;
    }
    for (const c of enemyTargets) {
      if (c.troops <= 0) continue;
      const loss = Math.min(c.troops, Math.max(5, Math.round(c.troops * ratio)));
      c.troops -= loss;
      inflicted += loss;
    }
    castle.defenders = castle.defenders.filter((c) => c.troops > 0);
    if (inflicted > 0) recordMetaEvent(state, 'kills', inflicted);
    const defenseCleared = false;
    if (defenseCleared) recordMission(state, 'defend');
    const text = success
      ? '🌙 ' + fortress.name + ' 야습 성공! 적 병력 ' + inflicted + '명에 타격을 줬다.'
      : '🌙 ' + fortress.name + ' 야습이 일부 발각됐다. 적 ' + inflicted + '명 피해.';
    return {
      ok: true, kind: 'night-raid', success, inflicted, defenseCleared,
      text: text + (defenseCleared ? ' 공격군을 물리쳐 방어에 성공했다.' : ''),
    };
  }
  if (kind === 'ambush') {
    // 기습 매복은 수비 전용: 내 성을 지키는 부대가 성문 앞에 매복한다.
    // 공격 중이거나 적이 없으면 자원·쿨다운을 태우지 않는다.
    if (!defending) {
      return { ok: false, error: '기습 매복은 내 부대가 이 성을 수비 중일 때만 쓸 수 있다. 공격 중에는 야습을 쓰자.' };
    }
    const enemyTroops = castle.attackers
      .filter((c) => !activePactWith(state, c.faction))
      .reduce((sum, c) => sum + c.troops, 0);
    if (enemyTroops <= 0) {
      return { ok: false, error: '매복할 적 공격군이 없다. 적이 성문 앞에 왔을 때 쓸 수 있다.' };
    }
    if (state.gold < AMBUSH_GOLD) {
      return { ok: false, error: '금이 ' + Math.ceil(AMBUSH_GOLD - state.gold) + ' 부족하다.' };
    }
    if (state.grain < AMBUSH_GRAIN) {
      return { ok: false, error: '군량이 ' + Math.ceil(AMBUSH_GRAIN - state.grain) + ' 부족하다.' };
    }
    state.gold -= AMBUSH_GOLD;
    state.grain -= AMBUSH_GRAIN;
    state.war.tactics.cooldowns[castleId] = tick + TACTIC_COOLDOWN_TICKS;
    state.war.tactics.ambushBuffs[castleId] = tick + AMBUSH_DURATION_TICKS;
    const text = '⚡ ' + fortress.name + directionParticle(fortress.name) +
      ' 성문 앞에 기습 매복을 펼쳤다! 30초간 수비 부대 전투력 +15%.';
    return { ok: true, kind: 'ambush', untilTick: tick + AMBUSH_DURATION_TICKS, text };
  }
  return { ok: false, error: '알 수 없는 전술이다.' };
}
