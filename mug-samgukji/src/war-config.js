// 전쟁 정적 설정·상수·난이도 곡선·세력/관직/주간 이벤트 정의.
// war.js에서 핵심 규칙과 분리해 가독성과 유지보수성을 높인다.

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

export const UNIT_CAP_BASE = 200;
export const UNIT_CAP_PER_RANK = 100;
export const UNIT_CAP_PER_LEADERSHIP = 4;
export const DEFAULT_UNIT_LEADERSHIP = 60;

export const MAX_CHALLENGE_LEVEL = 5;

export function difficultyProfile(state) {
  const rank = Math.max(0, Math.min(RANKS.length - 1, state.rank || 0));
  const season = Math.max(1,
    Math.floor(state.meta && state.meta.season
      ? state.meta.season.number || 1 : 1));
  const seasonStep = Math.min(6, season - 1);
  // 천하통일 뒤 선택하는 도전 단계. 적만 세지는 게 아니라 전쟁 보상도
  // 함께 올라, 성장한 군주·장수·장비를 들고 다시 도전할 이유가 된다.
  const challengeLevel = Math.max(0, Math.min(MAX_CHALLENGE_LEVEL,
    Math.floor(state.campaign && state.campaign.challengeLevel || 0)));
  return {
    rank,
    season,
    challengeLevel,
    // 도전 단계는 계정 성장(군주·도감·장비)을 들고 오는 2회차용이라
    // 단계당 적 전투력 +9%로 강하게 잡되, 회복은 +8%로 낮춰 눈덩이를 줄인다.
    // 관직·시즌·도전이 겹쳐도 전투력 배율은 1.60, 회복은 1.65를 넘지 않는다.
    aiPowerMultiplier: Math.min(1.6, 1 + rank * 0.02 + seasonStep * 0.015 +
      challengeLevel * 0.09),
    aiRegenMultiplier: Math.min(1.65, 1 + rank * 0.03 + seasonStep * 0.02 +
      challengeLevel * 0.08),
    garrisonPowerMultiplier: Math.min(1.6, 1 + rank * 0.02 + seasonStep * 0.02 +
      challengeLevel * 0.09),
    garrisonRegenMultiplier: Math.min(1.65, 1 + rank * 0.03 + seasonStep * 0.02 +
      challengeLevel * 0.08),
    warRewardMultiplier: 1 + challengeLevel * 0.10,
  };
}

export const WEEKLY_EVENTS = [
  {
    id: 'yellow-turban', name: '황건 잔당 토벌', icon: '🟨',
    troopType: 'infantry', baseTroops: 750,
    desc: '노란 두건을 두른 잔당이 성 밖에 진을 쳤다.',
    reward: { gold: 8000, grain: 2500, fame: 500 },
  },
  {
    id: 'western-warlord', name: '서량 군벌 토벌', icon: '🐎',
    troopType: 'cavalry', baseTroops: 850,
    desc: '서량 기병을 거느린 군벌이 길을 끊고 있다.',
    reward: { gold: 9000, grain: 2500, fame: 550 },
  },
  {
    id: 'river-bandits', name: '장강 수적 소탕', icon: '⛵',
    troopType: 'archer', baseTroops: 700,
    desc: '강가에 숨어 화살을 쏘는 수적 무리가 나타났다.',
    reward: { gold: 7500, grain: 3000, fame: 450 },
  },
  {
    id: 'northern-raiders', name: '북방 기병대 격퇴', icon: '🏹',
    troopType: 'cavalry', baseTroops: 800,
    desc: '북쪽에서 내려온 기병대가 성 주변을 맴돈다.',
    reward: { gold: 8500, grain: 2000, fame: 500 },
  },
  {
    id: 'rebel-supply', name: '반군 보급대 습격', icon: '🧭',
    troopType: 'strategist', baseTroops: 820,
    desc: '책사를 앞세운 반군 보급대가 산길을 따라 이동 중이다.',
    reward: { gold: 8200, grain: 3200, fame: 520 },
  },
  {
    id: 'local-lords', name: '호족 연합 토벌', icon: '🏯',
    troopType: 'infantry', baseTroops: 900,
    desc: '성 밖 호족들이 연합해 세금을 가로채고 있다.',
    reward: { gold: 8800, grain: 2800, fame: 560 },
  },
  {
    id: 'mountain-bandits', name: '산적 연합 소탕', icon: '⛰',
    troopType: 'archer', baseTroops: 780,
    desc: '산길을 점거한 산적들이 궁수를 앞세워 통행세를 뜯는다.',
    reward: { gold: 7800, grain: 2600, fame: 480 },
  },
  {
    id: 'black-robe', name: '흑의 책사단 토벌', icon: '🖤',
    troopType: 'strategist', baseTroops: 840,
    desc: '검은 옷의 책사들이 성 밖에 진법을 펼치고 있다.',
    reward: { gold: 8400, grain: 2900, fame: 540 },
  },
];

export function weeklyEventDefinition(id) {
  return WEEKLY_EVENTS.find((event) => event.id === id) || WEEKLY_EVENTS[0];
}

export const CHAT_LINES = {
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
    '{castle}{obj} 노린다. 집결을 서둘러라.',
    '타겟은 {castle}. 성문이 열릴 때까지 밀어붙이자.',
  ],
  reinforce: [
    '증원을 보냈다. 조금만 버텨라.',
    '내 병력이 뒤따라간다. 전열을 유지해라.',
    '합류하겠다. 성문 앞에서 보자.',
  ],
  withdraw: [
    '전열을 접는다. 병력을 모아 다시 온다.',
    '지금은 물러난다. 다음 기회를 노리자.',
    '철수한다. 수비부터 다시 세우자.',
  ],
  targetResponse: [
    '타겟 확인했다. 병력을 준비하겠다.',
    '알겠다. {castle} 쪽으로 움직이겠다.',
    '지원하겠다. 도착하면 신호를 보내라.',
  ],
  support: [
    '지원 요청 확인했다. 지금 간다.',
    '내 부대가 합류한다. 버텨라.',
    '병력을 보냈다. 함께 밀어붙이자.',
  ],
};
