// 신규 기능 UI 렌더러 모듈 (6-2 군주 특성, 6-3 지형·외교·야습/기습,
// 6-4 7일 출석·주간 리더보드·친구 코드 공유).
// ui.js 비대화를 막기 위해 독립 모듈로 분리했다.
import { escapeHtml, fmt } from './ui-helpers.js';
import {
  availableSeasonTraitPoints, TRAIT_TIERS,
} from './traits.js';
import {
  activePactWith, AMBUSH_GOLD, AMBUSH_GRAIN, ambushPowerMultiplier,
  betrayalWaitTicks, BETRAY_FAME_PENALTY, BETRAY_SPOILS_GOLD, castleTerrain,
  diplomacySummonWaitMs, NIGHT_RAID_GRAIN, REJECT_FAME_BONUS,
  tacticCooldownRemaining,
} from './strategy.js';
import {
  CHECKIN_REWARDS, checkinStatus, exportFriendSnapshot, weeklyLeaderboard,
} from './retention.js';
import { FACTION_INFO, FACTIONS, factionName } from './war-config.js';
import {
  adRewardStatus, GEM_PACKS, SHOP_ITEMS,
} from './monetization.js';
import { multiplayerStatus } from './multiplayer.js';
import { TICK_SECONDS } from './war.js';

// ---------- 6-2: 군주 특성 카드 ----------

export function traitsCardHtml(state) {
  const rank = state.rank || 0;
  const selected = new Set((state.rulerTraits && state.rulerTraits.selected) || []);
  const seasonPts = availableSeasonTraitPoints(state);
  const rows = TRAIT_TIERS.map((tier) => {
    const unlocked = rank >= tier.rank;
    const pickedInTier = tier.choices.filter((c) => selected.has(c.id)).length;
    const btns = tier.choices.map((c) => {
      const isSelected = selected.has(c.id);
      const needsSeasonPt = !isSelected && pickedInTier >= 1;
      const disabled = !unlocked || isSelected || (needsSeasonPt && seasonPts < 1);
      const tag = isSelected && !unlocked
        ? '계승됨 · ' + tier.rankName + ' 도달 시 활성'
        : isSelected
          ? '선택됨 ✓'
          : !unlocked
          ? tier.rankName + ' 해금'
          : needsSeasonPt
            ? (seasonPts > 0 ? '시즌 포인트 1점으로 추가 해금' : '시즌 포인트 필요')
            : '선택 가능';
      return '<button class="trait-choice' +
        (isSelected ? ' selected' : '') +
        (!unlocked ? ' locked' : '') +
        '" data-action="select-trait" data-trait="' + c.id + '"' +
        (disabled ? ' disabled' : '') + '>' +
        '<span class="trait-name">' + c.icon + ' ' + c.name + '</span>' +
        '<span class="btn-sub">' + c.desc + '</span>' +
        '<span class="trait-tag">' + tag + '</span></button>';
    }).join('');
    return '<div class="trait-tier' + (unlocked ? '' : ' locked') + '">' +
      '<div class="trait-tier-head"><strong>' + tier.tier + '단계 · ' +
      tier.rankName + '</strong>' +
      '<span class="muted">' + (unlocked
        ? (pickedInTier === 2 ? '양쪽 모두 해금' : pickedInTier === 1 ? '1개 선택 완료' : '2개 중 1개 선택')
        : pickedInTier > 0 ? '계승 특성 대기 · 관직 도달 시 활성' : '관직 미도달') + '</span></div>' +
      '<div class="trait-pair">' + btns + '</div></div>';
  }).join('');
  return '<section class="card traits-card">' +
    '<div class="card-head"><span class="card-icon">🌟</span><h2>군주 특성</h2>' +
    '<span class="pool-chip">시즌 포인트 ' + seasonPts + '점</span></div>' +
    '<p class="muted">관직에 오를 때마다 2개 중 1개를 고릅니다. 시즌 목표 3개 이상 ' +
    '달성 시 얻는 시즌 특성 포인트로 반대편 특성까지 함께 열 수 있습니다. ' +
    '새 판에서는 선택이 계승되지만 해당 관직에 다시 올라야 효과가 켜집니다.</p>' +
    rows + '</section>';
}

// ---------- 6-3: 성 지형·외교 30초 카드·야습/기습 ----------

