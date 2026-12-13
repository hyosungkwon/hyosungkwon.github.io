# hyosungkwon.github.io — 통합 런처 포털

효성님의 웹앱 7개를 한 화면에 모은 런처 페이지입니다. `https://hyosungkwon.github.io/` (GitHub Pages, HTTPS 강제).

## 지금 올라가 있는 카드 (7개 · 2026-12-13 실측)

| 카드 | 링크 | 분류 | 최근 상태 |
| --- | --- | --- | --- |
| SweetHome | https://hyosungkwon.github.io/sweethome/ | 투자·자산 | 실거래 데이터 2026-12-12 수집 · 예측 1,391건 (sweethome/data/meta.json) |
| Stock Platform | https://hyosungkwon.github.io/stock-platform/ | 투자·자산 | 스냅샷 2026-12-11 생성 · 신호 200종목 |
| 성문 앞에서 | https://hyosungkwon.github.io/mug-samgukji/ | 게임 (**NEW**) | 43성·8세력 방치형 공성전 · 관직 8단계 · 장수 등용 (이 저장소 `mug-samgukji/`에서 배포, 별도 저장소 없음) |
| Mind Arena | https://hyosungkwon.github.io/mind-arena/ | 게임 | v7.25.0 · 완성형 66종 · 최대 8인 온라인 |
| Land RPG | https://hyosungkwon.github.io/land-rpg/ | 게임 | v8.18.0 · 게스트 전용 통합 부동산 RPG |
| Baram Web RPG | https://hyosungkwon.github.io/survival-in-korea/ | 게임 (초기작) | 2026-03 저장소 · Pages `built` · 바람의나라풍 2D 웹 RPG |
| 유아의 놀이터 | https://hyosungkwon.github.io/land-rpg/kids-app/ | 우리 아이 | 그림 놀이·퍼즐·낚시·학습 (land-rpg 저장소 내부 `kids-app/`) |

- 2026-12-13 확인: 위 7개 URL 모두 **HTTP 200**, GitHub Pages 배포 정상(`survival-in-korea` Pages는 `built`, legacy/main).
- 카드로 넣지 않은 것: `land-rpg/yua-draw/`와 `land-rpg/hub/`는 각각 유아의 놀이터·이 런처로 보내는 **안내(리다이렉트) 페이지**입니다. 앱이 아니므로 카드에서 제외했습니다.

## 화면 기능

- **검색**: 이름·영문명·기능·태그(`data-search`)를 공백 단위 AND로 거릅니다. `Esc` 또는 ✕로 지우고, 데스크톱은 `/` 키로 검색창 포커스.
- **분류 칩**: 전체 / 투자·자산 / 게임 / 우리 아이. 칩의 숫자는 **지금 검색어에 걸리는 개수**로 자동 갱신됩니다.
- **즐겨찾기(⭐)**: 카드 우상단 별을 누르면 상단으로 고정되고 `localStorage`(`portal.pins.v2`)에 남습니다. 검색창 옆 ★ 버튼은 즐겨찾기만 보기 토글입니다. 별 버튼은 카드 링크와 이벤트가 분리돼 있어, 별을 눌러도 앱이 열리지 않습니다.
- **빈 결과**: 조건에 맞는 앱이 없으면 안내와 ‘전체 보기’ 버튼을 보여 줍니다.
- **스크롤**: 검색·칩 줄은 상단 고정(sticky). 스크롤이 시작되면 parchment 프로스트 유리 배경과 헤어라인이 생기며 카드가 그 아래로 지나갑니다.
- 접근성: 카드 전체를 덮는 링크에 `aria-label`, 별 버튼 `aria-pressed`, 결과 개수 `aria-live`, 키보드 포커스 링, `prefers-reduced-motion` 대응.

## 디자인 시스템 — `DESIGN.md` (Apple 스타일)

