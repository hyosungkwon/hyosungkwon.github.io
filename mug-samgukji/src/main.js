// 부트스트랩: 데이터 로드 → 상태 로드 → (새 게임이면 세력 선택) →
// 오프라인 정산(내정+전쟁 틱) → 첫 렌더.
// 전쟁 결산은 마지막 결산 시각 기준 경과 초 ÷ 틱 길이로 계산해,
// 탭이 백그라운드에 있거나 폰을 잠갔다 열어도 결과가 어긋나지 않는다.
import { loadData } from './data.js';
import {
  clearSave, completeTraining, createNewState, importSave, loadState, saveState,
  settleOffline,
} from './state.js';
import { accrualFor, OFFLINE_CAP_SECONDS } from './economy.js';
import {
  ensureWeeklyEvent, FACTION_INFO, settleWar, weeklyEventDefinition,
} from './war.js';
import { ensureDaily, recordMission } from './missions.js';
import { ensureSeason } from './meta.js';
import {
  celebrate, isModalOpen, maybePromptCharacterCreation, mount, processEvents,
  render, replaceState, showBanner, showFactionSelect, tickUi,
} from './ui.js';
import { playSound, setSoundEnabled } from './audio.js';
import { directionParticle, topicParticle } from './text.js';

const STAT_NAMES = { force: '무력', wits: '지력', leadership: '통솔' };

let state = null;
let data = null;
let lastTick = Date.now();
let lastSave = Date.now();
let awaitingFaction = false; // 세력 선택 전에는 틱·세이브를 멈춘다

function save() {
  if (awaitingFaction) return;
  if (saveState(state)) lastSave = Date.now();
}

function announceTraining(completed) {
  if (!completed) return;
  if (!completed.recorded) {
    recordMission(state, 'train', completed.count || 1,
      completed.completedAt || Date.now());
  }
  const who = completed.generalId === 'character' && state.character
    ? state.character.name + ' ' : '';
  const countNote = completed.count > 1
    ? '연속 수련 ' + completed.count + '회 완료. ' : '';
  const refundNote = completed.refunded > 0
    ? ' 남은 예약 금 ' + completed.refunded + '을 돌려받았다.' : '';
  if (completed.value) {
    showBanner(countNote + who + STAT_NAMES[completed.stat] + ' +1! 이제 ' +
      completed.value + '이다.' + refundNote);
  } else if (completed.capped) {
    const statName = STAT_NAMES[completed.stat];
    showBanner(countNote + who + statName + topicParticle(statName) +
      ' 상한에 닿아 더 오르지 않는다.' + refundNote);
  } else {
    showBanner(countNote + who + STAT_NAMES[completed.stat] +
      ' 숙련도가 올랐다.' + refundNote);
  }
  playSound('train');
}

// 오래 비운 사이 전쟁 결산의 큰 사건만 오프라인 카드에 붙인다.
function attachWarSummary(events) {
  const major = events.filter((e) => e.type === 'log' && e.major).map((e) => e.text);
  if (major.length === 0) return;
  if (!state.pendingOffline) {
    state.pendingOffline = { gold: 0, grain: 0, seconds: 0, capped: false };
  }
  const prev = state.pendingOffline.warSummary || [];
  state.pendingOffline.warSummary = prev.concat(major).slice(-6);
}

// 시즌이 끝나면 정산 결과를 알리고 새 시즌을 연다.
function rollWeeklyEvent(now) {
  const result = ensureWeeklyEvent(state, data, now);
  if (!result.changed) return false;
  const definition = weeklyEventDefinition(result.event.id);
  const fortress = data.fortresses.find((f) => f.id === result.event.castleId);
  const destName = fortress ? fortress.name : '지도';
  showBanner(definition.icon + ' 주간 이벤트 ' + definition.name + ' 시작! ' +
    destName + directionParticle(destName) + ' 부대를 보내자.');
  return true;
}

function rollSeason(now) {
  const ended = ensureSeason(state, now);
  if (ended.length === 0) return false;
  const last = ended[ended.length - 1];
  const reward = last.reward || {};
  showBanner('🏆 시즌 ' + last.number + ' 종료! 목표 ' + last.goalsDone +
    '개 달성' + (reward.gold ? ' · 정산 금 +' +
      Math.floor(reward.gold).toLocaleString('ko-KR') : '') +
    '. 시즌 ' + (last.number + 1) + ' 시작!');
  celebrate('season', '🏆 시즌 ' + (last.number + 1) + ' 시작!');
  playSound('fanfare');
  return true;
}

function tick() {
  const now = Date.now();
  const elapsedSeconds = (now - lastTick) / 1000;
  lastTick = now;
  if (awaitingFaction) return;
  if (elapsedSeconds > 90) {
    // 오래 비운 구간의 성과가 새 날짜·시즌·주간 이벤트에 잘못 쌓이지 않게
    // 오프라인·전쟁 정산을 먼저 하고, 기간 교체는 그 뒤에 한다.
    const summary = settleOffline(state, now);
    const war = settleWar(state, data, now, OFFLINE_CAP_SECONDS);
    processEvents(war.events.filter((e) => e.type !== 'banner'));
    attachWarSummary(war.events);
    if (summary) announceTraining(summary.trainingCompleted);
    ensureDaily(state, now);
    rollSeason(now);
    rollWeeklyEvent(now);
    save();
    if (!isModalOpen()) render();
    return;
  }
  if (ensureDaily(state, now)) save();
  if (rollSeason(now)) save();
  if (rollWeeklyEvent(now)) save();
  if (elapsedSeconds > 0) {
    const accrual = accrualFor(state, elapsedSeconds, 3600);
    state.gold += accrual.gold;
    state.grain += accrual.grain;
  }
  const war = settleWar(state, data, now, 600);
  if (war.ticks > 0) {
    processEvents(war.events);
    save();
    if (!isModalOpen()) render();
  }
  if (state.training && now >= state.training.endsAt) {
    let completed = null;
    let completedCount = 0;
    while (state.training && now >= state.training.endsAt) {
      const done = completeTraining(state);
      if (!done) break;
      completed = done;
      completedCount += 1;
    }
    if (completed) completed.count = completedCount;
    announceTraining(completed);
    save();
    if (!isModalOpen()) render();
    return;
  }
  tickUi();
  if (now - lastSave > 15000) save();
}

