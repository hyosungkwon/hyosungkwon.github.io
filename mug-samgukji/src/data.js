// data/*.json fetch + 기본 검증. 실패하면 한국어 에러를 던진다.
import { AI_PERSONALITIES } from './ai-users.js';

async function fetchJson(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(path + ' 응답 ' + res.status);
  return res.json();
}

function requireArray(value, name) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(name + ' 데이터가 비어 있습니다.');
  }
  return value;
}

export async function loadData() {
  const [generals, troopTypes, fortresses, members] = await Promise.all([
    fetchJson('./data/generals.json'),
    fetchJson('./data/troopTypes.json'),
    fetchJson('./data/fortresses.json'),
    fetchJson('./data/members.json'),
  ]);
  requireArray(generals, '장수');
  requireArray(troopTypes, '병종');
  requireArray(fortresses, '성채');
  requireArray(members, '세력원');
  for (const t of troopTypes) {
    if (!t.id || !t.name || !t.icon) throw new Error('병종 데이터 형식이 올바르지 않습니다.');
  }
  const fortressIds = new Set(fortresses.map((f) => f.id));
  for (const f of fortresses) {
    if (!f.id || !f.name || !f.owner || !Array.isArray(f.neighbors) ||
        typeof f.x !== 'number' || typeof f.y !== 'number' ||
        typeof f.garrisonMax !== 'number') {
      throw new Error('성채 데이터 형식이 올바르지 않습니다.');
    }
    for (const neighbor of f.neighbors) {
      if (!fortressIds.has(neighbor)) {
        throw new Error('성채 인접 관계가 올바르지 않습니다: ' + f.id + ' → ' + neighbor);
      }
    }
  }
  const memberIds = new Set();
  const memberCounts = {};
  for (const m of members) {
    if (!m.id || !m.name || !m.faction || typeof m.poolMax !== 'number' ||
        !AI_PERSONALITIES[m.personality] ||
        !Number.isInteger(m.rank) || m.rank < 0 || m.rank > 7 ||
        memberIds.has(m.id)) {
      throw new Error('AI 유저 데이터 형식이 올바르지 않습니다.');
    }
    memberIds.add(m.id);
    memberCounts[m.faction] = (memberCounts[m.faction] || 0) + 1;
  }
  // 여덟 세력마다 AI 유저가 정확히 다섯 명씩 있어야 한다.
  if (members.length !== 40 ||
      Object.keys(memberCounts).length !== 8 ||
      Object.values(memberCounts).some((count) => count !== 5)) {
    throw new Error('AI 유저는 세력마다 다섯 명씩 필요합니다.');
  }
  return { generals, troopTypes, fortresses, members };
}

export function troopTypeById(data, id) {
  return data.troopTypes.find((t) => t.id === id) || data.troopTypes[0];
}

export function generalById(data, id) {
  return data.generals.find((g) => g.id === id) || null;
}

export function fortressById(data, id) {
  return data.fortresses.find((f) => f.id === id) || data.fortresses[0];
}
