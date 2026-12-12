// 공성전 상태머신·턴 진행·적 AI·승패 판정.
// 각 액션은 이벤트 배열을 반환한다: {type:'log'|'popup'|'sound'|'duel'|'end', ...}
import { calcDamage, counterLabel, counterMultiplier, gateDamage, rollDuel } from './combat.js';
import { fortressById, troopTypeById } from './data.js';
import { effectiveStats, EQUIPMENT_POOL, pushHomeLog } from './state.js';

export function terrainAt(fortress, battle, x, y) {
  if (fortress.gateCells.some((c) => c.x === x && c.y === y)) return 'gate';
  if (fortress.keepCell.x === x && fortress.keepCell.y === y) return 'keep';
  const r = fortress.wallRect;
  const onRing =
    x >= r.x1 && x <= r.x2 && y >= r.y1 && y <= r.y2 &&
    (x === r.x1 || x === r.x2 || y === r.y1 || y === r.y2);
  return onRing ? 'wall' : 'field';
}

export function isInsideWalls(fortress, x, y) {
  const r = fortress.wallRect;
  return x > r.x1 && x < r.x2 && y > r.y1 && y < r.y2;
}

export function unitAt(battle, x, y) {
  return battle.units.find((u) => u.alive && u.x === x && u.y === y) || null;
}

export function aliveUnits(battle, side) {
  return battle.units.filter((u) => u.alive && u.side === side);
}

function isPassable(fortress, battle, x, y, selfId) {
  if (x < 0 || y < 0 || x >= fortress.gridSize || y >= fortress.gridSize) return false;
  const terrain = terrainAt(fortress, battle, x, y);
  if (terrain === 'wall') return false;
  if (terrain === 'gate' && !battle.gateOpen) return false;
  const occupant = unitAt(battle, x, y);
  if (occupant && occupant.id !== selfId) return false;
  return true;
}

// BFS 이동 가능 칸과 경로. 반환: Map<"x,y", [{x,y}, ...]> (시작 칸 제외)
export function reachableCells(fortress, battle, unit, moveRange) {
  const result = new Map();
  const visited = new Set([unit.x + ',' + unit.y]);
  let frontier = [{ x: unit.x, y: unit.y, path: [] }];
  for (let step = 0; step < moveRange; step++) {
    const next = [];
    for (const node of frontier) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = node.x + dx;
        const ny = node.y + dy;
        const key = nx + ',' + ny;
        if (visited.has(key)) continue;
        if (!isPassable(fortress, battle, nx, ny, unit.id)) continue;
        visited.add(key);
        const path = node.path.concat([{ x: nx, y: ny }]);
        result.set(key, path);
        next.push({ x: nx, y: ny, path });
      }
    }
    frontier = next;
  }
  return result;
}

