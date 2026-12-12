// 부트스트랩: 데이터 로드 → 상태 로드 → 오프라인 정산 → 첫 렌더.
import { loadData } from './data.js';
import {
  clearSave, completeTraining, createNewState, importSave, loadState, saveState,
  settleOffline,
} from './state.js';
import { accrualFor } from './economy.js';
import { mount, render, replaceState, showBanner, tickUi } from './ui.js';
import { playSound, setSoundEnabled } from './audio.js';

const STAT_NAMES = { force: '무력', wits: '지력', leadership: '통솔' };

let state = null;
let data = null;
let lastTick = Date.now();
let lastSave = Date.now();

function save() {
  if (saveState(state)) lastSave = Date.now();
}

function announceTraining(completed) {
  if (!completed) return;
  if (completed.value) {
    showBanner(STAT_NAMES[completed.stat] + ' +1! 이제 ' + completed.value + '이다.');
  } else {
    showBanner(STAT_NAMES[completed.stat] + ' 숙련도가 올랐다.');
  }
  playSound('train');
}

function tick() {
  const now = Date.now();
  const elapsedSeconds = (now - lastTick) / 1000;
  lastTick = now;
  if (elapsedSeconds > 90) {
    // 오래 자리를 비웠으면 오프라인 정산으로 처리한다.
    const summary = settleOffline(state, now);
    if (summary) {
      announceTraining(summary.trainingCompleted);
      save();
      render();
      return;
    }
  } else if (elapsedSeconds > 0) {
    const accrual = accrualFor(state, elapsedSeconds, 3600);
    state.gold += accrual.gold;
    state.grain += accrual.grain;
  }
  if (state.training && now >= state.training.endsAt) {
    const completed = completeTraining(state);
    announceTraining(completed);
    save();
    render();
    return;
  }
  tickUi();
  if (now - lastSave > 15000) save();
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
  const summary = settleOffline(state, Date.now());
  mount(state, data, {
    save,
    onSoundChange: (enabled) => setSoundEnabled(enabled),
    resetGame: () => {
      clearSave();
      state = createNewState(data, Date.now());
      setSoundEnabled(state.settings.sound);
      replaceState(state);
      save();
    },
    importGame: (code) => {
      try {
        state = importSave(code, data, Date.now());
        setSoundEnabled(state.settings.sound);
        replaceState(state);
        save();
        return null;
      } catch (err) {
        console.error('세이브 가져오기 실패', err);
        return '세이브 코드를 읽을 수 없다. 코드를 확인하자.';
      }
    },
  });
  if (loaded.recovered) {
    showBanner('세이브가 손상되어 새 게임으로 복구했다. 원본은 백업해 뒀다.');
  } else if (summary && summary.trainingCompleted) {
    announceTraining(summary.trainingCompleted);
  }
  save();
  lastTick = Date.now();
  setInterval(tick, 1000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') save();
  });
  window.addEventListener('beforeunload', save);
}

boot();