export function castleTerrainLineHtml(castleId) {
  const t = castleTerrain(castleId);
  return '<p class="terrain-line">' + t.icon + ' <strong>지형: ' + t.name +
    '</strong> · <span class="muted">' + t.desc + '</span></p>';
}

export function diplomacyOfferBannerHtml(state, now) {
  const offer = state.war && state.war.diplomacy && state.war.diplomacy.offer;
  if (!offer || now >= offer.expiresAt) return '';
  const remainSec = Math.max(1, Math.ceil((offer.expiresAt - now) / 1000));
  const info = FACTION_INFO[offer.faction];
  const isAlly = offer.kind === 'ally';
  return '<section class="card diplomacy-offer-card">' +
    '<div class="dip-offer-head">' +
    '<span class="legend-dot" style="background:' + info.color + '">' + info.flag + '</span>' +
    '<strong>' + (isAlly ? '🤝 동맹 제안' : '🕊 휴전 제안') + ' · ' + info.name + '군</strong>' +
    '<span class="dip-timer" id="dip-remain">' + remainSec + '초</span></div>' +
    '<p class="muted dip-offer-desc">' + (isAlly
      ? '7분 30초간 불가침 + 제3세력 공격 전투력 +6%'
      : '5분간 불가침 + 화친 예물 금 +' + fmt(offer.goldBonus)) +
    ' (거절 시 명성 +' + REJECT_FAME_BONUS + ')</p>' +
    '<div class="dip-offer-actions">' +
    '<button class="primary" data-action="diplomacy-respond" data-decision="accept">수락</button>' +
    '<button data-action="diplomacy-respond" data-decision="reject">거절 (+명성)</button>' +
    '</div></section>';
}

export function diplomacySheetHtml(state, data, now) {
  const tick = (state.war && state.war.tickCount) || 0;
  const rows = FACTIONS.filter((f) => f !== state.playerFaction).map((f) => {
    const info = FACTION_INFO[f];
    const fallen = state.war.fallenFactions && state.war.fallenFactions[f];
    const pact = activePactWith(state, f);
    const remainSec = pact ? Math.max(0, (pact.untilTick - tick) * TICK_SECONDS) : 0;
    const waitTicks = pact ? betrayalWaitTicks(state, f) : 0;
    const netGold = BETRAY_SPOILS_GOLD - Math.min(state.gold, pact ? pact.goldBonus || 0 : 0);
    return '<div class="dip-row">' +
      '<span class="legend-dot" style="background:' + info.color + '">' + info.flag + '</span>' +
      '<div class="dip-main"><strong>' + info.name + '군 · ' + info.leader + '</strong>' +
      '<span class="muted">' + (fallen ? '멸망'
        : pact ? (pact.status === 'ally' ? '🤝 동맹 중' : '🕊 휴전 중') + ' · ' +
          Math.ceil(remainSec / 60) + '분 ' + (remainSec % 60) + '초 남음'
        : '적대 중') + '</span></div>' +
      (pact
        ? '<button class="danger dip-betray-btn" data-action="diplomacy-betray" data-faction="' +
          f + '"' + (waitTicks > 0 ? ' disabled' : '') + '>배신<span class="btn-sub">' +
          (waitTicks > 0
            ? '협정 유지 ' + (waitTicks * TICK_SECONDS) + '초 뒤 가능'
            : '금 ' + (netGold >= 0 ? '+' : '') + fmt(netGold) +
              (pact.goldBonus ? ' (예물 반환 포함)' : '') +
              ' · 명성-' + BETRAY_FAME_PENALTY) + '</span></button>'
        : '') +
      '</div>';
  }).join('');
  return '<h2>🕊 외교 · 협정</h2>' +
    '<p class="muted">6분마다 적 세력 사신이 30초 제한 휴전·동맹 제안을 보냅니다. ' +
    '협정 중에는 상대가 우리 성을 공격하지 않으며, 협정을 맺은 지 2분이 지나면 ' +
    '기습 배신으로 금과 사기를 얻을 수 있습니다. 받은 예물은 배신 때 반환합니다.</p>' +
    diplomacyOfferBannerHtml(state, now) +
    (!state.war.diplomacy || !state.war.diplomacy.offer
      ? (() => {
          const waitMs = diplomacySummonWaitMs(state, now);
          return '<button class="primary" data-action="diplomacy-summon"' +
            (waitMs > 0 ? ' disabled' : '') + '>📜 외교 사신 불러오기' +
            '<span class="btn-sub">' + (waitMs > 0
              ? '다음 사신까지 ' + Math.ceil(waitMs / 60000) +
                '분 · 소환도 6분 간격'
              : '지금 부를 수 있다 · 이후 6분 간격') + '</span></button>';
        })()
      : '') +
    '<div class="dip-list">' + rows + '</div>';
}

