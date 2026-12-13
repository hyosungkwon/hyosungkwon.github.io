// 전국 지도·집결 공성전: 틱 결산, 파견, 점령, AI 세력원, 타겟, 채팅 대사.
// 성 43개·세력 8개. 상태 객체의 war 부분과 자원 일부를 직접 갱신하고,
// 화면에 알릴 일은 events 배열로 돌려준다.
import { counterMultiplier } from './combat.js';
import { OFFLINE_CAP_SECONDS, poolMaxFor, poolRegenPerTick, troopCap } from './economy.js';
import { recordMission } from './missions.js';

export const TICK_SECONDS = 5;

// 세력 8개. flag는 지도 깃발 한 글자, home은 전 성 상실 시 재기 거점.
export const FACTION_INFO = {
  wei: { name: '위', leader: '조조', flag: '曹', color: '#3a6ea5', home: 'heochang',
    flavor: '중원의 패자. 허창을 중심으로 사방이 전선이다.' },
  shu: { name: '촉', leader: '유비', flag: '劉', color: '#4d8f57', home: 'seongdo',
    flavor: '익주와 형주에 걸친 넓은 땅. 지키는 길이 길다.' },
  wu: { name: '오', leader: '손권', flag: '孫', color: '#c8452c', home: 'geoneop',
    flavor: '장강 남쪽 강동. 강을 등지고 북쪽을 노린다.' },
  yuan: { name: '원소', leader: '원소', flag: '袁', color: '#5b7fb8', home: 'eop',
    flavor: '하북의 맹주. 업을 중심으로 기주가 단단하다.' },
  gongsun: { name: '공손찬', leader: '공손찬', flag: '公', color: '#2e8b8b', home: 'bukpyeong',
    flavor: '유주의 백마의용. 북쪽 끝에서 남하를 노린다.' },
  mateng: { name: '마등', leader: '마등', flag: '馬', color: '#a9713a', home: 'seoryang',
    flavor: '서량의 기마군. 서쪽 끝에서 관중을 넘본다.' },
  dong: { name: '동탁', leader: '동탁', flag: '董', color: '#7a4a8e', home: 'nakyang',
    flavor: '낙양과 장안을 쥔 폭군. 천하의 표적이다.' },
  tao: { name: '도겸', leader: '도겸', flag: '陶', color: '#b8862e', home: 'seoju',
    flavor: '서주의 노장. 사방에서 압박이 들어온다.' },
};
export const FACTIONS = Object.keys(FACTION_INFO);

export function factionName(faction) {
  return FACTION_INFO[faction] ? FACTION_INFO[faction].name : faction;
}

// 관직 8단계. fameCost는 해당 단계로 승급할 때 드는 명성.
export const RANKS = [
  { name: '종사', hanja: '從事', fameCost: 0, buff: 0, dispatchCap: 700, canSetTarget: false,
    maxCastles: 2, grainDiscount: 0, recruitDiscount: 0, perk: '파견 가능 성 2곳' },
  { name: '주부', hanja: '主簿', fameCost: 200, buff: 0.03, dispatchCap: 900, canSetTarget: false,
    maxCastles: 3, grainDiscount: 0, recruitDiscount: 0.1, perk: '징병 비용 -10% · 파견 성 3곳' },
  { name: '현령', hanja: '縣令', fameCost: 600, buff: 0.06, dispatchCap: 1200, canSetTarget: false,
    maxCastles: 3, grainDiscount: 0, recruitDiscount: 0.1, perk: '내정 수급 +10%' },
  { name: '태수', hanja: '太守', fameCost: 1500, buff: 0.1, dispatchCap: 1600, canSetTarget: true,
    maxCastles: 4, grainDiscount: 0, recruitDiscount: 0.1, perk: '세력 타겟 지정 · 파견 성 4곳' },
  { name: '자사', hanja: '刺史', fameCost: 3500, buff: 0.15, dispatchCap: 2100, canSetTarget: true,
    maxCastles: 5, grainDiscount: 0.3, recruitDiscount: 0.15, perk: '파견 군량 -30% · 파견 성 5곳' },
  { name: '도독', hanja: '都督', fameCost: 8000, buff: 0.21, dispatchCap: 2700, canSetTarget: true,
    maxCastles: 6, grainDiscount: 0.3, recruitDiscount: 0.2, perk: '징병 비용 -20% · 파견 성 6곳' },
  { name: '대도독', hanja: '大都督', fameCost: 18000, buff: 0.28, dispatchCap: 3500, canSetTarget: true,
    maxCastles: 8, grainDiscount: 0.4, recruitDiscount: 0.2, perk: '아군 세력원 버프 +5% · 파견 성 8곳' },
  { name: '주군', hanja: '主君', fameCost: 40000, buff: 0.36, dispatchCap: 4500, canSetTarget: true,
    maxCastles: 99, grainDiscount: 0.5, recruitDiscount: 0.3, perk: '점령 명성 +20% · 파견 성 제한 없음' },
];

