# GEMINI.md — hyosungkwon.github.io (통합 런처 포털)

> 이 파일은 Gemini CLI · Antigravity(`agy`)가 이 저장소에서 작업할 때 읽는 지침입니다.
> 이 저장소는 문서·카드만 있는 정적 페이지(`index.html` + `README.md`)입니다.

---

## 0. 시작하기 전에 — 이 순서로 읽기

```text
README.md   → 지금 올라가 있는 카드 5개 · 버전 실측 · 다음 단계 우선순위
index.html  → 카드 마크업 · 필터 칩 · 인라인 CSS/JS
```

- **이 저장소 밖은 건드리지 않는다.** 각 앱(SweetHome · stock-platform · mind-arena · land-rpg)의 저장소·설정은 그 저장소 규칙(`AGENTS.md`/`GEMINI.md`)을 따른다.
- 카드를 추가·수정하면 `README.md`의 표와 필터 칩 개수(`<b>5</b>`)·상단 개수 표기도 함께 맞춘다.
- 카드에 쓰는 버전·갱신 시각은 손으로 지어내지 말고 각 앱이 공개하는 값(`data/meta.json`, `js/data.js`의 `APP_VERSION`, `src/data.js`의 `APP_VERSION`)을 실제로 읽어 확인한다. 실패하면 배지를 숨긴다.
- **공유 아이디어·도구 문서**: 새 자동화·AI 도구·공통 규칙을 참고하거나 추가할 때는 비공개 저장소 `hyosungkwon/n8n-backup`의 `ideas/README.md`를 먼저 읽는다
  (로컬 사본이 없으면 `git clone`, 있으면 `git pull`. 적용 결과와 새 아이디어는 그 문서 §3 규칙대로 반영).
