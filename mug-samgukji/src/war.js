// 전국 지도·집결 공성전: 틱 결산, 파견, 점령, AI 세력원, 타겟, 채팅 대사.
// 격자 전투(siege.js)를 대체한다. 상태 객체의 war 부분과 자원 일부를 직접 갱신하고,
// 화면에 알릴 일은 events 배열로 돌려준다.
import { counterMultiplier } from './combat.js';
import { OFFLINE_CAP_SECONDS, troopCap } from './economy.js';

export const TICK_SECONDS = 5;
export const PLAYER_FACTION = 'wu';
export const FACTION_NAMES = { wei: '위', shu: '촉', wu: '오', warlord: '군웅' };
export const FACTIONS = ['wei', 'shu', 'wu', 'warlord'];

// 관직 8단계. fameCost는 해당 단계로 승급할 때 드는 명성.
export const RANKS = [
  { name: '종사', hanja: '從事', fameCost: 0, buff: 0, dispatchCap: 500, canSetTarget: false },
  { name: '주부', hanja: '主簿', fameCost: 200, buff: 0.03, dispatchCap: 700, canSetTarget: false },
  { name: '현령', hanja: '縣令', fameCost: 600, buff: 0.06, dispatchCap: 1000, canSetTarget: false },
  { name: '태수', hanja: '太守', fameCost: 1500, buff: 0.1, dispatchCap: 1400, canSetTarget: true },
  { name: '자사', hanja: '刺史', fameCost: 3500, buff: 0.15, dispatchCap: 1900, canSetTarget: true },
  { name: '도독', hanja: '都督', fameCost: 8000, buff: 0.21, dispatchCap: 2500, canSetTarget: true },
  { name: '대도독', hanja: '大都督', fameCost: 18000, buff: 0.28, dispatchCap: 3300, canSetTarget: true },
  { name: '주군', hanja: '主君', fameCost: 40000, buff: 0.36, dispatchCap: 4500, canSetTarget: true },
];

const DAMAGE_RATE = 0.06; // 집결 병력의 틱당 피해 비율
const GARRISON_DAMAGE_RATE = 0.05; // 성 수비대의 틱당 피해 비율
const WALL_FACTOR = 0.8; // 성벽 덕에 수비 측이 받는 피해 감소
const GARRISON_REGEN_RATE = 0.003; // 비전투 시 수비대 회복 (최대치 대비/틱)
const POOL_REGEN_RATE = 0.004; // AI 세력원 병력 풀 회복 (최대치 대비/틱)
const RETURN_RATE = 0.08; // 비전투 시 집결 방어군의 귀환 비율/틱
export const DISPATCH_GRAIN_PER_TROOP = 0.2; // 파견 군량 비용 (병력 1명당)

export function subjectParticle(name) {
  const last = String(name).charCodeAt(String(name).length - 1);
  if (last >= 0xac00 && last <= 0xd7a3) return (last - 0xac00) % 28 !== 0 ? '이' : '가';
  return '이(가)';
}

export function objectParticle(name) {
  const last = String(name).charCodeAt(String(name).length - 1);
  if (last >= 0xac00 && last <= 0xd7a3) return (last - 0xac00) % 28 !== 0 ? '을' : '를';
  return '을(를)';
}

export function topicParticle(name) {
  const last = String(name).charCodeAt(String(name).length - 1);
  if (last >= 0xac00 && last <= 0xd7a3) return (last - 0xac00) % 28 !== 0 ? '은' : '는';
  return '은(는)';
}

export function roParticle(name) {
  const last = String(name).charCodeAt(String(name).length - 1);
  if (last >= 0xac00 && last <= 0xd7a3) {
    const jong = (last - 0xac00) % 28;
    return (jong === 0 || jong === 8) ? '로' : '으로';
  }
  return '으로';
}

function fmt(n) {
  return Math.floor(n).toLocaleString('ko-KR');
}