export function battleTacticsHtml(state, castleId, playerEngaged, hasEnemy, side) {
  if (!playerEngaged) return '';
  const cd = tacticCooldownRemaining(state, castleId);
  const ambushActive = ambushPowerMultiplier(state, castleId) > 1;
  const ambushRemain = ambushActive && state.war.tactics
    ? Math.max(0, ((state.war.tactics.ambushBuffs[castleId] || 0) -
        state.war.tickCount) * TICK_SECONDS) : 0;
  const attacking = side === 'attack';
  const defending = side === 'defense';
  const cdText = '공유 쿨다운 ' + (cd * TICK_SECONDS) + '초 남음';
  return '<div class="tactics-row">' +
    '<button class="tactic-btn" data-action="battle-tactic" data-tactic="night-raid" ' +
    'data-castle="' + castleId + '"' +
    (cd > 0 || !attacking || !hasEnemy || state.grain < NIGHT_RAID_GRAIN
      ? ' disabled' : '') +
    '>🌙 야습 (공격 전용)' +
    '<span class="btn-sub">' + (!attacking ? '공격 중일 때만 · 수비는 기습 매복'
      : !hasEnemy ? '칠 적 병력이 없음'
      : cd > 0 ? cdText
      : state.grain < NIGHT_RAID_GRAIN
        ? '군량 ' + fmt(Math.ceil(NIGHT_RAID_GRAIN - state.grain)) + ' 부족'
        : '군량 ' + NIGHT_RAID_GRAIN + ' · 적 수비 즉시 타격 6%(발각 시 2%) · 쿨다운 2분') +
    '</span></button>' +
    '<button class="tactic-btn' + (ambushActive ? ' active' : '') +
    '" data-action="battle-tactic" data-tactic="ambush" ' +
    'data-castle="' + castleId + '"' +
    (cd > 0 || !defending || !hasEnemy || state.gold < AMBUSH_GOLD ||
      state.grain < AMBUSH_GRAIN ? ' disabled' : '') +
    '>⚡ 기습 매복 (수비 전용)' +
    '<span class="btn-sub">' + (ambushActive
      ? '발동 중 · 수비 전투력 +15% · ' + ambushRemain + '초 남음'
      : !defending ? '수비 중일 때만 · 공격은 야습'
      : !hasEnemy ? '성문 앞 적 공격군이 없음'
      : cd > 0 ? cdText
      : state.gold < AMBUSH_GOLD
        ? '금 ' + fmt(Math.ceil(AMBUSH_GOLD - state.gold)) + ' 부족'
        : state.grain < AMBUSH_GRAIN
          ? '군량 ' + fmt(Math.ceil(AMBUSH_GRAIN - state.grain)) + ' 부족'
          : '금 ' + AMBUSH_GOLD + '·군량 ' + AMBUSH_GRAIN +
            ' · 30초 수비 전투력 +15% · 쿨다운 2분') +
    '</span></button></div>' +
    '<p class="tactics-note">야습과 기습 매복은 성별 쿨다운 2분을 공유합니다. ' +
    '협정 세력 부대는 전술 대상에서 제외됩니다.</p>';
}

// ---------- 6-4: 7일 출석·주간 리더보드·친구 코드 ----------

