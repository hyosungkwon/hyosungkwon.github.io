// 군주 특성 시스템 (6-2): 관직 단계마다 2개 중 1개를 고르고,
// 시즌 보상으로 얻는 특성 포인트로 반대편 특성까지 함께 해금할 수 있다.

export const TRAIT_TIERS = [
  {
    tier: 1, rank: 1, rankName: '주부',
    choices: [
      {
        id: 'recruit-discount', name: '모병 감세', icon: '🪙',
        desc: '징병 금 비용 -10%',
        effects: { recruitDiscount: 0.10 },
      },
      {
        id: 'rapid-muster', name: '신속 징집', icon: '⚡',
        desc: '징병 충원·도시 풀 회복 +15%',
        effects: { queueBonus: 0.15, poolRegenBonus: 0.15 },
      },
    ],
  },
  {
    tier: 2, rank: 2, rankName: '현령',
    choices: [
      {
        id: 'swift-march', name: '질풍 행군', icon: '🐎',
        desc: '전체 부대 행군 속도 +12%',
        effects: { marchSpeedBonus: 0.12 },
      },
      {
        id: 'frugal-supply', name: '치중 절약', icon: '🌾',
        desc: '파견 군량 소모 -15%',
        effects: { grainDiscount: 0.15 },
      },
    ],
  },
  {
    tier: 3, rank: 3, rankName: '태수',
    choices: [
      {
        id: 'iron-defense', name: '철벽 수성', icon: '🛡',
        desc: '아군 성 수비 전투력 +10%',
        effects: { defensePowerBonus: 0.10 },
      },
      {
        id: 'vanguard-assault', name: '선봉 돌파', icon: '⚔',
        desc: '적 성 공격 전투력 +10%',
        effects: { attackPowerBonus: 0.10 },
      },
    ],
  },
  {
    tier: 4, rank: 4, rankName: '자사',
    choices: [
      {
        id: 'war-spoils', name: '전리품 약탈', icon: '💰',
        desc: '점령·방어 금 보상 +18%',
        effects: { warGoldBonus: 0.18 },
      },
      {
        id: 'fame-banner', name: '위명 선양', icon: '🎖',
        desc: '모든 명성 획득 +12%',
        effects: { fameBonus: 0.12 },
      },
    ],
  },
  {
    tier: 5, rank: 5, rankName: '도독',
    choices: [
      {
        id: 'expanded-ranks', name: '대군 편제', icon: '🚩',
        desc: '부대별 병사 상한 +80명',
        effects: { unitCapBonus: 80 },
      },
      {
        id: 'grand-granary', name: '대창 비축', icon: '🏛',
        desc: '내정 금·군량 수급 +15%',
        effects: { accrualBonus: 0.15 },
      },
    ],
  },
  {
    tier: 6, rank: 6, rankName: '대도독',
    choices: [
      {
        id: 'master-drill', name: '정예 조련', icon: '🔥',
        desc: '부대 훈련·휴식 효과 +25%',
        effects: { conditionBonus: 0.25 },
      },
      {
        id: 'forge-economy', name: '군기 정비', icon: '⚒',
        desc: '장비 강화 비용 -15%',
        effects: { enhanceDiscount: 0.15 },
      },
    ],
  },
  {
    tier: 7, rank: 7, rankName: '주군',
    choices: [
      {
        id: 'supreme-command', name: '패왕의 깃발', icon: '👑',
        desc: '전체 부대 공격·수비 전투력 +8%',
        effects: { attackPowerBonus: 0.08, defensePowerBonus: 0.08 },
      },
      {
        id: 'imperial-logistics', name: '천하 병참', icon: '🏯',
        desc: '징병 -10% · 군량 -15% · 병력 상한 +300',
        effects: { recruitDiscount: 0.10, grainDiscount: 0.15, troopCapBonus: 300 },
      },
    ],
  },
];

export const ALL_TRAITS = TRAIT_TIERS.flatMap((t) =>
  t.choices.map((c) => Object.assign({ tier: t.tier, rank: t.rank, rankName: t.rankName }, c)));

export function traitById(id) {
  return ALL_TRAITS.find((t) => t.id === id) || null;
}

export function emptyRulerTraits() {
  return {
    selected: [],
    seasonPoints: 0,
    spentSeasonPoints: 0,
  };
}

export function normalizeRulerTraits(raw) {
  const base = emptyRulerTraits();
  if (!raw || typeof raw !== 'object') return base;
  const valid = new Set(ALL_TRAITS.map((t) => t.id));
  if (Array.isArray(raw.selected)) {
    base.selected = [...new Set(raw.selected.filter((id) => valid.has(id)))];
  }
  base.seasonPoints = Math.max(0, Math.floor(Number(raw.seasonPoints) || 0));
  base.spentSeasonPoints = Math.max(0, Math.min(base.seasonPoints,
    Math.floor(Number(raw.spentSeasonPoints) || 0)));
  return base;
}

