
## 2026-12-25 투표 시작 경로

블로그 목록은 언어별 /blog/ 경로, 본문은 언어별 /blog/_article/ 경로로 집계한다. 이전 /other 값과 비교할 때 분류 변경을 고려한다. meeting_create_started의 entry_point는 결과 화면에서 시작하면 result, 블로그 목록 또는 본문에서 시작하면 blog다. 브라우저가 참조 페이지를 차단하면 본문 출처는 누락될 수 있다. meeting_week_selected는 내일부터 7일을 선택한 횟수다. 생성과 공유 성공은 각각 meeting_created와 meeting_share_action으로 확인한다.

GA4에서 entry_point를 이벤트 범위 맞춤 측정기준으로 등록해야 일반 보고서에서 이 값을 분석할 수 있다. 등록 전에는 시작 이벤트의 이전 페이지와 같은 세션의 후속 이벤트로 흐름을 확인한다. 같은 사용자가 여러 약속을 다루므로 개별 모임의 전환율로 해석하지 않는다.
