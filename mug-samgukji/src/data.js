// data/*.json fetch + 기본 검증. 실패하면 한국어 에러를 던진다.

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
  const [generals, troopTypes, fortresses] = await Promise.all([
    fetchJson('./data/generals.json'),
    fetchJson('./data/troopTypes.json'),
    fetchJson('./data/fortresses.json'),
  ]);
  requireArray(generals, '장수');
  requireArray(troopTypes, '병종');
  requireArray(fortresses, '성채');
  for (const t of troopTypes) {
    if (!t.id || !t.name || !t.icon) throw new Error('병종 데이터 형식이 올바르지 않습니다.');
  }
  for (const f of fortresses) {
    if (!f.id || !f.gridSize || !Array.isArray(f.defenders)) {
      throw new Error('성채 데이터 형식이 올바르지 않습니다.');
    }
  }
  return { generals, troopTypes, fortresses };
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