const DAMAGE_RATE = 0.035; // 집결 병력의 틱당 피해 비율
const GARRISON_DAMAGE_RATE = 0.035; // 성 수비대의 틱당 피해 비율
const WALL_FACTOR = 0.65; // 성벽 덕에 수비 측이 받는 피해 감소
const GARRISON_REGEN_RATE = 0.004; // 비전투 시 수비대 회복 (최대치 대비/틱)
const POOL_REGEN_RATE = 0.0015; // AI 세력원 병력 풀 회복 (최대치 대비/틱)
const RETURN_RATE = 0.08; // 비전투 시 집결 방어군의 귀환 비율/틱
export const DISPATCH_GRAIN_PER_TROOP = 0.2; // 파견 군량 비용 (병력 1명당)

export function subjectParticle(name) {
  const last = String(name).charCodeAt(String(name).length - 1);
  if (last >= 0xac00 && last <= 0xd7a3) return (last - 0xac00) % 28 !== 0 ? '이' : '가';
  return '이(가)';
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
      recruitPool: poolMaxFor(f),
      attackers: [],
      defenders: [],
      history: [],
    };
  }
  const members = {};
  for (const m of data.members) {
    members[m.id] = { pool: m.poolMax, nextDecisionTick: 6 + Math.floor(Math.random() * 18) };
  }
  const factionTargets = {};
  for (const faction of FACTIONS) factionTargets[faction] = null;
  return {
    castles,
    members,
    factionTargets,
    playerSetTarget: false,
    lastTickAt: now,
    tickCount: 0,
    warLog: ['천하가 여덟 세력으로 갈라져 있다. 지도를 보고 병력을 보낼 성을 정하자.'],
    chatLog: [],
    unified: false,
  };
}