export function createWarState(data, now) {
  const castles = {};
  for (const f of data.fortresses) {
    castles[f.id] = {
      owner: f.owner,
      garrison: f.garrisonMax,
      attackers: [],
      defenders: [],
    };
  }
  const members = {};
  for (const m of data.members) {
    members[m.id] = { pool: m.poolMax, nextDecisionTick: 6 + Math.floor(Math.random() * 18) };
  }
  const war = {
    castles,
    members,
    factionTargets: { wei: null, shu: null, wu: null, warlord: null },
    lastTickAt: now,
    tickCount: 0,
    warLog: ['천하가 네 세력으로 갈라져 있다. 지도를 보고 병력을 보낼 성을 정하자.'],
    chatLog: [],
    unified: false,
  };
  return war;
}

// 세이브에서 읽은 war 상태를 검증·보정한다. 형식이 깨졌으면 새로 만든다.
export function normalizeWar(raw, data, now) {
  if (!raw || typeof raw !== 'object' || !raw.castles || typeof raw.castles !== 'object') {
    return createWarState(data, now);
  }
  const war = createWarState(data, now);
  for (const f of data.fortresses) {
    const c = raw.castles[f.id];
    if (!c || typeof c !== 'object') continue;
    const clean = (list) => (Array.isArray(list) ? list : [])
      .filter((x) => x && typeof x.troops === 'number' && x.troops > 0 && FACTIONS.includes(x.faction))
      .map((x) => ({
        memberId: String(x.memberId || 'unknown'),
        name: String(x.name || '무명 부대'),
        faction: x.faction,
        troops: Math.floor(x.troops),
        troopType: String(x.troopType || 'infantry'),
        buff: typeof x.buff === 'number' && Number.isFinite(x.buff) ? x.buff : 0,
      }));
    war.castles[f.id] = {
      owner: FACTIONS.includes(c.owner) ? c.owner : f.owner,
      garrison: Math.max(0, Math.min(f.garrisonMax,
        typeof c.garrison === 'number' && Number.isFinite(c.garrison) ? Math.floor(c.garrison) : f.garrisonMax)),
      attackers: clean(c.attackers),
      defenders: clean(c.defenders),
    };
  }
  for (const m of data.members) {
    const saved = raw.members && raw.members[m.id];
    if (saved && typeof saved.pool === 'number' && Number.isFinite(saved.pool)) {
      war.members[m.id] = {
        pool: Math.max(0, Math.min(m.poolMax, Math.floor(saved.pool))),
        nextDecisionTick: Math.max(0, Math.floor(saved.nextDecisionTick || 0)),
      };
    }
  }
  for (const faction of FACTIONS) {
    const target = raw.factionTargets && raw.factionTargets[faction];
    war.factionTargets[faction] =
      typeof target === 'string' && war.castles[target] ? target : null;
  }
  war.lastTickAt = typeof raw.lastTickAt === 'number' && Number.isFinite(raw.lastTickAt)
    ? raw.lastTickAt : now;
  war.tickCount = Math.max(0, Math.floor(raw.tickCount || 0));
  war.warLog = Array.isArray(raw.warLog) ? raw.warLog.slice(-40).map(String) : war.warLog;
  war.chatLog = Array.isArray(raw.chatLog)
    ? raw.chatLog.slice(-30).filter((x) => x && x.text)
      .map((x) => ({ who: String(x.who || ''), text: String(x.text) }))
    : [];
  war.unified = Boolean(raw.unified);
  return war;
}

export function castleTotals(castle) {
  const attack = castle.attackers.reduce((sum, c) => sum + c.troops, 0);
  const defense = castle.garrison + castle.defenders.reduce((sum, c) => sum + c.troops, 0);
  return { attack, defense };
}

export function playerContingent(castle) {
  return castle.attackers.concat(castle.defenders).find((c) => c.memberId === 'player') || null;
}

export function ownedCastleIds(state, data, faction) {
  return data.fortresses.filter((f) => state.war.castles[f.id].owner === faction).map((f) => f.id);
}

// 파견 가능한 성: 아군 성 + 아군 성과 인접한 성. 전 성을 잃었으면 재기 거점 2곳.
export function reachableCastleIds(state, data, faction) {
  const owned = ownedCastleIds(state, data, faction);
  if (owned.length === 0) {
    return faction === PLAYER_FACTION ? ['geon-eop', 'hapbi'] : [];
  }
  const reachable = new Set(owned);
  for (const id of owned) {
    const fortress = data.fortresses.find((f) => f.id === id);
    for (const neighbor of fortress.neighbors) reachable.add(neighbor);
  }
  return Array.from(reachable);
}