export function availableSeasonTraitPoints(state) {
  const traits = state && state.rulerTraits ? state.rulerTraits : emptyRulerTraits();
  return Math.max(0, (traits.seasonPoints || 0) - (traits.spentSeasonPoints || 0));
}

export function availableRankTraitPicks(state) {
  const rank = (state && state.rank) || 0;
  const selected = new Set((state && state.rulerTraits && state.rulerTraits.selected) || []);
  let count = 0;
  for (const tier of TRAIT_TIERS) {
    if (rank < tier.rank) continue;
    const picked = tier.choices.some((c) => selected.has(c.id));
    if (!picked) count += 1;
  }
  return count;
}

export function totalAvailableTraitPicks(state) {
  const rank = (state && state.rank) || 0;
  const selected = new Set((state && state.rulerTraits && state.rulerTraits.selected) || []);
  const rankPicks = availableRankTraitPicks(state);
  const seasonPts = availableSeasonTraitPoints(state);
  let dualSlots = 0;
  for (const tier of TRAIT_TIERS) {
    if (rank < tier.rank) continue;
    const pickedCount = tier.choices.filter((c) => selected.has(c.id)).length;
    if (pickedCount === 1) dualSlots += 1;
  }
  return rankPicks + Math.min(seasonPts, dualSlots);
}

export function selectRulerTrait(state, traitId) {
  if (!state.rulerTraits) state.rulerTraits = emptyRulerTraits();
  const trait = traitById(traitId);
  if (!trait) return { ok: false, error: '없는 특성이다.' };
  if ((state.rank || 0) < trait.rank) {
    return { ok: false, error: trait.rankName + ' 관직에 올라야 고를 수 있다.' };
  }
  if (state.rulerTraits.selected.includes(traitId)) {
    return { ok: false, error: '이미 선택한 특성이다.' };
  }
  const tier = TRAIT_TIERS.find((t) => t.tier === trait.tier);
  const alreadyInTier = tier.choices.some((c) =>
    state.rulerTraits.selected.includes(c.id));
  if (alreadyInTier) {
    if (availableSeasonTraitPoints(state) < 1) {
      return {
        ok: false,
        error: '이 단계에서 이미 특성을 골랐다. 시즌 특성 포인트 1점이 있으면 둘 다 열 수 있다.',
      };
    }
    state.rulerTraits.spentSeasonPoints += 1;
    state.rulerTraits.selected.push(traitId);
    return { ok: true, trait, usedSeasonPoint: true };
  }
  state.rulerTraits.selected.push(traitId);
  return { ok: true, trait, usedSeasonPoint: false };
}

export function awardSeasonTraitPoints(state, amount) {
  if (!state.rulerTraits) state.rulerTraits = emptyRulerTraits();
  const gain = Math.max(0, Math.floor(Number(amount) || 0));
  if (gain <= 0) return 0;
  state.rulerTraits.seasonPoints += gain;
  return gain;
}

export function traitEffects(state) {
  const allSelected = (state && state.rulerTraits && state.rulerTraits.selected) || [];
  // 특성은 계정에 계승되지만, 새 판에서는 해당 관직에 다시 올라야 활성화된다.
  // 선택 화면의 잠금 표시와 실제 효과가 어긋나지 않게 여기서 걸러낸다.
  const rank = (state && state.rank) || 0;
  const selected = allSelected.filter((id) => {
    const trait = traitById(id);
    return trait && rank >= trait.rank;
  });
  const totals = {
    recruitDiscount: 0,
    queueBonus: 0,
    poolRegenBonus: 0,
    marchSpeedBonus: 0,
    grainDiscount: 0,
    defensePowerBonus: 0,
    attackPowerBonus: 0,
    warGoldBonus: 0,
    fameBonus: 0,
    unitCapBonus: 0,
    troopCapBonus: 0,
    accrualBonus: 0,
    conditionBonus: 0,
    enhanceDiscount: 0,
  };
  for (const id of selected) {
    const trait = traitById(id);
    if (!trait) continue;
    for (const [k, v] of Object.entries(trait.effects || {})) {
      if (typeof totals[k] === 'number') totals[k] += v;
    }
  }
  return {
    selectedCount: allSelected.length,
    activeCount: selected.length,
    recruitDiscount: Math.min(0.45, totals.recruitDiscount),
    queueMultiplier: 1 + totals.queueBonus,
    poolRegenMultiplier: 1 + totals.poolRegenBonus,
    marchSpeedMultiplier: 1 + totals.marchSpeedBonus,
    grainDiscount: Math.min(0.5, totals.grainDiscount),
    defensePowerMultiplier: 1 + totals.defensePowerBonus,
    attackPowerMultiplier: 1 + totals.attackPowerBonus,
    warGoldMultiplier: 1 + totals.warGoldBonus,
    fameMultiplier: 1 + totals.fameBonus,
    unitCapBonus: totals.unitCapBonus,
    troopCapBonus: totals.troopCapBonus,
    accrualMultiplier: 1 + totals.accrualBonus,
    conditionMultiplier: 1 + totals.conditionBonus,
    enhanceDiscount: Math.min(0.4, totals.enhanceDiscount),
  };
}