function pickFaction(factionId) {
  state = createNewState(data, Date.now(), factionId);
  ensureWeeklyEvent(state, data, Date.now());
  awaitingFaction = false;
  setSoundEnabled(state.settings.sound);
  replaceState(state);
  lastTick = Date.now();
  save();
  render();
  showBanner(FACTION_INFO[factionId].name + '군으로 시작했다. 지도를 보고 병력을 보내자.');
  // 첫 화면은 지도를 바로 보여주고, 첫 점령 뒤 군주 만들기를 권유한다.
}

async function boot() {
  try {
    data = await loadData();
  } catch (err) {
    console.error('데이터 로드 실패', err);
    document.getElementById('screen').innerHTML =
      '<section class="card"><h2>데이터를 불러오지 못했습니다.</h2>' +
      '<p>정적 서버로 열어 주세요(<code>python -m http.server</code>).</p></section>';
    return;
  }
  const loaded = loadState(data, Date.now());
  state = loaded.state;
  setSoundEnabled(state.settings.sound);
  awaitingFaction = loaded.isNew;
  let summary = null;
  let warEvents = [];
  let seasonEnded = [];
  if (!awaitingFaction) {
    const bootNow = Date.now();
    // 지난 구간의 전쟁·내정 성과를 먼저 결산한 뒤 날짜·시즌·주간을 넘긴다.
    summary = settleOffline(state, bootNow);
    const war = settleWar(state, data, bootNow, OFFLINE_CAP_SECONDS);
    warEvents = war.events;
    attachWarSummary(warEvents);
    ensureDaily(state, bootNow);
    seasonEnded = ensureSeason(state, bootNow);
    ensureWeeklyEvent(state, data, bootNow);
  }
  mount(state, data, {
    save,
    onSoundChange: (enabled) => setSoundEnabled(enabled),
    resetGame: () => {
      clearSave();
      awaitingFaction = true;
      showFactionSelect(pickFaction);
    },
    importGame: (code) => {
      try {
        const importNow = Date.now();
        state = importSave(code, data, importNow);
        // 가져온 세이브도 지난 구간을 먼저 결산해 내정·전쟁 성과가 사라지지 않게 한다.
        const summary = settleOffline(state, importNow);
        const war = settleWar(state, data, importNow, OFFLINE_CAP_SECONDS);
        attachWarSummary(war.events);
        ensureDaily(state, importNow);
        ensureSeason(state, importNow);
        ensureWeeklyEvent(state, data, importNow);
        if (summary) announceTraining(summary.trainingCompleted);
        awaitingFaction = false;
        setSoundEnabled(state.settings.sound);
        replaceState(state);
        lastTick = Date.now();
        save();
        return null;
      } catch (err) {
        console.error('세이브 가져오기 실패', err);
        return '세이브 코드를 읽을 수 없다. 코드를 확인하자.';
      }
    },
  });
  if (awaitingFaction) {
    showFactionSelect(pickFaction);
  } else {
    processEvents(warEvents.filter((e) =>
      e.type === 'equipment-drop' || e.type === 'general-copy'));
    if (seasonEnded.length > 0) {
      const last = seasonEnded[seasonEnded.length - 1];
      showBanner('🏆 시즌 ' + last.number + ' 종료 정산 완료. 시즌 ' +
        (last.number + 1) + ' 시작! 기록은 🏆 시즌·기록에서 볼 수 있다.');
    }
    if (loaded.recovered) {
      showBanner('세이브가 손상되어 새 게임으로 복구했다. 원본은 백업해 뒀다.');
    } else if (summary && summary.trainingCompleted) {
      announceTraining(summary.trainingCompleted);
    }
    save();
    // 군주 없는 기존 세이브는 첫 점령을 마친 뒤 접속 시 한 번 생성 화면으로 유도한다.
    // '나중에 하기'를 고른 적이 있으면 다시 띄우지 않고 게임을 막지 않는다.
    if (state.record && state.record.captures > 0) {
      maybePromptCharacterCreation(false);
    }
  }
  lastTick = Date.now();
  setInterval(tick, 1000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') save();
  });
  window.addEventListener('beforeunload', save);
}

boot();

// PWA: 홈 화면 설치·오프라인 실행. 서비스 워커는 같은 폴더 범위만 맡는다.
// 배포된 새 워커가 활성화되면 한 번만 자동 새로고침해 옛 화면이 남지 않게
// 한다. 첫 설치(기존 컨트롤러 없음)에서는 새로고침하지 않는다. 세이브는
// beforeunload 저장으로 지켜진다.
if ('serviceWorker' in navigator &&
    (location.protocol === 'https:' || location.hostname === 'localhost' ||
     location.hostname === '127.0.0.1')) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  let swReloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || swReloading) return;
    swReloading = true;
    location.reload();
  });
  window.addEventListener('load', () => {
    // updateViaCache: 'none'으로 sw.js 자체가 HTTP 캐시에 잡히지 않게 하고,
    // 접속할 때마다 업데이트를 직접 확인한다.
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
      .then((registration) => registration.update())
      .catch((err) => {
        console.error('서비스 워커 등록 실패', err);
      });
  });
}