function pushLog(state, events, text, major) {
  state.war.warLog.push(text);
  if (state.war.warLog.length > 40) state.war.warLog = state.war.warLog.slice(-40);
  events.push({ type: 'log', text, major: Boolean(major) });
}

function pushChat(state, events, who, text) {
  state.war.chatLog.push({ who, text });
  if (state.war.chatLog.length > 30) state.war.chatLog = state.war.chatLog.slice(-30);
  events.push({ type: 'chat', who, text });
}

function memberById(data, id) {
  return data.members.find((m) => m.id === id) || null;
}

function leaderOf(data, faction) {
  return data.members.find((m) => m.faction === faction && m.leader) || null;
}

function addContingent(list, contingent) {
  const existing = list.find((c) => c.memberId === contingent.memberId);
  if (existing) {
    existing.troops += contingent.troops;
    existing.buff = Math.max(existing.buff, contingent.buff);
  } else {
    list.push(contingent);
  }
}

// ---------- 플레이어 행동 ----------

export function playerBuff(state, effectiveLeadership) {
  return RANKS[state.rank].buff + effectiveLeadership / 500;
}

export function dispatchPlayer(state, data, castleId, amount, buff) {
  const fortress = data.fortresses.find((f) => f.id === castleId);
  const castle = state.war.castles[castleId];
  if (!fortress || !castle) return { ok: false, error: '없는 성이다.' };
  if (!reachableCastleIds(state, data, PLAYER_FACTION).includes(castleId)) {
    return {
      ok: false,
      error: fortress.name + topicParticle(fortress.name) +
        ' 아군 성과 붙어 있지 않아 병력을 보낼 수 없다.',
    };
  }
  const cap = RANKS[state.rank].dispatchCap;
  const already = playerContingent(castle);
  const room = cap - (already ? already.troops : 0);
  const troops = Math.min(Math.floor(amount), state.troops, room);
  if (troops < 1) {
    return {
      ok: false,
      error: room < 1
        ? RANKS[state.rank].name + ' 관직으로는 이 성에 ' + fmt(cap) + '명까지만 보낼 수 있다.'
        : '보낼 병력이 없다. 영지에서 징병하자.',
    };
  }
  const grainCost = Math.ceil(troops * DISPATCH_GRAIN_PER_TROOP);
  if (state.grain < grainCost) {
    return { ok: false, error: '군량이 ' + fmt(grainCost - state.grain) + ' 부족하다.' };
  }
  state.troops -= troops;
  state.grain -= grainCost;
  const defending = castle.owner === PLAYER_FACTION;
  const general = data.generals.find((g) => g.id === state.general.id);
  addContingent(defending ? castle.defenders : castle.attackers, {
    memberId: 'player',
    name: (general ? general.name : '태사자') + ' 부대',
    faction: PLAYER_FACTION,
    troops,
    troopType: state.general.troopType,
    buff,
  });
  const events = [];
  pushLog(state, events, defending
    ? '내 병력 ' + fmt(troops) + '명이 ' + fortress.name + ' 성벽 위에 올랐다. 성을 지키는 눈빛이 단단해진다.'
    : '내 병력 ' + fmt(troops) + '명이 ' + fortress.name + ' 성문 앞에 진을 쳤다. 북소리가 낮게 울린다.');
  return { ok: true, troops, grainCost, events };
}

export function withdrawPlayer(state, data, castleId) {
  const fortress = data.fortresses.find((f) => f.id === castleId);
  const castle = state.war.castles[castleId];
  if (!fortress || !castle) return { ok: false, error: '없는 성이다.' };
  let returned = 0;
  for (const listName of ['attackers', 'defenders']) {
    const index = castle[listName].findIndex((c) => c.memberId === 'player');
    if (index >= 0) {
      returned += castle[listName][index].troops;
      castle[listName].splice(index, 1);
    }
  }
  if (returned < 1) return { ok: false, error: '이 성에 내 병력이 없다.' };
  const room = Math.max(0, troopCap(state) - state.troops);
  const kept = Math.min(returned, room);
  state.troops += kept;
  const events = [];
  pushLog(state, events, fortress.name + '에서 병력 ' + fmt(returned) + '명을 거둬들였다.' +
    (kept < returned ? ' 영지가 좁아 ' + fmt(returned - kept) + '명은 흩어졌다.' : ''));
  return { ok: true, returned, events };
}