화면 규칙은 루트 [`DESIGN.md`](DESIGN.md)를 따릅니다. [VoltAgent/awesome-design-md](https://github.com/VoltAgent/awesome-design-md)의 `design-md/apple/DESIGN.md`(2026-12-13 HEAD)를 그대로 보관한 문서이고, 런처에 맞게 옮긴 토큰은 아래와 같습니다.

| 항목 | 값 | 쓰는 곳 |
| --- | --- | --- |
| 액센트 | Action Blue `#0066cc` (포커스 `#0071e3`) | 링크(`열기`), 별(⭐) 활성, 선택된 칩, 포커스 링 — **액센트는 이것 하나** |
| 캔버스 | `#f5f5f7`(parchment) / `#ffffff`(card) / `#fafafc`(pearl) | 페이지 배경 / 카드 / 보조 버튼·고정 카드 |
| 텍스트 | `#1d1d1f`(ink) · `#7a7a7a`(ink-48) | 제목·본문 / 설명·캡션 |
| 헤어라인 | `#e0e0e0`, `rgba(0,0,0,.08)` | 카드 테두리, 검색창·칩·버튼 테두리 |
| 라운딩 | `8px`(sm) · `18px`(lg) · `9999px`(pill) | 아이콘 내부 이미지 / 카드·아이콘 타일 / 검색창·칩·버튼·배지 |
| 타이포 | SF Pro 계열, 제목 34px·600·`-.374px`, 본문 17px·400·1.47, 캡션 14px, fine-print 12px | 헤드라인 / 카드 제목 / 설명 / 푸터 |
| 여백 | 4·8·12·17·24·32·48 | 카드 패딩 20(모바일)·24px(640px+), 그리드 간격 16·20px |
| 그림자 | **쓰지 않음** (카드·버튼·텍스트) | — |
| 그라데이션 | **쓰지 않음** | 이전 버전의 남색 그라데이션 배경·아이콘은 제거 |

- 서브내비(검색·칩 줄)는 `#f5f5f7` 80% + `backdrop-filter: saturate(180%) blur(20px)` 프로스트 유리로 상단 고정됩니다.
- 이전 버전에 있던 카드별 강조색(`--a`, `--a-soft`)은 없앴습니다. 앱 구분은 이모지 아이콘과 분류 칩이 맡고, 누를 수 있는 것은 모두 Action Blue 하나로 통일합니다(DESIGN.md “Do: use primary for every interactive element”, “Don't: introduce a second accent color”).

## 구조

- `index.html` 하나로 동작합니다 (CSS·JS 인라인, 외부 프레임워크·폰트 없음).
- `DESIGN.md` — 이 화면이 따르는 디자인 시스템 문서(Apple). 새 화면·카드를 만들 때 이 문서의 토큰 밖으로 나가지 않습니다.
- `mug-samgukji/` 아래는 「성문 앞에서」 게임 본체입니다(이 저장소가 곧 그 게임의 배포처). 게임을 고칠 때는 이 폴더의 `README.md`를 먼저 읽으세요.
- `.nojekyll`을 두어 Jekyll 처리를 건너뜁니다.

## 새 앱 카드 추가하는 법

1. `index.html`의 `<article class="card" …>` 하나를 통째로 복사합니다.
2. 바꿀 값: `data-key`(즐겨찾기 저장 키, 영문), `data-cat`(`invest` | `game` | `kids`), `data-search`(이름·영문명·기능·동의어), 아이콘(이모지)·제목·`NEW` 배지·설명(2줄 이내, `keep-all`), `href`. 카드별 색은 넣지 않습니다 — 액센트는 `DESIGN.md`의 Action Blue 하나입니다.
3. 칩의 `<b>` 숫자와 상단 문구(7개)는 손으로 고치지 않아도 됩니다 — 스크립트가 카드 수를 세어 다시 씁니다. 다만 새 분류를 만들면 칩 버튼과 `LABEL` 맵에 한 줄씩 추가해야 합니다.
4. `README.md`의 표도 함께 갱신합니다.

## 작업 기록

- 2026-12-04: 저장소 최초 생성, `index.html`·`README.md`·`.nojekyll` 푸시, Pages 빌드 완료(legacy, main `/`), 루트 200 확인.
- 2026-12-07: 5개 앱 상태 점검(버전·최근 갱신 실측) 결과를 README에 반영. Mind Arena 문구가 실제(돌려쓰기 제거)와 다른 것 발견.
- 2026-12-13 (2): **`awesome-design-md` Apple 스타일 시범 적용** — 남색 글래스 UI를 흰 카드 + parchment 캔버스 + Action Blue 단일 액센트로 전면 교체. `DESIGN.md`(Apple) 저장소에 보관, README에 토큰 표 추가. 검색·칩·즐겨찾기·빈 결과·sticky 동작은 그대로(기능 변경 없음). 390×844·1280×800 실측.
- 2026-12-13: **7개 앱으로 확장**(성문 앞에서 신규 · Baram Web RPG 추가) + UI 전면 개선(검색·칩 개수 자동 계산·즐겨찾기 고정·상단 고정 도구모음·빈 결과 안내·NEW/초기작 배지). 오래된 카드 문구(Mind Arena 66종·온라인, Land RPG 통합 경제) 현행화. 390×844·1280×800에서 가로 스크롤 0·JS 에러 0 확인.
