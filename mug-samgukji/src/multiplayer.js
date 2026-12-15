// Firebase 실시간 멀티 준비 코드. 실제 프로젝트 연결·키 입력·네트워크
// 요청은 하지 않는다. 설정이 비어 있으면 항상 로컬 싱글 폴백으로
// 동작해 기존 게임이 깨지지 않는다. 설계 전문은 FIREBASE_MULTIPLAYER.md.

// 연결 자리. 실제 도입 때 firebaseConfig를 채우고 enabled를 켠다.
// 비밀키가 아닌 웹 설정값만 들어갈 자리이며, 지금은 전부 비어 있다.
export const MULTIPLAYER_CONFIG = {
  enabled: false,
  provider: 'firebase',
  firebaseConfig: null,
  // 동기화 범위: 전쟁 상태만 공유하고 개인 자원·장수는 로컬에 둔다.
  syncPaths: [
    'war.castles', 'war.contingents', 'war.marches', 'war.chatLog',
    'war.factionTargets', 'war.fallenFactions', 'war.event',
  ],
  tickAuthority: 'host', // 방장 1명이 5초 틱 결산을 맡는 방식(설계 문서 참조)
};

export function emptyMultiplayer() {
  return {
    mode: 'local', // 'local' | 'online' (online은 실제 연결 후에만)
    roomId: null,
    factionRoom: null,
    lastSyncAt: 0,
    pendingActions: 0,
  };
}

export function normalizeMultiplayer(raw) {
  const base = emptyMultiplayer();
  if (!raw || typeof raw !== 'object') return base;
  // 실제 연결이 꺼져 있는 동안에는 옛 세이브에 online이 적혀 있어도
  // 로컬 폴백으로 되돌려 싱글이 깨지지 않게 한다.
  base.mode = MULTIPLAYER_CONFIG.enabled && raw.mode === 'online'
    ? 'online' : 'local';
  base.roomId = typeof raw.roomId === 'string' ? raw.roomId : null;
  base.factionRoom = typeof raw.factionRoom === 'string' ? raw.factionRoom : null;
  base.lastSyncAt = Math.max(0, Math.floor(Number(raw.lastSyncAt) || 0));
  base.pendingActions = Math.max(0, Math.floor(Number(raw.pendingActions) || 0));
  return base;
}

export function multiplayerStatus(state) {
  const mp = state && state.multiplayer ? state.multiplayer : emptyMultiplayer();
  const configured = Boolean(MULTIPLAYER_CONFIG.enabled &&
    MULTIPLAYER_CONFIG.firebaseConfig);
  return {
    configured,
    online: configured && mp.mode === 'online',
    mode: configured && mp.mode === 'online' ? 'online' : 'local',
    label: configured && mp.mode === 'online'
      ? '실시간 멀티 연결됨'
      : '로컬 싱글 플레이 (멀티 연결 준비 중)',
  };
}

// 서버에 올릴 동기화 스냅샷을 만든다. 개인 자원·장수·장비는 빼고
// 전쟁 상태만 담아, 실제 연결 때 그대로 쓸 수 있게 경계를 정한다.
export function buildSyncSnapshot(state, now) {
  const war = state && state.war ? state.war : {};
  return {
    schema: 1,
    at: Math.floor((now || Date.now()) / 1000),
    playerFaction: state ? state.playerFaction : null,
    tickCount: war.tickCount || 0,
    castles: war.castles || {},
    marches: war.marches || [],
    chatLog: (war.chatLog || []).slice(-50),
    factionTargets: war.factionTargets || {},
    fallenFactions: war.fallenFactions || {},
    event: war.event || null,
  };
}

// 연결이 없으면 아무것도 보내지 않고 로컬 폴백 결과를 돌려준다.
// 실제 도입 때는 이 자리에서 방 문서에 스냅샷을 쓰는 코드로 교체한다.
export function requestSync(state, now) {
  const status = multiplayerStatus(state);
  if (!status.online) {
    return { ok: true, sent: false, mode: 'local', snapshot: null };
  }
  return {
    ok: true,
    sent: false,
    mode: 'online',
    snapshot: buildSyncSnapshot(state, now),
  };
}