export function setFactionTarget(state, data, castleId) {
  const rank = RANKS[state.rank];
  if (!rank.canSetTarget) {
    return { ok: false, error: '세력 타겟은 태수 관직부터 지정할 수 있다. 지금은 주군의 지시를 따르자.' };
  }
  const fortress = data.fortresses.find((f) => f.id === castleId);
  const castle = state.war.castles[castleId];
  if (!fortress || !castle) return { ok: false, error: '없는 성이다.' };
  if (castle.owner === PLAYER_FACTION) return { ok: false, error: '이미 우리 성이다.' };
  state.war.factionTargets[PLAYER_FACTION] = castleId;
  const events = [];
  pushChat(state, events, '나 (' + rank.name + ')',
    '다음 타겟은 ' + fortress.name + '이다. 병력을 모아라.');
  pushLog(state, events,
    '세력 타겟이 ' + fortress.name + roParticle(fortress.name) + ' 정해졌다. 전령이 각 부대로 달려 나간다.',
    true);
  return { ok: true, events };
}

export function promoteRank(state) {
  const next = RANKS[state.rank + 1];
  if (!next) return { ok: false, error: '이미 주군의 자리에 올랐다.' };
  if (state.fame < next.fameCost) {
    return { ok: false, error: '명성이 ' + fmt(next.fameCost - state.fame) + ' 부족하다.' };
  }
  state.fame -= next.fameCost;
  state.rank += 1;
  const events = [];
  pushLog(state, events,
    '관직이 ' + next.name + '(' + next.hanja + ')' + roParticle(next.name) +
      ' 올랐다. 깃발이 한 단계 높아졌다.',
    true);
  pushChat(state, events, '손권', next.name + '의 자리에 오르다니, 기대가 크다.');
  return { ok: true, rank: next, events };
}

// ---------- AI와 틱 결산 ----------

function weakestAdjacentEnemy(state, data, faction) {
  const reachable = reachableCastleIds(state, data, faction);
  let best = null;
  let bestScore = Infinity;
  for (const id of reachable) {
    const castle = state.war.castles[id];
    if (castle.owner === faction) continue;
    const fortress = data.fortresses.find((f) => f.id === id);
    const score = castleTotals(castle).defense + (fortress.tier === 'capital' ? 1500 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = id;
    }
  }
  return best;
}

function refreshFactionTarget(state, data, faction, events, quiet) {
  const war = state.war;
  const current = war.factionTargets[faction];
  const currentValid = current && war.castles[current] && war.castles[current].owner !== faction;
  if (currentValid && war.tickCount % 90 !== 0) return;
  const next = weakestAdjacentEnemy(state, data, faction);
  if (!next || next === current) {
    if (!next) war.factionTargets[faction] = null;
    return;
  }
  war.factionTargets[faction] = next;
  const fortress = data.fortresses.find((f) => f.id === next);
  const leader = leaderOf(data, faction);
  if (faction === PLAYER_FACTION) {
    pushLog(state, events,
      '세력 타겟이 ' + fortress.name + roParticle(fortress.name) +
        ' 옮겨졌다. 북소리가 방향을 바꾼다.',
      true);
    if (!quiet && leader) {
      pushChat(state, events, leader.name,
        '다음은 ' + fortress.name + '이다. 각자 병력을 보내라.');
    }
  }
}

