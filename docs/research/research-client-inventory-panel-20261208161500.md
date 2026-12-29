# MUD 웹 클라이언트 인벤토리·장비 패널 설계: 리서치 보고서
*Generated: 2026-12-08 | Sources: 14 | Adapters: [adapter-exa, adapter-firecrawl] | Failed: 없음*

## Executive Summary
MUD의 사실상 표준 인벤 채널인 GMCP `Char.Items`는 "목록 스냅샷(`List`) 1회 + `Add`·`Remove`·`Update` 델타" 모델이며, 착용품을 별도 목록이 아니라 같은 인벤 목록 안에 속성(`attrib`의 `w`)과 착용 위치(`slot`)로 표시한다 ([Blackfire GMCP](https://www.blackfire.online/gmcp/), [GMCPAdditions](https://github.com/keneanung/GMCPAdditions)). 무한대전의 `inventory:snapshot`(착용품 포함, `equipped`·`slot`) + `inventory:added` 계약은 이 모델과 같은 모양이다. 스냅샷+델타 동기화의 공통 권고는 "델타에는 추가·갱신·제거가 모두 있어야 하며, 그렇지 않으면 행이 조용히 남는다"와 "새 스냅샷이 기준을 리셋한다"이다 ([matthewcm.dev](https://matthewcm.dev/notes/snapshot-and-delta-sync-over-websockets/)). 시퀀스 번호가 없는 계약에서는 델타 누락을 감지할 수 없으므로 주기적 스냅샷으로 수렴시키는 수밖에 없다 ([RTWebSocket](https://www.real-time-websocket.com/frontend-real-time-state-hooks-ui-patterns/state-sync-optimistic-updates/reconciling-snapshots-and-deltas-over-websockets/)). 접근성 측면에서는 선택·조작이 없는 읽기 전용 목록에 `listbox`/`grid` 역할을 쓰지 말고 네이티브 목록을 쓰는 것이 원칙이다 ([W3C APG Listbox](https://www.w3.org/WAI/ARIA/apg/patterns/listbox/), [Abratabia](https://www.abratabia.com/game-accessibility/web-game-aria.php)).

## 1. MUD 선례: GMCP Char.Items
- `Char.Items.List`가 인벤(`location: "inv"`)과 방(`"room"`) 목록을 보내고, 이후 `Char.Items.Add`·`Remove`·`Update`로 변화를 보낸다. 착용품은 인벤 목록 안에 있고 `attrib`에 `w`, 착용 위치가 `slot`(예: `"wielded"`)으로 실린다 ([Blackfire GMCP](https://www.blackfire.online/gmcp/)).
- IRE 문서 보강본도 `Char.Items`를 "인벤·방 항목과 실시간 갱신"으로 정의하고 `Update`가 `{location, item}` 형태임을 보인다 ([GMCPAdditions](https://github.com/keneanung/GMCPAdditions)).
- Mudlet 커뮤니티의 인벤 정리 스크립트는 같은 이름을 묶고 착용·소지·쥔 것을 나눠 표시하며, `i`마다 전체 목록을 다시 요청하면 서버 부하로 경고를 받았다는 기록이 있다 — 델타로 추적하는 것이 권장됐다 ([Mudlet Forum: GMCP Inventory Organizer](https://forums.mudlet.org/viewtopic.php?start=50&t=2431)). 단일 커뮤니티 출처라 참고치다.
- Mudlet 포럼에는 방 항목이 나타나거나 사라질 때 `List`가 아니라 델타만 와서 클라이언트 추적이 어긋난다는 불만이 남아 있다 ([Mudlet Forum: GMCP](https://forums.mudlet.org/viewtopic.php?t=1706)) — 델타 종류가 빠지면 클라이언트가 틀린 상태를 유지한다는 사례다.
- 최근 웹 MUD 클라이언트(Rogue, Willowdale, Insomnia, KC Client)는 장비·인벤을 별도 패널/위젯으로 둔다 ([Rogue Wiki](https://rogue-mud.com/wiki/getting-started/interface/), [Willowdale](https://willowdalemud.com/webclient), [GoMud KC Client](https://github.com/GoMudEngine/GodotClient)).

## 2. 착용 표시와 동명 아이템 묶음
- 게임 인벤 UI는 착용 중인 아이템을 같은 격자 안에서 채색으로 구분하거나(item grid의 "in hand" 채움) 별도 장비 슬롯 영역에 둔다 ([Bruno Delorence: Item grid](https://brunodelorence.com/components/item-grid)).
- 같은 컴포넌트 문서는 "이름으로 읽는 긴 목록에는 아이콘 격자가 아니라 목록을 쓰라"고 권한다 ([Bruno Delorence: Item grid](https://brunodelorence.com/components/item-grid)). 텍스트 MUD에 맞는 형태는 목록이다(추론).
- 쌓이지 않는 아이템이라도 같은 아이템을 자동으로 이웃 배치해 묶어 보이는 방식이 제안된다 ([r/gamedesign](https://www.reddit.com/r/gamedesign/comments/8zbe85/inventory_system_with_no_stackable_items/)). 무한대전 오라클(`list_obj`)도 이웃한 같은 이름을 "N개"로 묶는다(저장소 `legacy/muhan/src/object.c`).

## 3. 스냅샷 + 델타 상태 동기화
- 권장 절차: 구독 후 버퍼링 → 스냅샷 적용 → 스냅샷 이후 델타만 적용. 델타에는 add·update·remove가 모두 필요하고, 새 스냅샷은 기준을 리셋한다. 클라이언트가 스냅샷을 델타로 되돌리려 하지 말 것 ([matthewcm.dev](https://matthewcm.dev/notes/snapshot-and-delta-sync-over-websockets/)).
- 시퀀스 번호로 스냅샷과 델타를 같은 타임라인에 놓으면 중복·누락을 판별할 수 있다. 번호가 없으면 타이밍에 기댈 수밖에 없고, 상대 델타(추가·삽입)는 중복 적용 시 회복되지 않는 오염을 만든다 ([RTWebSocket](https://www.real-time-websocket.com/frontend-real-time-state-hooks-ui-patterns/state-sync-optimistic-updates/reconciling-snapshots-and-deltas-over-websockets/)).
- 목록은 id 키 맵으로 색인해 델타를 O(1)로 적용하고, 연결 소유자는 하나로 둔다 ([matthewcm.dev](https://matthewcm.dev/notes/snapshot-and-delta-sync-over-websockets/)). `{upserts, removeIds}` 형태의 증분 병합도 같은 계열이다 ([Guibai](https://guibai.dev/a/7673939385730826274/)).
- WebSocket은 한 연결 안에서는 순서를 보장하지만 재연결된 새 연결은 이전 전달 이력을 모른다 — 재연결 후에는 스냅샷으로 다시 맞춰야 한다 ([RTWebSocket: Redux](https://www.real-time-websocket.com/frontend-real-time-state-hooks-ui-patterns/state-sync-optimistic-updates/syncing-redux-state-with-websocket-streams/)).

## 4. 목록 UI 접근성
- `listbox`는 "선택할 옵션 목록"용이며, 옵션 안의 버튼·링크 같은 상호작용 요소를 담을 수 없다. 상호작용 요소 목록에는 Grid 패턴을 쓴다 ([W3C APG Listbox](https://www.w3.org/WAI/ARIA/apg/patterns/listbox/)).
- 옵션 이름이 같은 단어로 시작하면 스크린 리더 사용자가 매 항목마다 그 단어를 들어야 해 탐색이 느려진다 — 공통 접두어는 그룹 제목으로 올린다 ([W3C APG Listbox](https://www.w3.org/WAI/ARIA/apg/patterns/listbox/)).
- 웹 게임 접근성 가이드는 네이티브 HTML을 먼저 쓰고, 격자형 인벤(선택·드래그)에만 `grid` 역할을 쓰라고 한다. 항목 라벨은 "이름, 수량 3"처럼 수량을 포함한다 ([Abratabia](https://www.abratabia.com/game-accessibility/web-game-aria.php)).

## Key Takeaways
- 현재 와이어(스냅샷 + 추가 델타)는 GMCP `Char.Items`와 같은 모양이라 패널은 "스냅샷 교체 + 추가 델타 반영"으로 충분하다. 제거 델타(#224) 전까지 제거는 스냅샷(진입·소지품 조회)과 기존 소비 신호로만 수렴한다 — 패널이 잠시 낡을 수 있음을 명시해야 한다.
- 착용품은 같은 목록의 속성으로 오므로, 표시를 "착용 장비"와 "소지품" 두 구역으로 나누는 것은 클라이언트 표현의 선택이다(추론).
- 읽기 전용 목록이면 `<ul>`/`<ol>` + 구역 제목이면 된다. 선택·조작(착용·버리기 버튼)이 들어오면 그때 Grid 패턴을 검토한다.
- 묶음은 오라클·기존 스펙(#222 D8)과 같은 "이웃한 같은 이름" 규칙을 패널과 `describeEvent`가 공유해야 표시가 갈라지지 않는다.

## Sources
1. [Blackfire - GMCP](https://www.blackfire.online/gmcp/) — `Char.Items` List/Add/Remove/Update, 착용품의 `attrib`·`slot` 표현
2. [keneanung/GMCPAdditions](https://github.com/keneanung/GMCPAdditions) — IRE GMCP 모듈 보강 문서
3. [Mudlet Forum: GMCP Inventory Organizer](https://forums.mudlet.org/viewtopic.php?start=50&t=2431) — 델타 추적 권장, 전체 목록 재요청 부하
4. [Mudlet Forum: GMCP](https://forums.mudlet.org/viewtopic.php?t=1706) — 델타/목록 불일치 불만
5. [Rogue Wiki: Interface](https://rogue-mud.com/wiki/getting-started/interface/) — 브라우저 클라이언트의 장비 패널
6. [Willowdale webclient](https://willowdalemud.com/webclient) — 장비·인벤 위젯 분리
7. [GoMudEngine/GodotClient](https://github.com/GoMudEngine/GodotClient) — GMCP 기반 장비 UI
8. [Bruno Delorence: Item grid](https://brunodelorence.com/components/item-grid) — 착용 표시, 격자 vs 목록 사용 기준
9. [r/gamedesign: non-stackable inventory](https://www.reddit.com/r/gamedesign/comments/8zbe85/inventory_system_with_no_stackable_items/) — 동일 아이템 이웃 배치
10. [matthewcm.dev: Snapshot and Delta Sync](https://matthewcm.dev/notes/snapshot-and-delta-sync-over-websockets/) — 동기화 절차, add/update/remove 필요성
11. [RTWebSocket: Reconciling Snapshots and Deltas](https://www.real-time-websocket.com/frontend-real-time-state-hooks-ui-patterns/state-sync-optimistic-updates/reconciling-snapshots-and-deltas-over-websockets/) — 시퀀스 번호 기반 동기화
12. [RTWebSocket: Syncing Redux State](https://www.real-time-websocket.com/frontend-real-time-state-hooks-ui-patterns/state-sync-optimistic-updates/syncing-redux-state-with-websocket-streams/) — 재연결 시 순서 보장 단절
13. [W3C APG: Listbox Pattern](https://www.w3.org/WAI/ARIA/apg/patterns/listbox/) — listbox 용도와 한계
14. [Abratabia: ARIA for Web Games](https://www.abratabia.com/game-accessibility/web-game-aria.php) — 게임 인벤 접근성 패턴

## Methodology
Searched 6 queries × 2 adapters (12 calls). Adapters used: adapter-exa, adapter-firecrawl. Adapters failed: 없음.
Sub-questions investigated: (1) MUD 클라이언트 인벤·장비 패널 선례(GMCP Char.Items), (2) 착용 표시와 동명 아이템 묶음, (3) 스냅샷+추가/제거 델타 동기화, (4) 목록 UI 접근성. Sources analyzed: 14 (8 deep-read via Exa /contents).