function manhattan(a, b) {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

// 받침에 따라 '이'/'가'를 고른다. (한글 음절이 아니면 '이(가)')
function subjectParticle(word) {
  const text = String(word || '').trim();
  if (!text) return '이(가)';
  const code = text.charCodeAt(text.length - 1);
  if (code < 0xac00 || code > 0xd7a3) return '이(가)';
  return (code - 0xac00) % 28 === 0 ? '가' : '이';
}

function pushLog(battle, events, text) {
  battle.log.push(text);
  if (battle.log.length > 40) battle.log = battle.log.slice(-40);
  events.push({ type: 'log', text });
}

function syncTroops(state, battle) {
  state.troops = aliveUnits(battle, 'player').reduce((sum, u) => sum + u.troops, 0);
}

export function createBattle(state, data, fortress) {
  const stats = effectiveStats(state);
  const total = state.troops;
  const generalTroops = Math.max(1, Math.round(total * 0.5));
  const infantryTroops = Math.max(0, Math.round(total * 0.3));
  const archerTroops = Math.max(0, total - generalTroops - infantryTroops);
  const units = [
    {
      id: 'p-general', side: 'player', name: '아군 본대', generalId: state.general.id,
      troopType: state.general.troopType, x: 5, y: 9,
      troops: generalTroops, maxTroops: generalTroops, morale: 90,
      force: stats.force, wits: stats.wits, acted: false, defending: false,
      alive: true, isGeneral: true,
    },
  ];
  if (infantryTroops > 0) {
    units.push({
      id: 'p-infantry', side: 'player', name: '아군 보병대', generalId: null,
      troopType: 'infantry', x: 4, y: 10,
      troops: infantryTroops, maxTroops: infantryTroops, morale: 90,
      force: 60, wits: 40, acted: false, defending: false, alive: true, isGeneral: false,
    });
  }
  if (archerTroops > 0) {
    units.push({
      id: 'p-archer', side: 'player', name: '아군 궁병대', generalId: null,
      troopType: 'archer', x: 6, y: 10,
      troops: archerTroops, maxTroops: archerTroops, morale: 90,
      force: 58, wits: 45, acted: false, defending: false, alive: true, isGeneral: false,
    });
  }
  for (const d of fortress.defenders) {
    units.push({
      id: d.id, side: 'enemy', name: d.name, generalId: d.generalId,
      troopType: d.troopType, x: d.x, y: d.y,
      troops: d.troops, maxTroops: d.troops, morale: d.morale,
      force: d.force, wits: d.wits || 50, acted: false, defending: false, alive: true,
      isGeneral: Boolean(d.generalId),
    });
  }
  state.grain = Math.max(0, state.grain - fortress.sortieCost);
  const battle = {
    fortressId: fortress.id,
    turn: 1,
    gateHp: fortress.gateHp,
    gateMax: fortress.gateHp,
    gateOpen: false,
    duelUsed: false,
    units,
    log: [fortress.name + ' 앞에 진을 쳤다. 성문을 부수고 내성을 점령하라.'],
    over: null,
    result: null,
    startedTroops: total,
  };
  state.battle = battle;
  return battle;
}

function applyDamage(state, battle, attacker, defender, events) {
  const { damage, counter } = calcDamage(attacker, defender);
  defender.troops = Math.max(0, defender.troops - damage);
  defender.morale = Math.max(0, defender.morale - 3);
  events.push({
    type: 'popup', x: defender.x, y: defender.y,
    text: '-' + damage, kind: counter > 1 ? 'crit' : 'damage',
  });
  events.push({ type: 'sound', name: 'hit' });
  const label = counterLabel(attacker.troopType, defender.troopType);
  pushLog(
    battle, events,
    attacker.name + '의 공격! ' + defender.name + ' 병력 -' + damage +
      (label ? ' (' + label + ')' : '')
  );
  if (defender.troops <= 0 && defender.alive) {
    defender.alive = false;
    pushLog(battle, events, defender.name + subjectParticle(defender.name) + ' 무너졌다.');
    for (const u of battle.units) {
      if (!u.alive) continue;
      if (u.side === attacker.side) u.morale = Math.min(100, u.morale + 5);
      else u.morale = Math.max(0, u.morale - 10);
    }
  }
  syncTroops(state, battle);
  return damage;
}

function finishBattle(state, data, battle, outcome, events) {
  if (battle.over) return;
  const fortress = fortressById(data, battle.fortressId);
  const survivors = aliveUnits(battle, 'player').reduce((sum, u) => sum + u.troops, 0);
  let gold = 0;
  let grain = 0;
  let fame = 0;
  let equipmentName = null;
  if (outcome === 'win') {
    gold = fortress.reward.gold;
    grain = fortress.reward.grain;
    fame = fortress.reward.fame;
    const pool = EQUIPMENT_POOL.filter(
      (item) => !state.equipment.some((owned) => owned.id === item.id)
    );
    if (pool.length > 0) {
      const drop = pool[Math.floor(Math.random() * pool.length)];
      state.equipment.push(Object.assign({}, drop, { equipped: false }));
      equipmentName = drop.name;
    } else {
      gold += 500;
    }
    state.record.wins += 1;
  } else if (outcome === 'lose') {
    gold = 500;
    fame = 30;
    state.record.losses += 1;
  } else {
    gold = 400;
    grain = 200;
    fame = 80;
    state.record.retreats += 1;
  }
  state.gold += gold;
  state.grain += grain;
  state.fame += fame;
  state.troops = survivors;
  battle.over = outcome;
  battle.result = {
    outcome,
    captured: outcome === 'win',
    gold,
    grain,
    fame,
    equipmentName,
    losses: Math.max(0, battle.startedTroops - survivors),
    survivors,
  };
  const label = outcome === 'win' ? '승리' : outcome === 'lose' ? '패배' : '후퇴';
  pushLog(battle, events, label + '! 금 +' + gold + ', 명성 +' + fame);
  pushHomeLog(state, fortress.name + ' 공성 ' + label + '. 금 +' + gold + ', 명성 +' + fame);
  events.push({ type: 'sound', name: outcome === 'win' ? 'victory' : 'defeat' });
  events.push({ type: 'end', outcome });
}

function checkEnd(state, data, battle, events) {
  if (battle.over) return true;
  if (aliveUnits(battle, 'enemy').length === 0) {
    finishBattle(state, data, battle, 'win', events);
    return true;
  }
  if (aliveUnits(battle, 'player').length === 0) {
    finishBattle(state, data, battle, 'lose', events);
    return true;
  }
  return false;
}

function enemyPhase(state, data, battle, events) {
  const fortress = fortressById(data, battle.fortressId);
  for (const enemy of aliveUnits(battle, 'enemy')) enemy.defending = false;
  for (const enemy of aliveUnits(battle, 'enemy')) {
    if (battle.over) break;
    if (!enemy.alive) continue;
    const targets = aliveUnits(battle, 'player');
    if (targets.length === 0) break;
    const range = troopTypeById(data, enemy.troopType).attackRange;
    // AI 규칙: ① 성문 근처 아군 우선 ② 상성 유리 우선 ③ 병력 낮은 부대 마무리
    const nearGate = (u) =>
      fortress.gateCells.some((c) => Math.abs(c.x - u.x) + Math.abs(c.y - u.y) <= 1);
    let target;
    if (Math.random() < 0.2) {
      target = targets.slice().sort((a, b) => a.troops - b.troops)[0];
    } else {
      target = targets.slice().sort((a, b) => {
        const gateScore = (nearGate(a) ? 0 : 1) - (nearGate(b) ? 0 : 1);
        if (gateScore !== 0) return gateScore;
        const counterScore =
          (counterMultiplier(enemy.troopType, a.troopType) > 1 ? 0 : 1) -
          (counterMultiplier(enemy.troopType, b.troopType) > 1 ? 0 : 1);
        if (counterScore !== 0) return counterScore;
        return a.troops - b.troops;
      })[0];
    }
    if (manhattan(enemy, target) <= range) {
      applyDamage(state, battle, enemy, target, events);
    } else if (
      battle.gateOpen ||
      targets.some((u) => isInsideWalls(fortress, u.x, u.y))
    ) {
      // 성문이 열렸거나 아군이 성안에 들어오면 다가가서 막는다.
      const moveRange = troopTypeById(data, enemy.troopType).moveRange;
      const cells = reachableCells(fortress, battle, enemy, moveRange);
      let best = null;
      for (const path of cells.values()) {
        const dest = path[path.length - 1];
        const dist = manhattan(dest, target);
        if (!best || dist < best.dist) best = { dest, dist };
      }
      if (best && best.dist < manhattan(enemy, target)) {
        enemy.x = best.dest.x;
        enemy.y = best.dest.y;
        pushLog(battle, events, enemy.name + subjectParticle(enemy.name) + ' 아군 쪽으로 움직였다.');
      } else {
        enemy.defending = true;
      }
    } else if (enemy.troopType === 'infantry' && battle.gateHp < battle.gateMax) {
      // 성문이 공격받으면 성문 안쪽으로 붙어 지킨다.
      const guardCells = fortress.gateCells.map((c) => ({ x: c.x, y: c.y - 1 }));
      const moveRange = troopTypeById(data, enemy.troopType).moveRange;
      const cells = reachableCells(fortress, battle, enemy, moveRange);
      let best = null;
      for (const path of cells.values()) {
        const dest = path[path.length - 1];
        const dist = Math.min(...guardCells.map((g) => manhattan(dest, g)));
        if (!best || dist < best.dist) best = { dest, dist };
      }
      if (best) {
        enemy.x = best.dest.x;
        enemy.y = best.dest.y;
        pushLog(battle, events, enemy.name + subjectParticle(enemy.name) + ' 성문을 지키러 붙었다.');
      } else {
        enemy.defending = true;
      }
    } else {
      enemy.defending = true;
    }
    if (checkEnd(state, data, battle, events)) break;
  }
}

function afterPlayerAction(state, data, battle, events) {
  syncTroops(state, battle);
  if (checkEnd(state, data, battle, events)) return;
  const remaining = aliveUnits(battle, 'player').filter((u) => !u.acted);
  if (remaining.length === 0) {
    enemyPhase(state, data, battle, events);
    if (!battle.over) {
      battle.turn += 1;
      for (const u of aliveUnits(battle, 'player')) {
        u.acted = false;
        u.defending = false;
      }
      pushLog(battle, events, '— ' + battle.turn + '턴 —');
    }
  }
}

function playerUnit(battle, unitId) {
  const unit = battle.units.find((u) => u.id === unitId);
  if (!unit || !unit.alive || unit.side !== 'player' || unit.acted || battle.over) return null;
  return unit;
}

export function moveUnit(state, data, battle, unitId, path) {
  const events = [];
  const unit = playerUnit(battle, unitId);
  if (!unit || !Array.isArray(path) || path.length === 0) {
    return { ok: false, events, error: '이동할 수 없는 칸이다.' };
  }
  const fortress = fortressById(data, battle.fortressId);
  const moveRange = troopTypeById(data, unit.troopType).moveRange;
  const dest = path[path.length - 1];
  const cells = reachableCells(fortress, battle, unit, moveRange);
  if (!cells.has(dest.x + ',' + dest.y)) {
    return { ok: false, events, error: '이동할 수 없는 칸이다.' };
  }
  unit.x = dest.x;
  unit.y = dest.y;
  unit.acted = true;
  events.push({ type: 'sound', name: 'click' });
  pushLog(battle, events, unit.name + ' 이동.');
  if (
    battle.gateOpen &&
    dest.x === fortress.keepCell.x &&
    dest.y === fortress.keepCell.y
  ) {
    pushLog(battle, events, '내성을 점령했다!');
    finishBattle(state, data, battle, 'win', events);
    return { ok: true, events };
  }
  afterPlayerAction(state, data, battle, events);
  return { ok: true, events };
}

export function attackUnit(state, data, battle, unitId, targetId) {
  const events = [];
  const unit = playerUnit(battle, unitId);
  const target = battle.units.find((u) => u.id === targetId && u.alive && u.side === 'enemy');
  if (!unit || !target) return { ok: false, events, error: '공격 대상이 없다.' };
  const range = troopTypeById(data, unit.troopType).attackRange;
  if (manhattan(unit, target) > range) {
    return { ok: false, events, error: '사거리 밖이다.' };
  }
  unit.acted = true;
  applyDamage(state, battle, unit, target, events);
  afterPlayerAction(state, data, battle, events);
  return { ok: true, events };
}

export function defendUnit(state, data, battle, unitId) {
  const events = [];
  const unit = playerUnit(battle, unitId);
  if (!unit) return { ok: false, events, error: '행동할 수 없다.' };
  unit.defending = true;
  unit.acted = true;
  pushLog(battle, events, unit.name + ' 방어 태세. 받는 피해 -50%.');
  afterPlayerAction(state, data, battle, events);
  return { ok: true, events };
}

export function waitUnit(state, data, battle, unitId) {
  const events = [];
  const unit = playerUnit(battle, unitId);
  if (!unit) return { ok: false, events, error: '행동할 수 없다.' };
  unit.acted = true;
  pushLog(battle, events, unit.name + ' 대기.');
  afterPlayerAction(state, data, battle, events);
  return { ok: true, events };
}

export function duelUnit(state, data, battle, unitId, targetId) {
  const events = [];
  const unit = playerUnit(battle, unitId);
  const target = battle.units.find((u) => u.id === targetId && u.alive && u.side === 'enemy');
  if (!unit || !target) return { ok: false, events, error: '일기토 대상이 없다.' };
  if (battle.duelUsed) return { ok: false, events, error: '일기토는 1전투 1회만 가능하다.' };
  if (manhattan(unit, target) > 1) {
    return { ok: false, events, error: '인접한 적과만 일기토를 할 수 있다.' };
  }
  battle.duelUsed = true;
  unit.acted = true;
  const win = rollDuel(unit.force, target.force);
  events.push({ type: 'sound', name: 'duel' });
  if (win) {
    const damage = Math.max(1, Math.round(target.troops * 0.4));
    target.troops = Math.max(0, target.troops - damage);
    target.morale = Math.max(0, target.morale - 30);
    if (target.troops <= 0) target.alive = false;
    events.push({ type: 'popup', x: target.x, y: target.y, text: '-' + damage, kind: 'crit' });
    events.push({ type: 'duel', win: true, text: '일기토 승리! ' + target.name + ' 병력 -' + damage });
    pushLog(battle, events, '일기토 승리! ' + target.name + ' 병력 -' + damage + ', 사기 하락.');
  } else {
    const damage = Math.max(1, Math.round(unit.troops * 0.15));
    unit.troops = Math.max(0, unit.troops - damage);
    unit.morale = Math.max(0, unit.morale - 15);
    if (unit.troops <= 0) unit.alive = false;
    events.push({ type: 'popup', x: unit.x, y: unit.y, text: '-' + damage, kind: 'damage' });
    events.push({ type: 'duel', win: false, text: '일기토 패배… ' + unit.name + ' 병력 -' + damage });
    pushLog(battle, events, '일기토 패배… ' + unit.name + ' 병력 -' + damage + '.');
  }
  syncTroops(state, battle);
  afterPlayerAction(state, data, battle, events);
  return { ok: true, events };
}

export function breakGate(state, data, battle, unitId) {
  const events = [];
  const unit = playerUnit(battle, unitId);
  if (!unit) return { ok: false, events, error: '행동할 수 없다.' };
  if (battle.gateOpen) return { ok: false, events, error: '성문은 이미 열려 있다.' };
  const fortress = fortressById(data, battle.fortressId);
  const adjacent = fortress.gateCells.some(
    (c) => Math.abs(c.x - unit.x) + Math.abs(c.y - unit.y) <= 1
  );
  if (!adjacent) return { ok: false, events, error: '성문에 인접해야 부술 수 있다.' };
  unit.acted = true;
  const damage = gateDamage(unit);
  battle.gateHp = Math.max(0, battle.gateHp - damage);
  const gateCell = fortress.gateCells[0];
  events.push({ type: 'popup', x: gateCell.x, y: gateCell.y, text: '-' + damage, kind: 'crit' });
  events.push({ type: 'sound', name: 'gate' });
  pushLog(battle, events, unit.name + '이(가) 성문을 쳤다. 성문 강도 -' + damage + '.');
  if (battle.gateHp <= 0) {
    battle.gateOpen = true;
    pushLog(battle, events, '성문이 무너졌다! 통로가 열렸다.');
  }
  afterPlayerAction(state, data, battle, events);
  return { ok: true, events };
}

export function endTurn(state, data, battle) {
  const events = [];
  if (battle.over) return { ok: false, events, error: '전투가 끝났다.' };
  for (const u of aliveUnits(battle, 'player')) u.acted = true;
  afterPlayerAction(state, data, battle, events);
  return { ok: true, events };
}

export function retreat(state, data, battle) {
  const events = [];
  if (battle.over) return { ok: false, events, error: '전투가 끝났다.' };
  pushLog(battle, events, '후퇴를 결정했다.');
  finishBattle(state, data, battle, 'retreat', events);
  return { ok: true, events };
}