function aiDispatch(state, data, member, castleId, fraction, events, quiet) {
  const saved = state.war.members[member.id];
  const castle = state.war.castles[castleId];
  const fortress = data.fortresses.find((f) => f.id === castleId);
  const troops = Math.floor(saved.pool * fraction);
  if (troops < 100) return false;
  saved.pool -= troops;
  const defending = castle.owner === member.faction;
  addContingent(defending ? castle.defenders : castle.attackers, {
    memberId: member.id,
    name: member.name + ' 부대',
    faction: member.faction,
    troops,
    troopType: member.troopType,
    buff: RANKS[member.rank].buff + 0.05,
  });
  if (!quiet && (member.faction === PLAYER_FACTION || castleId === state.war.factionTargets[PLAYER_FACTION])) {
    pushLog(state, events, defending
      ? member.name + subjectParticle(member.name) + ' 병력 ' + fmt(troops) + '명을 이끌고 ' +
        fortress.name + ' 수성에 합류했다.'
      : member.name + '의 병력 ' + fmt(troops) + '명이 ' + fortress.name +
        ' 성문 앞에 모습을 드러냈다. 먼지가 하늘을 가린다.');
  }
  return true;
}

function aiTick(state, data, events, quiet, rng) {
  const war = state.war;
  for (const faction of FACTIONS) refreshFactionTarget(state, data, faction, events, quiet);
  for (const member of data.members) {
    const saved = war.members[member.id];
    saved.pool = Math.min(member.poolMax, saved.pool + member.poolMax * POOL_REGEN_RATE);
    if (war.tickCount < saved.nextDecisionTick) continue;
    saved.nextDecisionTick = war.tickCount + 24 + Math.floor(rng() * 25);
    // 자기 세력 성이 공격받고 있으면 수비를 우선한다.
    const threatened = data.fortresses
      .filter((f) => war.castles[f.id].owner === member.faction &&
        castleTotals(war.castles[f.id]).attack > 0)
      .sort((a, b) => castleTotals(war.castles[a.id]).defense -
        castleTotals(war.castles[b.id]).defense)[0];
    if (threatened && rng() < 0.75) {
      aiDispatch(state, data, member, threatened.id, 0.5, events, quiet);
      continue;
    }
    const target = war.factionTargets[member.faction];
    if (target && reachableCastleIds(state, data, member.faction).includes(target)) {
      aiDispatch(state, data, member, target, 0.4 + rng() * 0.2, events, quiet);
    }
  }
}

function mainTroopType(contingents, garrison, garrisonType) {
  const weights = {};
  for (const c of contingents) weights[c.troopType] = (weights[c.troopType] || 0) + c.troops;
  if (garrison > 0) weights[garrisonType] = (weights[garrisonType] || 0) + garrison;
  let best = 'infantry';
  let bestWeight = -1;
  for (const type of Object.keys(weights)) {
    if (weights[type] > bestWeight) {
      bestWeight = weights[type];
      best = type;
    }
  }
  return best;
}

// 피해량을 병력 비율대로 나눠 적용하고, 쓰러진 부대 이름을 돌려준다.
function applyDamage(contingents, damage) {
  const total = contingents.reduce((sum, c) => sum + c.troops, 0);
  const fallen = [];
  if (total <= 0 || damage <= 0) return fallen;
  for (const c of contingents) {
    const share = Math.round(damage * (c.troops / total));
    c.troops = Math.max(0, c.troops - share);
    if (c.troops <= 0) fallen.push(c);
  }
  return fallen;
}