export function checkinSheetHtml(state, now) {
  const status = checkinStatus(state, now);
  const cells = CHECKIN_REWARDS.map((r) => {
    const done = status.claimedToday
      ? r.day <= status.currentStreak
      : r.day < status.nextDay;
    const isToday = !status.claimedToday && r.day === status.nextDay;
    const bonusText = r.bonus === 'equipment' ? ' + 장비'
      : r.bonus === 'general-copy' ? ' + 장수 복사본' : '';
    return '<div class="checkin-cell' +
      (done ? ' done' : '') + (isToday ? ' today' : '') + '">' +
      '<span class="checkin-day">' + r.icon + ' ' + r.label + '</span>' +
      '<strong>금 ' + fmt(r.gold) + '</strong>' +
      '<span class="muted">군량 ' + fmt(r.grain) + ' · 명성 ' + fmt(r.fame) +
      ' · 보석 ' + fmt(r.gems || 0) + bonusText + '</span>' +
      (done ? '<span class="checkin-mark">완료 ✓</span>' : '') +
      '</div>';
  }).join('');
  return '<h2>📅 7일 연속 접속 보상</h2>' +
    '<p class="muted">매일 접속해 출석 보상을 받으세요. 보석도 함께 드립니다. 5일차에는 장비, ' +
    '7일차에는 자기 세력 장수 복사본을 추가로 드립니다. (누적 ' +
    fmt(status.totalClaims) + '회 출석)</p>' +
    '<div class="checkin-grid">' + cells + '</div>' +
    '<button class="primary" data-action="claim-checkin"' +
    (status.canClaim ? '' : ' disabled') + '>' +
    (status.canClaim
      ? '🎁 ' + status.nextDay + '일차 출석 보상 받기'
      : '✓ 오늘 출석 완료 · 내일 다시 받기') + '</button>';
}

export function leaderboardCardHtml(state, now, data) {
  const board = weeklyLeaderboard(state, now, null, data);
  const visible = board.entries.slice(0, 10);
  const player = board.entries.find((entry) => entry.isPlayer);
  if (player && player.position > 10) visible.push(player);
  const rows = visible.map((entry) => {
    const info = FACTION_INFO[entry.faction] || { color: '#777', flag: '?' };
    const medal = entry.position === 1 ? '🥇'
      : entry.position === 2 ? '🥈' : entry.position === 3 ? '🥉' : entry.position;
    const detail = entry.isPlayer ? '나'
      : entry.isAi
        ? 'AI · ' + entry.personalityIcon + ' ' + entry.personalityName
        : '로컬';
    return '<tr class="' + (entry.isPlayer ? 'me' : '') + '">' +
      '<td>' + medal + '</td>' +
      '<td><span class="legend-dot" style="background:' + info.color + '">' +
      info.flag + '</span> ' + escapeHtml(entry.name) +
      ' <span class="muted">' + detail + '</span></td>' +
      '<td>' + entry.castles + '성</td>' +
      '<td>' + fmt(entry.score) + '</td></tr>';
  }).join('');
  return '<section class="card">' +
    '<div class="card-head"><span class="card-icon">🏅</span><h2>주간 리더보드</h2>' +
    '<span class="muted">' + board.week + ' · 내 순위 ' + board.myPosition + '위</span></div>' +
    '<p class="muted">실제 AI 유저 40명과 함께 이번 주 파견·증원·철수·점령·방어·격파 기록으로 순위를 매깁니다.</p>' +
    '<table class="rank-table"><thead><tr><th>순위</th><th>참가자</th><th>세력 성</th><th>점수</th></tr></thead>' +
    '<tbody>' + rows + '</tbody></table></section>';
}

export function friendShareSheetHtml(state, data, now, friendSnapshot) {
  const myCode = exportFriendSnapshot(state, data, now);
  const friendCard = friendSnapshot
    ? '<section class="card friend-snapshot-card">' +
      '<div class="card-head"><span class="legend-dot" style="background:' +
      FACTION_INFO[friendSnapshot.faction].color + '">' +
      FACTION_INFO[friendSnapshot.faction].flag + '</span>' +
      '<h2>' + escapeHtml(friendSnapshot.name) + ' (' + friendSnapshot.factionName + '군)</h2>' +
      '<span class="pool-chip">' + friendSnapshot.rankName + '</span></div>' +
      '<div class="troop-status-grid">' +
      '<span>보유 성<strong>' + friendSnapshot.castles + '/43</strong></span>' +
      '<span>장수단<strong>' + friendSnapshot.generals + '명</strong></span>' +
      '<span>점령<strong>' + fmt(friendSnapshot.captures) + '회</strong></span>' +
      '<span>명성<strong>' + fmt(friendSnapshot.fame) + '</strong></span>' +
      '<span>주간점수<strong>' + fmt(friendSnapshot.weeklyScore) + '</strong></span>' +
      '</div>' +
      '<p class="muted">시즌 ' + friendSnapshot.season + ' · 연승 ' +
      friendSnapshot.winStreak + ' · 군주 특성 ' + friendSnapshot.traitCount +
      '개 해금 (읽기 전용 스냅샷)</p></section>'
    : '';
  return '<h2>🤝 친구 코드 공유</h2>' +
    '<p class="muted">내 세이브 스냅샷을 읽기 전용 코드로 공유하거나, 친구 코드를 붙여넣어 ' +
    '전적과 군주 현황을 구경할 수 있습니다. 내 진행에는 영향을 주지 않습니다.</p>' +
    '<h3>내 친구 코드</h3>' +
    '<textarea id="friend-my-code" readonly rows="3">' + escapeHtml(myCode) + '</textarea>' +
    '<button class="primary" data-action="copy-friend-code">📋 내 친구 코드 복사</button>' +
    '<h3>친구 군주 보기</h3>' +
    '<textarea id="friend-input-code" rows="2" placeholder="MUG1-... 친구 코드를 붙여넣으세요"></textarea>' +
    '<button data-action="inspect-friend-code">🔍 친구 현황 보기</button>' +
    friendCard;
}

