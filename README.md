# hyosungkwon.github.io — 통합 런처 포털

효성님의 웹앱 5개를 한 화면에 모은 런처 페이지입니다. `https://hyosungkwon.github.io/` (GitHub Pages, HTTPS 강제).

## 지금 올라가 있는 카드 (5개)

| 카드 | 링크 | 분류 | 현재 버전 · 최근 갱신 (2026-12-07 실측) |
| --- | --- | --- | --- |
| SweetHome | https://hyosungkwon.github.io/sweethome/ | 투자·자산 | **v1.20.0** · 12-07 (PC Playwright 호가 수집 실수집 성공) |
| Stock Platform | https://hyosungkwon.github.io/stock-platform/ | 투자·자산 | **Phase 8 완료** (`c0070a3`) · 12-06 (ES 모듈 11개·주문 상한·웹 설정 저장) |
| Mind Arena | https://hyosungkwon.github.io/mind-arena/ | 게임 | **v7.0.1** · 12-07 (**50종** · 50종 전수 390/360px QA 통과) |
| Land RPG | https://hyosungkwon.github.io/land-rpg/ | 게임 | **v8.18.0** · 11-28 (기능 변경 없음 · 다음 단계는 저장소 `GEMINI_NEXT_TASKS.md`) |
| 유아의 놀이터 | https://hyosungkwon.github.io/land-rpg/kids-app/ | 우리 아이 | **4단계 완료** · 11-27 (land-rpg 저장소 내부 `kids-app/`) |

- 버전 근거: 각 앱의 `data/meta.json` · `frontend/src/constants/appVersion.js` · `js/data.js` · `src/data.js` · `VERSION`(sw.js)을 실제로 읽어 확인했습니다.
- 전부 HTTP 200 · GitHub Pages 배포 정상.

## 구조

- `index.html` 하나로 동작합니다 (CSS·JS 인라인, 외부 프레임워크·폰트 없음).
- 카테고리 필터 칩(전체 / 투자·자산 / 게임 / 우리 아이)으로 카드를 걸러 볼 수 있고, 개수 표시가 함께 바뀝니다.
- 카드는 새 탭에서 열립니다(`target="_blank" rel="noopener"`).
- `.nojekyll`을 두어 Jekyll 처리를 건너뜁니다.

## 새 앱 카드 추가하는 법

`index.html`의 `<a class="card" …>` 하나를 통째로 복사해
`href`, `data-cat`(`invest` | `game` | `kids`), `--a`(강조색), 아이콘·제목·태그·설명만 바꾸면 됩니다.
필터 칩의 개수(`<b>5</b>`), 상단 `5개`, 그리고 이 README 표도 같이 고쳐 주세요.

---

## 상태 점검에서 나온 것 (2026-12-07)

### 지금 카드 설명 중 실제와 다른 것 1건

| 카드 | 현재 문구 | 실제 | 조치 |
|---|---|---|---|
| Mind Arena | "더 지니어스·데블스플랜류 두뇌 심리전 · AI 대전 · **돌려쓰기**" | 돌려쓰기(한 기기 교대) 모드는 **v4.13.0에서 제거**됐고, 지금은 **AI 대전 + 실시간 온라인 2~8인**이다 | **다음에 `index.html`에서 문구 수정**(예: `AI 대전 · 온라인 2~8인 · 50종`) |

### 다음 단계 (우선순위 순 · 모두 `index.html` 코드 수정 = PC 작업)

1. **카드 문구 현행화** — 위 Mind Arena 1건 + Land RPG("부동산 거래소와 이어진…" → 거래소는 게스트 전용 통합 경제로 바뀜), 유아의 놀이터("그림 놀이 · 미니게임 · 예비 초1 학습" 유지 가능).
2. **카드에 버전·업데이트 배지** — 카드마다 `v1.20.0` 같은 작은 배지를 붙인다. 값을 손으로 쓰지 말고 **각 앱이 이미 공개하는 JSON을 읽는다**:
   - SweetHome: `sweethome/data/meta.json` → `exported_at` · `listings_as_of`
   - Stock Platform: `stock-platform/data/meta.json` → `generated_at`
   - Mind Arena: `mind-arena/js/data.js` → `APP_VERSION` (모듈이라 fetch 후 정규식 추출)
   - Land RPG: `land-rpg/src/data.js` → `APP_VERSION`
   - 실패하면 배지를 숨긴다(빈 값·`undefined` 표시 금지 · CORS 실패는 조용히 무시).
3. **"최근 업데이트 순" 정렬 토글** — 위 배지의 타임스탬프를 재사용. 기본은 지금의 고정 순서 유지.
4. **PWA 아이콘 통일** — 지금 아이콘은 이모지(🏠📈🧠🗺️🌟). 홈 화면에 추가했을 때 앱별로 구분되도록 각 앱의 `manifest.json` 아이콘과 톤을 맞춘다(선택).
5. **링크 자동 점검** — 앱 주소 5개가 200인지 주 1회 확인하는 Actions(또는 NAS n8n) 1개. 카드가 죽은 링크가 되는 것을 막는다.

> **이 저장소는 문서·카드만 있는 정적 페이지**라 위 작업의 위험은 낮다. 다만 **다른 앱의 저장소·설정은 건드리지 않는다.**

## 작업 기록

- 2026-12-04: 저장소 최초 생성, `index.html`·`README.md`·`.nojekyll` 푸시, Pages 빌드 완료(legacy, main `/`), 루트 200 확인.
- 2026-12-07: 전체 앱 상태 점검(5개 앱 버전·최근 갱신 실측 · 6개 URL 전부 HTTP 200) 결과를 이 README에 반영. 카드 문구 1건 불일치 발견.
- ※ 이전 README가 가리키던 `preview-mobile.png`·`preview-desktop.png`는 저장소에 없다(2026-12-07 확인). 필요하면 다시 캐처해 넣는다.