function captureCastle(state, data, fortress, castle, events, quiet) {
  const byFaction = {};
  for (const c of castle.attackers) {
    byFaction[c.faction] = (byFaction[c.faction] || 0) + c.troops;
  }
  const winner = Object.keys(byFaction).sort((a, b) => byFaction[b] - byFaction[a])[0];
  const previousOwner = castle.owner;
  castle.owner = winner;
  castle.garrison = Math.floor(fortress.garrisonMax * 0.3);
  const remainingAttackers = [];
  for (const c of castle.attackers) {
    if (c.faction === winner) castle.defenders.push(c);
    else remainingAttackers.push(c);
  }
  castle.attackers = remainingAttackers;
  const playerPresent = castle.defenders.some((c) => c.memberId === 'player');
  pushLog(state, events,
    fortress.name + '의 성문이 열렸다. ' + FACTION_NAMES[winner] +
    '나라 깃발이 성루에 올랐다. ' + FACTION_NAMES[previousOwner] + '나라 수비대는 흩어졌다.', true);
  if (!quiet) {
    const leader = leaderOf(data, winner);
    if (leader) {
      pushChat(state, events, leader.name,
        fortress.name + objectParticle(fortress.name) + ' 얻었다. 다음 성으로 간다.');
    }
  }
  if (winner === PLAYER_FACTION) {
    const gold = playerPresent ? fortress.reward.gold : Math.floor(fortress.reward.gold / 2);
    const fame = playerPresent ? fortress.reward.fame : Math.floor(fortress.reward.fame / 2);
    state.gold += gold;
    state.fame += fame;
    state.record.captures = (state.record.captures || 0) + 1;
    events.push({
      type: 'banner',
      text: fortress.name + ' 점령! 금 +' + fmt(gold) + ' · 명성 +' + fmt(fame),
    });
    events.push({ type: 'sound', name: 'victory' });
    if (playerPresent) events.push({ type: 'equipment-drop', fortressId: fortress.id });
    if (ownedCastleIds(state, data, PLAYER_FACTION).length === data.fortresses.length &&
        !state.war.unified) {
      state.war.unified = true;
      state.fame += 5000;
      pushLog(state, events, '열두 성이 모두 오나라 깃발 아래 섰다. 천하통일의 함성이 지도 끝까지 번진다.', true);
      events.push({ type: 'banner', text: '🏯 천하통일! 명성 +5,000' });
    }
  } else if (previousOwner === PLAYER_FACTION) {
    state.record.losses = (state.record.losses || 0) + 1;
    events.push({ type: 'banner', text: fortress.name + objectParticle(fortress.name) + ' 빼앗겼다…' });
    events.push({ type: 'sound', name: 'defeat' });
    if (ownedCastleIds(state, data, PLAYER_FACTION).length === 0) {
      state.troops += 800;
      pushLog(state, events,
        '모든 성을 잃었다. 그러나 흩어졌던 병사 800명이 강변에 다시 모였다. 건업부터 되찾자.', true);
      if (!quiet) pushChat(state, events, '손권', '아직 끝나지 않았다. 건업으로 다시 간다.');
    }
  }
}