// ---------- 수익화 준비: 상점·보석·광고 보상 ----------

export function shopSheetHtml(state, now) {
  const ad = adRewardStatus(state, now);
  const mp = multiplayerStatus(state);
  const packRows = GEM_PACKS.map((pack) =>
    '<div class="shop-row"><div class="shop-main"><strong>💎 ' + pack.name +
    '</strong><span class="muted">보석 ' + fmt(pack.gems) + '개 · ' +
    pack.priceLabel + '</span></div>' +
    '<button data-action="buy-gem-pack" data-id="' + pack.id +
    '">결제 준비 중</button></div>').join('');
  const itemRows = SHOP_ITEMS.map((item) => {
    const lack = item.gemCost - (state.gems || 0);
    return '<div class="shop-row"><div class="shop-main"><strong>' +
      item.icon + ' ' + item.name + '</strong>' +
      '<span class="muted">' + item.desc + '</span></div>' +
      '<button class="primary shop-buy-btn" data-action="buy-shop-item" ' +
      'data-id="' + item.id + '"' + (lack > 0 ? ' disabled' : '') +
      '>💎 ' + fmt(item.gemCost) +
      '<span class="btn-sub">' + (lack > 0
        ? '보석 ' + fmt(lack) + ' 부족' : '보석으로 구매') +
      '</span></button></div>';
  }).join('');
  return '<h2>🛒 상점 · 보석</h2>' +
    '<p class="muted">보석은 뽑기에서 금 대신 쓰고 상점 물품을 사는 ' +
    '프리미엄 재화입니다. 업적·시즌·출석·주간 이벤트와 광고 보상으로 ' +
    '모을 수 있습니다.</p>' +
    '<p class="shop-balance">보유 보석 <strong>💎 ' + fmt(state.gems || 0) +
    '</strong> · 보유 금 <strong>' + fmt(state.gold) + '</strong></p>' +
    '<section class="card shop-card"><div class="card-head">' +
    '<span class="card-icon">📺</span><h2>광고 보상</h2>' +
    '<span class="muted">오늘 ' + ad.used + '/' +
    (ad.used + ad.remaining) + '회</span></div>' +
    '<p class="muted">실제 광고 연결 전이라 지금은 바로 지급됩니다. ' +
    '하루 ' + (ad.used + ad.remaining) + '회까지, 한 번에 보석 ' +
    ad.rewardGems + '개를 받습니다.</p>' +
    '<button class="primary" data-action="claim-ad-reward"' +
    (ad.canClaim ? '' : ' disabled') + '>' +
    (ad.canClaim
      ? '📺 광고 보상 받기 · 보석 +' + ad.rewardGems
      : '✓ 오늘 광고 보상 완료 · 내일 다시') + '</button></section>' +
    '<section class="card shop-card"><div class="card-head">' +
    '<span class="card-icon">💎</span><h2>보석 구매</h2>' +
    '<span class="muted">결제 연결 준비 중</span></div>' +
    '<p class="muted">실제 결제는 아직 연결되지 않았습니다. ' +
    '준비되면 여기서 보석을 살 수 있습니다.</p>' + packRows + '</section>' +
    '<section class="card shop-card"><div class="card-head">' +
    '<span class="card-icon">🎁</span><h2>보석 상점</h2></div>' +
    itemRows + '</section>' +
    '<p class="muted">멀티플레이: ' + mp.label +
    '. 연결 전에는 로컬 싱글로 그대로 플레이할 수 있습니다.</p>';
}