// 세이브에서 읽은 war 상태를 검증·보정한다. 형식이 깨졌으면 새로 만든다.
// 옛 세이브(12성·4세력)의 성·세력원 상태는 id가 맞는 것만 이어받고 나머지는 기본값이다.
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
        skill: typeof x.skill === 'string' ? x.skill : null,
      }));
    war.castles[f.id] = {
      owner: FACTIONS.includes(c.owner) ? c.owner : f.owner,
      recruitPool: Math.max(0, Math.min(poolMaxFor(f),
        typeof c.recruitPool === 'number' && Number.isFinite(c.recruitPool)
          ? c.recruitPool : poolMaxFor(f))),
      garrison: Math.max(0, Math.min(f.garrisonMax,
        typeof c.garrison === 'number' && Number.isFinite(c.garrison) ? Math.floor(c.garrison) : f.garrisonMax)),
      attackers: clean(c.attackers),
      defenders: clean(c.defenders),
      history: Array.isArray(c.history) ? c.history.slice(-5).map(String) : [],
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
  war.playerSetTarget = Boolean(raw.playerSetTarget);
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

export function isPlayerContingent(c) {
  return c.memberId === 'player' || String(c.memberId).startsWith('gen:') ||
    String(c.memberId).startsWith('unit:');
}

export function playerContingents(castle) {
  return castle.attackers.concat(castle.defenders).filter(isPlayerContingent);
}

export function playerContingent(castle) {
  return playerContingents(castle)[0] || null;
}

// 장수가 지금 어느 성에 배치됐는지 (없으면 null)
export function generalCastleId(state, data, memberId) {
  // 부대(unit:)로 파견된 장수도 배치 중으로 본다.
  const key = memberId === 'player' ? 'main'
    : String(memberId).startsWith('gen:') ? String(memberId).slice(4) : null;
  const ids = new Set([memberId]);
  if (key && Array.isArray(state.units)) {
    for (const unit of state.units) {
      if (unit.generalKey === key) ids.add('unit:' + unit.id);
    }
  }
  for (const fortress of data.fortresses) {
    const castle = state.war.castles[fortress.id];
    if (castle.attackers.concat(castle.defenders).some((c) => ids.has(c.memberId))) {
      return fortress.id;
    }
  }
  return null;
}

// 부대가 지금 어느 성에 집결 중인지 (없으면 null)
export function unitCastleId(state, data, unitId) {
  return generalCastleId(state, data, 'unit:' + unitId);
}

// 내 부대가 집결 중인 성 수
export function playerCastleCount(state, data) {
  return data.fortresses.filter(
    (f) => playerContingents(state.war.castles[f.id]).length > 0).length;
}

export function ownedCastleIds(state, data, faction) {
  return data.fortresses.filter((f) => state.war.castles[f.id].owner === faction).map((f) => f.id);
}

// 파견 가능한 성: 아군 성 + 아군 성과 인접한 성.
// 전 성을 잃은 플레이어 세력은 본거지와 그 이웃으로 재기를 노릴 수 있다.
export function reachableCastleIds(state, data, faction) {
  const owned = ownedCastleIds(state, data, faction);
  if (owned.length === 0) {
    if (faction !== state.playerFaction) return [];
    const home = data.fortresses.find((f) => f.id === FACTION_INFO[faction].home);
    return home ? [home.id].concat(home.neighbors) : [];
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

const CHAT_LINES = {
  dispatch: [
    '병력을 보냈다. 성문 앞에서 보자.',
    '내 부대도 합류한다. 뒤처지지 마라.',
    '군량을 넉넉히 챙겼다. 오래 버틸 수 있다.',
    '깃발을 높이 들어라. 아군이 보고 있다.',
  ],
  capture: [
    '해냈다! 다음 성으로 간다.',
    '성루에 우리 깃발이 올랐다.',
    '수비대를 쉬게 하고 다음을 준비하자.',
  ],
  loss: [
    '성을 내줬다… 반드시 되찾는다.',
    '물러서서 전열을 가다듬자.',
    '아직 끝나지 않았다. 병력을 모아라.',
  ],
  defense: [
    '잘 막았다! 성벽은 아직 우리 것이다.',
    '적들이 물러간다. 함성을 올려라.',
  ],
  idle: [
    '징병을 서둘러라. 병력이 곧 힘이다.',
    '타겟 성에 병력이 모이고 있다.',
    '명성을 쌓으면 관직이 오른다. 점령에 합류하자.',
    '이웃 성부터 하나씩 차지하는 게 순서다.',
    '장수를 등용하면 여러 성을 동시에 맡길 수 있다.',
    '오늘의 임무를 챙기면 보상이 짭짤하다.',
  ],
  target: [
    '다음은 {castle}이다. 각자 병력을 보내라.',
    '{castle}을(를) 노린다. 집결을 서둘러라.',
    '타겟은 {castle}. 성문이 열릴 때까지 밀어붙이자.',
  ],
};

function pickLine(lines, rng) {
  return lines[Math.floor((rng || Math.random)() * lines.length)];
}

function allyMembers(data, faction) {
  return data.members.filter((m) => m.faction === faction && !m.leader);
}

function randomAllyChat(state, data, lines, rng) {
  const members = allyMembers(data, state.playerFaction);
  if (members.length === 0) return null;
  const member = members[Math.floor((rng || Math.random)() * members.length)];
  return { who: member.name, text: pickLine(lines, rng) };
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
    if (contingent.skill) existing.skill = contingent.skill;
  } else {
    list.push(contingent);
  }
}

// ---------- 플레이어 행동 ----------

export function playerBuff(state, effectiveLeadership) {
  return RANKS[state.rank].buff + effectiveLeadership / 500;
}

// generalRef: { memberId, name, troopType, skill } — 파견 부대를 맡을 장수.
// buff는 관직+통솔 기본 버프, 특기 보너스는 공격/방어에 따라 여기서 더한다.
export function dispatchPlayer(state, data, castleId, amount, buff, generalRef) {
  const faction = state.playerFaction;
  const fortress = data.fortresses.find((f) => f.id === castleId);
  const castle = state.war.castles[castleId];
  if (!fortress || !castle) return { ok: false, error: '없는 성이다.' };
  if (!reachableCastleIds(state, data, faction).includes(castleId)) {
    return { ok: false, error: fortress.name + '은(는) 아군 성과 붙어 있지 않아 병력을 보낼 수 없다.' };
  }
  const ref = generalRef || { memberId: 'player', name: '내 부대', troopType: state.general.troopType, skill: null };
  const elsewhere = generalCastleId(state, data, ref.memberId);
  if (elsewhere && elsewhere !== castleId) {
    const other = data.fortresses.find((f) => f.id === elsewhere);
    return {
      ok: false,
      error: ref.name + '은(는) ' + (other ? other.name : '다른 성') +
        '에 배치돼 있다. 먼저 철수시키자.',
    };
  }
  const rank = RANKS[state.rank];
  const alreadyMine = playerContingents(castle)
    .reduce((sum, c) => sum + c.troops, 0);
  if (alreadyMine === 0 && playerCastleCount(state, data) >= rank.maxCastles) {
    return {
      ok: false,
      error: rank.name + ' 관직으로는 ' + rank.maxCastles +
        '곳까지만 파견할 수 있다. 관직을 올리거나 다른 성에서 철수하자.',
    };
  }
  const cap = rank.dispatchCap;
  const room = cap - alreadyMine;
  const troops = Math.min(Math.floor(amount), state.troops, room);
  if (troops < 1) {
    return {
      ok: false,
      error: room < 1
        ? rank.name + ' 관직으로는 이 성에 ' + fmt(cap) + '명까지만 보낼 수 있다.'
        : '보낼 병력이 없다. 지도 위 징병 버튼으로 먼저 모으자.',
    };
  }
  let grainRate = DISPATCH_GRAIN_PER_TROOP * (1 - rank.grainDiscount);
  if (ref.skill === 'logistics') grainRate *= 0.5;
  const grainCost = Math.ceil(troops * grainRate);
  if (state.grain < grainCost) {
    return { ok: false, error: '군량이 ' + fmt(grainCost - state.grain) + ' 부족하다.' };
  }
  state.troops -= troops;
  state.grain -= grainCost;
  const defending = castle.owner === faction;
  let finalBuff = buff;
  if (ref.skill === 'charge' && !defending) finalBuff += 0.06;
  if (ref.skill === 'bulwark' && defending) finalBuff += 0.08;
  addContingent(defending ? castle.defenders : castle.attackers, {
    memberId: ref.memberId,
    name: ref.name,
    faction,
    troops,
    troopType: ref.troopType,
    buff: finalBuff,
    skill: ref.skill || null,
  });
  const events = [];
  pushLog(state, events, defending
    ? ref.name + ' 병력 ' + fmt(troops) + '명이 ' + fortress.name + ' 성벽 위에 올랐다. 성을 지키는 눈빛이 단단해진다.'
    : ref.name + ' 병력 ' + fmt(troops) + '명이 ' + fortress.name + ' 성문 앞에 진을 쳤다. 북소리가 낮게 울린다.');
  return { ok: true, troops, grainCost, events };
}

export function withdrawPlayer(state, data, castleId) {
  const fortress = data.fortresses.find((f) => f.id === castleId);
  const castle = state.war.castles[castleId];
  if (!fortress || !castle) return { ok: false, error: '없는 성이다.' };
  let returned = 0;
  for (const listName of ['attackers', 'defenders']) {
    castle[listName] = castle[listName].filter((c) => {
      if (!isPlayerContingent(c)) return true;
      returned += c.troops;
      return false;
    });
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

// 부대 단위 철수: 해당 부대 병력만 거둬들인다.
export function withdrawPlayerUnit(state, data, castleId, unitId) {
  const fortress = data.fortresses.find((f) => f.id === castleId);
  const castle = state.war.castles[castleId];
  if (!fortress || !castle) return { ok: false, error: '없는 성이다.' };
  const memberId = 'unit:' + unitId;
  let returned = 0;
  for (const listName of ['attackers', 'defenders']) {
    castle[listName] = castle[listName].filter((c) => {
      if (c.memberId !== memberId) return true;
      returned += c.troops;
      return false;
    });
  }
  if (returned < 1) return { ok: false, error: '이 성에 그 부대가 없다.' };
  const room = Math.max(0, troopCap(state) - state.troops);
  const kept = Math.min(returned, room);
  state.troops += kept;
  const events = [];
  pushLog(state, events, fortress.name + '에서 부대 병력 ' + fmt(returned) + '명을 거둬들였다.' +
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
  if (castle.owner === state.playerFaction) return { ok: false, error: '이미 우리 성이다.' };
  state.war.factionTargets[state.playerFaction] = castleId;
  state.war.playerSetTarget = true;
  const events = [];
  pushChat(state, events, '나 (' + rank.name + ')',
    '다음 타겟은 ' + fortress.name + '이다. 병력을 모아라.');
  pushLog(state, events, '세력 타겟이 ' + fortress.name + '으로 정해졌다. 전령이 각 부대로 달려 나간다.', true);
  return { ok: true, events };
}

export function promoteRank(state, data) {
  const next = RANKS[state.rank + 1];
  if (!next) return { ok: false, error: '이미 주군의 자리에 올랐다.' };
  if (state.fame < next.fameCost) {
    return { ok: false, error: '명성이 ' + fmt(next.fameCost - state.fame) + ' 부족하다.' };
  }
  state.fame -= next.fameCost;
  state.rank += 1;
  const events = [];
  pushLog(state, events, '관직이 ' + next.name + '(' + next.hanja + ')으로 올랐다. 깃발이 한 단계 높아졌다.', true);
  const leader = leaderOf(data, state.playerFaction);
  if (leader) {
    pushChat(state, events, leader.name, next.name + '의 자리에 오르다니, 기대가 크다.');
  }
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
    if (castle.protectedUntilTick && state.war.tickCount < castle.protectedUntilTick) continue;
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
  const currentValid = current && war.castles[current] &&
    war.castles[current].owner !== faction &&
    reachableCastleIds(state, data, faction).includes(current);
  // 플레이어가 직접 찍은 타겟은 AI가 덮지 않는다. 단 도달 불가능해지면 다시 정한다.
  if (currentValid && faction === state.playerFaction && war.playerSetTarget &&
      RANKS[state.rank].canSetTarget) return;
  if (currentValid && war.tickCount % 90 !== 0) return;
  const next = weakestAdjacentEnemy(state, data, faction);
  if (!next || next === current) {
    if (!next) war.factionTargets[faction] = null;
    return;
  }
  war.factionTargets[faction] = next;
  if (faction === state.playerFaction) war.playerSetTarget = false;
  const fortress = data.fortresses.find((f) => f.id === next);
  const leader = leaderOf(data, faction);
  if (faction === state.playerFaction) {
    pushLog(state, events,
      '세력 타겟이 ' + fortress.name + '으로 옮겨졌다. 북소리가 방향을 바꾼다.', true);
    if (!quiet && leader) {
      pushChat(state, events, leader.name,
        pickLine(CHAT_LINES.target).replace('{castle}', fortress.name));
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
    buff: RANKS[member.rank].buff + 0.05 +
      (member.faction === state.playerFaction && state.rank >= 6 ? 0.05 : 0),
  });
  if (!quiet && member.faction === state.playerFaction && !member.leader &&
      castleId === state.war.factionTargets[state.playerFaction] &&
      Math.random() < 0.35) {
    pushChat(state, events, member.name, pickLine(CHAT_LINES.dispatch));
  }
  if (!quiet && (member.faction === state.playerFaction ||
      castleId === state.war.factionTargets[state.playerFaction])) {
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
    // AI 병력 회복의 절반은 도시 징병 풀에서 나온다 (플레이어 몫 25%는 남겨 둔다).
    // 전부 풀에 묶으면 영토를 잃은 세력이 회복도 못 해 눈덩이가 굴러간다.
    const desired = Math.min(member.poolMax - saved.pool,
      member.poolMax * POOL_REGEN_RATE);
    if (desired > 0) {
      let drawn = 0;
      const poolShare = desired * 0.5;
      const sources = data.fortresses
        .filter((f) => war.castles[f.id].owner === member.faction)
        .sort((a, b) => war.castles[b.id].recruitPool - war.castles[a.id].recruitPool);
      for (const f of sources) {
        if (drawn >= poolShare) break;
        const castle = war.castles[f.id];
        const usable = Math.max(0, castle.recruitPool - poolMaxFor(f) * 0.25);
        const take = Math.min(usable, poolShare - drawn);
        castle.recruitPool -= take;
        drawn += take;
      }
      saved.pool += desired * 0.5 + drawn;
    }
    if (war.tickCount < saved.nextDecisionTick) continue;
    saved.nextDecisionTick = war.tickCount + 30 + Math.floor(rng() * 31);
    // 자기 세력 성이 공격받고 있으면 수비를 우선한다.
    const threatened = data.fortresses
      .filter((f) => {
        if (war.castles[f.id].owner !== member.faction) return false;
        const totals = castleTotals(war.castles[f.id]);
        return totals.attack > 0 && totals.defense < totals.attack * 1.3;
      })
      .sort((a, b) => castleTotals(war.castles[a.id]).defense -
        castleTotals(war.castles[b.id]).defense)[0];
    const ownedCount = ownedCastleIds(state, data, member.faction).length;
    const defendChance = ownedCount <= 3 ? 0.35 : 0.6;
    if (threatened && rng() < defendChance) {
      aiDispatch(state, data, member, threatened.id, 0.5, events, quiet);
      continue;
    }
    const target = war.factionTargets[member.faction];
    if (target && reachableCastleIds(state, data, member.faction).includes(target)) {
      aiDispatch(state, data, member, target, 0.3 + rng() * 0.15, events, quiet);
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
  castle.recruitPool = Math.floor((castle.recruitPool || 0) * 0.5);
  castle.garrison = Math.floor(fortress.garrisonMax * 0.4);
  castle.protectedUntilTick = state.war.tickCount + 120;
  const remainingAttackers = [];
  for (const c of castle.attackers) {
    if (c.faction === winner) castle.defenders.push(c);
    else remainingAttackers.push(c);
  }
  castle.attackers = remainingAttackers;
  const playerPresent = castle.defenders.some(isPlayerContingent);
  pushLog(state, events,
    fortress.name + '의 성문이 열렸다. ' + factionName(winner) +
    '군 깃발이 성루에 올랐다. ' + factionName(previousOwner) + '군 수비대는 흩어졌다.', true);
  castle.history = (castle.history || []).concat(
    [factionName(winner) + '군이 ' + factionName(previousOwner) + '군에게서 점령']).slice(-5);
  if (!quiet && winner === state.playerFaction) {
    const leader = leaderOf(data, winner);
    if (leader) {
      pushChat(state, events, leader.name,
        fortress.name + '을(를) 얻었다. ' + pickLine(CHAT_LINES.capture));
    }
    const cheer = randomAllyChat(state, data, CHAT_LINES.capture);
    if (cheer && Math.random() < 0.6) pushChat(state, events, cheer.who, cheer.text);
  }
  if (!quiet && previousOwner === state.playerFaction) {
    const leader = leaderOf(data, previousOwner);
    if (leader) {
      pushChat(state, events, leader.name,
        fortress.name + '을(를) 내줬다. ' + pickLine(CHAT_LINES.loss));
    }
  }
  if (winner === state.playerFaction) {
    const gold = playerPresent ? fortress.reward.gold : Math.floor(fortress.reward.gold / 4);
    let fame = playerPresent ? fortress.reward.fame : Math.floor(fortress.reward.fame / 10);
    if (state.rank >= RANKS.length - 1) fame = Math.floor(fame * 1.2); // 주군 특전
    state.gold += gold;
    state.fame += fame;
    state.record.captures = (state.record.captures || 0) + 1;
    recordMission(state, 'capture');
    events.push({
      type: 'banner',
      text: fortress.name + ' 점령! 금 +' + fmt(gold) + ' · 명성 +' + fmt(fame),
    });
    events.push({ type: 'sound', name: 'victory' });
    if (playerPresent) events.push({ type: 'equipment-drop', fortressId: fortress.id });
    if (ownedCastleIds(state, data, state.playerFaction).length === data.fortresses.length &&
        !state.war.unified) {
      state.war.unified = true;
      state.fame += 5000;
      pushLog(state, events,
        '마흔세 성이 모두 ' + factionName(state.playerFaction) +
        '군 깃발 아래 섰다. 천하통일의 함성이 지도 끝까지 번진다.', true);
      events.push({ type: 'banner', text: '🏯 천하통일! 명성 +5,000' });
    }
  } else if (previousOwner === state.playerFaction) {
    state.record.losses = (state.record.losses || 0) + 1;
    events.push({ type: 'banner', text: fortress.name + '을(를) 빼앗겼다…' });
    events.push({ type: 'sound', name: 'defeat' });
    if (ownedCastleIds(state, data, state.playerFaction).length === 0) {
      state.troops += 800;
      const home = data.fortresses.find(
        (f) => f.id === FACTION_INFO[state.playerFaction].home);
      pushLog(state, events,
        '모든 성을 잃었다. 그러나 흩어졌던 병사 800명이 다시 모였다. ' +
        (home ? home.name : '본거지') + '부터 되찾자.', true);
      const leader = leaderOf(data, state.playerFaction);
      if (!quiet && leader) {
        pushChat(state, events, leader.name,
          '아직 끝나지 않았다. ' + (home ? home.name : '본거지') + '으로 다시 간다.');
      }
    }
  }
}

function battleTick(state, data, fortress, castle, events, quiet) {
  const totals = castleTotals(castle);
  if (totals.attack <= 0) {
    // 비전투: 수비대 회복, 집결 방어군 귀환
    if (castle.garrison < fortress.garrisonMax) {
      const want = Math.ceil(fortress.garrisonMax * GARRISON_REGEN_RATE);
      const drawn = Math.min(want, Math.floor((castle.recruitPool || 0) * 2),
        fortress.garrisonMax - castle.garrison);
      if (drawn > 0) {
        castle.garrison += drawn;
        castle.recruitPool -= drawn * 0.5;
      }
    }
    for (const c of castle.defenders) {
      const back = Math.floor(c.troops * RETURN_RATE);
      if (back < 1) continue;
      c.troops -= back;
      if (isPlayerContingent(c)) {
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
  const counterFor = (c, enemyMain) => {
    const m = counterMultiplier(c.troopType, enemyMain);
    if (c.skill !== 'strategy') return m;
    return m < 1 ? 0.85 : m > 1 ? 1.35 : 1;
  };
  let atkDamage = 0;
  for (const c of castle.attackers) {
    atkDamage += c.troops * DAMAGE_RATE * (1 + c.buff) * counterFor(c, defMain);
  }
  let defDamage = castle.garrison * GARRISON_DAMAGE_RATE *
    counterMultiplier(fortress.garrisonType, atkMain);
  for (const c of castle.defenders) {
    defDamage += c.troops * DAMAGE_RATE * (1 + c.buff) * counterFor(c, atkMain);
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
    fallenAttackers.concat(fallenDefenders).some(isPlayerContingent);
  const watched = playerInvolved || castle.owner === state.playerFaction ||
    state.war.factionTargets[state.playerFaction] === fortress.id;
  if (!quiet && watched && state.war.tickCount % 4 === 0) {
    pushLog(state, events,
      fortress.name + ' 성벽 아래에서 함성과 쇳소리가 뒤섞인다. 수비 ' +
      fmt(Math.max(0, totals.defense - atkDamage)) + ' · 공격 ' +
      fmt(Math.max(0, totals.attack - defDamage)) + '이 남았다.');
  }
  for (const fallen of fallenAttackers.concat(fallenDefenders)) {
    if (isPlayerContingent(fallen)) {
      pushLog(state, events,
        fallen.name + subjectParticle(fallen.name) + ' ' + fortress.name +
        ' 앞에서 무너졌다. 깃발이 진흙에 떨어진다.', true);
      events.push({ type: 'banner', text: fortress.name + '에서 ' + fallen.name + '이(가) 전멸했다.' });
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
      castle.owner === state.playerFaction);
    castle.history = (castle.history || []).concat(['공격군을 물리치고 수성 성공']).slice(-5);
    if (castle.owner === state.playerFaction &&
        castle.defenders.some(isPlayerContingent)) {
      state.fame += 30;
      events.push({ type: 'banner', text: fortress.name + ' 방어 성공! 명성 +30' });
      events.push({ type: 'sound', name: 'victory' });
      events.push({ type: 'defense-success', fortressId: fortress.id });
      recordMission(state, 'defend');
      if (!quiet) {
        const cheer = randomAllyChat(state, data, CHAT_LINES.defense);
        if (cheer) pushChat(state, events, cheer.who, cheer.text);
      }
      if (Math.random() < 0.3) {
        events.push({ type: 'equipment-drop', fortressId: fortress.id });
      }
    }
  }
}

function briefingChat(state, data, events) {
  const leader = leaderOf(data, state.playerFaction);
  if (!leader) return;
  const owned = ownedCastleIds(state, data, state.playerFaction);
  const threatened = data.fortresses.filter(
    (f) => state.war.castles[f.id].owner === state.playerFaction &&
      castleTotals(state.war.castles[f.id]).attack > 0);
  const targetId = state.war.factionTargets[state.playerFaction];
  const target = targetId ? data.fortresses.find((f) => f.id === targetId) : null;
  let text = '전황 보고. 우리 성 ' + owned.length + '곳';
  if (threatened.length > 0) {
    text += ', ' + threatened.map((f) => f.name).join('·') + '이(가) 공격받고 있다';
  }
  if (target) text += '. 타겟은 ' + target.name + '이다';
  text += '.';
  pushChat(state, events, leader.name, text);
}

function tickOnce(state, data, events, quiet, rng) {
  state.war.tickCount += 1;
  for (const fortress of data.fortresses) {
    const castle = state.war.castles[fortress.id];
    castle.recruitPool = Math.min(poolMaxFor(fortress),
      (castle.recruitPool || 0) + poolRegenPerTick(fortress));
  }
  aiTick(state, data, events, quiet, rng);
  if (!quiet && state.war.tickCount % 90 === 0) briefingChat(state, data, events);
  if (!quiet && state.war.tickCount % 54 === 27) {
    const chatter = randomAllyChat(state, data, CHAT_LINES.idle, rng);
    if (chatter) pushChat(state, events, chatter.who, chatter.text);
  }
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
