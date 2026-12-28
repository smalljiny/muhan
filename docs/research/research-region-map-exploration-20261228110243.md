# 탐험 지도 구현 선례: Research Report
*Generated: 2026-12-28 | Sources: 20 | Adapters: adapter-exa, adapter-firecrawl | Failed: ⚠️ adapter-firecrawl: v1 검색 API가 제거됨(HTTP 410 `ENDPOINT_REMOVED`)*

## Executive Summary

가 본 방만 밝히는 지도를 서버가 만들어 보내는 머드가 이미 있다. TalesMUD는 서버가 배치를 한 번 계산해 두고 캐릭터가 들어간 방과 이름을 지운 옆방만 보내며, ClamberMUD는 가 본 방 번호와 방 내용을 나눠 보낸다. 두 곳 모두 숨은 출구는 찾기 전까지 싣지 않는다. 안 가 본 곳의 이름과 연결은 화면에서 가리는 것으로는 숨길 수 없고 서버가 보내지 않아야 한다. 기록은 방 번호 집합이나 비트열로 캐릭터마다 저장하는 것이 흔하다. 지도는 구역마다 따로 된 좌표를 쓰는 것이 관행이고, 접근성 지침은 지도와 같은 데이터로 만든 목록을 함께 두라고 한다.

## 1. 서버가 가려서 보내기

