import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createNewState, normalizeState } from '../src/state.js';
import {
  CHECKIN_REWARDS, checkinStatus, claimDailyCheckin, exportFriendSnapshot,
  parseFriendSnapshot, weeklyLeaderboard, weeklyPlayerScore,
} from '../src/retention.js';

const load = (name) => JSON.parse(
  readFileSync(new URL('../data/' + name, import.meta.url)));
const data = {
  generals: load('generals.json'),
  troopTypes: load('troopTypes.json'),
  fortresses: load('fortresses.json'),
  members: load('members.json'),
};
const DAY_MS = 24 * 60 * 60 * 1000;
const DAY1 = new Date(2026, 11, 14, 9, 0, 0).getTime();
let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log('ok -', name);
}

check('7일 연속 접속 보상: 일차 진행·중복 방지·결석 시 리셋·7일차 순환', () => {
  const state = createNewState(data, DAY1, 'wu');
  assert.equal(CHECKIN_REWARDS.length, 7);
  for (let d = 1; d <= 7; d += 1) {
    const now = DAY1 + (d - 1) * DAY_MS;
    const status = checkinStatus(state, now);
    assert.equal(status.canClaim, true);
    assert.equal(status.nextDay, d);
    const goldBefore = state.gold;
    const claimed = claimDailyCheckin(state, now);
    assert.equal(claimed.ok, true);
    assert.equal(claimed.day, d);
    assert.equal(state.gold, goldBefore + CHECKIN_REWARDS[d - 1].gold);
    // 같은 날 재수령 차단
    assert.equal(claimDailyCheckin(state, now + 3600_000).ok, false);
  }
  // 8일째(연속) → 1일차로 순환
  assert.equal(checkinStatus(state, DAY1 + 7 * DAY_MS).nextDay, 1);
  // 이틀 결석 후 → 1일차로 리셋
  const s2 = createNewState(data, DAY1, 'shu');
  claimDailyCheckin(s2, DAY1);
  claimDailyCheckin(s2, DAY1 + DAY_MS);
  assert.equal(checkinStatus(s2, DAY1 + 4 * DAY_MS).nextDay, 1);
});

check('주간 리더보드: 내 점수가 반영되고 내림차순으로 순위가 매겨진다', () => {
  const state = createNewState(data, DAY1, 'wei');
  state.weekly.progress.capture = 5;
  state.weekly.progress.defend = 3;
  state.meta.season.progress.kills = 2000;
  const score = weeklyPlayerScore(state);
  assert.ok(score > 1000);
  const board = weeklyLeaderboard(state, DAY1);
  assert.ok(board.entries.length >= 13);
  assert.equal(board.myScore, score);
  assert.ok(board.myPosition >= 1 && board.myPosition <= board.entries.length);
  for (let i = 1; i < board.entries.length; i += 1) {
    assert.ok(board.entries[i - 1].score >= board.entries[i].score);
  }
  const loaded = normalizeState(JSON.parse(JSON.stringify(state)), data, DAY1);
  assert.equal(loaded.checkin.streak, 0);
});

check('친구 코드: 읽기 전용 스냅샷 내보내기·해석과 잘못된 코드 거부', () => {
  const state = createNewState(data, DAY1, 'shu');
  state.rank = 3;
  state.fame = 2400;
  state.record.captures = 9;
  state.winStreak = 4;
  const code = exportFriendSnapshot(state, data, DAY1);
  assert.ok(code.startsWith('MUG1-'));
  const parsed = parseFriendSnapshot(code);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.snapshot.faction, 'shu');
  assert.equal(parsed.snapshot.rankName, '태수');
  assert.equal(parsed.snapshot.captures, 9);
  assert.equal(parsed.snapshot.winStreak, 4);
  assert.equal(parsed.snapshot.fame, 2400);

  assert.equal(parseFriendSnapshot('BAD-CODE').ok, false);
  assert.equal(parseFriendSnapshot('MUG1-!!!invalid!!!').ok, false);
});

check('코드 위생: 지도 이미지 분리(assets/map.webp) 및 CSS 경량화 확인', () => {
  const mapUrl = new URL('../assets/map.webp', import.meta.url);
  assert.equal(existsSync(mapUrl), true, 'assets/map.webp가 존재해야 한다');
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /data:image\/webp;base64/);
  assert.match(css, /url\("\.\/assets\/map\.webp"\)/);
  assert.ok(css.length < 100_000, 'base64 분리 후 styles.css는 100KB 미만이어야 한다');
});

console.log(passed + ' retention/hygiene checks passed');
