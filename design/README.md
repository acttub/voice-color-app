# design/ — pen.dev로 재현한 화면 4개

**정본은 `../index.html`이다. 이 폴더는 정본이 아니다.**
여기 있는 건 pen.dev(Pencil)라는 도구가 우리 워크플로에 쓸 만한지 보려고 만든 **시안·실험물**이다.

## 무엇이 들어 있나

| 파일 | 정체 |
|---|---|
| `voice-*.pen` | pen.dev 디자인 소스 (JSON). 편집하려면 pen.dev 앱이나 `pen` CLI가 필요하다 |
| `voice-*.png` | 그 디자인의 렌더 이미지 |
| `voice-*.generated.html` | `.pen`에서 기계 export한 HTML |

화면 4개: `landing` · `record` · `analyzing` · `result`.

## ⚠️ `.generated.html`을 구현 기준으로 쓰지 말 것

확장자가 `.html`이라 돌아가는 코드처럼 보이지만 **그림에 가까운 코드**다.

- 폭 `390px` 고정 — 반응형이 아니다 (실제 앱은 `@media` 2개 + `max-width` 기준)
- CSS 클래스 0개, 시맨틱 태그 0개. 전부 인라인 스타일 `div`
- 폰트가 **Noto Sans KR** — 브랜드 정본은 **Pretendard** (`brand/DESIGN.md`)
- 동작이 없다. 녹음·분석·공유·집계 전부 빠져 있다
- 아이폰 상태바(9:41, 신호·와이파이)가 그려져 있다 — 목업 장식이지 앱의 일부가 아니다

카피·색·레이아웃을 **눈으로 참고**하는 용도까지만이다. 구현은 `../index.html`에서 한다.

## 생성 이력

- **생성일**: 2026-07-24 (`.pen`·`.png`) / 2026-07-26 (`.generated.html`)
- **기준 화면**: `index.html` @ `cbbfb56` + 당시 미커밋 상태였던 acti 크로스링크 추가분
  → 그래서 결과 화면 시안에 "목소리는 봤지? 이번엔 연기 스타일 MBTI →"가 들어 있다
- **만든 방법**: `pen` CLI 헤드리스 생성(`--agent claude`) → pen.dev MCP `export_html`(`html-css`)

`index.html`이 바뀌어도 이 폴더는 따라오지 않는다. **어긋나면 이 폴더가 틀린 것이다.**

## 배포에서 제외돼 있다

`../.vercelignore`에 `design/`이 들어 있다. 안 막으면
`voice.acttub.com/design/voice-result.generated.html`로 목업이 그대로 열린다.
파일을 추가할 때 그 규칙이 아직 살아 있는지 확인할 것.