- TalesMUD는 방 출구와 저자가 정한 좌표로 배치를 한 번 계산하고(`Compile`), 캐릭터의 기록으로 드러낼 것만 고른다(`Reveal`). 보내는 것은 들어가 본 방과, 보이는 출구 너머의 이름 없는 옆방이다. 옆방은 `discovered: false`에 이름이 빈 값이고, 숨은 출구는 드러날 때까지 지도에 없다 ([TalesMUD ARCHITECTURE](https://github.com/TalesMUD/talesmud/blob/master/ARCHITECTURE.md), [TalesMUD FEATURES](https://github.com/TalesMUD/talesmud/blob/master/FEATURES.md)).
- ClamberMUD는 둘로 나눈다. `Clamber.Explored`는 지금 층에서 가 본 방 번호 목록과 층의 방 수를 들어올 때, 층을 옮길 때, 처음 간 방에서만 보낸다. 방 내용은 클라이언트가 청할 때 `Clamber.Map`으로 50개씩 끊어 보낸다. 답이 수십 KB가 될 수 있어서다 ([ClamberMUD GMCP](https://clambermud.com/gmcp/)). 층의 방 수(`total`)를 알려 주는 점은 이 저장소의 결정(안 가 본 지역의 방 수를 알리지 않음)과 다르다.
- 머드의 방 정보 메시지는 보통 보이는 출구만 싣는다. LegendMUD는 눈이 멀면 출구를 빼고 어두우면 이름과 설명도 가린다. 목적지 이름은 볼 수 있을 때만 싣는다 ([LegendMUD GMCP](https://www.legendmud.org/index.php/GMCP_Packages)). MUME도 보이지 않는 출구를 뺀다 ([MUME GMCP Room](https://mume.org/help/gmcp_room)).
- 미로와 개인 공간에는 예외를 둔다. Aardwolf는 미로 안에서 방 번호를 빼고 방향만 보내며, 클랜 방처럼 지도에 넣을 수 없는 방은 번호 `-1`과 빈 출구로 보낸다 ([Aardwolf GMCP](https://www.aardwolf.com/wiki/index.php/Clients/GMCP)).
- 가림은 모든 통로에서 지켜야 한다. 화면에 그리지 않아도 바이트가 갔으면 샌 것이다. 한 RTS의 점검은 스냅샷을 가려 놓고도 소리, 효과, 명령 응답에서 새는 곳을 여럿 찾았다 ([Fog leaks](https://saschb2b.github.io/open-work-work/docs/architecture/fog-leaks/)). VALORANT도 서버가 정보를 보내지 않는 방식을 쓴다 ([Riot Games](https://technology.riotgames.com/news/demolishing-wallhacks-valorants-fog-war)).

## 2. 탐험 기록 저장

- 캐릭터마다 서버에 저장하는 예가 많다. TalesMUD는 캐릭터 문서에 방 번호 집합(`DiscoveredRooms`)을 두고, 보통 이동, 일행 따라가기, 캐릭터 선택에서 기록한다 ([TalesMUD ARCHITECTURE](https://github.com/TalesMUD/talesmud/blob/master/ARCHITECTURE.md)). 이동 말고 다른 길로 방에 들어가는 경우를 빠뜨리기 쉽다는 뜻이다(추론).
- 크기가 정해진 세계에서는 방마다 1비트를 쓰는 방법이 자주 나온다. 100만 칸도 약 128KB다 ([GameDev SE 14914](https://gamedev.stackexchange.com/questions/14914/how-can-i-have-my-game-engine-track-player-history)). 같은 계산이면 방 2,341개는 약 293바이트다(추정). 번호 목록이면 다 돌았을 때 10KB 안팎이다(추정).
- 새로 가 본 곳은 서버가 판정하고, 클라이언트가 기록을 고치게 하지 않는다 ([GameDev SE 71165](https://gamedev.stackexchange.com/questions/71165/save-explored-area-to-sql-database), 답변 하나의 의견).
- 처음부터 보이는 구역은 저장하지 않고 늘 보이게 하는 예가 있다 ([DD Scripts](https://docs.dietrich-development.com/scripts/fog-of-war/overview)).
- 브라우저에만 저장하는 머드 지도도 있다. 사이트 데이터를 지우면 사라지므로 직접 백업하라고 안내한다 ([Mystic MUD](https://mysticmud.com/docs/web-mapper.html)).

## 3. 지역 분할과 좌표

- Mudlet은 방을 구역 하나에만 두고 구역마다 따로 된 정수 좌표를 쓴다. 지리가 맞지 않으면 구역을 나누라고 권한다 ([Mudlet Mapper](https://wiki.mudlet.org/w/Manual:Mapper)).
- μClient Mapper는 구역마다 좌표 공간을 따로 두고, `in`·`out`·`enter`처럼 방위가 없는 이동으로 간 방은 새 구역으로 시작하게 할 수 있다. 다른 구역으로 가는 출구는 금색으로 그린다 ([ext-mapper](https://github.com/runmu-sh/ext-mapper)).
- Inform은 방위로 이어진 방을 묶어 격자에 놓고, 어긋난 정도를 점수로 매겨 줄인다. 모든 배치를 따져 보는 것은 비용이 커서 하지 않는다 ([Inform Spatial Map](https://curiousdannii.github.io/inform-10.1-docs/index-module/4-sm.html)).
- Quest는 배치를 출구 길이로 매번 계산하던 것을 좌표를 저장하는 쪽으로 바꾸자고 제안했다 ([Quest #3138](https://github.com/textadventures/quest/issues/3138), 제안 단계). TalesMUD도 배치를 미리 정해 안정적으로 쓴다.
- 모르는 출구를 물음표로 적는 관행이 있다. Cogmind는 목적지를 모르는 출구에 물음표를 붙이고, 이미 본 곳은 마지막으로 본 모습으로 남긴다 ([Grid Sage Games](https://www.gridsagegames.com/blog/2014/11/ui-feedback-map-dynamics-2-0/)).

## 4. 접근성과 휴대폰

- 지도와 같은 데이터로 만든 구조화된 목록이나 표를 함께 두고, 눈에 보이는 길로 갈 수 있게 하라는 지침이 있다 ([Maps Accessibility Best Practices](https://mgifford.github.io/ACCESSIBILITY.md/examples/MAPS_ACCESSIBILITY_BEST_PRACTICES.html), 개인이 정리한 지침).
- 시각장애인용 게임 지침은 칸이 중요한 지도에는 칸 커서를, 가지를 치는 지도에는 노드 커서를 권하고, 어느 쪽이든 찾기 목록을 함께 두라고 한다. 상태(안 가 봄, 가 봤음)를 내용보다 먼저 읽고, 찾지 못한 것은 목록에 넣지 않는다 ([Nonvisual Play Guidelines](https://blindgaming.net/design/space/)).
- 참가자 10명의 연구에서 격자, 1인칭, 목록 보기를 함께 준 지도로 두 곳 사이의 길을 찾게 하자 7명이 목록 메뉴를 썼다 ([PMC7015068](https://pmc.ncbi.nlm.nih.gov/articles/PMC7015068/)). 표본이 작다.
- `grid` 역할은 Tab으로 한 곳에만 멈추고 화살표로 옮기는 묶음이며, 초점을 옮기는 코드를 직접 짜야 한다 ([APG Grid](https://www.w3.org/WAI/ARIA/apg/patterns/grid/)).
- 누르는 곳은 24×24 CSS 픽셀 이상이어야 한다(WCAG 2.5.8, AA). 지도 핀처럼 자리가 정보인 경우와, 같은 일을 하는 다른 버튼이 있는 경우는 예외다 ([Target Size](https://w3c.github.io/wcag/understanding/target-size-minimum)). 지도와 게임은 두 방향 스크롤의 예외이지만 지도 밖의 화면은 아니다 ([Reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html)).
- 휴대폰에서는 버튼으로 전체 화면 지도를 여는 방식이 많다. NeonForge는 `MAP` 버튼이 글 위에 지도를 열고 다시 누르면 닫는다 ([NeonForge](https://neonforgemud.com/guide/layout/)). Luggage는 지도 머리를 눌러 전체 화면으로 열고 다른 구역을 고르며, 한 번에 지금 자리로 돌아온다 ([Luggage](https://luggage.gg/docs/mobile/map.php)).

## Key Takeaways

- 배치는 미리 계산해 서버에 두고, 캐릭터의 기록으로 드러낼 것만 골라 보낸다. 안 가 본 방은 이름 없이 자리만 보내거나 아예 보내지 않는다.
- 클라이언트로 가는 모든 메시지를 점검한다. 큰 지도, 인접 지도, 지역 목록, 거부 응답이 대상이다.
- 가 본 방은 서버가 방 진입에서 기록한다. 걷기 말고 도망, 귀환, 순간 이동, 사망, 접속도 넣는다.
- 처음부터 보이는 방은 저장하지 않고 정적 데이터로 둔다.
- 미로와 개인 공간은 규칙을 따로 정한다. 어두운 곳을 지날 때의 지도 규칙을 적은 자료는 찾지 못했다.
- 지도와 함께 같은 데이터의 목록을 두면 스크린 리더와 작은 화면을 함께 풀 수 있다.

## Sources

1. [TalesMUD ARCHITECTURE](https://github.com/TalesMUD/talesmud/blob/master/ARCHITECTURE.md) — 배치 계산과 캐릭터별 드러내기
2. [TalesMUD FEATURES](https://github.com/TalesMUD/talesmud/blob/master/FEATURES.md) — 저장 필드와 안 가 본 옆방의 모양
3. [ClamberMUD GMCP](https://clambermud.com/gmcp/) — 가 본 방 목록과 방 내용을 나눠 보내기
4. [LegendMUD GMCP](https://www.legendmud.org/index.php/GMCP_Packages) — 어둠과 실명의 가림
5. [MUME GMCP Room](https://mume.org/help/gmcp_room) — 보이는 출구만 보내기
6. [Aardwolf GMCP](https://www.aardwolf.com/wiki/index.php/Clients/GMCP) — 미로와 지도에 넣을 수 없는 방
7. [Fog leaks](https://saschb2b.github.io/open-work-work/docs/architecture/fog-leaks/) — 가림이 새는 통로 점검
8. [Riot Games](https://technology.riotgames.com/news/demolishing-wallhacks-valorants-fog-war) — 서버가 정보를 보내지 않는 방식
9. [GameDev SE 14914](https://gamedev.stackexchange.com/questions/14914/how-can-i-have-my-game-engine-track-player-history) — 비트열 저장
10. [GameDev SE 71165](https://gamedev.stackexchange.com/questions/71165/save-explored-area-to-sql-database) — 서버가 판정하는 탐험 기록
11. [DD Scripts](https://docs.dietrich-development.com/scripts/fog-of-war/overview) — 저장하지 않는 처음 공개 구역
12. [Mystic MUD](https://mysticmud.com/docs/web-mapper.html) — 브라우저에만 저장하는 지도
13. [Mudlet Mapper](https://wiki.mudlet.org/w/Manual:Mapper) — 구역마다 따로 된 좌표
14. [ext-mapper](https://github.com/runmu-sh/ext-mapper) — 방위 없는 이동에서 구역 나누기
15. [Inform Spatial Map](https://curiousdannii.github.io/inform-10.1-docs/index-module/4-sm.html) — 격자 배치 알고리즘
16. [Quest #3138](https://github.com/textadventures/quest/issues/3138) — 좌표를 저장하자는 제안
17. [Grid Sage Games](https://www.gridsagegames.com/blog/2014/11/ui-feedback-map-dynamics-2-0/) — 모르는 출구의 표시
18. [Nonvisual Play Guidelines](https://blindgaming.net/design/space/) — 눈으로 보지 않는 지도 탐색
19. [PMC7015068](https://pmc.ncbi.nlm.nih.gov/articles/PMC7015068/) — 소리 지도 연구
20. [Maps Accessibility Best Practices](https://mgifford.github.io/ACCESSIBILITY.md/examples/MAPS_ACCESSIBILITY_BEST_PRACTICES.html), [APG Grid](https://www.w3.org/WAI/ARIA/apg/patterns/grid/), [Target Size](https://w3c.github.io/wcag/understanding/target-size-minimum), [Reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html), [NeonForge](https://neonforgemud.com/guide/layout/), [Luggage](https://luggage.gg/docs/mobile/map.php) — 접근성 기준과 휴대폰 화면의 예

## Methodology

검색어 12개를 썼다(처음 9개, 보충 3개). Adapters used: adapter-exa. Adapters failed: ⚠️ adapter-firecrawl: v1 검색 API가 제거됨(HTTP 410). 하위 질문은 셋이다: 서버가 가려 보내기와 기록 저장, 지역 분할과 좌표, 접근성과 휴대폰. 본문은 검색 응답에 함께 온 전문에서 관련 대목을 찾아 읽었고, TalesMUD, ClamberMUD, Nonvisual Play Guidelines를 가장 자세히 봤다. Riot Games, Inform, Quest, Reflow, NeonForge, Cogmind, MUME는 발췌나 요약만 확인했다. 게임을 직접 실행해 보지는 않았다.
