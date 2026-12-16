// 수익화 준비 구조: 프리미엄 재화(보석) 분리, 상점, 광고 보상 흐름.
// 실제 결제·광고 SDK는 연결하지 않는다. 보석은 업적·시즌·출석·임무와
// 광고 보상 자리에서 얻을 수 있고, 뽑기에서 금 대신 쓸 수 있다.
// 금 경제(징병·등용·강화)는 그대로 두고 보석은 뽑기·상점 전용으로 둔다.
import { effectiveNow, todayKey } from './missions.js';

// 보석 1개 = 금 100 상당으로 뽑기 가격을 맞춘다.
export const GEM_GOLD_VALUE = 100;
export const EQUIPMENT_GACHA_GEM_COST = 8;
export const EQUIPMENT_GACHA_GEM_TEN_COST = 72;
export const GENERAL_GACHA_GEM_COST = 10;
export const GENERAL_GACHA_GEM_TEN_COST = 90;
// 새 게임과 옛 세이브 마이그레이션 때 한 번 주는 시작 보석.
export const STARTING_GEMS = 30;

// 광고 보상 자리: 실제 광고를 연결하기 전에는 하루 횟수 제한 안에서
// 바로 지급해 보상 흐름(횟수·초기화·지급)을 먼저 검증한다.
export const AD_REWARD_GEMS = 3;
export const AD_REWARD_DAILY_LIMIT = 3;

// 결제 상품 자리. 실제 결제가 연결되기 전에는 구매할 수 없고
// 화면에 '결제 연결 준비 중'으로 표시한다.
export const GEM_PACKS = [
  { id: 'gems-small', name: '보석 주머니', gems: 60, priceLabel: '가격 준비 중' },
  { id: 'gems-medium', name: '보석 상자', gems: 330, priceLabel: '가격 준비 중' },
  { id: 'gems-large', name: '보석 궤짝', gems: 720, priceLabel: '가격 준비 중' },
];

// 보석으로 사는 상점 물품. 금·군량으로 바꿔 쓰는 소모품만 둔다.
export const SHOP_ITEMS = [
  {
    id: 'gold-box', name: '금 상자', icon: '🪙', gemCost: 10,
    reward: { gold: 1200 }, desc: '금 +1,200',
  },
  {
    id: 'grain-cart', name: '군량 수레', icon: '🌾', gemCost: 8,
    reward: { grain: 1500 }, desc: '군량 +1,500',
  },
  {
    id: 'war-chest', name: '군자금 궤짝', icon: '🎁', gemCost: 25,
    reward: { gold: 3000, grain: 2000 }, desc: '금 +3,000 · 군량 +2,000',
  },
];

export function emptyMonetization() {
  return {
    adRewardDate: '', // YYYY-MM-DD, 날짜가 바뀌면 횟수 초기화
    adRewardCount: 0,
    shopPurchases: 0,
  };
}

export function normalizeMonetization(raw) {
  const base = emptyMonetization();
  if (!raw || typeof raw !== 'object') return base;
  base.adRewardDate = typeof raw.adRewardDate === 'string' ? raw.adRewardDate : '';
  base.adRewardCount = Math.max(0, Math.min(AD_REWARD_DAILY_LIMIT,
    Math.floor(Number(raw.adRewardCount) || 0)));
  base.shopPurchases = Math.max(0, Math.floor(Number(raw.shopPurchases) || 0));
  return base;
}

export function ensureMonetization(state) {
  if (!state.monetization || typeof state.monetization !== 'object') {
    state.monetization = emptyMonetization();
  }
  if (typeof state.gems !== 'number' || !Number.isFinite(state.gems)) {
    state.gems = 0;
  }
  return state.monetization;
}

export function adRewardStatus(state, now) {
  const monetization = ensureMonetization(state);
  const today = todayKey(effectiveNow(state, now || Date.now()));
  const used = monetization.adRewardDate === today
    ? monetization.adRewardCount : 0;
  return {
    today,
    used,
    remaining: Math.max(0, AD_REWARD_DAILY_LIMIT - used),
    canClaim: used < AD_REWARD_DAILY_LIMIT,
    rewardGems: AD_REWARD_GEMS,
  };
}

// 광고 보상 수령. 실제 광고 SDK를 붙이면 이 함수는 광고 시청 완료
// 콜백에서만 호출하게 바꾸면 된다. 지금은 횟수 제한만으로 지급한다.
export function claimAdReward(state, now) {
  const monetization = ensureMonetization(state);
  const status = adRewardStatus(state, now);
  if (!status.canClaim) {
    return { ok: false, error: '오늘 광고 보상을 모두 받았다. 내일 다시 오자.' };
  }
  monetization.adRewardDate = status.today;
  monetization.adRewardCount = status.used + 1;
  state.gems += AD_REWARD_GEMS;
  return {
    ok: true,
    gems: AD_REWARD_GEMS,
    remaining: AD_REWARD_DAILY_LIMIT - monetization.adRewardCount,
  };
}

export function buyShopItem(state, itemId) {
  const monetization = ensureMonetization(state);
  const item = SHOP_ITEMS.find((entry) => entry.id === itemId);
  if (!item) return { ok: false, error: '없는 상점 물품이다.' };
  if (state.gems < item.gemCost) {
    return {
      ok: false,
      error: '보석이 ' + Math.ceil(item.gemCost - state.gems) + ' 부족하다.',
    };
  }
  state.gems -= item.gemCost;
  if (item.reward.gold) state.gold += item.reward.gold;
  if (item.reward.grain) state.grain += item.reward.grain;
  monetization.shopPurchases += 1;
  return { ok: true, item, reward: Object.assign({}, item.reward) };
}

// 결제 상품은 아직 연결되지 않았다. 화면 버튼이 눌려도 재화가
// 늘지 않도록 명시적으로 거절한다.
export function buyGemPack(state, packId) {
  const pack = GEM_PACKS.find((entry) => entry.id === packId);
  if (!pack) return { ok: false, error: '없는 보석 상품이다.' };
  return {
    ok: false,
    error: '결제 연결 준비 중이다. 보석은 업적·시즌·출석·광고 보상으로 모을 수 있다.',
    pack,
  };
}
