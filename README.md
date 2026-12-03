# hyosungkwon.github.io — 통합 런처 포털

효성님의 웹앱 5개를 한 화면에 모은 런처 페이지입니다. `https://hyosungkwon.github.io/` (GitHub Pages, HTTPS 강제).

## 지금 올라가 있는 카드 (5개, 전부 HTTP 200 확인)

| 카드 | 링크 | 분류 |
| --- | --- | --- |
| SweetHome | https://hyosungkwon.github.io/sweethome/ | 투자·자산 |
| Stock Platform | https://hyosungkwon.github.io/stock-platform/ | 투자·자산 |
| Mind Arena | https://hyosungkwon.github.io/mind-arena/ | 게임 |
| Land RPG | https://hyosungkwon.github.io/land-rpg/ | 게임 |
| 유아의 놀이터 | https://hyosungkwon.github.io/land-rpg/kids-app/ | 우리 아이 |

## 구조

- `index.html` 하나로 동작합니다 (CSS·JS 인라인, 외부 프레임워크·폰트 없음).
- 카테고리 필터 칩(전체 / 투자·자산 / 게임 / 우리 아이)으로 카드를 걸러 볼 수 있고, 개수 표시가 함께 바뀝니다.
- 카드는 새 탭에서 열립니다(`target="_blank" rel="noopener"`).
- `.nojekyll`을 두어 Jekyll 처리를 건너뜁니다.

## 새 앱 카드 추가하는 법

`index.html`의 `<a class="card" …>` 하나를 통째로 복사해
`href`, `data-cat`(`invest` | `game` | `kids`), `--a`(강조색), 아이콘·제목·태그·설명만 바꾸면 됩니다.
필터 칩의 개수(`<b>5</b>`), 상단 `5개`, 그리고 이 README 표도 같이 고쳐 주세요.

## 작업 기록

- 2026-12-04: 저장소 최초 생성, `index.html`·`README.md`·`.nojekyll` 푸시, Pages 빌드 완료(legacy, main `/`), 루트 200 확인.
- 미리보기: `preview-mobile.png`(390px 폭), `preview-desktop.png`.