function battleTick(state, data, fortress, castle, events, quiet) {
  const totals = castleTotals(castle);
  if (totals.attack <= 0) {
    // 비전투: 수비대 회복, 집결 방어군 귀환
    if (castle.garrison < fortress.garrisonMax) {
      castle.garrison = Math.min(fortress.garrisonMax,
        castle.garrison + Math.ceil(fortress.garrisonMax * GARRISON_REGEN_RATE));
    }
    for (const c of castle.defenders) {
      const back = Math.floor(c.troops * RETURN_RATE);
      if (back < 1) continue;
      c.troops -= back;
      if (c.memberId === 'player') {
        state.troops = Math.min(troopCap(state), state.troops + back);
      } else if (state.war.members[c.memberId]) {
        const member = memberById(data, c.memberId);
        state.war.members[c.memberId].pool = Math.min(
          member ? member.poolMax : Infinity,
          state.war.members[c.memberId].pool + back);
      }
    }
    castle.defenders = castle.defenders.filter((c) => c.troops > 0);
    return;
  }
  if (totals.defense <= 0) {
    captureCastle(state, data, fortress, castle, events, quiet);
    return;
  }
  const defMain = mainTroopType(castle.defenders, castle.garrison, fortress.garrisonType);
  const atkMain = mainTroopType(castle.attackers, 0, 'infantry');
  let atkDamage = 0;
  for (const c of castle.attackers) {
    atkDamage += c.troops * DAMAGE_RATE * (1 + c.buff) * counterMultiplier(c.troopType, defMain);
  }
  let defDamage = castle.garrison * GARRISON_DAMAGE_RATE *
    counterMultiplier(fortress.garrisonType, atkMain);
  for (const c of castle.defenders) {
    defDamage += c.troops * DAMAGE_RATE * (1 + c.buff) * counterMultiplier(c.troopType, atkMain);
  }
  atkDamage = Math.max(1, Math.round(atkDamage * WALL_FACTOR));
  defDamage = Math.max(1, Math.round(defDamage));

  // 수비 측 피해: 수비대와 집결 방어군에 비율 배분
  const garrisonShare = Math.round(atkDamage * (castle.garrison / totals.defense));
  castle.garrison = Math.max(0, castle.garrison - garrisonShare);
  const fallenDefenders = applyDamage(castle.defenders, atkDamage - garrisonShare);
  const fallenAttackers = applyDamage(castle.attackers, defDamage);
  castle.defenders = castle.defenders.filter((c) => c.troops > 0);
  castle.attackers = castle.attackers.filter((c) => c.troops > 0);

  const playerInvolved = Boolean(playerContingent(castle)) ||
    fallenAttackers.concat(fallenDefenders).some((c) => c.memberId === 'player');
  const watched = playerInvolved || castle.owner === PLAYER_FACTION ||
    state.war.factionTargets[PLAYER_FACTION] === fortress.id;
  if (!quiet && watched && state.war.tickCount % 4 === 0) {
    pushLog(state, events,
      fortress.name + ' 성벽 아래에서 함성과 쇳소리가 뒤섞인다. 수비 ' +
      fmt(Math.max(0, totals.defense - atkDamage)) + ' · 공격 ' +
      fmt(Math.max(0, totals.attack - defDamage)) + '이 남았다.');
  }
  for (const fallen of fallenAttackers.concat(fallenDefenders)) {
    if (fallen.memberId === 'player') {
      pushLog(state, events,
        '내 부대가 ' + fortress.name + ' 앞에서 무너졌다. 깃발이 진흙에 떨어진다.', true);
      events.push({ type: 'banner', text: fortress.name + '에서 내 부대가 전멸했다.' });
    } else if (!quiet && watched) {
      pushLog(state, events,
        fallen.name + subjectParticle(fallen.name) + ' ' + fortress.name + ' 앞에서 무너졌다.');
    }
  }

  const after = castleTotals(castle);
  if (after.defense <= 0 && after.attack > 0) {
    captureCastle(state, data, fortress, castle, events, quiet);
  } else if (after.attack <= 0) {
    pushLog(state, events,
      fortress.name + '의 공격군이 물러났다. 성벽 위에서 승리의 북이 울린다.',
      castle.owner === PLAYER_FACTION);
    if (castle.owner === PLAYER_FACTION &&
        castle.defenders.some((c) => c.memberId === 'player')) {
      state.fame += 30;
      events.push({ type: 'banner', text: fortress.name + ' 방어 성공! 명성 +30' });
      events.push({ type: 'sound', name: 'victory' });
    }
  }
}

function tickOnce(state, data, events, quiet, rng) {
  state.war.tickCount += 1;
  aiTick(state, data, events, quiet, rng);
  for (const fortress of data.fortresses) {
    battleTick(state, data, fortress, state.war.castles[fortress.id], events, quiet);
  }
}

// 마지막 결산 시각부터 경과한 만큼 틱을 한꺼번에 결산한다.
// capSeconds를 넘긴 시간은 버린다(오프라인 상한 8시간과 같은 식).
export function settleWar(state, data, now, capSeconds) {
  const cap = capSeconds === undefined ? OFFLINE_CAP_SECONDS : capSeconds;
  const elapsedSeconds = Math.max(0, (now - state.war.lastTickAt) / 1000);
  const cappedSeconds = Math.min(elapsedSeconds, cap);
  const ticks = Math.floor(cappedSeconds / TICK_SECONDS);
  const events = [];
  if (ticks <= 0) return { ticks: 0, events, capped: elapsedSeconds > cap };
  const quiet = ticks > 24; // 오래 비운 결산은 큰 사건만 남긴다
  const rng = Math.random;
  for (let i = 0; i < ticks; i += 1) tickOnce(state, data, events, quiet, rng);
  state.war.lastTickAt += ticks * TICK_SECONDS * 1000;
  if (elapsedSeconds > cap) state.war.lastTickAt = now; // 상한을 넘긴 시간은 버린다
  return { ticks, events, capped: elapsedSeconds > cap };
}
