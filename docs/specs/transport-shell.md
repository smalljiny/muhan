# 전송 셸 (E9-1)

> React 웹 클라이언트가 dev 환경에서 서버 `/game` WebSocket에 인증 접속해 프로토콜 왕복(ClientCommand↔ServerEvent)을 증명하는 전송 기반 셸과, 이를 재현 가능하게 검증하는 로컬 Docker 개발/테스트 하네스.

## 개요

`packages/client`(React + Vite)에 WebSocket 전송 레이어·경량 UI·dev 인증 접속 연결을 세우고, `packages/server`에 dev 전용 로그인 엔드포인트와 env 기반 시드 인증 어댑터를 연결하며, docker-compose(server+mongo)와 호스트 Playwright e2e로 end-to-end 왕복을 검증한다.

이 계층은 [`transport-protocol.md`](transport-protocol.md)(E3-1)가 확립한 WS 핸드셰이크·라우터·하트비트와 [`auth-session.md`](auth-session.md)(E3-2)가 확립한 `preValidation` 인증 게이트·세션 FSM을 **소비**한다 — 둘 다 재구현하지 않고 그 계약(`shared/protocol`) 위에서 클라이언트를 붙인다. 캐릭터 선택과 게임 화면의 동작은 뒤에 이은 문서([`session-entry.md`](session-entry.md)·[`world-view.md`](world-view.md)·[`social-chat-ui.md`](social-chat-ui.md))가 담당하고, 이 문서는 클라이언트 모듈의 목록과 전송 기반을 담당한다. 화면의 색, 글자, 배치는 [`DESIGN.md`](../../DESIGN.md)가 기준이다.

## 구조 / 스키마

### 클라이언트 (`packages/client`)

- `src/transport/wsClient.ts` — 프레임워크 비의존 순수 TS `WsClient`. 연결/해제/수동 재연결, 송신 전 `clientCommandSchema` 검증, 수신 후 `serverEventSchema` parse, hello→ready 버전 협상, `sendEcho(text)` 송신(다른 송신 메서드와 같은 boolean 반환)을 제공한다. 명령 송신의 단일 경로는 `send(cmd): boolean`이다. `true`는 "스키마 검증을 통과했고 `socket.send` 호출이 예외 없이 끝났다"는 뜻이며 서버 도달이나 처리 성공이 아니다(결과·거부는 수신 이벤트로 온다). `false`는 검증 실패(`send-validation`), 소켓이 없거나 `readyState`가 OPEN이 아님(`not-connected`), `socket.send` 예외(`socket`) 중 하나이고 모두 `errors`에 기록한다. 사용자 조작 송신 메서드는 `send`를 재사용해 같은 boolean을 돌려준다 — `attack(instanceId)`·`talk(instanceId)`(`talk:ask`, 키워드 없는 기본 대화)·`getItem(instanceId)`(방 개체를 id로 지목), `dropItem(objectId)`(`item:drop`)·`removeItem(objectId)`(`item:remove`)·`equipItem(verb, objectId)`(`item:wear`·`item:wield`·`item:hold`, 본인 소지품·착용품을 id로 지목하며 세 메서드의 프레임 형태가 같다), `tradeItem(action, objectId)`(`item:shop`의 `value`·`sell`·`repair`, 착용하지 않은 소지품을 id로 지목), `deleteLetters(letterIds)`(`mail:delete`, 편지의 id를 늘 싣고 빈 배열은 검증이 막는다), `cast(spell, CastTarget)`(`CastTarget`은 `self`·`creature{instanceId}`·`player{characterId}`이며 self는 대상 필드를 싣지 않는다), `train()`(인자 없음). 이 조작을 위한 상태는 마지막으로 받은 물건 값 `appraisal` 하나다. `SocketFactory`(테스트가 fake `SocketLike`를 주입하는 확장 지점(seam))로 실제 `WebSocket` 생성을 감싸고, 불변 `WsClientSnapshot`을 `subscribe`/`getSnapshot`으로 노출한다(React `useSyncExternalStore` 호환). 세션 진입 서브상태(`session`)와 사용자 조작 기반 명령(`selectCharacter`·`createCharacter`·`deleteCharacter`)은 E10이 확장한다([`session-entry.md`](session-entry.md)). 수신 이벤트 기록 `events`는 `LoggedEvent { seq, event, previousRoom?, optionsDisplay? }`의 최근 `EVENT_LOG_LIMIT`(200)건만 유지한다 — `seq`는 인스턴스 단위로 0부터 단조 증가하며 재연결에도 이어지고(로그도 비우지 않는다), 상한으로 앞 항목이 빠져도 남은 항목의 `seq`·참조는 바뀌지 않는다. `previousRoom`은 `world:room`을 받을 때 적어 두는 직전 방의 `roomId`와 `obscured`이고, 버퍼 앞이 잘려도 방을 옮겼는지 가리는 데 쓴다. `optionsDisplay`는 설정 목록을 받을 때 정한 그리는 방법이다(§로그 안의 표). 스냅샷 `options`는 지금의 설정이고 이벤트를 기록하는 같은 스냅샷에서 바뀐다. 내가 한 명령은 `logCommand(text)`가 `commands`에 `LoggedCommand { seq, text, notice?, rejection?, tip? }`로 적는다(보내지 않는다). 클라이언트의 알림은 `logNotice(text)`가 `notice`를, 클라이언트의 거절은 `rejectLocally(message)`가 `notice`와 `rejection`을, 처음 생긴 일의 안내는 `logTip(kind, text)`가 종류 `tip`을 붙여 같은 곳에 적는다. `seq`는 이벤트와 같은 번호를 이어 써서 번호 순서가 로그의 순서다. `commands`도 최근 `EVENT_LOG_LIMIT`건이고 재연결로 비우지 않으며, `events`가 상한에 차서 앞이 빠지면 남은 첫 이벤트보다 앞선 명령도 뺀다. `events`에서 빠지는 항목이 사람의 말이면 `olderChat`에 최근 `OLDER_CHAT_LIMIT`(100)건까지 따로 둔다. 번호와 참조가 그대로이고, 번호는 모두 `events`의 첫 번호보다 작다. 재연결하거나 다른 캐릭터로 들어와도 비우지 않는다. 전송 오류 `errors`는 최근 `TRANSPORT_ERROR_LIMIT`(50)건만 들어온 순서대로 유지한다. 상태 갱신(`dispatch`)은 원본 `ServerEvent`를 받는다. 본인 인벤 상태 `inventory: readonly InventoryItemView[] | null`은 진입 전 `null`이고, `inventory:snapshot`(entry·list·equipment)이 `items` 순서 그대로 통째로 교체하며, `inventory:added`는 `index` 위치에 끼운 새 배열로(길이보다 크면 끝에), `progress:studied`는 `consumedObjectId` 항목을 뺀 새 배열로, `inventory:updated`는 `items`의 각 항목을 같은 id 자리에서 교체한 새 배열로(`inventoryState.replaceById`, 모르는 id는 무시) 고친다. `null`인 동안 델타는 무시하고, 뺄 항목이 없거나 교체로 달라지는 것이 없으면 같은 참조를 유지해 통지하지 않는다. 재연결 구간에는 직전 값을 유지하고 새 진입 스냅샷이 교체한다(`room` 선례). 상태를 고치는 이벤트의 로그 기록과 transient 오류 해제는 기존과 같다.
- `src/transport/inventoryState.ts` — 인벤 상태 전이 순수 함수 `insertAt(inventory, item, index)`(clamp)·`removeById(inventory, id)`(일치 없으면 같은 참조)·`replaceById(inventory, item)`(같은 id 자리에서 교체, 일치 없거나 이미 같은 객체면 같은 참조)와 `InventoryState` 타입. `shared/protocol` 타입만 import한다(`wsClient.ts` 순환 회피).
- `src/transport/optionsState.ts` — 지금의 설정(`nextOptions`)과 설정 목록을 그리는 방법(`optionsDisplayOf`)을 정하는 순수 함수(§로그 안의 표).
- `src/transport/statsState.ts` — 본인 스탯(`nextStats`)을 정하는 순수 함수와 `StatsState` 타입. 스냅샷의 `stats`는 모르면 `null`이고, `character:stats`가 통째로 바꾸며, 비우는 때는 설정과 같다. 스냅샷의 `statsStale`은 끊기면 참, `character:stats`를 받으면 거짓이다. 진입할 때 `world:room`이 `character:stats`보다 먼저 오므로, 비우지 않으면 앞 캐릭터의 직업으로 새 방의 `수련`과 `잠력격발`을 정한다.
- `src/transport/knownSpellsState.ts` — 배운 주문의 목록(`nextKnownSpells`)을 정하는 순수 함수. 스냅샷의 `knownSpells`는 모르면 `null`이고, `character:spells`가 통째로 바꾸며, `session:entered`와 다른 캐릭터의 `session:resumed`에서 `null`로 비운다. 설정과 같은 규칙이다(§추천의 주문).
- `src/transport/appraisalState.ts` — 마지막으로 받은 물건 값(`nextAppraisal`)을 정하는 순수 함수와 `Appraisal` 타입. 스냅샷의 `appraisal`은 모르면 `null`이고, `가치`의 결과(`shop:result`)가 `{ objectId, kind, amount }`로 통째로 바꾼다. 비우는 때는 설정과 같고, 끊긴 동안에는 직전 값을 둔다. 로그는 줄 수에 상한이 있어 값을 로그에서 찾지 않는다(§전당포와 수리점의 소지품).
- `src/transport/loggedEntries.ts` — 로그에 남기는 항목의 타입 `LoggedEvent`, `LoggedCommand`, `TipKind`. 쓰는 쪽은 `wsClient.ts`가 다시 내보낸 것을 가져온다.
- `src/transport/combatState.ts` — 본인의 싸움 상태(`nextCombatState`)를 정하는 순수 함수와 `CombatState` 타입. 스냅샷의 `combat`은 모르면 `null`이고, `combat:state`가 통째로 바꾼다. 값이 같으면 앞의 객체를 그대로 둔다. `session:entered`와 다른 캐릭터의 `session:resumed`에서 비우고, 스탯이나 주문과 달리 연결이 끊겨도 비운다. 끊긴 동안 싸움이 끝날 수 있기 때문이다. 터치 배치의 추천 줄이 싸움 버튼과 `도망`의 흐림에 쓰고(§추천), 배치와 상관없이 방 패널이 몬스터 행의 `교전 중`에, 입력 영역이 붉은 윗선과 숨은 글에 쓴다. 보내는 때는 [`combat.md`](combat.md) §본인의 싸움 상태 알림이 기준이다.
- `src/transport/appendBounded.ts` — 끝에 항목을 덧붙이고 최근 `limit`건만 남긴 새 배열을 돌려주는 순수 헬퍼(입력 불변, `limit`이 1 이상 정수가 아니면 `RangeError`). `events`·`olderChat`·`commands`·`errors` 기록과 이전 명령 목록이 함께 쓴다.
- `src/transport/olderChat.ts` — `events`에서 밀려난 항목이 사람의 말인지 가려 `olderChat`에 붙이는 순수 함수. 사람의 말은 채팅 채널 가운데 공지를 뺀 열 가지다. `transport`는 `components`를 가져다 쓰지 않으므로 판정을 따로 두고, 테스트가 모든 이벤트 타입과 `chat:said`의 모든 채널에서 `streamChannel.ts`와 같은지 본다.
- `src/App.tsx` — 로그인한 뒤의 전송 셸. `SessionGate`가 로그인한 때에만 붙인다. `WsClient`를 마운트 동안 단일 인스턴스로 유지하고 스냅샷을 구독해 하위 컴포넌트에 데이터·콜백을 주입한다. 모든 단계에서 `Header`를 위에 두고 마지막 오류와 로그아웃 실패를 아래 화면에 넘긴다. 진입 뒤(entered·resumed)에는 `GameScreen`을, 그 전에는 `EntryScreen`을 렌더한다. 터치 배치인지 가려 화면과 `useFirstTimeTips`에 넘기고, 화면 키보드가 열리면 `.app`을 보이는 높이에 맞춘다(§터치 화면의 입력줄 여닫기). 명령 입력란의 한 줄을 composer나 명령 대기열로 넘기고, 편지와 게시글을 쓰는 동안 글쓰기 칸을 열고(§글쓰기 칸), 대기열이 받은 줄을 로그와 이전 명령에 적고(§명령 줄과 이전 명령), 채널 표시, 글자 크기, 이야기 소리, 자주 쓰는 명령의 상태(`useChannelFilter`, `useTextSize`, `useTellSound`, `useFavoriteCommands`), 처음 들어온 사람의 안내를 닫았는지(`useFirstSteps`), 처음 생긴 일의 안내를 어디까지 보였는지(`useFirstTimeTips`)를 가진다(재접속 때 사라지는 `GameScreen`에 두면 저장소를 못 쓰는 브라우저에서 설정이 없어진다). 게임 소켓 URL을 `window.location`에서 파생한다(하드코딩 host 없음 — same-origin이라야 쿠키가 upgrade에 첨부된다).
- `src/useGameActions.ts` — 화면의 조작을 `WsClient` 송신으로 잇는 콜백 묶음. `client`가 같으면 같은 객체다. 보내기에 성공하면 같은 뜻의 명령을 로그에 남긴다.
- `src/commandLine/commandText.ts` — 버튼이 로그에 남길 명령 글을 만드는 순수 함수(§명령 줄과 이전 명령). 추천, 품목 표, 싸움 버튼의 기술도 같은 함수로 글을 만든다. 기술의 와이어 이름마다 쓰는 동사는 `SKILL_VERBS`, 소지품의 착용 동사와 사용 동사마다 쓰는 말은 `ITEM_EQUIP_VERBS`와 `ITEM_USE_VERBS`, 상점 명령의 것은 `SHOP_VERBS`다.
- `src/commandLine/suggestions.ts`·`suggestionTargets.ts` — 입력줄의 글, 방, 소지품, 배운 주문으로 추천과 안내를 정하는 순수 함수와, 추천할 대상의 목록(§추천). 상한에 잘린 이름이 있는지는 추천과 함께 정해 `moreFor`로 알린다. React와 `WsClient`를 모른다. 같은 이름의 몬스터에 번호를 붙이는 `creatureLabel`은 싸움 버튼도 쓴다.
- `src/commandLine/fightButtons.ts` — 싸움 상태, 방, 배운 주문, 도력, 소지품, 최근 이벤트로 싸움 버튼을 정하는 순수 함수 `fightButtonsFor`와 버튼의 키 `fightKeyOf`, 도망할 수 없는 것이 확실한지 보는 `cannotFlee`(§추천의 싸움 버튼).
- `src/commandLine/favoriteCommands.ts` — 이전 명령, 줄임말 표, 이미 넣은 명령으로 고를 수 있는 글을 정하는 순수 함수 `favoriteCandidates`, 둘 수 있는 글로 다듬는 `favoriteText`, 상한 `FAVORITES_MAX`, 버튼의 키 `favoriteKeyOf`(§추천의 자주 쓰는 명령).
- `src/commandLine/commandCorrections.ts` — 모르는 명령의 판정(`unknownVerbOf`)과, 모르는 명령을 고쳐 쓴 글(`commandCorrections`)을 정하는 순수 함수(§추천의 모르는 명령). 로그의 문구와 추천 버튼이 같은 판정을 쓴다.
- `src/commandLine/roomSay.ts` — 입력줄의 글을 지금 보내면 방 말하기가 되는지 가리는 순수 함수 `isRoomSay`(§말하기로 나가는 줄).
- `src/commandLine/commandHistory.ts`·`useCommandHistory.ts` — 이전 명령의 순수 상태와, 최근 100개의 목록을 `App`에 두는 훅.
- `src/commandLine/composeDraft.ts` — 글쓰기 칸의 글을 와이어의 줄로 나누고, 보낼 수 없는 까닭과 끝내는 줄을 가리는 순수 함수(§글쓰기 칸).
- `src/commandLine/composer.ts`·`composerMail.ts`·`composerBoard.ts`·`useComposer.ts` — 글쓰기와 대화의 순수 상태기계와 훅([`mail.md`](mail.md) §composer 계약).
- `src/components/GameScreen.tsx` — 진입한 뒤의 화면. 왼쪽 `SelfPanel`(스탯·소지품·착용 장비), 가운데 `GameLog`와 `InputArea`, 오른쪽 방 칸(`RoomPanel`)의 세 칸이다. `RoomPanel`은 출구, 몬스터, 이야기 상대, 사람, 사물의 차례로 보이고, `creatures[].unkillable`이 참인 몬스터를 이야기 상대로 나눈다. `combat.opponentIds`에 있는 몬스터의 행에는 레벨 아래 둘째 줄에 `교전 중`을 적고, 이야기 상대에는 적지 않는다. 방에 없는 식별자는 무시한다. 몬스터 행의 레벨 칸은 `교전 중`이 없을 때도 두 줄의 높이와 그 글의 폭을 늘 두어, 표시가 나타나거나 사라져도 행과 `공격`이 움직이지 않는다. `SelfPanel`은 방 유무와 무관하게 렌더한다(진입 스냅샷은 방과 별개로 온다). 전송 `status`가 `ready`가 아니면 조작에 `disabled`를 넘긴다. 폭이 1080px 이하이면(`useNarrowViewport.ts`) 한 단이 되어 `ExitRow`와 그 끝의 `GameMenu`, `SettingsPanel`을 더 그리고, 양옆 패널과 `설정` 패널은 `usePanelSheet.ts`와 `SidePanel.tsx`가 아래에서 하나씩 연다(§좁은 화면의 메뉴와 설정 패널). 터치 배치면 `ExitRow`, `RoomPanel`, `SelfPanel`에 `guardsTaps`를 넘긴다(§터치 화면의 입력줄 여닫기의 두드리던 손가락). `SelfPanel`에는 방의 `services`에서 정한 시설과 `appraisal`도 넘긴다(§전당포와 수리점의 소지품). `GameLog`에도 터치 배치인지를 넘겨 처음 들어온 사람의 안내의 글을 고르게 한다. 추천 줄의 `더 보기`도 `usePanelSheet.ts`의 `openRoomAt`으로 방 패널을 열고, 그 뒤 이어 떨어진 누름은 `SidePanel.tsx`가 버린다. 폭이 바뀌어도 로그와 입력 영역은 다시 마운트되지 않는다. 품목 표에서 고른 상품과 설정 표가 채울 말은 로그와 입력 영역이 함께 쓰므로 여기서 든다(§로그 안의 표). 싸움 상태와 이벤트는 `InputArea`에, 싸우는 상대는 `RoomPanel`에 넘긴다. 자주 쓰는 명령은 `InputArea`에 넘기고, 터치 배치에서만 `SettingsPanel`에도 넘긴다. 배치의 기준은 [`DESIGN.md`](../../DESIGN.md)의 "화면별 배치와 모바일"이다.
- `src/components/RegionMap.tsx`·`useRegionMap.ts`·`src/transport/mapState.ts` — 로그의 자리나 화면 전체에 겹쳐 여는 지역 지도와 그 상태. `map:result`는 로그에 적지 않는다. `지도` 버튼은 방 패널(`MapButton.tsx`)과 좁은 화면의 메뉴에 있다. 기준은 [`region-map.md`](region-map.md)다.
- `src/components/ExitRow.tsx`·`useStrayTapGuard.ts` — 좁은 화면의 출구 버튼 줄과, 이어 두드리던 자리로 온 다른 일의 버튼의 누름을 가리는 훅. 훅은 키가 같으면 같은 일로 보며, 출구 줄, 방 패널(`RoomPanel.tsx`), 소지품 패널(`InventoryPanel.tsx`), 로그(`GameLog.tsx`), 자주 쓰는 명령을 고르는 구역(`FavoriteCommandPicker.tsx`)이 따로 부른다. 켜짐이 같으면 같은 함수를 주어 메모한 표에 내려보낼 수 있다. 갈 수 있는 출구를 받은 순서로 놓고 끝에 `메뉴`를 둔다. `GameScreen`이 터치 배치에서만 `guardsTaps`를 넘긴다(§터치 화면의 입력줄 여닫기의 두드리던 손가락). 소지품 패널은 전당포와 수리점에서는 `guardsTaps`와 상관없이 막고, 로그의 편지 표는 늘 막는다(§로그 안의 표).
- `src/components/GameMenu.tsx` — 좁은 화면의 출구 줄 끝에 두는 `메뉴` 버튼과, 그 위에 뜨는 버튼 묶음(§좁은 화면의 메뉴와 설정 패널). 묶음의 자리는 `메뉴` 버튼의 자리에서 재어 화면을 기준으로 놓는다.
- `src/components/SettingsPanel.tsx` — 좁은 화면의 `설정` 패널. `캐릭터 설정`, `ChannelFilter`, `TextSizePicker`, `TellSoundCheckbox`, 자주 쓰는 명령을 받았으면 `FavoriteCommandPicker`, `로그아웃`을 차례로 둔다.
- `src/components/FavoriteCommandPicker.tsx` — 터치 배치의 `설정` 패널에서 자주 쓰는 명령을 넣고 빼는 구역. 목록과 후보를 받아 그리고, 이어 두드린 누름을 막는다(§좁은 화면의 메뉴와 설정 패널).
- `src/components/useSettingsFocus.ts`·`useMovedButtonFocus.ts` — 폭이 바뀌어 사라지는 버튼의 초점을 새 자리로 옮기는 훅. 앞은 설정과 로그아웃, 뒤는 `지도`와 `메뉴`를 맡는다.
- `src/components/InputArea.tsx` — 로그 아래의 입력 영역. 연 주문 서랍(`SpellDrawer`), 추천 버튼(`SuggestionBar`), 명령 입력란(`CommandInput`), 넓은 화면에서만 접어 둔 `추가 입력`(`<details>`) 순서다. 서랍의 여닫음을 들고 있고 저장하지 않는다. 입력줄의 글을 들고 있어 `useSuggestions.ts`로 추천을 정하고 채운다. `App`이 준 줄임말 표로 그 글이 방 말하기로 나가는지도 가려 `CommandInput`에 `saying`으로 넘긴다. 편지나 게시글을 쓰는 동안에는 `CommandInput` 자리에 `ComposeBox`가 온다. `추가 입력`에는 `ChannelFilter`, `TextSizePicker`, `TellSoundCheckbox`가 있다. 좁은 화면에서는 서랍과 추천 버튼 사이에 출구 줄이 온다. 터치 배치에서는 평소에 입력란 대신 `입력` 버튼을 두고, 입력줄을 연 동안에는 출구 줄, 추천 버튼, 서랍을 감추고 이야기 버튼만 남긴다(§터치 화면의 입력줄 여닫기). 싸움 버튼, 자주 쓰는 명령, `›` 표시, `더 보기`를 보일 때, `도망`을 흐리게 둘 때, 막 옮겨 온 `숨어`의 누름을 막을 때도 터치 배치인지 보고 정한다. `combat.fighting`이 참인 동안에는 배치, 글쓰기, 대화, 입력줄의 여닫음과 상관없이 윗선이 붉고(두께 2px 그대로), 맨 앞에 스크린 리더만 읽는 `교전 중`이 있다. 보이지 않는 상대하고만 싸울 수 있어 `opponentIds`는 보지 않는다. 숨은 글은 자리와 스크롤을 만들지 않고, 싸움의 시작은 로그가 읽어 주므로 라이브 영역이 아니다.
- `src/components/ComposeBox.tsx` — 편지와 게시글을 쓰는 여러 줄 칸(§글쓰기 칸). 쓰는 글을 들고 있다. 글 칸이 낮아지면 쓰고 있는 끝줄을 다시 보인다.
- `src/components/Header.tsx` — 로고(`<h1>`, 대체 문구 `무한대전`), 지금 있는 방의 이름, `ConnectionStatus`, `설정` 버튼, `로그아웃` 버튼. 방이 없거나 가려졌으면 이름을 보이지 않는다. 좁은 화면에서는 방 이름과 `설정` 버튼을, 진입한 뒤에는 `로그아웃` 버튼도 빼고, `ConnectionStatus` 대신 `ConnectionPlug`를, 진입한 뒤에는 그 앞에 `VitalsSummary`를 둔다. `App`은 `stats`를 진입한 뒤에만 넘기고 그 전에는 `null`을 넘긴다. `statsStale`은 늘 넘기며, `stats`가 `null`이면 `VitalsSummary`는 아무것도 그리지 않는다.
- `src/components/VitalsSummary.tsx` — 좁은 화면의 머리글에 두는 체력과 도력(`role="group"`, 이름 `체력과 도력`). 막대는 `meter`이고 최대치가 감춰져도 `meter`가 전한다. 최대치를 감추는 일과 두 줄로 나누는 일은 CSS의 flex 줄바꿈이 하고 폭을 재는 코드는 없다. `stale`이 참이면 흐리게 그리고 묶음에 `연결이 끊겨 지금 값이 아닙니다`라는 설명을 잇는다.
- `src/components/useOptionsButton.ts` — `설정`과 `로그아웃` 버튼에 거는 값을 만드는 훅. 이어서 누른 클릭과 되풀이되는 Enter를 막는 `press`와, 머리글의 버튼에만 거는 `ref`를 준다. 어느 자리에 그릴지는 `App`이 정하고, 폭이 바뀔 때의 초점은 `useSettingsFocus`가 옮긴다(§설정 버튼).
- `src/components/EntryScreen.tsx` — 진입 전 단계(연결 중·선택·생성)의 화면([`session-entry.md`](session-entry.md)).
- `src/main.tsx` — React 마운트 엔트리(`#app`). `SessionGate`를 그린다. 첫 import는 `zodConfig`다.
- `src/zodConfig.ts` — Zod가 `new Function`을 떠보지 않게 `jitless`로 둔다. 운영의 정책([`production-stack.md`](production-stack.md)의 「화면이 불러올 출처」)이 그것을 막아 위반이 남기 때문이다. `shared`의 스키마가 만들어지기 전에 불려야 한다.
- `src/session/SessionGate.tsx` — 최상위 구성 요소. 로그인했는지를 먼저 묻고 로그인 화면이나 `App`을 그린다(§로그인 화면).
- `src/session/GoogleLogin.tsx` — `구글로 로그인` 버튼과 실패의 문구.
- `src/session/googleSdk.ts`·`loadGoogleSdk.ts` — Firebase 웹 SDK를 감싼 모듈과, 그 모듈을 동적으로 불러오는 함수. `firebase`를 import하는 파일은 `googleSdk.ts` 하나다.
- `src/session/sessionRequests.ts` — `/auth/session`과 `/dev/login`을 부르는 함수.
- `src/session/useLogout.ts`·`src/components/LogoutFailedBanner.tsx` — `로그아웃` 버튼의 상태와 실패를 알리는 배너.
- `src/components/ErrorOverlay.tsx`·`SessionErrorBanner.tsx`·`errorLook.ts` — 로그아웃 실패와 오류의 배너, 거절의 안내를 화면을 밀지 않고 겹치는 틀(§오류 배너와 안내). `GameScreen`은 로그의 스크롤 칸이나 넓은 화면에서 연 지도의 내용에, `EntryScreen`은 본문에 둔다. 셋째는 코드와 자리로 모양과 `role`을 정하는 순수 함수다.
- `src/components/GameLog.tsx` — 받은 이벤트와 내 명령을 순서대로 쌓는 하나뿐인 로그와 보기 탭(`LogTabs.tsx`. `role="group"`, 이름 `보기`, 단추 `전체`·`전투`·`대화`). 스크롤 칸이 `role="log"`(이름 `기록`)이고 키보드로 스크롤할 수 있게 초점을 받는다. 줄의 목록은 그 안의 `<ol>`이다. 스크롤 칸은 클래스 컴포넌트 `GameLogScroller.tsx`다. 바닥에서 40px 이내이면 새 항목을 따라 내려간다 — 바닥 거리는 `getSnapshotBeforeUpdate`로 커밋의 DOM 변경 직전에 재고, 스크롤은 화면에 그리는 마지막 항목의 `seq`(`lastVisibleSeq`)나 채널 표시가 바뀐 커밋에서만 한다(앞 항목 제거만 있거나 문장이 없는 이벤트만 온 커밋은 스크롤하지 않는다). 표에서 명령을 보내는 버튼을 누르면 거리와 상관없이 바로 바닥으로 내린다. 편지를 지우는 `지우기`는 보냈을 때만 내린다. 설정을 켜고 끄는 줄은 내리지 않는다. 편지를 지울지 묻는 줄이 열리면 그 줄이 다 보일 만큼만 내린다(`revealBottomOf`). 밖에서는 `showLatest`로 `전체` 탭의 바닥을 보인다. 칸이나 내용의 크기가 달라지면 `ResizeObserver`로 바뀌기 전 거리를 견주어 바닥을 지킨다. 탭을 바꾸면 스크롤 칸을 새로 마운트해 바닥에서 시작한다. 브라우저 스크롤 앵커링이 판정과 실제 위치를 어긋나게 하지 않도록 `overflow-anchor: none`을 둔다.
- `src/components/NewLinesButton.tsx` — 로그를 올려 읽는 동안 온 새 글의 수를 알리고 맨 아래로 가는 버튼 `새 글 n개 · 맨 아래로`(100개부터 `새 글 99+ · 맨 아래로`). 보기 탭과 같은 줄의 오른쪽 끝에 있고 탭 묶음, 스크롤 칸, 라이브 영역의 밖이다. 0개면 그리지 않는다. 글쓰기 칸이 열렸거나 연결이 끊겨도 쓸 수 있다.
  - 기준은 바닥을 떠난 때의 마지막 기록 번호다. 숨긴 줄과 명령까지 넣은 번호라, 떠나기 전에 온 숨긴 줄은 채널을 다시 켜도 새 글이 아니다. `GameLogScroller`가 스크롤, 칸의 크기 변화, 커밋 뒤에 자동 스크롤과 같은 40px로 판정하고 바뀔 때만 `GameLog`에 알린다. `scroll` 이벤트보다 먼저 커밋된 줄도 센다.
  - 개수는 `gameLogRows.ts`의 `newItemCount`가 지금 보이는 항목에서 센다. 줄, 방 띠, 표, 알림, 처음 생긴 일의 안내가 저마다 하나이고, 그리지 않는 이벤트와 내 명령 줄은 세지 않는다. 화면에서 빠졌거나 채널 표시로 숨긴 줄은 개수에서 빠진다. `대화` 탭에서는 `olderChat`으로 옮겨 간 말도 화면에 남아 그대로 센다.
  - 바닥으로 내리는 길(버튼, 표의 버튼, `showLatest`, 크기 변화, 자동 스크롤)은 모두 `scrollToBottom`을 지나 기준을 지운다. 탭을 바꾸거나 스스로 바닥까지 내려도 지운다. 버튼이 초점을 가진 채 사라지면 초점을 스크롤 칸으로 옮긴다.
- `src/components/LogTabs.tsx` — 보기 탭의 묶음. 안 본 이야기가 있으면 `대화` 탭에 점을 두고 접근성 이름을 `대화, 안 본 이야기 2개`로 바꾼다. 이름의 수는 100개가 넘어도 그대로 적고, 라이브 영역으로 알리지 않는다. 점은 탭의 오른쪽 여백 안에 겹쳐 두어 탭의 크기를 바꾸지 않고, 고대비 모드에서도 보이게 테두리로 그린다.
- `src/components/unseenTells.ts`·`useUnseenTells.ts` — 안 보는 사이에 나에게 온 이야기(`chat:told`)를 세는 순수 함수와 훅. 내가 보낸 이야기와 다른 채널은 세지 않는다.
  - 보는 중은 문서가 보이고(`document.visibilityState`), 탭이 `전체`나 `대화`이고, 로그가 바닥을 따라가고(새 글 버튼의 기준이 `null`), 채널 표시에서 이야기가 켜져 있을 때다. 창의 초점은 보지 않는다. 이야기가 로그에 들어온 때의 상태로 한 번 정하고 바꾸지 않는다.
  - 판정은 커밋마다 layout effect에서 한다. 스크롤 칸이 같은 커밋 안에서 알린 기준은 렌더한 상태에 아직 없으므로 ref로 읽는다. 그래서 `scroll` 이벤트보다 먼저 커밋된 이야기도 센다.
  - 보는 중이고 탭이 `대화`이면 모두 본 것이 된다. `전체` 탭으로 돌아온 것으로는 지우지 않는다. 로그의 상한에 밀려나도 `olderChat`에 있으면 `대화` 탭에서 읽을 수 있으므로 남기고, 거기서도 빠지면 뺀다. 로그가 새로 마운트되면 처음부터 세고, 그때 이미 있던 이야기는 세지 않는다.
  - 이야기 채널을 끈 동안에는 탭과 제목에 나타내지 않고 계속 센다. 다시 켜면 나타나고, `대화` 탭의 바닥에서 켜면 바로 본 것이 된다.
  - 문서가 가려진 뒤에 온 안 본 이야기의 수를 문서 제목 앞에 `(2) `처럼 붙인다. 100개부터는 `(99+) `다. 문서가 다시 보이거나 로그가 사라지면 원래 제목으로 되돌린다. 탭의 점은 위의 규칙대로 남는다.
  - 안 본 이야기가 새로 더해지면 `onUnseenTell`을 한 번 부른다. 한 커밋에 여럿이 더해져도 한 번이다. 이야기 채널을 끈 동안에는 부르지 않고, 다시 켜도 지나간 이야기로 부르지 않는다. `GameScreen`이 이것을 이야기 소리에 잇는다(§이야기 소리).
- `src/components/gameLogRows.ts` — 이벤트와 명령을 로그 항목(줄, 방 띠, 표, 명령 줄)으로 바꾸는 순수 함수 `gameLogItems(events, { tab, hidden, selfCharacterId }, commands, olderChat)`. 상한에 밀려난 대화 `olderChat`은 `대화` 탭에서만 앞에 잇고, 채널 표시와 본인이 보낸 줄의 규칙을 똑같이 건다. 줄이 `olderChat`으로 옮겨 가도 번호가 같아 다시 만들지 않는다. 방 띠와 표는 `events`만으로 정한다. 명령 줄, 클라이언트의 알림 줄, 처음 생긴 일의 안내 줄은 번호 순서로 끼우고 `전체` 탭에 둔다. 안내 줄은 종류마다 정한 탭에도 둔다. 거절의 `알림` 줄(서버의 `error{rule_rejected}`와 `rejectLocally`의 줄)은 모든 탭에 둔다. 게임에 들어가기 전에 받아 `beforeEntry`가 붙은 거절만 `전체` 탭에 둔다. 채널 표시는 이 줄들을 거르지 않는다. 채널 표시(`filterEventStream`)로 먼저 거르고 고른 탭으로 다시 거른다. 방 띠의 규칙은 [`world-view.md`](world-view.md) §로그의 방 띠, 채널 표시의 규칙은 [`social-chat-ui.md`](social-chat-ui.md)가 기준이다.
- `src/components/logTable.ts`·`LogTableView.tsx`·`OptionsLogTable.tsx`·`MailLogTable.tsx`·`LogTableParts.tsx` — 품목, 글 목록, 글, 설정, 편지의 표(§로그 안의 표). 첫째는 표에 적을 글을 정하는 순수 함수이고, 다음 셋은 그것을 그리고 누른 것을 알린다. 마지막은 함께 쓰는 틀과 버튼이다.
- `src/components/MailDeletion.tsx` — 받은 편지의 마지막 편지 아래에 두는 `편지 지우기`와 지울지 묻는 줄(§로그 안의 표의 편지의 표). 줄의 열림은 여기서만 들어, 여닫아도 편지를 다시 그리지 않는다.
- `src/components/peopleTable.ts`·`PeopleLogTable.tsx` — 그룹원, 패거리의 목록, 가입 목록의 읽기만 하는 표(§로그 안의 표). 앞은 표에 적을 글을 정하는 순수 함수이고, 뒤는 그것을 그린다.
- `src/components/GameLogRow.tsx` — 로그 한 줄. `<li data-event-type>` 안에 분류 이름 `<span>`과 문장 `<code>`를 둔다. 이벤트 타입은 화면에 쓰지 않고 `data-event-type`에만 있다. `describeEvent`가 `null`을 돌려준 이벤트(상태 동기화 전용이거나 표로 그리는 것)는 줄을 그리지 않는다. `seq`를 키로 쓰는 `React.memo` 줄이라 새 이벤트가 덧붙어도 이미 그린 줄의 문장을 다시 계산하지 않는다. `MULTILINE_EVENT_TYPES`의 줄은 `white-space: pre-wrap`으로 줄바꿈과 정렬 공백을 보존한다. `combat:attacked` 줄에만 `data-target-instance-id`를 단다. `chat:said` 줄의 문장은 `ChatSaidLine`이 화자 이름 `<bdi><strong data-testid="chat-speaker">`과 `: 본문` 텍스트 노드로 나눠 그린다(채널은 분류 이름이 전한다) — 본문 속 `[말] 나래:` 같은 머리말 흉내가 화자 요소로 보이지 않고, `<bdi>`가 이름 속 양방향 문자의 영향을 격리한다(#237). 조각 규칙은 `chatSaidParts.ts` 하나를 `describeChatSaid`와 함께 쓰므로 문장의 textContent는 `describeEvent` 문자열과 같다. 문장은 줄이 바뀌면 둘째 줄부터 `2em` 안으로 들인다(`GameLog.module.css`의 `.text`, #459). 넓은 공백으로 줄을 넘긴 글이 다른 사람의 말처럼 보이지 않게 하는 것이고, 글자는 바꾸지 않는다. `CommandRow`, `NoticeRow`, `TipRow`의 문장도 같다. `MULTILINE_EVENT_TYPES`의 줄과 체력 막대가 있는 줄만 `.flush`로 들여쓰기를 없앤다. 내 공격이 맞은 줄은 문장 뒤에 빈칸 하나를 두고 `HealthBar`를 붙인다.
- `src/components/HealthBar.tsx`·`targetHealth.ts`·`healthBarParts.ts` — 공격이 맞은 대상의 체력 막대(#553). `targetHealthOf(event)`가 다섯 이벤트에서 막대를 고르고 나머지는 `null`이다. 막대는 `[` + `=` × 칸 수 + 공백 + `]`의 17글자이고, `=`만 서버가 정한 단계 색으로 칠한다(대괄호와 문장은 줄의 색). `role="img"`와 이름 `남은 체력 15칸 중 8칸`을 가져 스크린 리더가 기호를 하나씩 읽지 않는다. `inline-block`과 `white-space: pre`라 공백이 접히지 않고 가운데서 쪼개지지 않으며, 자리가 모자라면 통째로 다음 줄로 간다. `healthBarParts(cells)`는 `상태` 줄도 함께 쓴다. 싣는 경로는 [`combat.md`](combat.md) §대상의 체력 막대가 기준이다.
- `src/components/CommandRow.tsx` — 로그의 명령 줄. `<li data-command>` 안의 분류 이름 자리에 `>`(장식, `aria-hidden`)와 화면에 보이지 않는 글 `명령`을, 문장 자리에 글을 공백을 접지 않고 그린다. `React.memo` 줄이다.
- `src/components/NoticeRow.tsx` — 서버를 거치지 않고 클라이언트가 로그에 더한 `알림` 줄. 글쓰기를 그만둘 때(`WsClient.logNotice`)와 클라이언트가 거절할 때(`WsClient.rejectLocally`) 남긴다.
- `src/components/TipRow.tsx` — 처음 생긴 일의 안내 줄(`WsClient.logTip`, §처음 생긴 일의 안내). 분류 이름은 `도움`이다. `React.memo` 줄이다.
- `src/components/RoomBand.tsx` — 로그의 방 띠. 방 이름과 출구를 띠로, 설명을 그 아래에 그린다. 지금 있는 방의 띠에 `aria-current="location"`을 단다.
- `src/components/logCategory.ts` — 줄의 분류를 정하는 순수 함수 `logCategoryOf(event, selfCharacterId)`. 분류는 이름(`처치`·`피격`·`회복`·`주문`·`공격`, 채팅 채널의 라벨, `물건`·`이동`·`알림`), 보이는 탭, 색 묶음(`tone`)이다. 채팅은 `streamChannelOf`, 전투는 `isCombatLogEvent`가 가리고, 전투 줄은 처치 → 피격 → 회복 → 주문 → 공격 순서로 처음 맞는 이름을 쓴다. 나를 노린 선공과 나를 향한 공격은 빗나가도 피격이다. 몬스터 대화(`talk:replied`·`talk:observed`)는 `action`으로 이름을 정한다([`monster-talk.md`](monster-talk.md) §와이어). 나머지 타입의 묶음 표 `LOG_GROUP`은 이벤트 타입 전체를 키로 요구해 타입이 늘면 컴파일되지 않는다. 분류마다 쓰는 색은 [`DESIGN.md`](../../DESIGN.md)의 "로그 한 줄"이 기준이다.
- `src/components/describeEvent.ts` — 행 표시 문자열을 만드는 순수 함수. `world:room`은 `<방 이름> (#<roomId>)` 한 줄로 요약하고(로그는 보이는 방을 방 띠로 그리므로 이 문자열을 쓰지 않는다. 가려진 방(`obscured`)은 이름과 번호 대신 `obscuredRoomText.ts`의 어둠·실명 문구로, `dark`면 한 줄, `blind`면 두 줄이고 로그가 줄로 그린다), `combat:round`는 `<몬스터> · 받은 결과[ · 경험치 <N> 흡수당함] · 반격 결과[ · 처치][ · 사망]` 한 줄로(흡수 조각은 `expDrained`가 `null`이 아니면 0이어도 붙는다), `combat:drainObserved`는 `<몬스터>이/가 <표적>의 경험치를 갉아먹습니다!` 한 줄로(두 흡수 문구는 `describeExpDrain.ts`가 만든다), `combat:observed`는 `<공격자> → <대상> · 피해 N[ 치명]|빗나감[ · 무기 떨굼][ · 처치]` 한 줄로 요약하며(방 상태는 고치지 않는다), `item:gotGold`는 `당신은 <이름>을/를 줍습니다. 당신은 이제 <gold>냥을 갖고 있습니다.`, `item:observed`는 `<행위자>이/가 <이름>을/를 줍습니다.` 한 줄로 요약하고(조사는 아래 [이름 뒤 조사](#이름-뒤-조사)를 따른다. 방 목록은 이어지는 `world:room`이 교체한다), `item:got`은 `당신은 <이름>을/를 줍습니다.`로 요약한다. `chat:said`는 채널과 관계없이 `<speakerName>: <text>` 한 줄로 요약한다(채널은 분류 이름이 전한다. 본인 발화도 같은 형태다. 단 `speakerName`이 `null`이면 — 투명한 화자를 은둔감지(PDINVI) 없이 듣는 수신자의 say·yell·pose — 화자 자리만 `누군가`로 바꿔 `누군가: <text>`로 그린다, #259). `inventory:snapshot`은 `reason:'list'`일 때만 `소지품: A, B 2개.` 한 줄로 표시한다 — 착용하지 않은 아이템만 남긴 뒤 이웃한 같은 이름을 공용 모듈 `groupAdjacentNames.ts`의 `formatNameList`로 `이름 N개`(N≥2)로 묶어 쉼표로 나열하고, 없으면 `소지품: 없음.`이다(adjustment는 받지 않으므로 이름이 같으면 묶인다). `reason:'entry'`는 `null`(로그 행 없음, 진입 상태 동기화 전용)이다. 착용 계열 이벤트(`item:equipped`·`item:unequipped`·`item:burned`·`item:bounced`·착용 계열 `item:observed`)와 `inventory:snapshot{reason:'equipment'}`는 `describeEquipEvent.ts`에 위임하고(착용 계열 `item:observed`는 `describeItemEvent`가 `describeEquipObserved`로 넘긴다), `inventory:updated`는 `null`(로그 줄 없음, 상태 갱신 전용)이다. `combat:attacked`는 `당신 → <대상> · 피해 N[ 치명]|빗나감[ · 무기 떨굼][ · 실수][ · 처치]` 한 줄로 요약한다(결과·무기 떨굼 문구는 `combat:observed`와 같은 함수를 쓰고, top-level `fumble`이면 `실수`). `combat:weaponDropped`는 원본 문구 `당신은 무기를 떨어뜨렸습니다.` 한 줄이다. `progress:trained`는 `[수련] 레벨 <level>[ (+<levelsGained>)][ · 무적|초인]` 한 줄로 요약한다(`levelsGained`가 0이면 괄호 생략, `prestige`가 `invincible`이면 `무적`, `caretaker`면 `초인`). `character:stats`는 `null`(로그 줄 없음, 값은 `StatsPanel`이 보인다)이다. 시스템·세션·입퇴장 이벤트는 `describeSystemEvent.ts`에 위임한다 — `world:presence`는 `announce`일 때만 입퇴장 문장, `error`는 서버의 `message`, `debug:echo:result`는 모르는 명령이면 원본의 문구 `"<동사>": 이런 명령어는 없네요.`, 그 밖이면 `해석하지 못한 명령: <text>`이고(§추천의 모르는 명령), `system:hello`·`system:reload`·`session:*` 진입 이벤트·`inventory:added`는 `null`이다. 반환 타입은 `string | null`이고 모든 이벤트 타입에 문구나 `null`이 있다. 원시 JSON은 서버가 보내지 않는 조합(발광 버프를 남에게 거는 것 등)에만 남아 있다.
- `src/components/describeEquipEvent.ts` — 착용 계열 이벤트의 로그 문구를 만드는 순수 모듈. `describeEquipEvent(event)`는 `string | null | undefined`를 돌려준다(`undefined`는 착용 이벤트가 아니라는 뜻이며 호출자가 다른 규칙으로 그린다). `item:equipped`는 `action`별로 `wear`면 wearflag별 동사구(`입었습니다.`·`신었습니다.`·`머리에 씁니다.`·`목에 두릅니다.` 등, `모두` 착용이나 표에 없는 번호는 `입었습니다.`), `wield`면 `당신은 <이름>으로/로 전투태세를 취합니다.`, `hold`면 `당신은 <이름>을/를 쥐었습니다.`로 그린다. `item:unequipped`는 `당신은 <목록>을/를 벗었습니다.`, `item:burned`와 `item:bounced`는 `action`별 고정 문구이다. `inventory:snapshot{reason:'equipment'}`는 `wearSlots.ts` 순서로 `착용 장비: 머리 X, 몸 Y.` 한 줄이고 착용품이 없으면 `착용 장비: 없음.`이다. `inventory:updated`는 `null`이다. `describeEquipObserved(event)`는 `item:observed`의 착용 계열 action(`wear`·`remove`·`wield`·`hold`·`bounce`, `isEquipObserved`로 판별)을 그린다 — `wear`·`remove`·`hold`는 `<행위자>이/가 <목록>을/를 <동사구>`, `wield`는 `<행위자>이/가 <목록>으로/로 무장합니다.`, `bounce`는 `<행위자>에게서 <목록>이/가 튕겨져 나갑니다.`이고, `itemNames`가 비면 `null`이다(스키마가 착용 계열의 빈 목록을 막으므로 방어 분기다). 이름 목록은 `formatNameList`로 묶어 잇고, 조사는 마지막 항목의 받침으로 `을/를`·`이/가`·`으로/로`에서 고른다. `describeEvent.ts`의 크기 상한 때문에 분리했다.
- `src/components/StatsPanel.tsx` — `character:stats` 스냅샷(`WsClientSnapshot.stats`)을 그리는 순수 컴포넌트(`<section aria-label="스탯">`). 맨 위 제목(`<h2>`)이 `name`이고 그 아래에 `레벨 <level>`과 `<직업> · <칭호>`를 둔다. 직업은 `classLabel(class)`, 칭호는 `displayTitle(title, class, level, true)`(고른 칭호는 35바이트에서 자름)이고, 앞뒤 공백을 뗀 칭호가 비거나 직업과 같으면 직업만 적는다. 체력·도력은 `현재/최대` 텍스트와 20칸 막대(`Meter20.tsx`, 값은 화면에 보이지 않는 `<meter>`가 전한다)로 보인다. 최대치가 0이면 막대를 빼고 텍스트만 보인다. 이어서 경험치·돈(`<gold>냥`)과 능력치 5개(`힘`·`민첩`·`맷집`·`지식`·`신앙심`, 원작 `command4.c` 문구, 튜플 순서)를 보인다. `stats`가 `null`이면 `스탯 정보를 기다리는 중…`이다. 라이브 영역이 아니다(`aria-live` 없음).
- `src/components/groupAdjacentNames.ts` — 이웃한 같은 이름 묶음 `groupAdjacentNames(names)`와 표시 `formatNameGroup`(`이름 N개`, N≥2), 묶은 뒤 쉼표로 잇는 `formatNameList(names)`(`단검 2개, 방패`) 순수 함수. `formatNameList`는 `describeEvent`의 `소지품:` 문구와 `describeItemEvent`·`describeEquipEvent`의 이름 목록이, `formatNameGroup`은 `InventoryPanel` 소지품 구역이 쓴다. import 없음.
- `src/components/wearSlots.ts` — 오라클 `equip_list`(`legacy/muhan/src/command3.c:637-682`) 표시 순서의 착용 슬롯 표 `WEAR_SLOT_ORDER`(20칸, slot = wearflag − 1: 머리·얼굴·목·목·몸·팔·손·손가락×8·다리·발·쥔물건·방패·무기)와 착용품을 그 순서로 라벨과 짝짓는 `orderEquipped`. slot이 `null`·범위 밖인 착용품은 빠지고, 같은 slot이 여럿이면 인벤 순서대로 모두 나온다.
- `src/components/InventoryPanel.tsx` — 본인 인벤(`WsClientSnapshot.inventory`)을 그리는 순수 컴포넌트(`<section aria-label="소지품">`). `착용 장비` 구역은 `orderEquipped` 순서로 `wearSlots.ts`의 `formatEquippedEntry`가 만든 `<라벨> <이름>`을, `소지품` 구역은 착용품을 뺀 뒤 `groupAdjacentNames`로 묶은 항목을 각각 `<h2>`와 `aria-labelledby` 네이티브 `<ul>`로 보인다. 선택 prop `onDropItem`이 있으면 소지품 행마다(묶음 행은 첫 항목) `<span>텍스트</span>` + `버려` 버튼을, 선택 prop `onRemoveItem`이 있으면 착용 행마다 `<span>라벨 이름</span>` + `벗어` 버튼을 두고 클릭 시 그 항목 id를 넘긴다. 선택 prop `onEquipItem`이 있으면 `equipVerb`가 있는 소지품 행의 `버려` 다음에 `입어`, `무장`, `쥐어` 가운데 하나를, 선택 prop `onUseItem`이 있으면 `useVerb`가 있는 소지품 행의 착용 버튼 다음에 `마셔`, `읽어`, `사용` 가운데 하나를 두고 그 동사와 항목 id를 넘긴다. 착용 행에는 `equipVerb`가 와도 착용 버튼을 두지 않는다. 두 구역은 같은 공용 행 컴포넌트를 쓰며, prop이 없으면 버튼 없는 읽기 전용 행이다. `disabled`면 묻는 줄의 `그만두기`를 뺀 버튼을 모두 비활성화한다. 선택 prop `facility`와 `onTradeItem`이 있으면 소지품 행의 맨 끝에 `가치`를 둔다(§전당포와 수리점의 소지품). 선택 prop `guardsTaps`가 참이거나 그 시설이 있으면 누르던 자리로 온 다른 일의 누름을 버린다(§터치 화면의 입력줄 여닫기의 두드리던 손가락). 비면 `걸치고 있는 것이 없습니다.`·`없음.`, `inventory`가 `null`이면 `소지품 정보를 기다리는 중…`이다. 라이브 영역이 아니다(`aria-live`·`listbox`·`grid` 없음).
- `src/components/ItemTrade.tsx` — 전당포와 수리점의 소지품 행에 두는 `가치`와, 누르면 행 아래에 열리는 묻는 줄. `팔아`와 `수리`는 `appraisal`이 그 물건과 그 시설의 것일 때만 그리고, 줄을 닫는 버튼을 누르면 초점을 그 행의 `가치`로 옮긴다. `InventoryPanel`이 그린다(§전당포와 수리점의 소지품).
- `src/components/useItemTrade.ts` — 묻는 줄의 상태 훅과, 방의 `services`에서 시설을 정하는 순수 함수 `tradeFacilityOf`. 줄은 패널에 하나만 있고, 연 물건이 `가치`가 있는 행에서 빠지거나 시설이 바뀌면 버린다(§전당포와 수리점의 소지품).
- `src/components/combatLogFilter.ts` — `isCombatLogEvent(event)` 순수 판별 함수. 로그의 `전투` 탭에 보일 이벤트를 가린다. 분류표가 이벤트 타입 전체를 키로 요구해 새 타입을 분류하지 않으면 컴파일 오류가 난다. 몬스터 대화 두 종만 타입 표에서 빼고 `action` 종류의 표로 가리며, 이 표도 빠진 종류가 컴파일 오류가 된다. 전투 탭 대상은 `combat:attacked`·`combat:round`·`combat:observed`·`combat:aggro`·`combat:drainObserved`·`combat:weaponDropped`를 비롯한 전투·주문·기술 이벤트이며 전체 목록은 분류표에 있다. `combat:drainObserved`와 `combat:weaponDropped`는 `combat:aggro`처럼 일시 오류 표시를 지우지 않는다(`src/transport/errorLifetime.ts`). `refresh`가 붙은 `inventory:updated`도 같다. `shared/protocol` 타입만 import한다(`wsClient.ts` 순환 회피).
- `src/components/streamChannel.ts` — 이벤트를 채팅 채널 9개와 `game`으로 나누는 `streamChannelOf`, 본인 발화 판정 `isSelfAuthored`, 끈 채널을 거르는 `filterEventStream` 순수 함수([`social-chat-ui.md`](social-chat-ui.md) §채널 스트림 필터).
- `src/components/channelFilterStorage.ts` — 끈 채널 목록을 `localStorage` 값으로 읽고 쓰는 `loadHiddenChannels`·`saveHiddenChannels`. 모든 실패를 삼키고 읽기 실패는 모두 켬으로 돌려준다.
- `src/components/useChannelFilter.ts` — 끈 채널 집합과 `toggle`을 주는 상태 훅. 마운트할 때 한 번 읽고 토글마다 저장한다.
- `src/components/favoriteCommandsStorage.ts`·`useFavoriteCommands.ts` — 자주 쓰는 명령을 캐릭터마다 읽고 쓰는 함수와, 지금 캐릭터의 목록과 `add`, `remove`를 주는 훅(§추천의 자주 쓰는 명령).
- `src/components/browserStorage.ts` — 채널 표시, 글자 크기, 이야기 소리, 자주 쓰는 명령, 처음 들어온 사람의 안내, 처음 생긴 일의 안내가 함께 쓰는 `localStorage`. 접근이 막혔거나 없으면 `null`을 주고, 훅은 저장 없이 동작한다.
- `src/components/FirstSteps.tsx` — 처음 들어온 사람에게 기본 명령을 치는 법을, 터치 배치에서는 버튼으로 하는 법을 보이는 안내(§처음 들어온 사람의 안내). 상자와 머리는 로그 안의 표의 것을 쓴다.
- `src/components/firstStepsStorage.ts`·`useFirstSteps.ts` — 안내를 닫았다는 것을 저장하고 읽는 함수와, 그 상태와 `dismiss`를 주는 훅.
- `src/components/firstTimeTips.ts` — 처음 생긴 일의 안내의 글, 터치 배치의 글, 함께 보일 탭(`TIPS`), 새로 온 이벤트에서 처음 생긴 일의 종류를 고르는 순수 함수 `newTipKinds`(§처음 생긴 일의 안내).
- `src/components/firstTimeTipsStorage.ts`·`useFirstTimeTips.ts` — 보인 종류를 저장하고 읽는 함수와, 새 이벤트를 한 번씩 판정해 그때의 배치에 맞는 글을 로그에 적는 훅. 새로 생긴 종류가 있으면 저장소를 다시 읽어 다른 창이 보인 종류를 뺀다. 저장 모듈은 `playwright.config.ts`가 Node에서 읽으므로 다른 모듈에서 타입만 가져온다.
- `src/components/ChannelFilter.tsx` — `채널 표시` 체크박스 묶음(`<fieldset>`) 순수 컴포넌트. 체크가 보임이며 연결 상태와 무관하게 조작된다.
- `src/components/textSizeStorage.ts` — 글자 크기의 종류(`TEXT_SIZES`)와, 고른 크기를 `localStorage` 값으로 읽고 쓰는 `loadTextSize`·`saveTextSize`(§글자 크기).
- `src/components/useTextSize.ts` — 고른 크기와 `choose`를 주는 상태 훅. 크기를 `<html>`의 `data-text-size`에 단다.
- `src/components/TextSizePicker.tsx` — `글자 크기` 라디오 묶음(`<fieldset>`) 순수 컴포넌트. 연결 상태와 무관하게 조작된다.
- `src/components/tellSound.ts` — 이야기가 온 것을 알리는 짧은 두 음을 Web Audio로 만들고 내는 `createTellSound`(§이야기 소리). 5초 제한과 브라우저가 소리를 막았을 때의 처리를 맡는다.
- `src/components/tellSoundStorage.ts`·`useTellSound.ts` — 이야기 소리를 켰는지 저장하고 읽는 함수와, 그 상태와 `choose`, `notify`를 주는 훅.
- `src/components/TellSoundCheckbox.tsx` — `이야기가 오면 소리 내기` 체크박스 순수 컴포넌트. 연결 상태와 무관하게 조작된다.
- `src/components/CommandInput.tsx` — 명령 입력 폼. 글은 `InputArea`가 `line`과 `onLineChange`로 준다. `focusRequest`가 바뀌면 입력란에 초점을 준다. 입력란 위의 `hint`는 연속 공백을 그대로 보이고, 넘치면 줄을 바꾼다. submit 시 주입된 `onSubmit` 콜백에 원문을 넘긴다. 방향키로 `history`에서 치던 글로 시작하는 이전 명령을 부르고 Esc로 비운다(§명령 줄과 이전 명령). `App`이 `interpretCommandLine`으로 해석해 아이템 명령·채팅·말하기(`chat:*`) 명령(`WsClient.send`)·로컬 거부(`WsClient.rejectLocally`, 로그의 `알림` 줄)·`debug:echo`(원문 `sendEcho`)로 나눈다([`items-equipment.md`](items-equipment.md) §텍스트 입력, #264). `saying`이 참이면 제출 버튼이 `보내기` 대신 `말하기`가 된다(§말하기로 나가는 줄). `onClose`를 받으면 `닫기`를 그리고 빈 줄의 Esc로도 닫는다. 입력란이 초점을 받은 것을 `onInputFocus`로 알리고, `blocksPress`가 참인 `보내기`의 누름은 보내지 않는다(§터치 화면의 입력줄 여닫기). `disabled`가 참이면 제출 버튼을 비활성화하고 submit 핸들러도 송신하지 않는다(입력란은 유지). `GameScreen`은 전송 `status`가 `ready`가 아닐 때 `disabled`를 넘긴다([`session-entry.md`](session-entry.md)).
- `src/components/SuggestionBar.tsx` — 입력줄 위의 버튼 줄(`role="group"`, 이름 `이어 쓸 말`). 맨 앞의 `도망`, 넓은 화면에서 서랍을 여닫는 `주문` 버튼, 추천, `더 보기`, 안내, 입력줄이 비었을 때의 `숨어`와 쓸 수 있을 때의 `수련`·`잠력격발`을 그리고 누른 것을 콜백으로 알린다(§추천). 화면의 자리에 막 온 주문 버튼, `공격`이 아닌 싸움 버튼, 자주 쓰는 명령, `수련`, `잠력격발`과 연타 중에 바뀐 대상의 주문 버튼에 떨어진 누름은 알리지 않는다. 보낸 뒤 700ms 안에 거듭 누른 `마셔`와 자주 쓰는 명령도 알리지 않는다. 터치 배치에서는 `도망` 뒤에 싸움 버튼과 자주 쓰는 명령이나 고른 말을 두고, 저절로 돌아온 줄의 누름과 줄이 바뀐 같은 자리의 연타도 알리지 않는다(§터치 화면의 입력줄 여닫기). `fleeOff`면 `도망`을 `aria-disabled`로 두고 누름을 버린다. `수련`과 `잠력격발`을 보일지는 `canTrain`과 `canUpDmg`로 받고, `InputArea`가 직업과 방으로 정한다. `guardsHide`면 막 옮겨 온 `숨어`를 손가락이나 마우스로 누른 것도 알리지 않는다. `marksNext`면 채우기만 하는 버튼의 끝에 `›`를 붙이고, `onMore`가 있으면 `더 보기`를 그린다. 추천과 `더 보기`의 콜백에는 누른 이벤트의 시각을 함께 넘긴다. `disabled`면 보내는 버튼만 비활성화한다.
- `src/components/useSuggestions.ts` — 글쓰기, 고른 상품, 모르는 명령, 보통의 글 가운데 어느 때인지 갈라 추천을 정하는 훅. 터치 배치에서만 이름이 더 있다는 안내를 붙이고, `더 보기`를 둘지(`moreInRoom`)도 알린다(§추천).
- `src/components/NextMark.tsx`·`MoreButton.tsx` — 채우기만 하는 버튼의 끝에 붙이는 `›`와, 방 패널을 여는 `더 보기` 버튼. `›`는 `aria-hidden`이라 접근 이름에 들지 않는다. 처음 들어온 사람의 안내도 터치 배치에서 이름 버튼을 보일 때 `›`를 쓴다. `더 보기`를 막는 판정은 줄 전체에서 세므로 `SuggestionBar`에서 받는다.
- `src/components/FightButtons.tsx`·`useFightButtons.ts`·`useSentButton.ts` — 싸움 버튼을 그리고 누름을 거르는 컴포넌트, 보일 버튼을 정하고 누른 것을 보내는 훅, 마지막으로 보낸 버튼과, `마셔`와 자주 쓰는 명령을 보낸 때를 기억하는 훅(§추천의 싸움 버튼). 누른 자리와 막 온 때는 줄 전체에서 세므로 거르는 함수를 `SuggestionBar`에서 받는다. 기억하는 훅도 `SuggestionBar`가 불러, 버튼이 모두 사라졌다 돌아와도 잊지 않는다.
- `src/components/FavoriteButtons.tsx` — 자주 쓰는 명령의 버튼을 그리고 누름을 거르는 컴포넌트(§추천의 자주 쓰는 명령). 거르는 함수는 `FightButtons`와 같은 것을 받는다.
- `src/components/useOverflowFade.ts` — 추천 줄과 좁은 화면의 출구 줄(`ExitRow`)에서 가려진 버튼이 있는 쪽을 스크롤 칸의 `data-fade`(`start`, `end`, `both`)로 다는 훅(§추천의 버튼 줄의 동작). 흐리게 그리는 것은 두 줄의 CSS가 한다.
- `src/components/useNarrowViewport.ts` — 폭으로 가르는 `useNarrowViewport`와 터치 배치를 가르는 `useTouchLayout`.
- `src/components/useTypingMode.ts`·`useVisibleViewport.ts`·`lineElements.ts` — 터치 배치에서 입력줄을 여닫는 상태와 초점, `visualViewport`의 자리와 크기, 다른 곳에서 초점을 돌려줄 때 찾는 요소의 id(§터치 화면의 입력줄 여닫기). 보이는 크기는 터치 배치에서만 잰다.
- `src/components/PickedWordButton.tsx`·`TellButton.tsx` — 터치 배치의 고른 말 버튼과, 입력 상태에서 남는 이야기 버튼.
- `src/components/pressOnce.ts`·`useTapGuard.ts`·`useDialogTapGuard.ts` — 이어 누른 클릭을 가리는 함수와 `RAPID_PRESS_MS`(700ms)·`SAME_SPOT_PX`(24px), 막은 누름부터 다시 재는 공용 훅, 대화가 열리고 끝날 때의 연타를 막는 훅.
- `src/components/SpellDrawer.tsx` — 배운 주문을 고르는 서랍(`role="group"`, 이름 `주문 고르기`). 주문을 `공격`, `회복`, `보조`로 묶어 이름과 쓰는 도력을 버튼으로 그리고, 누른 주문을 콜백으로 알린다(§추천의 주문). `onClose`를 받으면 `닫기`를 그린다. 상태를 갖지 않는다.
- `src/components/ConnectionStatus.tsx` — 넓은 화면의 연결 상태 문구(`role="status"`, 이름 `연결 상태`)와 수동 재연결 버튼(`onReconnect` 콜백). 문구는 `끊김`·`연결 중`·`연결됨`이고 원래 `status` 값은 `data-status`에 있다. 버튼은 `ready`가 아닐 때만 보인다.
- `src/components/ConnectionPlug.tsx`·`PlugIcon.tsx` — 좁은 화면의 연결 상태. 플러그 아이콘 버튼 하나로 상태를 보이고 끊고 잇는다(§연결 아이콘). 옆에 화면에 보이지 않는 `연결 상태`(`role="status"`, `data-status`)를 둔다. 둘째 파일은 세 모양의 SVG다.
- `src/components/useHold.ts` — 길게 누르기의 시간(`HOLD_MS`, 1초)을 재는 훅.
- `src/components/connectionStatusText.ts` — 연결 상태의 문구. `ConnectionStatus`와 `ConnectionPlug`가 함께 쓴다.
- `vite.config.ts` — React 플러그인, dev 프록시(`/game`·`/dev/login`·`/auth/session`), `shared`/`shared/protocol` 소스 alias.
- `vitest.config.ts` — jsdom + React Testing Library 유닛 하네스, 동일 `shared` 소스 alias, 커버리지 80%+ 게이트.
- `playwright.config.ts` — 호스트 Playwright e2e 설정. `webServer`는 호스트 Vite(5173)만 실행한다. 모든 스펙은 처음 들어온 사람의 안내를 닫고 처음 생긴 일의 안내를 모두 본 상태(`storageState`)로 시작한다. 단위 테스트에서는 `src/test/appHarness.testutil.ts`가 같은 일을 한다.
- `e2e/transport.spec.ts` — compose 스택을 SUT로 삼는 실브라우저 왕복 검증.
- `e2e/attack.spec.ts` — 몬스터 공격 왕복 검증. 1번 방에서 출구 버튼(`밑`·`나가는길`·`북`·`동`·`동`·`동`)으로 64번 방까지 걸어가 `생쥐` 행의 `공격`을 누르고, 클릭 뒤 로그에 처음 생긴 `combat:attacked` 행의 `data-target-instance-id`가 그 행의 `data-instance-id`와 같은지 단언한다. 클릭 전에는 그런 행이 0건이어야 한다. 진입 직후 `스탯` 영역에 `체력`이 보이는지와, `소지품` 영역에 시드 캐릭터의 빈 상태 문구(`걸치고 있는 것이 없습니다.`·`없음.`)가 보이는지도 단언한다. 마지막에는 맞을 때까지 `공격`을 다시 눌러 로그에 대상의 체력 막대가 보이는지 본다. 반격이 맞은 라운드 줄의 막대도 인정한다.
- `e2e/healthBar.spec.ts` — 폭 320px의 모든 글자 크기에서 체력 막대가 한 줄에 있고 문장 칸, 로그, 문서가 가로로 넘치지 않는지, 문장 뒤에 들지 않으면 통째로 다음 줄로 가는지, 빈 막대와 가득 찬 막대의 폭이 같은지 본다. 넓은 화면에서는 막대가 문장과 겹치지 않고 같은 줄에 이어지는지 본다. 가짜 서버를 쓴다.
- `e2e/selfName.spec.ts` — 넓은 화면과 폭 320px의 열린 패널에서 글자 크기 셋마다, 공백 없는 40자 이름과 35바이트 칭호가 잘리거나 패널을 옆으로 넘기지 않고 직업과 칭호가 통째로 레벨의 아랫줄로 내려가는지, 보통 이름은 한 줄이고 레벨과 직업·칭호가 같은 줄인지 본다. 가짜 서버를 쓴다.
- `e2e/commandLog.spec.ts` — 친 명령의 줄이 결과 줄보다 앞에 오는지, 소지품 버튼이 명령 줄을 남기는지, 방향키와 Esc가 이전 명령을 다루는지 본다.
- `e2e/layout.spec.ts` — 넓은 화면과 좁은 화면의 배치 검증. 가로 넘침, 명령 입력란의 위치, 외부 요청 0건, 패널을 열고 닫을 때의 초점을 본다.
- `e2e/gameMenu.spec.ts` — 휴대폰 크기마다 메뉴의 여섯 버튼이 화면 안에 있고 눌리는지, 여닫아도 로그의 상자와 스크롤이 그대로인지, `더 크게`에서 이름이 잘리지 않는지, `설정` 패널의 모든 조작에 닿는지, 닫거나 폭이 바뀐 뒤 초점이 어디로 가는지 본다. 가짜 서버를 쓴다.
- `e2e/suggestions.spec.ts` — 방의 대상 이름을 눌러 `봐`까지 이어 가면 명령 줄과 결과 줄이 보이는지, 390px 폭에서 버튼 줄이 넘쳐도 한 줄인지 본다. 1번 방에서 `밑`으로 가면 있는 1001번 방의 `계석치무`를 쓴다. 1번 방은 대상이 없어 빈 입력줄의 줄이 넘치지 않으므로, 줄의 높이도 1001번 방에서 잰다.
- `e2e/talkPartner.spec.ts` — 실제 서버의 1001번 방에서 `계석치무`가 `이야기 상대`에 있고 그 행에 `공격`이 없으며 `몬스터`에는 없는지, `대화`를 누르면 명령 줄 `계석치무 대화`와 `talk:replied` 줄이 로그에 나오는지 본다.
- `e2e/classButtons.spec.ts` — 접속한 채로 직업과 방의 `trainingClass`가 바뀔 때 `수련`과 `잠력격발`이 나타나고 사라지는지, `숨어`는 늘 있는지 본다. 가짜 서버를 쓴다.
- `e2e/logTables.spec.ts` — 띄어쓰기 없는 긴 글이 있어도 표가 가로로 넘치지 않는지, 좁은 화면에서 버튼이 44px 이상인지, 품목의 줄과 `사`로 사는 프레임이 나가는지, 받은 편지의 `답장 쓰기`로 글쓰기 칸이 열리는지 본다. 게임 소켓을 가짜 서버(`fakeGameServer.ts`)에 이어 compose 스택과 dev 로그인이 필요 없다.
- `e2e/shopKinds.spec.ts` — 넓은 화면과 폭 320px, 글자 크기 셋에서 품목 표의 긴 이름, 가장 긴 종류, 큰 값이 겹치거나 넘치지 않는지, 종류가 있는 줄과 없는 줄이 섞여도 넓은 화면에서 값의 오른쪽 끝이 같은지, 320px에서 종류와 값이 이름 아래에 놓이고 줄이 44px 이상인지 본다. 가짜 서버를 쓴다.
- `e2e/mailDelete.spec.ts` — 390px 폭의 터치 화면에서 `편지 지우기`로는 프레임이 나가지 않고 `지우기`까지 누르면 보인 편지의 id가 모두 나가는지, 글자 크기 셋마다 `편지 지우기`를 같은 자리에서 이어 두드려도 나가지 않는지 본다. 글자 크기 셋마다 390px과 데스크톱 폭에서 묻는 줄이 넘치지 않고 `지우기`가 `편지 지우기`의 아래에 오지 않는지, 로그를 위로 올려 둔 자리에서 열면 가려진 만큼만 내려 줄이 모두 보이는지도 본다. 가짜 서버를 쓴다.
- `e2e/connectionPlug.spec.ts` — 좁은 화면의 연결 아이콘을 실제 누름으로 본다. 누르는 자리의 크기, 길게 눌러 끊기와 취소, 안내 칸, 다시 연결을 확인한다. 가짜 서버를 쓴다.
- `e2e/composeBox.spec.ts` — 화면 크기마다 글쓰기 칸의 버튼이 화면 안에 남는지, 휴대폰 키보드가 올라온 크기에서 로그의 칸을 넘치는 긴 오류가 떠도 글 칸이 보이고 배너를 끝까지 읽고 닫을 수 있는지(재접속한 뒤 포함), 실제 Enter와 `.`으로 한 번만 보내는지, 막은 곳에 초점이 가지 않는지, 좁은 화면의 열린 패널이 닫히는지, 입력란의 힌트가 연속 공백을 보존하고 긴 글을 넘치지 않게 줄 바꾸는지 본다. `logTables.spec.ts`처럼 가짜 서버를 쓴다.
- `e2e/chatLine.spec.ts` — 390px 폭에서 넓은 공백으로 줄이 바뀐 말 줄(말, 이야기, 외침의 되울림, 그룹말, 패거리말, 사랑말)과 내 명령 줄의 둘째 줄이 첫 줄보다 `2em` 안쪽에서 시작하는지, 여러 줄 문장은 모든 줄이 같은 자리에서 시작하는지, 공백 없는 긴 대화가 가로로 넘치지 않는지 본다. 가짜 서버를 쓴다.
- `e2e/suggestionBar.spec.ts` — 360px 폭에서 다섯 글자 이름의 `<이름>에게 이야기` 버튼이 스크롤하지 않아도 다 보이는지, 390px 폭에서 밀어 둔 줄이 처음으로 돌아가 손가락 밑에 온 대상에게 주문이 바로 걸리지 않는지 본다. 방에 다른 사람이 있어야 하므로 가짜 서버를 쓴다.
- `e2e/phoneKeyboard.spec.ts` — 터치 화면에서 입력줄을 열지 않고 이동, 공격, 줍기, 도망이 되는지, 줄이 바뀌는 버튼을 두 번 두드려도 명령이 나가지 않는지, 화면이 낮아졌다가 돌아오면 버튼 두 줄로 돌아오는지, 보이는 높이만 줄어도 머리글과 입력줄이 그 안에 있는지 본다. 가짜 서버를 쓴다.
- `e2e/fightButtons.spec.ts` — 터치 화면에서 `도망`과 `공격`이 스크롤 없이 함께 보이고 44px 이상인지, 흐린 `도망`의 상자가 그대로이고 눌러도 나가지 않는지, 같은 자리를 이어 누르면 공격이 거듭 나가는지, 처치한 뒤 같은 자리를 두드려도 다른 명령이 나가지 않는지 본다. 폭 320px과 390px에서 기술과 `마셔`가 더해져도 `도망`과 `공격`의 상자가 그대로인지, `마셔`를 밀어서 누를 수 있고 두 번 두드려도 한 번만 나가는지도 본다. 가짜 서버를 쓴다. 자리로 누르는 도우미는 `phoneKeyboard.spec.ts`와 함께 `e2e/touchPress.ts`의 것을 쓴다.
- `e2e/favoriteCommands.spec.ts` — 폭 320px과 390px의 터치 화면에서 자주 쓰는 명령 다섯 개를 넣어도 `도망`과 `공격`의 상자가 그대로인지, 긴 글의 버튼이 10em을 넘지 않는지, 다섯 개를 밀어서 모두 누를 수 있고 두 번 두드려도 한 번만 나가는지, `설정` 패널의 `넣기`와 `빼기`가 44px 이상이고 패널의 끝까지 닿는지 본다. 명령을 쓰고 넣고 누르고 새로 고친 뒤에도 버튼이 있는지도 본다. 가짜 서버를 쓴다.
- `e2e/engagedState.spec.ts` — 교전 중의 표시가 나타나거나 사라질 때 넓은 화면과 390px, 글자 크기 셋에서 방 패널의 행과 칸, 입력 영역, `도망`의 자리와 크기가 그대로인지, `교전 중`과 윗선의 색이 맞는지, 숨은 글이 스크롤을 만들지 않는지 본다. 글쓰기 칸, 주문 서랍, 메뉴를 연 화면과 입력 영역이 실제로 스크롤하는 화면도 본다. 가짜 서버를 쓴다.
- `e2e/exitTapGuard.spec.ts` — 390px 폭의 터치 화면에서 `북`을 이어 두드리다 방이 바뀌었을 때, 그 자리에 온 `동`은 나가지 않고 쉬었다 누르면 나가는지, 같은 자리에 `북`이 있으면 누른 만큼 나가는지 본다. 가짜 서버를 쓴다.
- `e2e/roomPanelTapGuard.spec.ts` — 390px 폭의 터치 화면에서 방 패널의 첫 몬스터의 `공격`을 이어 두드리다 그 몬스터가 사라졌을 때, 그 자리에 온 다음 몬스터의 `공격`은 나가지 않고 쉬었다 누르면 나가는지 본다. 가짜 서버를 쓴다.
- `e2e/itemTrade.spec.ts` — 390px 폭의 터치 화면에서 전당포와 수리점마다 `가치`, 값, `팔아`나 `수리`를 눌러 그 물건의 id로 프레임이 하나씩 나가는지 본다. 글자 크기 셋마다 390px과 1440px 폭에서 행과 묻는 줄이 패널 밖으로 넘치지 않는지, 390px에서 세 버튼이 한 줄에 있는지, 값을 받아도 `그만두기`의 가로 자리가 그대로인지 잰다. 가짜 서버를 쓴다.
- `e2e/selfPanelTapGuard.spec.ts` — 390px 폭의 터치 화면에서 소지품 패널의 첫 물약의 `마셔`를 이어 두드리다 그 물약이 없어졌을 때, 그 자리에 온 다음 물약의 `마셔`는 나가지 않고 쉬었다 누르면 나가는지 본다. 가짜 서버를 쓴다.
- `e2e/suggestionCues.spec.ts` — 390px 폭의 터치 화면에서 `›`가 붙은 이름과 `더 보기`가 44px 이상이고 줄의 높이가 명령만 있을 때와 같은지, `더 보기`를 이어 두드린 자리에 온 `공격`이 나가지 않고 쉬었다 누르면 나가는지 본다. `공격`은 실제 배치에서 그 자리에 오지 않아 테스트가 옮긴다. 가짜 서버를 쓴다.
- `e2e/roomServices.spec.ts` — 390px 폭의 터치 화면에서 글자 크기 셋마다, 상점의 `품목`과 은행의 `잔액`이 추천 줄을 밀지 않고도 흐린 자리 앞에 다 있는지, 게시판의 `게시판`이 줄 안에 다 있는지(보통과 크게에서는 흐린 자리 앞에), `품목`과 `게시판`이 44px 이상인지, 누르면 품목과 글 목록을 청하는 프레임이 하나씩 나가는지 본다. 우체국에서는 `보통`에서 세 글자 이름을 쓰고 입력줄을 닫으면 `편지보내기`가 줄을 밀지 않고도 흐린 자리 앞에 다 있는지, 44px 이상인지, 누르면 그 이름으로 `mail:compose`가 하나 나가는지 본다. 가짜 서버를 쓴다.
- `e2e/overflowFade.spec.ts` — 390px 폭에서 추천 줄과 출구 줄의 넘친 쪽에만 마스크가 있고 끝까지 밀면 사라지는지, 줄의 자리와 높이가 넘치기 전과 같은지, Tab으로 옮겨 간 버튼이 흐린 자리 밖에 있는지, 처음 자리에서 `도망`이 흐려지지 않는지, 끊긴 동안 줄이 받은 초점의 테두리가 잘리지 않는지, 글자 크기만 바꿔도 출구 줄의 흐림을 다시 정하는지 본다. 가짜 서버를 쓴다.
- `e2e/exitMap.spec.ts`·`e2e/regionMap.spec.ts`·`e2e/regionMapPhone.spec.ts` — 인접 지도와 지역 지도의 배치와 조작을 넓은 화면과 휴대폰에서 본다. 가짜 서버를 쓴다([`region-map.md`](region-map.md)).
- `e2e/exploration.spec.ts` — 실제 서버에서 걷고 다시 접속해 지도를 열고, 받은 모든 프레임에 안 가 본 곳이 실리지 않았는지 본다. compose 스택이 필요하다.
- `e2e/clientBundle.spec.ts` — 클라이언트 묶음에 월드 데이터가 들어가지 않는지 본다.
- `e2e/textSize.spec.ts` — 글자를 키운 화면에서 글자가 칸 밖으로 나가거나 겹치지 않고 화면이 가로로 넘치지 않는지 본다. 320px의 `더 크게`에서는 착용 버튼이 있는 소지품 행이 가로로 넘치지 않는지도 본다. `크게`와 폭 360px, 320×450, 390×450에서는 머리글과 로그만 본다. 가짜 서버를 쓴다.
- `e2e/tightScreens.spec.ts` — 좁고 낮은 화면을 본다. 오류 배너는 폭 320px, 360px, 390px의 모든 글자 크기에서 안내와 문구가 폭을 함께 쓰는지, 낮은 화면에서 `닫기`에 초점을 두고 아래 화살표로 끝까지 읽은 뒤 Enter로 닫히는지 본다. 글쓰기 칸은 320×450, 360×450, 390×450의 모든 글자 크기에서 쓰고 있는 줄이 가리지 않는지(까닭이 떴을 때, 키보드가 나중에 올라올 때 포함), 까닭이 제목 자리에 뜨고 버튼이 움직이지 않는지 본다. 머리글은 네 자리 체력과 도력의 지금 값이 폭 320px과 390px의 모든 글자 크기에서 잘리지 않는지, 높이 280px에서도 보이는지 본다. 가짜 서버를 쓴다.
- `e2e/brokenText.ts` — 글자가 칸 밖으로 나가거나 겹치거나 칸이 가로로 넘친 곳을 찾는 검사. 체력과 도력의 감춘 최대치처럼 한 줄 칸의 아래로 통째로 내려간 글자는 정상으로 본다. `textSize.spec.ts`와 `tightScreens.spec.ts`가 함께 쓴다.
- `e2e/bannerLines.ts` — 오류 배너의 글자를 재어 보이는 줄로 묶고, 마지막 줄이 가려진 높이를 잰다. `tightScreens.spec.ts`, `composeBox.spec.ts`, `errorOverlay.spec.ts`가 함께 쓴다.
- `e2e/errorOverlay.spec.ts` — 1440×900, 960×800, 390×844, 390×450에서 오류와 거절이 뜨고 닫히기 전후로 다른 요소의 자리와 크기가 같은지, 배너가 로그, 지도의 내용, 진입 화면의 본문 위쪽 끝에 맞는지 본다. 로그아웃 실패와 함께 떠도 둘 다 닫히는지(넓고 낮은 1440×400에서 글을 쓰는 동안 포함), 넓고 낮은 화면에서 게시글의 치는 줄이 버튼에 가리지 않는지, 긴 오류를 키보드로 끝까지 읽는지, 스크롤과 새 글의 수와 초점이 그대로인지, 안내의 색도 본다. 가짜 서버를 쓴다.
- `e2e/newLines.spec.ts` — 폭 1440px, 390px, 320px에서 새 글 버튼이 탭과 겹치거나 넘치지 않고 생기기 전후로 탭 줄과 로그의 자리와 높이가 같은지, 올려 읽는 중에 줄이 와도 자리가 그대로인지, 누르거나 스스로 내리면 새 줄을 다시 따라가는지, 키보드로 누르면 초점이 로그로 가는지 본다. 가짜 서버를 쓴다.
- `e2e/firstSteps.spec.ts` — 처음 온 브라우저로 되돌려, 안내를 닫으면 새로 고친 뒤에도 나오지 않는지, 막 들어온 화면에서 안내가 다 보이는지(390×664, 390×844, 1440×900. 로그가 낮은 320×568은 아래쪽 끝만), 바닥을 따라가다 닫으면 바닥에 남는지, 올려 읽다가 닫으면 가려진 안내의 자리가 맨 위에 오거나 움직이지 않는지, 320px 폭에서 넘치거나 입력줄을 가리지 않는지, 320px 폭의 `더 크게`에서 넘치거나 닫는 버튼이 잘리지 않는지 본다. 터치 배치에서는 터치 글이 390×664에서 다 보이는지, 320×568에서 아래쪽 끝이 보이는지, 320px 폭의 `더 크게`에서 가로로 넘치지 않는지 본다. 가짜 서버를 쓴다.
- `e2e/firstTimeTips.spec.ts` — 처음 생긴 일의 안내를 본 적이 없는 브라우저로 되돌려, 폭 320px의 `더 크게`에서 다섯 안내가 가로로 넘치지 않는지, 새로 고친 뒤 다시 나오지 않는지, 분류 이름과 문장의 색을 본다. 터치 배치에서는 폭 320px의 `더 크게`에서 다섯 안내가 터치 글이고 가로로 넘치지 않는지 본다. 가짜 게임 서버를 쓴다.
- `e2e/unseenTells.spec.ts` — 폭 320px, 390px, 1440px에서 안 본 이야기의 점이 생기기 전후로 탭과 탭 줄의 자리와 크기가 같은지, 320px에서 점과 `99+` 새 글 버튼이 함께 있어도 넘치지 않는지, 고대비 모드에서도 점이 보이는지, 문서 제목에 수가 붙고 되돌아오는지 본다. `전투` 탭에서 이야기를 받은 뒤 전투가 200건 넘게 와도 점이 남고 `대화` 탭에서 그 이야기를 읽을 수 있는지도 본다. 가짜 서버를 쓴다.
- `e2e/tellSound.spec.ts` — 이야기 소리를 켜고 `전투` 탭에서 이야기를 받으면 음이 시작되는지, 끄면 시작되지 않는지, 폭 320px의 `더 크게`에서 체크박스가 가로로 넘치지 않는지 본다. 가짜 서버를 쓴다.
- `e2e/sayLabel.spec.ts` — 폭 320px, 390px, 1440px의 `더 크게`에서 보내는 버튼이 `말하기`로 바뀌기 전후로 입력란과 버튼의 자리와 크기가 같은지, 버튼의 색이 맞는지, 끊긴 동안에는 말하기 줄이어도 똑같이 흐린지 본다. 가짜 서버를 쓴다.
- `e2e/fakeGameServer.ts` — compose 스택 없이 도는 스펙들이 함께 쓰는 가짜 게임 서버. `serveGame(page, events, keep)`이 `page.routeWebSocket`으로 게임 소켓에 붙어 `system:hello`와 받은 이벤트를 차례로 보낸다. 클라이언트가 보낸 프레임 가운데 `keep`이 고른 것을 모으고, 이벤트를 더 보내는 `send`를 돌려준다. `GET /auth/session`에는 로그인한 것으로 답한다.
- `e2e/sessionGate.spec.ts` — 로그인 화면, 로그아웃, 다시 로그인했을 때 앞 사람의 로그가 없는지와 좁은 화면의 배치를 개발용 로그인으로 본다. 가짜 서버를 쓴다.
- `e2e/googleLogin.spec.ts` — 구글 로그인 화면과 SDK를 불러오지 못한 때를 본다. 실제 구글에는 접속하지 않는다.
- `e2e/contentSecurityPolicy.spec.ts` — 빌드한 화면을 운영의 정책과 함께 내보내, 게임 화면과 구글 로그인이 막히지 않고 끼워 넣은 스크립트와 다른 출처는 막히는지 본다. 게임 서버와 구글은 가짜로 답한다.
- `e2e/servedClient.ts` — 위 스펙이 쓰는 준비. `deploy/Caddyfile`에서 정책을 읽고, 빌드한 화면을 그 정책과 함께 빈 포트로 내보낸다.
- `e2e/stackReset.ts` — `attack.spec.ts`, `suggestions.spec.ts`, `talkPartner.spec.ts`, `exploration.spec.ts`, `family.spec.ts`, `itemUse.spec.ts`가 `beforeAll`에서 부르는 출발 상태 초기화. compose 스택을 재생성하고 서버가 응답할 때까지 기다린다(§G4).

### 서버 dev 연결 (`packages/server/src/auth`, `config/env.ts`, `app.ts`, `index.ts`)

- `devLoginRoute.ts` — `registerDevLoginRoute(app, seedCookie)`. `GET /dev/login`을 등록해 `Set-Cookie: __session=<seedCookie>; Path=/; HttpOnly`를 응답한다.
- `devSeedSessionAuth.ts` — `createDevSeedAuthAdapter(cookie, accountId)`(순수 팩토리)와 `createDevSeedAuthAdapterFromEnv(config)`(env 래퍼). 시드 쿠키→accountId 매핑과 고정 캐릭터 1개(`DEV_SEED_CHARACTER`)를 담은 `InMemorySessionAuthAdapter`를 조립한다.
- `config/env.ts` — `DEV_LOGIN_ENABLED`(`z.enum(['true','false']).default('false').transform(...)`)·`DEV_SEED_COOKIE`·`DEV_SEED_ACCOUNT_ID` 필드와, `getConfig()` 내부의 `NODE_ENV` fail-closed 2차 게이트.
- `app.ts` — `buildApp(deps)`가 `deps.devLoginSeedCookie`가 주어질 때만 `registerDevLoginRoute`를 호출한다(미주입 시 라우트 없음).
- `devSeedCharacter.ts` — `buildDevSeedCharacterDoc(accountId)`(순수 함수)는 `DEV_SEED_CHARACTER`에 대응하는 영속 `Character` 문서를 만든다. 식별·요약 필드는 `DEV_SEED_CHARACTER`, vitals·spell store·`schemaVersion`은 생성 경로와 같은 `seedVitals`·`seedSpellStore`·`CURRENT_CHARACTER_SCHEMA_VERSION`(`repo/characterBackfill.ts`), 시작 방·소지금은 `characterStartDefaults.ts`에서 가져온다. `experience`·`status`·`stats`·`alignment`만 시드 고정값이며, 성향은 원본 생성 값 `0`이다. `seedDevCharacter(repo, accountId)`는 이 문서를 `insertIfAbsent`로 없을 때만 넣고(`'inserted'`), 이미 있으면 일치 여부만 확인한다(`'kept'`).
- `characterStartDefaults.ts` — 신규 캐릭터 시작 기본값 `START_ROOM`(1)·`STARTING_GOLD`(500). 생성 경로(`firebaseSessionAuthAdapter.ts`)와 dev 시드가 함께 쓴다.
- `sessionAuthAssembly.ts` — `assembleSessionAuth(config, { accounts, characters, createVerifier, createIssuer, checkAccessToken })`가 세션 인증 분기를 맡는다. `DEV_LOGIN_ENABLED`가 false면 설정과 자격증명을 확인하고 Firebase 어댑터를 조립하며([`auth-session.md`](auth-session.md) 「로그인과 로그아웃」), true면 dev 시드 어댑터를 조립한 뒤 시드 캐릭터를 보장한다. `{ sessionAuth, sessionRoutes, devLoginSeedCookie, devSeedResult }`를 돌려준다. firebase-admin을 import하지 않도록 필요한 함수를 주입받는다.
- `index.ts` — 부팅이 `buildApp` 앞에서 `assembleSessionAuth`를 `await`하고, 돌려받은 `sessionAuth`·`devLoginSeedCookie`를 `buildApp`에 주입하고, `sessionRoutes`로 `registerSessionRoutes`를 부른다. `buildApp` 직후 `devSeedResult`가 있으면 `dev seed character dev-char-1: inserted|kept` info 로그를 남긴다.

`WS_ALLOWED_ORIGINS`([`auth-session.md`](auth-session.md) E3-2 담당 필드)는 E9-1이 새로 정의하지 않지만, compose·Vite 설정이 이 값을 dev origin(`http://localhost:5173`)으로 채운다.

### 하네스 (레포 루트)

- `docker-compose.yml` — `mongo`(로컬 DB, healthcheck) + `server`(`Dockerfile.dev`로 빌드, `mongo` 헬시 대기 후 시작, dev 로그인·시드 env 주입) + 선택적 `test` profile(유닛 스위트를 도커에서 재현, 기본 `up` 미포함).
- `Dockerfile.dev` — `node:24-slim` 기반, 워크스페이스 전체를 install하고 `shared`만 빌드한 뒤 `tsx`로 서버 소스를 직접 실행. 운영용 이미지는 [`production-stack.md`](production-stack.md)에 있다.
- `.dockerignore` — `node_modules`/`dist`/워크트리 하네스 심볼릭 링크(`.claude`·`.codex` 등)·시크릿·`docs`·`legacy`를 빌드 컨텍스트에서 제외한다.
- `packages/shared/package.json` — `./protocol` subpath export(`dist/protocol/index.js`)로 클라이언트가 `shared/protocol`을 패키지 진입점으로 import할 수 있게 한다(Vite/Vitest는 이를 소스로 alias-override한다 — 아래 참조).

## 동작

### G1 — dev 인증 접속

브라우저가 `GET /dev/login`을 호출하면(Vite가 API 서버로 same-origin 프록시) 서버가 `Set-Cookie: __session=<시드값>; Path=/; HttpOnly`를 응답한다. `Secure` 속성은 붙이지 않는다 — dev는 평문 loopback(http/ws)이므로 `Secure`를 붙이면 브라우저가 쿠키를 첨부하지 않아 upgrade가 실패한다(이 속성이 G1의 실제 실패점이었다). 이후 클라이언트가 같은 origin(`ws://localhost:5173/game`)으로 접속하면 브라우저가 `__session` 쿠키를 WS upgrade 요청에 자동 첨부하고, Vite 프록시가 이를 API 서버로 그대로 전달한다. 서버 `preValidation`([`auth-session.md`](auth-session.md))이 Origin allowlist와 세션 쿠키를 검증해 `DEV_SEED_ACCOUNT_ID` 신원으로 통과시킨다.

dev 로그인은 **이중 fail-closed 게이트**로 보호한다.

1. `DEV_LOGIN_ENABLED` env 플래그(기본 `false`)가 `/dev/login` 라우트 마운트와 시드 어댑터 연결을 게이트한다. `z.enum(['true','false']).transform(...)`으로 파싱해 `z.coerce.boolean`이 비어 있지 않은 문자열 `"false"`를 `true`로 강제하는 함정을 피한다.
2. `getConfig()`가 2차 방어선으로, `DEV_LOGIN_ENABLED=true`인데 `NODE_ENV`가 명시적으로 `development`/`test`가 아니면(production·미설정·기타 값 포함) 부팅을 fail-fast로 차단한다. 플래그 하나만으로 dev 인증 우회가 프로덕션에 잔존하는 경로를 코드 레벨에서 막는다.

시드 인증은 프로덕션 격리를 존중한다. `devSeedSessionAuth.ts`는 하드코딩 유효 쿠키 상수를 담은 `seedSessionAuth.testutil.ts`(빌드에서 제외되는 test-only 모듈)를 import하지 않는다. 대신 런타임 env(`DEV_SEED_COOKIE`/`DEV_SEED_ACCOUNT_ID`)에서만 시드 값을 읽어 어댑터를 조립하므로, 이 모듈이 `dist`에 나가도 유효 쿠키 문자열은 컴파일 산출물에 실리지 않는다. 값이 비어 있으면(cookie·accountId 중 하나라도 빈 문자열) 조립을 fail-fast로 거부한다 — 플래그가 켜졌는데 시드 값이 없으면 무의미한 빈 쿠키가 배포되는 오설정을 조기에 막는다. `DEV_LOGIN_ENABLED`가 false이거나 없으면 `buildApp`은 라우트를 마운트하지 않고 기존 빈 `InMemorySessionAuthAdapter`(유효 쿠키 0개) 경로를 그대로 유지한다.

Vite 프록시(`vite.config.ts`)는 CSWSH를 브라우저 실제 Origin으로 방어한다 — `changeOrigin:false`(`rewriteWsOrigin` 미사용)로 프록시가 브라우저 Origin을 조작하지 않고 서버에 그대로 전달하고, `server.port: 5173` + `strictPort: true`로 포트를 고정한다. 포트가 드리프트하면(예: 5174로 밀림) 서버 `WS_ALLOWED_ORIGINS` allowlist와 불일치해 403이 나므로, `strictPort`가 이 대조를 결정적으로 만든다.

### 로그인 화면

`SessionGate`가 `GET /auth/session`을 먼저 묻고 답에 따라 화면을 정한다. 로고 아래에 한 단으로 놓고, 저장된 글자 크기를 따른다.

| 상태 | 화면 |
|---|---|
| 묻는 중 | `연결 중…` |
| 묻지 못함(네트워크, 500). `/dev/login`이 실패한 때도 같다 | `서버에 연결하지 못했습니다.`와 `다시 시도` 버튼 |
| 로그인 안 함, `google` | `구글로 로그인` 버튼 |
| 로그인 안 함, `dev` | `개발용으로 들어가기` 버튼. `/dev/login`을 부른 뒤 다시 묻는다 |
| 로그인함 | `App` |

- Firebase SDK는 `google` 로그인 화면에서만 동적으로 불러오고, 다 불러온 뒤에 버튼을 켠다. 누른 뒤에 불러오면 브라우저가 팝업을 막을 수 있다. 불러오지 못하면 버튼이 `다시 시도`로 바뀐다.
- 로그인은 `signInWithPopup`이고 늘 구글 계정을 고르게 한다. Firebase 쪽 로그인 상태는 메모리에만 두고, 어떻게 끝나든 로그아웃한다.
- 사용자가 팝업을 닫으면 아무 말도 하지 않는다. 그 밖의 실패는 `role="alert"`로 알린다.

| 까닭 | 문구 |
|---|---|
| 팝업이 막힘 | `브라우저가 로그인 창을 막았습니다. 팝업을 허용하고 다시 눌러 주세요.` |
| `account_banned` | `이용이 정지된 계정입니다.` |
| `too_many_requests` | `잠시 뒤에 다시 시도해 주세요.` |
| 그 밖. 쿠키를 받고도 로그인돼 있지 않은 때도 같다 | `로그인하지 못했습니다. 다시 시도해 주세요.` |

`로그아웃` 버튼은 캐릭터 선택과 생성 화면, 넓은 게임 화면에서는 머리글에 있고, 좁은 게임 화면에서는 `설정` 패널의 맨 아래에 있다. 누르면 쿠키를 지우고 로그인 화면으로 간다. `App`이 떨어지면서 소켓이 닫히고 로그, 밀려난 대화, 명령 기록이 함께 사라진다. 브라우저에 저장한 표시 설정과 자주 쓰는 명령은 남는다. 요청이 실패하면 로그인한 채로 두고 `로그아웃하지 못했습니다. 다시 시도해 주세요.`를 알린다.

소켓이 한 번도 열리지 못하고 닫히면(`WsClient.subscribeUnopened`) 세션을 다시 묻는다. 로그인이 끝났으면 로그인 화면으로 가고, 로그인돼 있거나 묻지 못했으면 `끊김`과 `재연결`(좁은 화면은 끊긴 모양의 연결 아이콘)을 그대로 보인다. 브라우저는 업그레이드가 401로 끝난 까닭을 스크립트에 알리지 않는다.

### G2 — 버전 협상

`WsClient`가 `system:hello` 수신 시 `system:ready{protocolVersion: PROTOCOL_VERSION}`을 송신해 상태를 `negotiating`으로 전환한다. 서버측 핸드셰이크 전이표는 [`transport-protocol.md`](transport-protocol.md)의 계약을 그대로 따른다(이 토픽은 재구현하지 않음).

### G3 — 프로토콜 왕복

`WsClient`는 모든 송신 `ClientCommand`를 `clientCommandSchema.safeParse`로, 모든 수신 프레임을 `serverEventSchema.safeParse`로 검증한다. 검증에 실패하면 throw하지 않고 관측 가능한 `WsClientSnapshot.errors`에 누적한다(최근 `TRANSPORT_ERROR_LIMIT`건) — 상태 전이·이벤트 기록에 도달하지 않으므로 실패가 무증상으로 묻히지 않는다.

서버 세션 FSM([`auth-session.md`](auth-session.md))은 `command` 상태에 도달해야 `debug:echo`를 라우팅한다. E9-1은 이 경로를 성립시키려 `session:characterList` 수신 시 첫 캐릭터를 1회 자동 선택하는 스텁을 두었으나, E10이 이를 사용자 조작 기반 캐릭터 선택·생성 UI로 대체했다([`session-entry.md`](session-entry.md)) — 목록 렌더·선택·생성/재개는 이제 그 계층이 담당한다. `session:entered`/`session:resumed` 수신 시 상태를 `ready`로 전환한다(echo 가능). 진입한 뒤에는 `GameScreen`이 받은 이벤트를 로그 하나(`GameLog`)에 분류 이름과 문장으로 보인다.

`ready` 상태에서 `CommandInput`에 아이템 동사가 아닌 텍스트(예: `hello-e2e`)를 넣으면 `App`이 원문을 `sendEcho(text)`로 넘겨 `debug:echo` ClientCommand가 송신되고, 서버가 되돌린 `debug:echo:result`가 로그에 `"hello-e2e": 이런 명령어는 없네요.` 줄로 나타나 왕복을 증명한다.

`shared`/`shared/protocol`/`shared/naming`/`shared/progression`은 Vite·Vitest 설정 모두 패키지 `exports`(→ git-ignored `dist`)가 아니라 소스(`../shared/src/index.ts`, `../shared/src/protocol/index.ts`, `../shared/src/naming/index.ts`, `../shared/src/progression/index.ts`)로 alias 해석한다. 루트 `shared`는 Node 전용 `loadWorldFile`(`node:fs`)까지 내보내 브라우저 번들에 값으로 import하면 빌드가 실패하므로, 클라이언트 운영 코드는 값 import를 하위 경로(`shared/protocol`, 이름 비교 `compareEucKr`와 조사 `withJosa`·`josaFor`는 `shared/naming`, 경험치 표 `neededExp`와 버튼의 자격 규칙 `canTrainHere`·`canUseUpDmg`는 `shared/progression`)로만 한다. clean checkout에서 `shared`를 먼저 빌드하지 않아도 client의 dev·build·test·e2e가 모듈 해석에 실패하지 않는다(패키지 `exports`는 그대로 두어 dist 기준 소비자와의 호환은 유지한다).

### 명령 줄과 이전 명령

**남기는 때**

| 경로 | 남기는 글 | 때 |
|---|---|---|
| 입력줄, 추천, 자주 쓰는 명령, 표의 버튼, `설정` 버튼 | 친 그대로(버튼은 보낸 글) 한 줄. 줄임말은 펼치기 전의 글 | 명령 대기열(`useCommandQueue`)이 받을 때 한 번 |
| 그 밖의 버튼(편지를 지우는 `지우기` 포함) | 같은 뜻의 명령 | 보내기에 성공했을 때 |

- 입력줄에서 친 것은 로컬에서 거부하거나 해석하지 못해도 남긴다. 줄임말 조각이 도는 동안 친 줄은 차례를 기다리다 글쓰기 시작이나 연결 끊김으로 버려져도 남는다.
- 친 글을 가리지 않는다. 서버로 보내지 않는 `암호`에 붙여 친 글도 로그와 이전 명령에 보인다. 이전 명령은 저장소에 쓰지 않으므로 새로 고치면 사라진다. 사람이 자주 쓰는 명령으로 넣은 글만 저장하고, `암호`가 든 글은 그 후보에 나오지 않는다(§추천의 자주 쓰는 명령).
- 로그와 이전 명령은 이벤트 기록처럼 재접속으로 비우지 않는다. 같은 탭에서 다른 캐릭터로 들어가도 남는다.
- 거절은 서버의 것이든 클라이언트의 것이든 까닭을 `알림` 줄로 모든 탭에 남긴다. 게임에 들어가기 전에 받은 거절은 `전체` 탭에만 남긴다([`session-entry.md`](session-entry.md#에러-표면화)). 거절은 채널 표시로 거르지 않고 새 글의 수에 센다. 클라이언트의 것은 번호와 상한이 명령 줄과 같다.
- 편지나 게시글을 그만두면 명령 줄이 아니라 `전체` 탭에만 `알림` 줄을 남긴다. 번호와 상한은 명령 줄과 같고, 이전 명령에는 넣지 않는다.
- 줄임말이 펼친 조각, 글쓰기 칸의 글, 이어서 묻는 대화(composer: 대장간, 직업 변경, 투표, 패거리)로 가는 줄, 미연결이라 받지 않은 줄, 빈 줄(공백뿐인 줄 포함), 클라이언트가 스스로 보내는 명령(`alias:list` 등)은 남기지 않는다.

**버튼의 글** — 패널의 버튼, 주문의 대상 버튼, 싸움 버튼의 `공격`, 주문, `마셔`는 id로 보내고, 이 글은 로그에만 쓴다. 편지를 지우는 `지우기`도 편지의 id로 보낸다. 추천과 표의 다른 버튼, `설정` 버튼, 싸움 버튼의 기술, 자주 쓰는 명령은 글을 그대로 보내므로 이 표와 상관없이 입력줄의 규칙을 따른다(§추천, §로그 안의 표, §설정 버튼).

| 조작 | 글 |
|---|---|
| 출구 | 이름만 쳐도 같은 방향으로 가면 이름 그대로(`동`), 아니면 `<대상> 가` |
| 공격, 대화, 주워, 버려, 입어, 무장, 쥐어, 벗어, 마셔, 읽어, 사용, 가치, 팔아, 수리 | `<대상> 공격`처럼 대상 뒤에 그 말 |
| 수련, 도망, 숨어, 잠력격발 | 그 말 그대로 |
| 편지를 지우는 `지우기` | `편지삭제`. 보낸 것은 보인 편지의 id이고, 이 글을 그대로 치면 모두 지운다(§로그 안의 표의 알려진 한계) |
| 주문의 대상 버튼 | `<주문> 주문`, 대상이 있으면 `<주문> <대상> 주문`. 자신은 대상을 적지 않는다 |

- `<대상>`은 이름의 첫 단어와 번호다. 명령은 공백에서 인자를 나누고 서버는 이름의 앞부분이 맞는 대상을 센다. 번호는 화면이 가진 같은 종류의 목록에서 그 단어로 시작하는 이름을 세고 1이면 적지 않는다.
- 목록은 공격과 대화가 방의 몬스터(이야기 상대를 나누기 전의 `creatures` 전체), 주워가 방의 사물, 버려·입어·무장·쥐어·마셔·읽어·사용·가치·팔아·수리가 착용하지 않은 소지품, 벗어가 착용한 장비(슬롯 번호의 오름차순, 서버처럼 슬롯이 `null`이거나 0~19 밖인 것은 뺀다), 출구가 방의 출구다. 주문은 고른 쪽의 목록(몬스터, 또는 본인을 포함한 방 사람)이다. 벗어 말고는 받은 순서로 센다.
- 만든 글을 `interpretCommandLine`으로 풀어 같은 종류의 명령, 같은 이름과 번호가 나오지 않거나 `대화`에 키워드가 붙으면 명령으로 부를 수 없는 대상이다(`30 백금 조각들`, `모두 검` 등). 첫 단어에 `;`가 있는 이름도 그렇다. 줄임말은 본문에 이름을 넣은 뒤 `;`에서 명령을 나눈다. 이때는 이름 전체를 적는다.
- 누른 순간 목록에서 찾지 못한 대상은 남기지 않고 보내기만 한다.

알려진 차이(버튼은 id로 보내므로 영향이 없고, 적힌 글을 다시 칠 때만 다르다):

- 서버는 숨은 개체와 별칭(`keys`)도 센다. 이런 대상이 섞이면 번호가 다른 대상을 가리킬 수 있다.
- 서버는 공격 주문과 디버프의 대상을 몬스터에서 먼저 찾고(이혼대법과 백치술은 사람에서 먼저), 지원 주문과 버프의 대상은 사람에서만 찾는다. 같은 단어로 시작하는 몬스터와 사람이 함께 있으면 글이 다른 쪽을 가리킬 수 있다.
- 부를 수 없는 대상의 글은 다시 치면 다른 명령으로 풀릴 수 있다.
- 입력줄은 줄임말을 먼저 찾는다. `공격`이나 `동`을 줄임말로 정해 두었으면 적힌 글을 다시 칠 때 줄임말이 실행된다.

**이전 명령**

- 입력줄로 받은 명령을 최근 100개까지 기억한다. 바로 앞과 같은 글은 한 번만 넣는다. 추천, 표, `설정` 버튼으로 보낸 글도 넣는다. 다른 버튼으로 한 일, 글쓰기 줄은 넣지 않는다. 재접속 뒤에도 남고 저장소에는 쓰지 않는다.
- 위쪽 방향키는 하나 이전, 아래쪽은 하나 다음이고, 다음 명령이 더 없을 때 아래쪽을 누르면 쓰던 글이 돌아온다. 불러온 글을 고치거나 보내거나 비우면 자리는 처음으로 돌아간다. 부른 글의 커서는 글 끝에 둔다.
- 글을 치고 누르면 그 글로 시작하는 명령만 나온다. 찾는 글은 부르기 전에 쓰던 글이라 계속 눌러도 바뀌지 않는다. 앞부분을 친 그대로 견주고 대소문자와 공백을 고치지 않는다. 이름 버튼이 채운 `늑대 `는 끝의 공백까지 맞아야 한다. 빈 줄과 공백뿐인 줄에서는 모든 명령이 나온다.
- 글을 치고 찾을 때는 지금 보이는 글이나 쓰던 글과 같은 명령을 건너뛴다. 빈 줄과 공백뿐인 줄에서는 건너뛰지 않는다.
- 맞는 명령이 더 없으면 위쪽을 눌러도 글과 커서가 그대로다. 기억한 명령이 하나도 없으면 키를 막지 않는다.
- 이름 버튼이나 표가 채운 줄에서 명령을 불렀다가 돌아오면 채운 줄 그대로라, 고치지 않고는 보내지 않는다(§추천).
- Esc는 입력을 비운다. 비어 있으면 이벤트를 막지 않는다. 터치 배치에서는 비어 있을 때 입력줄을 닫는다(§터치 화면의 입력줄 여닫기).
- 조합 중(`isComposing` 또는 `keyCode` 229)이거나 보조 키와 함께 누른 키는 처리하지 않는다. Enter는 브라우저의 폼 제출에 맡긴다.
- 한 줄씩 받는 대화 중에는 방향키로 이전 명령을 부르지 않고, Esc는 지금 줄만 비운다. 글쓰기 칸에는 두 단축키가 없다.
- 브라우저의 제안 목록이 방향키를 가로채지 않게 입력란의 자동 완성을 끈다.

### 말하기로 나가는 줄

끝 글자가 공백이나 문장 부호인 줄은 명령이 아니라 방 말하기다([`command-line-verbs.md`](command-line-verbs.md) §말하기). 끝의 공백은 눈에 보이지 않으므로, 입력줄의 글을 지금 보내면 방 말하기가 될 때 보내는 버튼의 이름이 `보내기`에서 `말하기`로, 색도 함께 바뀐다. 모양의 기준은 [`DESIGN.md`](../../DESIGN.md)의 "버튼 상태"다.

- 보낼 때와 같은 함수로 가린다. `expandAlias`가 펼치지 않고, `interpretCommandLine`의 결과가 `say` 채널의 `chat:message`인 줄이다. `북 `, `안녕.`, `안녕 말`이 그렇다. 공백뿐인 줄과 상한을 넘은 줄은 거부되므로 `보내기`다.
- 줄임말이 펼치는 줄, 한 줄씩 답하는 대화 중의 줄, 이름을 채운 뒤 고치지 않아 보내지 않는 줄도 `보내기`다. 글쓰기 칸의 버튼은 바뀌지 않는다.
- 이름과 색만 바뀐다. 누르거나 Enter를 친 결과, 버튼의 자리와 크기, 초점은 그대로다. 연결이 끊긴 동안에는 다른 버튼처럼 흐리다.
- 라이브 영역으로 알리지 않는다. 버튼의 이름이 접근성 이름이다.

### 추천

입력줄 위의 버튼 줄은 지금 이어서 칠 만한 말을 보인다. 모양과 자리의 기준은 [`DESIGN.md`](../../DESIGN.md)의 "추천 버튼"이다. 터치 배치에서는 입력줄이 평소에 없어 채운 글을 고른 말로 보이고, 입력란 대신 `입력`에 초점을 둔다(§터치 화면의 입력줄 여닫기).

**버튼의 종류**

| 종류 | 누르면 |
|---|---|
| 이름(`fill`) | 터치 배치에서는 글자 끝에 `›`가 있다. 입력줄을 `<부름말> `(끝에 공백 하나)로 바꾸고, 입력란에 초점을 주며 커서를 끝에 둔다. 채운 글을 고치지 않은 채 제출하면 보내지 않고 글을 둔다. 연결이 `ready`가 아니어도 쓸 수 있다 |
| 고쳐 쓴 글(`fill`) | 이름처럼 `›`가 있다. 입력줄을 그 글로 바꾸고 이름처럼 초점을 준다. 공백으로 끝나지 않아, 고치지 않고도 Enter로 보낼 수 있다 |
| 동작(`run`) | 버튼의 글을 입력줄에서 보낸 것과 같은 경로로 넘기고 입력줄을 비운다. 로그, 이전 명령, 줄임말, 명령 대기열이 친 것과 같이 돈다 |
| 주문(`cast`) | 글이 아니라 주문의 이름과 대상의 id를 `useGameActions`의 `cast`로 보낸다. 입력줄과 초점은 그대로 둔다. 로그에는 다시 칠 수 있는 글이 남는다(§명령 줄과 이전 명령) |
| 바로 보내는 버튼(`도망`, `숨어`, `수련`, `잠력격발`) | `useGameActions`로 바로 보낸다. 줄임말 조각이 도는 동안에도 기다리지 않는다. 보이는 때는 아래 고정 버튼 |
| 싸움 버튼 | `공격`과 주문은 상대의 id를 `useGameActions`의 `attack`과 `cast`로 바로 보낸다. `마셔`는 소지품 패널의 `마셔`와 같은 `activateItem`으로 약의 id를 보낸다. 기술은 `<부름말> <기술>`을 입력줄에서 보낸 것과 같은 경로로 넘긴다. 입력줄과 초점은 그대로 둔다. 보이는 때는 아래 싸움 버튼 |
| 자주 쓰는 명령 | 버튼의 글을 입력줄에서 보낸 것과 같은 경로로 넘긴다. 로그, 이전 명령, 줄임말, 명령 대기열이 친 것과 같이 돈다. 입력줄과 초점은 그대로 둔다. 보이는 때는 아래 자주 쓰는 명령 |
| `더 보기` | 보내지 않고 방 패널을 연다(§좁은 화면의 메뉴와 설정 패널). `›`가 있다. 연결이 `ready`가 아니어도 쓸 수 있다. 보이는 때는 아래 더 있는 이름 |

**고정 버튼** — 추천과 상관없이 두는 버튼이다. `도망`은 늘 맨 앞에 있고, 나머지는 입력줄이 비었을 때 줄 끝에 `숨어`, `수련`, `잠력격발`의 차례로 온다. `더 보기`는 이름 뒤, `숨어` 앞에 온다. 글을 쓰거나 한 줄 대화에 답하는 동안에는 `도망`만 있다.

터치 배치에서 `combat`이 `null`이 아니고 `fighting`이 거짓이면 `도망`은 못 쓰는 버튼의 모양이고 누름을 버린다(`cannotFlee`). 글쓰기와 한 줄 대화 중에도 같다. 도망에 성공한 순간 버튼의 초점이 사라지지 않게 `disabled`가 아니라 `aria-disabled="true"`로 둔다. 상태를 모르거나 터치 배치가 아니면 늘 누를 수 있고, 글로 친 `도망`은 막지 않는다. 미연결이면 다른 버튼처럼 `disabled`다.

| 버튼 | 입력줄이 비었을 때 보이는 조건 |
|---|---|
| `숨어` | 늘 |
| `수련` | 방이 수련장이고(`trainingClass`), 직업이 그 수련장의 직업과 같거나 무적(9) 이상이다. 초인(10)에게는 없다(`canTrainHere`) |
| `잠력격발` | 직업이 무적(9) 이상이다(`canUseUpDmg`) |

- 직업은 스냅샷 `stats`의 `class`다. 접속 중에 직업이 바뀌면 `character:stats`만 와도 두 버튼이 바뀐다. 스탯이 오기 전에는 둘 다 없다.
- 어둡거나 눈이 멀어 가려진 방은 `trainingClass`가 `null`이라 `수련`이 없다.
- 경험치, 돈, 다시 쓰기까지의 대기는 보지 않는다. 모자라면 서버가 거부하고 까닭이 로그에 `알림` 줄로 남는다.
- 직접 친 `수련`과 `잠력격발`은 버튼이 없어도 그대로 나가고 서버가 판정한다.

**싸움 버튼** — 터치 배치에서 `도망` 바로 뒤에 두는 버튼이다. 입력 상태가 아니고, 앞뒤 공백을 뗀 입력줄이 비었고, `combat.fighting`이 참일 때만 있다. `공격`과 마지막에 쓴 것은 아래의 상대가 있어야 하고, `마셔`는 보이는 상대가 없어도 있다. 글쓰기, 한 줄 대화, 품목 표에서 상품을 고른 동안에는 없다. 모르는 명령을 보낸 뒤에도 고쳐 쓴 글보다 앞에 있다.

| 버튼 | 정하는 것 |
|---|---|
| 상대 | `opponentIds` 가운데 보이는 방의 몬스터이고 `unkillable`이 아닌 것만 후보다. 마지막으로 때린 몬스터가 후보에 있으면 그것이고, 아니면 `opponentIds`의 차례에서 첫 후보다 |
| `<상대> 공격` | 상대가 있으면 늘 |
| 마지막에 쓴 것 하나 | 공격 기술이면 `<상대> <기술>`, 공격 주문이면 `<상대>에게 <주문>`. 기술과 주문 가운데 나중에 쓴 것이다 |
| 마지막에 마신 약 | `<약 이름> 마셔`. 싸움 버튼의 맨 뒤다. 마지막에 마신 것과 이름이 똑같고 착용하지 않은, `useVerb`가 `drink`인 첫 소지품이다 |

- 때린 몬스터는 `combat:attacked`, `skill:meleeResult`, `skill:turnCooldownResult`에서 안다. `magic:cast`에는 식별자가 없어 쓰지 않는다.
- 마지막에 쓴 것도 결과 이벤트에서 안다. 글, 줄임말, 서랍 가운데 무엇으로 썼든 같고 빗나간 것도 센다. 서버가 거부한 것은 결과가 없어 세지 않는다.
- 기술은 `교란`, `차기`, `혈도봉쇄`, `독살포`, `방혼술`, `흡성대법`이다. 싸움을 여는 `기습`과 `맹공`은 세지 않고 그 앞의 것을 찾는다. 이미 싸우는 몬스터에게 쓰면 서버가 늘 거부한다(command7.c:383, command8.c:529). 상대를 고를 때는 두 기술로 때린 몬스터도 센다.
- 주문은 아이템으로 건 것이 아니고(`delivery`가 없음) 결과가 `hit`, `failed`, `debuffed`이며, 배운 주문의 `group`이 `attack`이고 `targets`에 `creature`가 있는 것만 센다.
- 도력을 알고 모자란 주문이거나 글로 부를 수 없는 상대의 기술이면 버튼을 두지 않는다. 앞에 쓴 다른 것으로 대신하지 않는다.
- 마신 약은 `item:consumed` 가운데 `action`이 `drink`인 것에서 안다. 두루마리를 읽은 것(`read`)과 남이 마신 것(`item:observed`)은 세지 않는다. 그 약이 소지품에 없으면 `마셔`를 두지 않고, 앞에 마신 다른 약으로 대신하지 않는다.
- `마셔`는 체력, 물약을 못 쓰는 방, 대련장, 남은 횟수를 보지 않는다. 쓸 수 없으면 서버가 거부하고 까닭이 로그에 남는다.
- 이벤트는 최근 것부터 보고 `session:entered`나 `session:resumed`에서 멈춘다. 그 앞은 다른 캐릭터가 한 일일 수 있다.
- 버튼의 키에는 상대를 넣지 않는다. 상대만 바뀌면 같은 버튼이다. `마셔`의 키에는 약의 이름만 넣고 id를 넣지 않는다. 한 병을 다 마셔 이름이 같은 다음 병으로 넘어가도 같은 버튼이다.

**자주 쓰는 명령** — 터치 배치에서 사람이 고른 명령을 다섯 개까지 두는 버튼이다. 터치 배치의 `설정` 패널에서 최근에 쓴 명령을 골라 넣고 뺀다(§좁은 화면의 메뉴와 설정 패널). 싸움 버튼과 같은 때에 보이되 싸우는 중인지는 보지 않는다. 모르는 명령을 보낸 뒤에는 보통의 추천으로 돌아갈 때까지 감춘다. 고쳐 쓴 글이 밀려나지 않게 하려는 것이고, 고쳐 쓴 글이 없어도 같다. 넣은 것이 없으면 줄은 그대로다.

- 자리는 싸움 버튼의 뒤, `봐`의 앞이고 넣은 차례다. 싸우지 않으면 `도망` 바로 뒤다.
- 이름표는 넣은 글 그대로다. 폭은 10em을 넘지 않고 넘치면 끝을 줄인다. 접근 이름은 줄이지 않은 글이다.
- 버튼의 키는 `['favorite', 글]`이다. 막는 규칙은 §터치 화면의 입력줄 여닫기의 두드리던 손가락에 있다.
- 미연결이면 다른 보내는 버튼처럼 `disabled`다.

후보는 이전 명령의 최근 것부터 본 글 가운데 다음을 모두 만족하는 것 열 개까지다. 앞뒤 공백을 떼고 보며, 보내는 글도 뗀 글이다.

| 조건 | 까닭 |
|---|---|
| 비어 있지 않고 80자(코드 포인트) 이하다 | 버튼과 저장소에 둘 글이다 |
| 명령으로 풀린다. 모르는 명령과 로컬에서 거부하는 줄은 빠진다 | `<암호> 암호`는 거부하는 줄이고, 차례를 바꿔 친 `암호 <암호>`는 대개 모르는 명령이다 |
| 줄임말이 펼치는 줄은 펼친 조각이 하나 이상이고 모두 명령이다 | 친 글만 보면 본문이 `$* 암호`인 줄임말로 친 암호가 나온다 |
| 친 글이나 펼친 조각에 `암호`나, 같은 동사로 풀리는 낱말 `암`이 들지 않는다. 자모로 풀어 쓴 것도 같다 | `암호 북`처럼 마지막 말이 다른 동사이거나, 펼친 조각이 말하기로 풀리거나, 줄임말이 친 인자를 버리면 위의 두 조건을 지난다 |
| 관리 명령(`*방송`·`*누구`·`*제한`)이 아니고, 펼친 조각에도 없다 | 권한이 없는 사람에게 명령이 있다는 것이 드러난다([`admin-commands.md`](admin-commands.md)) |
| 방 말하기가 아니다. 말하기로 펼쳐지는 줄임말은 나온다 | 방에 한 말은 되풀이할 명령이 아니다 |
| 이미 넣은 글이나 앞에 나온 글과 다르다 | 같은 버튼은 하나다 |

저장은 `localStorage`의 `muhan:favoriteCommands:<characterId>:v1`에 `{ "commands": string[] }`로 한다.

- 모양이 다르거나 깨진 값은 빈 목록이다. 문자열이 아니거나, 비었거나, 80자를 넘거나, 겹치는 항목은 그것만 버리고 남은 것의 앞 다섯 개를 쓴다.
- 읽거나 쓰지 못해도 알리지 않고, 이번 접속 동안은 메모리의 목록으로 돈다.
- 넣고 뺄 때만 쓴다. 캐릭터가 바뀌면 그 캐릭터의 목록을 읽고, 앞 캐릭터의 목록을 새 열쇠에 쓰지 않는다. 캐릭터를 모르면 빈 목록이고 넣을 수 없다.

**대상과 동작**

| 대상 | 목록 | 동작 |
|---|---|---|
| 몬스터 | 방의 몬스터에서 이야기 상대를 뺀 것 | `공격`, `봐` |
| 이야기 상대 | 방의 몬스터 가운데 해칠 수 없는 것(`unkillable`) | `대화`, `봐` |
| 사람 | 방의 사람에서 본인을 뺀 것 | `봐`, `따라`. 우체국이면 끝에 `편지보내기` |
| 소지품 | 착용하지 않은 소지품 | `봐`, `equipVerb`가 있는 것은 `입어`·`무장`·`쥐어` 가운데 하나, 쓸 수 있는 것은 `마셔`·`읽어`·`사용` 가운데 하나, `버려` |
| 방의 사물 | 방의 사물 | `봐`, `주워` |
| 도망수치 | 늘 하나 | `50 설정`, `100 설정`, `150 설정`, `해제` |

- 가려진 방(`obscured`)이거나 방이 없으면 방의 대상은 없다.
- 이야기 상대는 동작이 다르고 주문의 대상에서 빠진다. 이름을 보이는 차례와 번호는 몬스터와 나누지 않고, 방이 준 `creatures` 전체를 따른다. 아래 입력줄의 표에 적은 몬스터의 순서에는 이야기 상대도 섞여 있다.
- **부름말**은 입력줄에 채워 그 대상을 고르는 글이다. 이름의 첫 단어와 번호이고, 번호는 같은 종류의 목록에서 그 단어로 시작하는 이름을 센다. 1이면 적지 않는다. 사람은 `이야기`가 번호 없이 정확한 이름을 받으므로 이름 그대로다.
- 동작의 글은 `편지보내기`를 빼면 동작마다 `callableTargetText`로 만든다. 사람의 `봐`와 `따라`는 서버가 본인도 세므로 본인을 포함한 목록에서 센다. 부를 수 없는 동작은 보이지 않고, 동작이 하나도 없는 대상은 추천하지 않는다.
- `편지보내기`의 글은 `답장 쓰기`와 같은 `mailCommandText`로 만든다(§로그 안의 표의 편지의 표). 서버가 받는 사람을 이름 전체로 찾으므로 번호를 붙이지 않는다. 이름에 일반 공백이 있으면 이 동작이 없다. 입력란이 영문을 소문자로 바꾸므로, 이름의 첫 단어에 영문 대문자가 든 사람은 `봐`와 `따라`로 부를 수 없다. 이름에 공백이 없으면 우체국에서만 대상이 되고, 동작은 `편지보내기` 하나다. 소문자만 쓴 이름은 한글 이름과 같다.
- 같은 이름의 몬스터는 둘째부터 번호를 붙여 보이고, 소지품과 사물은 같은 이름이면 첫 하나만 보인다.

**입력줄에 따른 추천** — 앞뒤 공백을 뗀 글로 위에서부터 처음 맞는 것을 쓴다. 품목 표에서 상품을 고른 동안에는 이 표를 쓰지 않는다(§로그 안의 표). 모르는 명령을 보낸 뒤에도 쓰지 않는다(아래 모르는 명령).

| 입력줄 | 추천 |
|---|---|
| 비어 있음 | `봐`, `소지품`, 방의 시설에 맞는 명령(아래 시설의 명령), `도움말`, 방의 대상 이름 셋까지(몬스터, 사람, 사물의 순서) |
| `!`로 시작 | 없음 |
| 부름말이나 전체 이름과 같거나, 부름말 뒤에 글이 이어짐 | 그 대상의 동작. 사람 뒤에 동작이 아닌 글이 이어지면 `<이름>에게 이야기`, `말`, `잡담`도 |
| 부를 수 있는 출구의 이름과 같거나, 대상의 전체 이름이 이 글로 시작함 | 출구면 `가`, 이어서 맞는 이름 다섯까지(몬스터, 사람, 소지품, 사물, 도망수치의 순서) |
| 한 단어이고 동사 표에 그대로 있음 | 없음. 그대로 보내면 되는 명령이다 |
| 그 밖 | `말`, `잡담`. 우체국에서 받는 사람으로 풀리는 한 단어면 그 앞에 `편지보내기`. 안내는 모두 `이 문장을 어디에 말할까요?` |

- 대상은 부름말과 같은 것, 전체 이름과 같은 것, 뒤에 글이 이어지는 가장 긴 부름말의 순서로 고른다. 여러 종류가 같은 부름말을 쓰면 동작을 합치고 같은 글은 한 번만 보인다.
- 부름말 뒤에 글이 있으면 그 글로 시작하는 동작만 보인다. 맞는 동작이 없으면 `말`, `잡담`이다.
- 사람이고 글이 동작과 같지 않으면 동작 뒤에 `<이름>에게 이야기`, `말`, `잡담`을 더한다. `<이름>에게 이야기`는 `<이름> <글> 이야기`를 보내고, `말`과 `잡담`은 이름을 포함해 친 글 전체를 보낸다. 이때 안내는 없다. 글이 없으면 `할 말을 이어 쓰면 이야기로 보냅니다`를 안내한다.
- 이름에 공백이 있는 사람에게는 이야기 버튼과 그 안내를 보이지 않는다. `이야기`는 첫 공백 앞만 대상으로 읽어 다른 사람에게 갈 수 있다. `말`과 `잡담`은 보이고 안내는 `이 문장을 어디에 말할까요?`다.
- 출구의 `가`는 이름만 쳐도 그 방향으로 가면 이름 그대로를, 아니면 `<대상> 가`를 보낸다. 부를 수 없는 출구면 보이지 않고, 맞는 이름도 없으면 표의 다음 줄로 넘어간다. 그래서 `30 계단`에는 `말`, `잡담`이 나온다.
- 도망수치 뒤의 글이 와이어가 받는 정수면 `<숫자> 설정` 하나다. `1`은 입력줄에서 값이 없는 것으로 읽히므로 값으로 추천하지 않는다.
- 고른 대상에 보일 것이 없으면 `말`, `잡담`이다. `검 어디서 샀어요`처럼 대상의 이름으로 시작하는 문장이다. 이때는 우체국에서도 `편지보내기`를 두지 않는다.
- 우체국에서 쓴 한 단어의 `편지보내기`는 `mailCommandText`가 글을 돌려줄 때만 있다. 숫자뿐인 글, `;`가 든 글, 받는 사람의 상한(64자)보다 긴 글에는 없다. 넓은 공백처럼 해석기가 나누지 않는 공백이 든 글도 두 단어로 보고 거른다. 그런 사람이 있는지는 미리 알 수 없고, 없으면 서버가 거부해 까닭이 로그에 남는다.

**시설의 명령** — 입력줄이 비었을 때 방 정보의 `services`에 맞춰 `소지품` 뒤, `도움말` 앞에 둔다. 동작(`run`) 버튼이라 누르면 그 글을 친 것과 같다. 터치 배치와 넓은 화면에 모두 있다.

| `services` | 버튼 |
|---|---|
| `shop` | `품목` |
| `bank` | `잔액`, `보관물` |
| `post` | `편지받기` |
| `board` | `게시판`, `써` |
| `pawn`, `repair` | 없다. 세 명령 모두 대상이 있어야 해 소지품 패널의 행에 둔다(§전당포와 수리점의 소지품) |

- 시설이 여럿이면 표의 차례로 모두 둔다. 이름의 상한과 `더 보기`의 규칙은 그대로다.
- 어둡거나 눈이 멀어 가려진 방에는 없다. 글로 치면 그대로 나가고 서버가 판정한다.
- 우체국의 `편지보내기`는 받는 사람이 있어야 해 빈 입력줄에는 없다. 이름을 쓴 때의 버튼은 위의 대상과 동작, 입력줄에 따른 추천의 표를 따른다. 가려진 우체국에 없는 것은 같다.

**더 있는 이름** — 터치 배치에서만 상한에 잘린 이름이 있다고 알린다. 상한과 잘렸는지는 추천을 정하는 한곳에서 함께 정한다(`moreFor`). 이름과 부름말이 모두 같은 것은 하나로 센다.

| 입력줄 | 잘린 이름이 있으면 |
|---|---|
| 비어 있음. 방의 대상이 셋보다 많다 | 이름 뒤에 `더 보기` 버튼 |
| 이름을 치는 중. 맞는 이름이 다섯보다 많다 | 버튼 뒤에 안내 `더 있습니다. 이름을 더 써 주세요` |

- 글쓰기, 한 줄 대화, 상품을 고른 동안, 모르는 명령을 보낸 뒤에는 둘 다 없다. 입력 상태에서는 추천 줄이 없으므로, 안내는 이름을 치다 버튼 상태로 돌아왔을 때 보인다.
- 몇이 더 있는지는 적지 않는다. `›`는 스크린 리더에 읽히지 않는다.

**모르는 명령** — 해석하지 못한 줄(`passthrough`) 가운데 `!`로 시작하지 않고 동사가 원본의 명령표에 없는 줄이다. 명령표에 있지만 아직 옮기지 않은 명령은 모르는 명령이 아니다. 앞글자로 풀리는 동사도 모르는 명령이 아니다. `공격 쥐`는 `쥐`가 `쥐어`의 앞글자라 `공격 쥐어`로 풀린다.

모르는 명령을 보낸 뒤 입력줄이 비어 있는 동안, 추천은 고쳐 쓴 글 셋까지와 `도움말`이다. 고쳐 쓴 글이 있으면 `이 명령인가요?`를 안내한다. 고쳐 쓴 글은 채우기만 하고 대신 보내지 않는다. 관리 명령으로 풀리는 글은 권하지 않는다.

| 고치는 것 | 규칙 |
|---|---|
| 순서 | 낱말이 둘 이상이고 첫 낱말이 명령표의 동사이면 그 낱말을 줄의 끝으로 옮긴다. `공격 늑대`는 `늑대 공격`이 된다. 영문의 대소문자는 가리지 않고 소문자로 옮겨, `ZAP 늑대`는 `늑대 zap`이 된다 |
| 글자 | 동사를 비슷한 명령표의 동사로 바꾼다. 초성, 중성, 종성으로 풀어 편집 거리를 재고, 친 동사의 자모가 여섯 이하면 1, 더 길면 2까지 비슷한 것으로 본다. 가까운 것이 먼저이고 같으면 명령표의 순서다. 두 동사가 모두 두 글자 이상일 때만 견준다 |

- 순서를 고친 글이 먼저다. 다시 해석해도 `passthrough`인 글, 방 말하기가 되는 글, 원래 줄과 같은 글, 겹치는 글은 뺀다. 글자를 고칠 때 감정표현과, 원본의 사용자 정의 글자가 든 명령은 권하지 않는다. 대상이 빠져 거부될 글은 둔다. 채운 뒤 이어서 쓸 수 있다.
- 입력줄, 추천, 표, `설정` 버튼으로 다음 명령을 보내거나, `도망`·`숨어`·`수련`·`잠력격발`·싸움 버튼을 누르거나, 글을 치거나, 연결이 끊기거나, 대화나 글쓰기가 열리면 보통의 추천으로 돌아간다. 글을 쳤다가 지워도 되살아나지 않는다. 방 패널의 버튼으로는 바뀌지 않는다.
- 줄임말이나 `;`로 나뉜 조각이면 마지막으로 보낸 조각이 모르는 명령일 때만 그 조각으로 보인다.
- 고쳐 쓴 글을 채운 뒤 그 글이 그대로 있는 동안, 700ms 안에 이어 누른 동작과 주문 버튼은 보내지 않는다. 간격은 누른 이벤트의 시각으로 재고, 막은 누름도 시각을 새로 고친다. 휴대폰에서 두 번 두드리면 같은 자리로 온 `공격`이나 `말`에 둘째 탭이 떨어질 수 있다. `도망`은 막지 않는다.

**주문** — 배운 주문(`knownSpells`)도 추천할 대상이다. 부름말은 주문의 이름이고, 다른 대상보다 뒤에 둔다.

| 입력줄 | 추천 |
|---|---|
| 비어 있음 | 주문의 이름은 넣지 않는다 |
| 주문 이름을 치는 중 | 앞 글자가 맞는 이름 다섯 안에 주문도 든다 |
| 주문 이름 | 걸 수 있는 대상마다 `<대상>에게 주문`, 자신은 `나에게 주문`. 안내는 `도력 7`처럼 쓰는 도력이다 |
| 주문 이름 뒤에 글 | 그 글로 시작하는 버튼만. 안내는 같다. 하나도 맞지 않으면 `말`, `잡담` |
| 주문 이름, 걸 대상이 없음 | 버튼 없이 안내 `걸 수 있는 상대가 없습니다` |

- 대상은 서버가 보낸 주문의 `targets`를 따른다. 차례는 몬스터, 자신, 사람이고, 몬스터에서 이야기 상대를, 사람에서 본인을 뺀다. 같은 이름의 몬스터는 둘째부터 번호를 붙인다. 번호는 이야기 상대를 빼기 전의 목록에서 세어 이름 버튼의 번호와 같다. 이야기 상대에게도 글로 치면 걸 수 있고 판정은 서버가 한다. 공격 주문은 `targets`에 자신이 없어 `나에게 주문`이 없다. 글로 치면 걸 수 있다.
- 몬스터에게도 걸 수 있는 주문(`targets`에 `creature`가 있음)에서는 사람의 버튼을 모두 `<이름>(사람)에게 주문`으로 적는다. 방에 몬스터가 있는지, 이름이 겹치는지는 보지 않는다. 남이 지은 이름으로 몬스터의 버튼처럼 보이지 않게 한다.
- 몬스터에게 걸 수 없는 주문에서는 이름이 자신(`나`)으로 보이는 사람에게만 `(사람)`을 붙인다. 자모를 풀어 쓴 글자와 앞뒤 공백은 같은 이름으로 견준다.
- 이어 쓴 글로 거르는 규칙은 표기와 상관없이 같다. `파동 고블린`까지 쓰면 이름이 `고블린`으로 시작하는 몬스터와 사람이 함께 남는다. 사람은 이름 뒤에 `(사람)`이 오므로 `파동 해적왕에게`처럼 조사까지 쓰면 그 버튼은 빠진다.
- 배우지 않은 주문은 추천하지 않는다. 목록을 아직 모르면(`null`) 주문 추천이 없다. 글로 치는 것은 전과 같다.
- 이름이 주문과 같은 몬스터, 사람, 소지품, 사물이 있으면 그 동작도 함께 보이고 안내는 주문의 것을 쓴다. 글 전체가 이름인 다른 대상(`천리안 막대`)이 있으면 주문(`천리안`)이 아니라 그 대상의 동작을 보인다.
- 도력이 모자라도 대상 버튼은 막지 않는다. 도력 값이 늦게 올 수 있고, 마지막 판정과 까닭은 서버가 준다.
- 주문 버튼은 연결이 `ready`가 아니면 누를 수 없다. 건 뒤에도 입력줄에 주문이 남아 같은 버튼을 이어 눌러 거듭 걸 수 있다. 다른 버튼을 누른 자리로 온 주문 버튼에 떨어진 이어 누른 클릭과, Enter를 누르고 있어 거듭 나는 클릭은 보내지 않는다. 마우스로 눌러도 입력란의 초점을 가져가지 않는다.

**막 온 대상** — 입력줄의 글은 그대로인데 화면의 자리에 다른 대상의 주문 버튼이 막 왔으면, 이름을 읽을 틈이 없으므로 온 때부터 700ms 안의 누름을 보내지 않는다. `SuggestionBar`가 가린다.

| 바뀐 것 | 막 온 것으로 보는 버튼 |
|---|---|
| 추천의 차례에서 대상이 바뀌거나 새로 생겼다 | 처음으로 바뀐 자리와 그 뒤의 주문 버튼 모두. 앞 버튼의 폭이 달라지면 뒤의 버튼이 밀린다 |
| 추천이나 안내가 바뀌어, 옆으로 밀어 둔 줄의 스크롤이 처음으로 돌아갔다 | 줄의 주문 버튼 모두 |

- 자리는 주문 버튼만이 아니라 추천 전체의 차례로 센다. 바뀐 자리보다 앞에 있고 스크롤도 그대로인 버튼은 바로 걸린다.
- 처음 그린 줄과 글이 바뀌어 새로 그린 줄은 막 온 것이 아니다. 이름의 번호만 바뀐 것은 대상이 바뀐 것으로 세지 않는다.
- 주문을 치던 글을 둔 채 글쓰기 칸이 열렸다가 닫혀 다시 나온 주문 버튼은 막 온 것이다.
- 마지막으로 보낸 주문 버튼(주문의 이름과 대상)은 줄에 남아 자리만 옮겼으면 바로 걸린다. 싸우던 대상에게 거듭 거는 것을 막지 않는다. 줄에서 사라졌다가 돌아온 대상은 막 온 것이다.
- 막은 누름은 온 때를 누른 때로 미룬다. 쉬지 않고 두드리는 동안에는 걸리지 않고, 700ms를 쉬고 누르면 걸린다.
- 못 쓰는 동안과 버튼이 없는 동안의 누름은 줄이 받지 못하지만, 누름이 아니라 온 때로 재므로 그 자리를 두드리고 있었어도 막힌다.

**막 옮겨 온 `수련`과 `잠력격발`** — 두 버튼에도 막 온 대상의 규칙을 쓴다. 입력줄의 글은 그대로인데 새로 나타나거나 자리가 옮겨지면, 그때부터 700ms 안의 누름을 보내지 않고 막은 누름부터 다시 700ms를 잰다. 키보드로 누른 것도 같다.

- 자리는 `도망` 뒤에 그린 것 전체의 차례로 센다. 싸움 버튼, 자주 쓰는 명령, `주문` 버튼, 추천, `더 보기`, 안내가 바뀌면 뒤의 두 버튼이 밀린다. 싸움 버튼은 상대만 바뀌어도 이름표의 폭이 달라지므로 그 뒤의 버튼이 옮겨진 것으로 센다. 스크롤이 처음으로 돌아가거나 줄어든 때도 옮겨진 것이다.
- 자리를 지킨 버튼은 밀어 둔 줄에서도 바로 눌린다. `수련`을 이어 누르는 중에 `잠력격발`이 그 뒤에 나타나도 `수련`은 막지 않는다. `수련`이 사라져 그 자리로 온 `잠력격발`은 막는다.
- 마지막으로 보낸 버튼을 바로 눌리게 하는 예외는 주문 버튼, 싸움 버튼, 자주 쓰는 명령에만 있다.
- 터치 배치에서는 `숨어`에도 같은 규칙을 쓰되, 손가락과 마우스로 누른 것만 막는다. `숨어`는 두 버튼보다 앞에 있어 둘이 나타나고 사라져도 밀리지 않지만, 앞의 것이 바뀌거나 스크롤이 줄면 옮겨진다. 터치 배치가 아니면 `숨어`를 막지 않는다.
- `도망`은 이 규칙으로 막지 않는다. 싸움 버튼이나 자주 쓰는 명령을 누르던 자리로 온 것은 따로 막는다(§터치 화면의 입력줄 여닫기).

**연타 중에 바뀐 대상** — 막 온 대상의 규칙과 따로 보고, 하나라도 막으면 보내지 않는다. 대상이 죽거나 떠나면 버튼이 앞으로 당겨져, 누르던 자리에 다른 대상의 버튼이 온다. 휴대폰의 연속 탭은 탭마다 `event.detail`이 1이라 이어 누른 클릭으로 가릴 수 없으므로 `SuggestionBar`가 따로 거른다.

기억하는 것은 셋이다. 마지막으로 보낸 주문 버튼(주문의 이름과 대상), 마지막으로 주문 버튼을 누른 시각(보낸 누름과 막은 누름을 모두 센다), 마지막으로 보낸 뒤로 줄이 바뀌었는지다. 줄은 주문 버튼들의 주문 이름과 대상의 차례이고, 이름표만 바뀐 것(앞의 몬스터가 떠나 번호가 바뀜)은 세지 않는다. 입력줄의 글이 바뀌면 마지막으로 보낸 주문 버튼을 잊는다. 고쳐 쓴 글을 채운 뒤의 연타로 `InputArea`가 막은 주문은 보낸 것이 아니다(`onCast`가 `false`를 돌려준다). 누른 시각만 세고, 마지막으로 보낸 버튼과 줄이 바뀌었는지는 누르기 전 그대로 둔다. 끊긴 소켓으로 보내지 못한 주문은 사람이 고른 것이므로 보낸 것으로 센다. 주문 버튼을 누르면 위에서부터 처음 맞는 줄을 따른다.

| 누른 때 | 결과 |
|---|---|
| 마지막으로 보낸 버튼과 같다 | 보낸다 |
| 마지막 누름에서 700ms 이상 지났거나, 앞선 누름이 없다 | 보낸다 |
| 마지막으로 보낸 뒤로 줄이 바뀌지 않았거나, 지금 글로 바꾼 뒤 아직 보낸 주문이 없다 | 보낸다 |
| 그 밖 | 보내지 않는다 |

- 글을 바꾼 뒤의 첫 누름은 이 규칙으로 막지 않고, 그 누름부터 다시 센다. 주문을 건 직후 서랍에서 다른 주문을 골라 눌러도 나간다. 주문 버튼을 눌러서는 글이 바뀌지 않고 서버의 이벤트도 글을 바꾸지 않으므로, 연타하는 중에 방이 바뀐 것만으로는 풀리지 않는다.
- 막은 누름도 마지막 누름의 시각을 새로 고친다. 700ms보다 짧은 간격으로 두드리는 동안에는 줄이 바뀐 지 오래되어도 새 대상에게 넘어가지 않고, 700ms를 쉬고 누르면 나간다.
- 마우스, 손가락, 키보드에 같은 규칙을 쓴다. 이어 누른 클릭과 Enter의 규칙을 먼저 보고, 그 규칙이 막은 누름도 시각을 새로 고친다.
- 누른 시각은 처리한 때가 아니라 이벤트의 시각(`event.timeStamp`)이다. 화면이 밀려 늦게 처리되어도 누른 간격이 그대로다.
- 막은 누름은 모두 조용히 버린다. 버튼을 못 쓰게 그리지 않는다.

**주문 서랍** — 모양의 기준은 [`DESIGN.md`](../../DESIGN.md)의 "주문 서랍"이다.

- `주문` 버튼은 넓은 화면에서는 추천 줄의 `도망` 바로 뒤에, 좁은 화면에서는 메뉴에 있고 여닫음을 `aria-expanded`로 알린다. 목록을 아직 모르면 못 쓰는 버튼이다. 좁은 화면에서는 배운 주문이 없어도 못 쓴다. 글을 쓰거나 한 줄 대화에 답하는 동안에는 서랍을 감추고, 끝나면 앞의 상태로 돌아온다. 그동안 추천 줄의 버튼은 감추고 메뉴의 버튼은 못 쓴다. 여닫은 상태는 저장하지 않아 새로 들어오면 닫혀 있다.
- 서랍은 추천 줄 위에 열린다. 배운 주문이 없는 묶음은 그리지 않고, 하나도 없으면 `배운 주문이 없습니다`를 적는다. 끝에 `숫자는 쓰는 도력입니다. 도력이 모자란 주문은 고를 수 없습니다.`를 둔다. 묶음 안의 차례는 서버가 보낸 차례다.
- 주문을 누르면 입력줄을 `<이름> `으로 채운다. 입력줄이 그 주문의 이름과 같거나 이름 뒤에 공백이 오면 고른 것으로 보이고 `aria-pressed`로 알린다. 이름의 앞부분이 같은 주문이 여럿이면 가장 긴 이름이 고른 것이다. 고른 주문을 다시 누르면 입력줄을 비운다. 더블클릭의 둘째 클릭은 무시해 고른 주문이 도로 비워지지 않는다.
- 도력(`stats.mpCurrent`)이 드는 도력보다 적은 주문은 못 쓰는 버튼이다. 고른 주문은 도력이 모자라게 되어도 누를 수 있어 비울 수 있다. 스탯을 모르면 막지 않는다.
- 고른 뒤에는 입력란에 초점을 준다. 좁은 화면에서 손가락으로 눌렀으면 옮기지 않는다. 연결이 끊긴 동안에도 주문을 고를 수 있다.
- 높이는 `32dvh`까지이고 1080px 이하의 폭에서는 `210px`도 넘지 않는다. 넘치면 안에서 스크롤한다. 낮은 화면에서는 로그의 최소 높이를 지키려고 더 줄어든다.
- 좁은 화면의 서랍에는 오른쪽의 따로 둔 열에 `닫기`가 있다. 서랍을 스크롤해도 남고 주문을 가리지 않는다. 누르면 초점이 `메뉴`로 간다. 한 줄 대화가 시작돼 `닫기`가 사라져도 그렇다. 메뉴에서 서랍을 열었을 때도 초점은 `메뉴`에 있다.
- 폭이 바뀌면 `닫기`의 초점은 추천 줄의 `주문`으로, 추천 줄의 `주문`의 초점은 `메뉴`로 간다. 서랍은 연 채로 남는다.

**버튼 줄의 동작**

- 글쓰기 중(composer가 열려 있음)에는 추천이 없고 `도망`만 남는다.
- `run` 뒤에는 키보드로 눌렀거나(`event.detail === 0`) 넓은 화면이면 입력란에 초점을 준다. 좁은 화면에서 손가락으로 눌렀으면 옮기지 않는다. 화면 키보드가 올라오지 않게 한다.
- 이어서 누른 클릭(`event.detail`이 2 이상)은 `run`을 보내지 않는다. 이름을 두 번 누르면 둘째 클릭이 같은 자리로 온 `공격`에 떨어질 수 있다. `더 보기`도 이어서 누른 클릭과 Enter를 누르고 있어 거듭 나는 클릭으로는 방 패널을 열지 않는다.
- 추천이나 안내가 바뀌거나, 입력줄이 비었는지가 바뀌거나, 싸움 버튼이 생기거나 사라지거나, 마지막에 쓴 기술이나 주문 또는 `마셔`의 약이 바뀌거나, 자주 쓰는 명령이 나타나거나 사라지거나 그 목록이 바뀌면 줄의 스크롤을 처음으로 돌린다. 싸움 버튼의 상대만 바뀌면 그대로 둔다. `더 보기`, `수련`, `잠력격발`만 나타나거나 사라지면 앞의 버튼이 밀리지 않게 스크롤을 그대로 둔다. 줄 끝까지 밀어 둔 채 버튼이 사라지면 브라우저가 짧아진 만큼 스크롤을 줄인다. 바뀌는 것을 라이브 영역으로 알리지 않는다.
- 추천 줄과 좁은 화면의 출구 줄이 넘치면 가려진 버튼이 있는 쪽 끝 24px이 흐려지고, 그쪽 끝까지 밀면 흐림이 사라진다. 소수점 폭 때문에 끝에서 1px까지는 끝으로 친다. 처음 그릴 때, 줄의 내용이 바뀐 때(`주문`, `더 보기`, `수련`, `잠력격발` 버튼만 생기거나 사라진 때와 싸움 버튼의 상대만 바뀐 때도), 폭은 그대로인데 주된 입력이 바뀌어 `›`가 생기거나 사라진 때, 스크롤한 때, 칸의 폭이 바뀐 때, 글자 크기를 바꿔 안의 버튼 폭이 바뀐 때, 글꼴을 다 읽은 때 판정한다.
- 흐림은 `mask-image`라 줄의 폭과 높이를 바꾸지 않고 누르는 것을 막지 않는다. 스크린 리더에는 따로 알리지 않는다. 가려진 버튼도 읽히고 초점이 간다.
- 키보드로 초점을 옮긴 버튼은 흐린 자리 밖으로 민다. Chromium은 버튼이 조금이라도 보이면 스크롤하지 않으므로 훅이 `:focus-visible`인 버튼에 `scrollIntoView`를 부르고, 흐린 폭은 줄의 `scroll-padding-inline`이 준다. 마우스나 손가락으로 누른 버튼은 움직이지 않는다. 넘치지 않은 줄과 줄 자체의 초점에는 부르지 않는다.
- 버튼을 모두 못 쓰면 브라우저가 줄 자체에 초점을 둔다. 그동안은 마스크를 빼 초점 테두리가 잘리지 않게 한다.

알려진 한계:

- 서버는 숨은 개체와 별칭(`keys`)도 센다. 투명한 소지품도 번호를 어긋나게 한다. 드물게 추천한 글이 다른 대상을 부를 수 있고, 추천은 그 글을 실제로 보낸다. 부른 대상은 결과 줄에 보인다.
- `봐`는 출구, 소지품, 방의 사물, 몬스터, 사람의 순서로 찾는다. 같은 단어로 시작하는 앞선 종류가 있으면 그것을 본다. 친 것과 같은 결과다.
- 이름이 같은 소지품과 사물의 번호가 다르면 `봐`가 둘 보일 수 있다.
- `타이 안녕 이야기`처럼 동사까지 다 친 글에도 `타이에게 이야기` 버튼이 있고, 누르면 `이야기`가 본문에 한 번 더 들어간다. 그대로 보내려면 Enter를 누른다.
- 서버의 `이야기`는 이름이 똑같은 접속자가 없으면 그 이름으로 시작하는 다른 접속자에게 보낸다. 방에 보이는 `타이`가 연결이 끊긴 상태이고 `타이거`가 접속해 있으면 `타이에게 이야기`가 `타이거`에게 간다. 받은 사람은 결과 줄에 보인다. 친 것과 같은 결과다.
- 주문의 `(사람)` 표기는 이름이 `고블린(사람)`처럼 표기까지 든 사람과, 사람만 고르는 주문에서 생김새만 `나`와 닮은 다른 글자로 지은 이름을 가리지 못한다. 새 캐릭터의 이름에는 공백을 넣을 수 없지만([`auth-session.md`](auth-session.md) 「입력 검증」), 이미 있는 이름에는 공백이 남아 있을 수 있다. 그런 이름에 넓은 공백이 길게 들었으면 `(사람)`이 버튼 줄의 보이는 폭 밖으로 밀릴 수 있다. 이름을 고르는 규칙은 서버의 캐릭터 만들기에 있다.
- 앞의 몬스터가 떠나 주문 버튼의 번호만 바뀌면 버튼의 폭이 조금 달라져 뒤의 버튼이 밀리지만, 밀린 버튼을 막지 않는다. 싸움 버튼의 이름표가 바뀐 때는 막는다(위의 막 옮겨 온 `수련`과 `잠력격발`).
- 고쳐 쓴 글을 누른 뒤 화면이 700ms 넘게 멈췄다가 바뀌면, 700ms가 지나 누른 둘째 탭이 그 자리로 온 버튼에 떨어져 나갈 수 있다.
- 주문 버튼 자리로 온 `말` 같은 다른 추천 버튼은 연타를 거르지 않는다. 이어 누른 클릭의 규칙만 든다.
- 주문 이름과 같거나 `<주문> `으로 시작하는 출구는 그 주문을 배운 동안 `가` 추천이 없다. 이름을 그대로 치면 간다.
- 옆으로 민 버튼 줄의 왼쪽 끝에서 고쳐 쓴 글을 두 번 두드리면, 스크롤이 처음으로 돌아가면서 둘째 탭이 `도망`에 떨어질 수 있다.
- 터치 배치가 아니면 옮겨 온 `숨어`를 막지 않는다. 앞의 이름이 바뀌거나, 끝까지 밀어 둔 줄에서 `수련`이나 `잠력격발`이 사라져 스크롤이 줄면, 이어 누르던 누름이 그 자리로 온 `숨어`를 보낼 수 있다.
- 막 나타난 `더 보기`는 막지 않아, `숨어`나 `수련`을 두드리던 손가락이 방 패널을 열 수 있다. 이때 명령은 나가지 않는다.
- 세로 휠만 있는 마우스로는 버튼 줄의 뒤쪽 버튼을 꺼내기 어렵다. 키보드 초점은 버튼을 보이게 한다.
- 버튼에 초점을 둔 채 추천이나 출구가 바뀌면 줄이 그 버튼을 따라가지 않는다. 초점이 있는 버튼이 흐린 자리나 줄 밖에 놓일 수 있고, 초점을 옮기면 다시 보인다.
- 방을 옮겨 시설의 명령이 나타나거나 사라지면, 이어 누르던 탭이 그 자리로 온 시설의 명령이나 `도움말`을 보낼 수 있다. 모두 돈과 물건을 바꾸지 않는다. 다만 은행 계좌가 없는 사람이 `보관물`을 처음 쓰면 빈 계좌가 생긴다([`bank-items.md`](bank-items.md)). `써`는 글쓰기 칸을 연다. `그만두기`로 닫으면 글이 올라가지 않는다. 방의 다른 사람에게는 `게시판`이 `게시판을 봅니다.`를, `써`가 `게시판에 글을 씁니다.`를 알린다. 이름을 쓴 채 우체국에 들어와 `말`의 자리로 온 `편지보내기`도 막지 않는다. 글쓰기 칸을 열 뿐이고 `그만두기`로 닫으면 편지가 가지 않는다.
- 받는 사람의 이름이 방의 대상, 소지품, 배운 주문의 이름이나 그 앞부분과 같거나, 부를 수 있는 출구의 이름 전체나 명령과 같으면 우체국에서도 그 이름의 `편지보내기`가 없다. 방에 있는 사람의 이름을 다 썼으면 있다. 없을 때도 글로 치면 보낸다. 출구는 앞부분만 같으면 나온다.
- 우체국에서는 `여러분` 같은 한 단어 인사나 본인의 이름에도 `편지보내기`가 `말` 앞에 온다. 눌러도 서버가 거부하거나 글쓰기 칸이 열릴 뿐이다.
- `McKim`처럼 첫 글자 밖에 대문자가 있는 이름에도 `편지보내기`가 있지만 서버가 그 이름을 찾지 못한다. 글로 친 것과 같다([`mail.md`](mail.md#원본과의-알려진-차이)).
- 390px 폭의 터치 배치에서 싸우지 않을 때, 은행의 `보관물`은 밀어야 다 보인다. 줄의 오른쪽 끝을 보통에서 2px(버튼의 끝 316px, 줄의 끝 314px), 크게에서 26px(336px, 310px), 더 크게에서 50px(356px, 306px) 넘는다. 우체국의 `편지받기`는 보통에서 또렷하고(276px), 크게에서 끝 8px이 흐린 자리에 걸리며(294px), 더 크게에서 6px 넘는다(312px). 게시판의 `게시판`은 보통(260px)과 크게(276px)에서 또렷하고, 더 크게에서 끝 10px이 흐린 자리에 걸린다(292px). `써`는 보통에서 줄 안에 있지만 끝 20px이 흐린 자리에 걸리고(310px), 크게에서 16px(326px), 더 크게에서 36px(342px) 넘는다. 상점의 `품목`과 은행의 `잔액`은 세 크기 모두 또렷하다. 싸우는 동안에는 싸움 버튼이, 자주 쓰는 명령을 넣었으면 그 버튼이 앞에 놓여 모두 더 밀린다.
- 이야기 버튼처럼 스크롤하지 않아도 다 보이는 버튼도 줄의 끝에 있고 뒤에 버튼이 더 있으면 끝부분이 흐려진다.
- 추천은 거부되거나 보내지 못해도 입력줄을 비운다. 받은 글은 위쪽 방향키로 돌아온다. 대기열이 가득 차 받지 않은 글은 이전 명령에도 남지 않는다. 연결이 닫히는 순간에 누르면 명령 줄은 남지만 보내지 못했다고 따로 알리지 않는다. 모두 입력줄에서 보낸 것과 같다. 미연결이면 보내는 버튼을 누를 수 없고 쓰던 글이 남는다.
- 대상이 든 자주 쓰는 명령은 적힌 이름 그대로 나간다. 그 대상이 없으면 서버가 거부한다.
- 새로 고치면 이전 명령이 비어, 명령을 한 번 써야 자주 쓰는 명령의 후보에 나온다. 이미 넣은 것은 남지만, 새로 고친 뒤 쓰지 않은 명령을 빼면 다시 한 번 써야 넣을 수 있다.
- 이전 명령은 같은 탭에서 캐릭터를 바꿔도 남으므로, 다른 캐릭터로 쓴 명령도 후보에 나온다.
- 끝에 공백을 붙여 쳐서 말하기로 나간 줄도 뗀 글이 명령으로 풀리면 후보에 나온다. 넣어서 누르면 말하기가 아니라 명령으로 나간다.
- 지운 줄임말의 이름이 자주 쓰는 명령에 남아 있으면 모르는 명령이나 말하기로 나갈 수 있다. 입력줄에서 친 것과 같다. 모르는 명령이 되면 다른 명령을 보내거나 글을 칠 때까지 자주 쓰는 명령이 모두 감춰진다.
- 후보는 친 때가 아니라 지금의 줄임말 표로 가린다. 암호를 바꾸는 줄임말로 암호를 친 뒤 같은 탭에서 그 이름을 다른 명령의 줄임말로 다시 정하거나, 명령과 이름이 같은 그 줄임말을 지우면 그 글이 후보에 나올 수 있다. 다른 캐릭터로 들어가 줄임말 표가 달라진 때도 같다. 사람이 `넣기`를 누르지 않으면 저장되지 않는다.
- 자주 쓰는 명령을 다섯 개 넣으면 이름 버튼은 줄을 밀어야 보인다. 방 패널에서도 고를 수 있다.
- 같은 캐릭터를 두 탭에 띄우고 자주 쓰는 명령을 따로 바꾸면, 나중에 바꾼 탭의 목록이 저장된다.

### 터치 화면의 입력줄 여닫기

폭이 1080px 이하이고 주된 입력이 터치인 화면(`(max-width: 1080px) and (pointer: coarse)`, `useTouchLayout`)을 *터치 배치*라 한다. 마우스로 쓰는 좁은 창과 넓은 화면에는 이 절의 규칙이 걸리지 않는다. 전당포와 수리점에서 소지품 패널의 누르던 자리를 막는 것만 배치와 상관없다. 모양의 기준은 [`DESIGN.md`](../../DESIGN.md)의 "추천 버튼"과 "모바일"이다.

터치 배치의 게임 화면은 버튼 상태와 입력 상태 가운데 하나다. 처음은 버튼 상태이고 저장하지 않는다. 감추는 것은 그리지 않는다.

| 자리 | 버튼 상태 | 입력 상태 |
|---|---|---|
| 출구 줄 | 있음 | 없음 |
| 추천 줄 | `도망`, 싸움 버튼과 자주 쓰는 명령이나 고른 말, 추천, 방에 대상이 더 있으면 `더 보기`, 끝에 `입력` | 없음. `<이름>에게 이야기` 버튼 하나만 입력줄 위에 남는다 |
| 입력줄 | 없음. 한 줄 대화 중에는 있다 | 입력란, `보내기`, `닫기` |
| 연 주문 서랍 | 있음 | 감춘다. 돌아오면 다시 보인다 |

**연다** — `입력`을 누르면 입력줄이 나오고 입력란이 초점을 받는다. 상태와 초점을 누른 이벤트 안에서 바꾼다(`flushSync`). 늦으면 iOS가 키보드를 띄우지 않을 수 있다. 미연결이어도 쓸 수 있다.

**닫는다** — 쓰던 글은 남는다. 명령을 보낸 뒤나 초점이 입력란을 벗어난 것만으로는 닫지 않는다.

- `닫기`를 누르거나, 빈 입력란에서 Esc를 누른다. 글이 있으면 Esc는 글을 지운다.
- 글쓰기 칸이 열리거나 터치 배치가 아니게 된다.
- 화면 키보드가 내려간다. 입력 상태에서 본 가장 낮은 보이는 높이보다 120px 이상 높아지면 내려간 것으로 본다. 폭이 바뀌면 새로 재고, 새로 잰 뒤 더 낮아지기 전 500ms 동안은 높아져도 닫지 않는다. 앞의 키보드가 내려가거나 화면이 도는 중일 수 있다.

**고른 말** — 버튼 상태에서 앞뒤 공백을 뗀 글이 비어 있지 않으면 `도망` 바로 뒤에 `<글> 지우기` 버튼이 있다. 누르면 글을 비우고 표에서 고른 상품을 푼다. 한 줄 대화 중에는 글이 답이라 두지 않는다.

**이야기 버튼** — `타이 안녕`을 그대로 보내면 방 말하기다. 귓속말을 하려던 글이 방에 나가지 않게, 입력 상태에서도 `타이에게 이야기`는 남긴다. 추천의 `tell` 값으로 가린다. 누르면 입력 상태로 남는다. 이 버튼과 `보내기`는 누를 때 입력란의 초점을 가져가지 않아 키보드가 내려가지 않는다.

**한 줄 대화** — 버튼 상태에서도 입력줄을 보이고 `입력`은 두지 않는다. 입력란이 초점을 받으면 입력 상태가 된다. 스스로 키보드를 띄우지 않는다.

**초점** — 다른 절에서 입력줄에 초점을 둔다고 한 때, 버튼 상태에서는 `입력`에 둔다. `입력`이 없는 한 줄 대화 중에는 `메뉴`다. 버튼에 두는 초점은 키보드를 띄우지 않는다.

- 닫으면 `입력`(없으면 `메뉴`)으로 간다. 키보드가 내려가 저절로 닫혔으면 초점이 입력줄에 있었거나 사라진 때만 옮긴다.
- 초점이 있던 입력란, `입력`, `닫기`, `보내기`, 고른 말, 이야기 버튼이 사라지거나 못 쓰게 되면 입력 상태에서는 입력란으로, 버튼 상태에서는 `입력`(없으면 `메뉴`)으로 옮긴다. 터치 배치에서 벗어나면 입력란으로 간다.

**보이는 높이** — iOS처럼 키보드가 열려도 레이아웃을 줄이지 않는 브라우저에서는 `.app`을 `visualViewport`의 높이와 위쪽 자리에 맞춘다. 레이아웃보다 120px 이상 낮고, 글자를 칠 수 있는 요소에 초점이 있고, 확대하지 않았을 때(배율 0.99~1.01)만 맞춘다. 그 밖에는 `100dvh`다. `transform`은 안의 `position: fixed`의 기준을 바꾸므로 `position: relative`와 `top`으로 옮긴다.

**두드리던 손가락** — 휴대폰의 연속 탭은 탭마다 `event.detail`이 1이라, 줄이 바뀐 자리로 온 버튼의 누름을 때로 가린다. 모두 700ms 동안 막고, `도망`과 거듭 누른 `마셔`나 자주 쓰는 명령(다섯째 줄)을 빼면 막은 누름부터 다시 잰다. 막은 누름은 조용히 버린다. 키보드나 보조 기술로 누른 것은 막 나타나거나 바뀐 버튼을 막는 줄(둘째와 넷째)과 거듭 누른 것을 막는 줄(다섯째)만 막는다.

| 때 | 막는 것 |
|---|---|
| 고른 말이 있거나 생기는 줄에서 이름, 동작, 고른 말을 누른 뒤 | 24px 안의 명령 버튼, `더 보기`, 고른 말. `도망`은 옆으로 밀어 둔 줄이 처음으로 돌아온 때만 |
| 글은 그대로인데 이야기, `말`, `잡담`이 막 나타났거나 받는 사람이 바뀐 뒤 | 그 버튼 |
| 싸움 버튼이나 자주 쓰는 명령을 누른 뒤 | 24px 안의 다른 명령 버튼, `더 보기`, 고른 말. `도망`은 스크롤이 누를 때보다 처음 쪽으로 돌아온 때만 |
| 글은 그대로인데 `공격`이 아닌 싸움 버튼(기술, 주문, `마셔`)이나 자주 쓰는 명령이 막 나타났거나, 다른 기술, 주문, 약으로 바뀌었거나, 자리가 옮겨진 뒤 | 그 버튼. 마지막으로 눌러 보낸 버튼이 줄에 남아 자리만 옮겼으면 막지 않는다 |
| 추천 줄의 `마셔`나 자주 쓰는 명령을 보낸 뒤 700ms 안 | `마셔`를 보냈으면 추천 줄의 `마셔`이고, 약의 이름이 달라도 막는다. 자주 쓰는 명령을 보냈으면 같은 버튼이다. 자리가 달라도 막는다 |
| 키보드가 내려가 추천 줄이 저절로 돌아온 뒤 | 이름, `도망`, `입력`을 뺀 추천 줄의 모든 버튼. `더 보기`도 막는다 |
| 한 줄 대화나 글쓰기 칸이 열리거나 끝난 뒤, 대화 중에 입력줄을 여닫은 뒤 | `보내기`, 고른 말, 추천 줄의 명령과 `더 보기` |
| `더 보기`로 방 패널을 연 뒤 | `닫기`와 빈자리까지 패널 안의 모든 누름 |
| 출구 줄의 출구를 눌러 보낸 뒤 | 24px 안의 이름이 다른 출구 |
| 방 패널의 출구, `공격`, `대화`, `주워`를 눌러 보낸 뒤 | 24px 안의 다른 일의 버튼 |
| 소지품 패널의 `버려`, `입어`, `무장`, `쥐어`, `마셔`, `읽어`, `사용`, `벗어`, `가치`, `팔아`, `수리`, `그만두기`를 누른 뒤 | 24px 안의 다른 일의 버튼 |
| `설정` 패널의 자주 쓰는 명령에서 `넣기`나 `빼기`를 누른 뒤 | 24px 안의 다른 글의 `넣기`와 `빼기`, 같은 글의 반대 버튼 |
| 글은 그대로인데 `숨어`의 자리가 옮겨진 뒤 | `숨어` |

- 같은 싸움 버튼을 이어 누른 것은 `마셔`를 빼고 누를 때마다 보낸다. `event.detail`이 2 이상이어도 같다. Enter를 누르고 있어 거듭 난 것만 막는다.
- 추천 줄의 `마셔`와 자주 쓰는 명령은 보낸 때부터 재고 막은 누름부터 다시 재지 않는다. 쉬지 않고 두드리면 700ms마다 한 번 나간다. 버튼이 사라졌다 돌아와도 기억한다. 막힌 거듭 누름 뒤에 자리만 밀려도 마지막으로 보낸 버튼으로 치지만, 사이에 줄의 다른 것을 눌렀으면 막 온 버튼으로 본다. `마셔`의 시계는 하나이고 자주 쓰는 명령의 시계는 버튼마다 따로다. 자주 쓰는 `회복수 마셔`와 싸움 버튼의 `마셔`의 시계도 서로 막지 않는다. 다만 다른 버튼이라도 누른 자리의 24px 안이면 셋째 줄로 막힌다. Enter를 누르고 있으면 한 번만 나간다.
- 싸움 버튼과 자주 쓰는 명령을 누른 자리는 700ms 안의 것을 모두 기억한다. `공격`과 다른 버튼을 번갈아 눌러도 두 자리를 함께 지킨다. 막 온 버튼이거나 거듭 눌러 보내지 않은 누름의 자리도 기억한다.
- 추천 줄의 `공격`은 막 나타나거나 옮겨졌다는 것만으로는 막지 않는다. 상대는 이미 나와 싸우고 있고 드는 것이 없다. 표의 나머지 줄은 `공격`에도 걸린다. 다만 바로 앞에 누른 것도 `공격`이면 24px 안의 규칙(첫째와 셋째 줄)으로는 막지 않는다.
- 이름이 같은 출구를 이어 누른 것은 누를 때마다 보낸다. `event.detail`이 2 이상이어도 같다. 방 정보가 아직 오지 않아 줄이 그대로일 때도 같은 출구가 다시 나간다.
- 출구 줄은 마지막으로 보낸 출구의 이름과 자리를 기준으로 삼는다. 막은 누름은 때만 다시 재고 기준을 바꾸지 않는다. 키보드로 누른 것은 기준도 때도 바꾸지 않는다. `메뉴`는 명령을 보내지 않아 막지 않는다.
- 방 패널에서 같은 일로 보는 것은 이름이 같은 출구(방이 달라도 같다), 같은 몬스터(`instanceId`)의 `공격`, 같은 상대(`instanceId`)의 `대화`, 모든 `주워`(물건이 달라도 같다)다. 이름이 같아도 다른 몬스터의 `공격`은 다른 일이고, 종류가 다른 버튼은 늘 다른 일이다. 같은 일을 이어 누른 것은 누를 때마다 보낸다.
- 방 패널의 기준도 마지막으로 보낸 일과 자리이고, 막은 누름은 때만 다시 잰다. 기억은 패널 전체에서 하나라 출구를 누른 자리로 온 `공격`도 막으며, 가려진 방을 거치거나 패널을 닫았다 열어도 남는다. 이 규칙은 키보드나 보조 기술로 누른 것, `지도`, `닫기`를 막지도 기억하지도 않는다.
- 소지품 패널에서는 버튼의 종류와 물건의 이름(`InventoryItemView.name`)이 모두 같으면 같은 일이고, 이어 누를 때마다 보낸다. 이름이 같으면 다른 물건(묶음의 다음 물건, 부위가 다른 장비)이어도 보낸다. `id`로 비교하지 않는다. 묶음 행의 버튼은 묶음의 첫 물건을 넘기고, 하나를 쓰거나 버리면 첫 물건이 바뀐다. 행의 글로도 비교하지 않는다. 개수가 줄면 `단검 2개`가 `단검`이 되고, 착용 행의 글에는 부위가 붙는다.
- 소지품 패널의 기준과 막은 누름을 다시 재는 것은 방 패널과 같다. 기억은 패널 전체에서 하나라 소지품을 누른 자리로 온 착용 장비의 `벗어`도 막으며, 패널을 닫았다 열어도 남는다. 방 패널의 기억과는 따로다. 전당포와 수리점에서는 터치 배치가 아니어도 막는다. 이 규칙은 키보드나 보조 기술로 누른 것과 `닫기`를 막지도 기억하지도 않는다.
- 자주 쓰는 명령을 고르는 구역의 기준과 막은 누름을 다시 재는 것도 방 패널과 같다. 기억은 구역 전체에서 하나이고 패널을 닫았다 열어도 남는다. `설정` 패널의 다른 조작과 키보드나 보조 기술로 누른 것은 막지도 기억하지도 않는다.
- `숨어`는 둘째, 넷째, 다섯째 줄의 버튼과 달리 키보드로 누르면 바로 나간다.

알려진 한계:

- 싸움 상태는 최대 1초 늦을 수 있다. 그동안 흐려지지 않은 `도망`을 누르면 서버가 거부하고 까닭이 로그에 보인다.
- 줄을 밀어 둔 채 싸움 버튼이나 자주 쓰는 명령을 두드리다 줄이 처음으로 돌아오면, 쉬지 않고 두드려도 마지막으로 그 버튼을 누른 때부터 700ms가 지난 누름은 그 자리로 온 `도망`을 보낸다. 급할 때 못 누르는 것보다 낫다고 보아 막은 누름부터 다시 재지 않는다.
- 마지막에 쓴 기술이나 주문, 마지막에 마신 약의 이벤트가 로그의 상한(200건)에서 밀려나면 그 버튼이 사라진다.
- 다시 접속하거나 게임에 다시 들어온 뒤에는 약을 한 번 마셔야 `마셔` 버튼이 나온다.
- 입력줄을 열었다 닫으면 추천 줄을 새로 만들어 `마셔`와 자주 쓰는 명령을 보낸 때도 잊는다. 700ms 안에 여닫고 다시 누르면 한 번 더 나갈 수 있다.
- 싸움 버튼의 기술은 글로 보낸다. 서버는 숨은 몬스터와 별칭도 번호에 세므로 드물게 다른 몬스터에게 갈 수 있다(§추천의 알려진 한계).
- 키보드가 저절로 내려간 직후 출구와 `도망`의 누름은 막지 않는다.
- 출구 줄은 마지막으로 보낸 출구의 자리만 지킨다. 두 출구를 번갈아 두드리다 방이 바뀌면, 먼저 누른 자리로 온 다른 출구는 막지 않는다.
- 방 패널, 소지품 패널, 자주 쓰는 명령을 고르는 구역도 저마다 마지막으로 보낸 자리만 지킨다. 두 버튼을 번갈아 두드리면, 먼저 누른 자리로 온 다른 일의 버튼은 막지 않는다.
- 방 패널과 소지품 패널에서 누르기 직전에 행이 옮겨진 첫 누름은 막지 않는다. 이어 두드린 것이 아니라 이 규칙으로는 가릴 수 없다.
- 키보드 자체가 120px 이상 낮아지면 내려간 것으로 본다. 화면을 돌릴 때 높이가 폭보다 먼저 바뀌어도 닫힐 수 있다.
- 대화가 저절로 끝난 순간 키보드로 친 Enter는 쓰던 답을 명령이나 방 말하기로 보낸다.
- 맞춤이 풀린 뒤 높이의 변화 없이 초점만 돌아오면 다시 맞추지 않는다.
- `더 보기`로 연 방 패널에서 못 쓰는(`disabled`) 버튼을 두드린 것은 브라우저가 click을 내지 않아 막은 누름으로 세지 않는다. 미연결일 때 연 패널의 흐린 `공격`을 700ms 넘게 두드리다 연결이 돌아오면 다음 누름이 나갈 수 있다. 방 패널과 소지품 패널에서 두드리던 자리로 온 다른 일의 버튼도 같다.
- 폭 320px에서는 고른 말의 앞부분만 보이고 줄을 밀어야 다 보인다.
- 싸움 버튼을 빠르게 이어 누를 때의 느낌, 자주 쓰는 명령을 누르는 느낌, `마셔`와 자주 쓰는 명령이 700ms에 한 번만 나가는 것이 답답한지, 흐린 `도망`을 스크린 리더가 읽는 것은 실기기에서 확인하지 않았다.
- 방을 옮긴 뒤 같은 자리에 온 다른 방향으로 바로 꺾을 때 700ms가 답답한지는 실기기에서 확인하지 않았다.
- 이름이 같은 몬스터가 여럿일 때 700ms를 쉬어야 다음을 공격하는 것이 답답한지는 실기기에서 확인하지 않았다.
- 여러 물건을 이어 버리거나 장비를 이어 벗을 때 700ms를 쉬어야 하는 것이 답답한지는 실기기에서 확인하지 않았다.
- `›`가 실기기에서 잘 보이는지, `더 보기`가 줄을 밀어야 보이는 것이 불편한지는 확인하지 않았다.
- iOS와 Android의 실기기에서는 확인하지 않았다. `입력` 한 번에 키보드가 뜨는지, 120px로 내려간 것을 아는지, 한글을 조합하는 중에 `보내기`나 이야기를 누르면 글자가 남는지가 남아 있다.

### 전당포와 수리점의 소지품

방의 `services`에 `pawn`이 있으면 *전당포*, 아니고 `repair`가 있으면 *수리점*이다(`tradeFacilityOf`). 두 곳에서는 소지품 패널의 행에서 값을 본 뒤 팔거나 고친다. `팔아`와 `수리`는 되돌릴 수 없어 값을 보기 전에는 그 버튼을 두지 않는다. 배치와 상관없이 같다.

**행의 `가치`**

- 전당포에서는 모든 소지품 행에, 수리점에서는 `equipVerb`가 있는 소지품 행에만 둔다. 행의 마지막 버튼이다. 세 명령 모두 착용한 물건을 찾지 않으므로 착용 장비 행에는 두지 않는다.
- 누르면 그 행 묶음의 첫 물건으로 `item:shop{value, objectId}`를 보내고 행 아래에 묻는 줄을 연다. 보내지 못했으면 열지 않는다. 열린 행에서 다시 누르면 다시 보내고 줄은 그대로다.
- `aria-expanded`로 열림을 알린다. Enter를 누르고 있어 거듭 난 누름은 막는다.

**묻는 줄** — 패널에 하나만 있고(`useItemTrade`), 다른 행의 `가치`를 누르면 그 행으로 옮긴다. 물건 이름을 이름으로 가진 묶음(`role="group"`)이다.

| 때 | 글 | 버튼 |
|---|---|---|
| `appraisal`이 이 물건과 이 시설의 것이 아님 | `값을 묻는 중…` | `그만두기` |
| 전당포의 값을 받음 | `50냥에 팔까요?`, 묶음이면 `하나를 50냥에 팔까요?` | `팔아`, `그만두기` |
| 수리점의 값을 받음 | `수리비는 50냥입니다. 고치다 부서질 수 있습니다.` | `수리`, `그만두기` |

- `팔아`와 `수리`는 줄을 열 때의 `objectId`로 보내고, 보냈으면 줄을 닫는다. 그래서 이어 눌러도 한 번만 나간다. 결과와 거부는 로그에 나온다.
- 그 물건이 `가치`가 있는 행의 첫 물건이 아니게 되거나 시설이 바뀌거나 없어지면 줄을 버린다. 물건이나 시설이 되돌아와도 다시 나오지 않는다.
- 줄 안의 버튼을 눌러 닫으면 초점은 그 행의 `가치`로 간다. 라이브 영역은 두지 않는다. 값은 로그도 알린다.
- 미연결이면 `그만두기`를 뺀 버튼을 비활성화한다. 끊긴 동안 줄은 남는다. 다시 이어지면 화면을 새로 그려 줄이 닫히지만 `appraisal`은 남아, `가치`를 다시 누르면 앞서 받은 값이 바로 보이고 새 값이 오면 바뀐다.

**자리** — `가치`가 있는 행은 줄을 바꿀 수 있고 이름의 칸은 6em보다 좁아지지 않는다. 폭 390px에서는 글자 크기 셋 모두 버튼 셋이 한 줄에 있다. 넓은 화면의 왼쪽 패널에서는 `가치`가 둘째 줄의 오른쪽 끝으로 내려가고, 더 크게에서는 착용 버튼도 내려간다. 묻는 줄은 행의 폭을 모두 쓰며, 글만 줄을 바꾸고 버튼은 줄지 않는다. `그만두기`는 늘 오른쪽 끝이고 값을 받아도 옮겨지지 않는다.

알려진 한계:

- `가치`, `팔아`, `수리`의 거부는 로그에만 나온다. 휴대폰에서는 패널을 닫아야 보일 수 있고, `가치`가 거부되면 줄은 `값을 묻는 중…`에 머문다.
- 값은 마지막으로 받은 하나만 든다. 줄을 연 채 다른 물건의 값을 글로 물으면 줄이 다시 `값을 묻는 중…`이 되고, `가치`를 다시 눌러야 값이 나온다.
- 가려진 방에서는 시설을 모르므로 버튼이 없고 명령을 쳐야 한다.
- 미연결일 때 `그만두기`를 누르면 `가치`가 비활성이라 초점을 받지 못한다.
- 같은 종류의 다른 시설로 바로 옮기면 줄이 남는다. 가리키는 물건은 그대로다.
- 실기기에서 누르는 느낌은 확인하지 않았다.

### 로그 안의 표

품목, 글 목록, 글, 설정, 편지, 그룹원, 패거리의 목록은 로그 안에 표로 그린다. 모양의 기준은 [`DESIGN.md`](../../DESIGN.md)의 "로그 안의 표"다.

| 이벤트 | 제목 / 덧붙이는 말 | 줄 | 할 일 버튼 |
|---|---|---|---|
| `shop:list` | `상품들` / `가진 돈 12,480냥` | 이름, 종류, 값 | 없음 |
| `board:listing` | `게시판` / `글 4개` | 번호와 제목, `12/24 · 5줄 · 조회 3`, 올린이 | `써` |
| `board:article` | 번호와 제목 / `올린이 · 2026년 12월 24일 9시 5분 · 5줄 · 조회 3` | 본문 | 다음 글이 있으면 `11 읽어`, 그리고 `게시판` |
| `character:options` | `현재 설정 상태` / `눌러서 바꿉니다` | 이름, 설명, 지금 값 | 없음 |
| `mail:letters` | 편지마다 `나래에게서 온 편지` / `2026년 12월 22일 21시 40분` | 본문 | 편지마다 `답장 쓰기`, 마지막 편지 아래에 `편지 지우기` 하나 |
| `group:members` | `그룹` / `3명`(대장 포함) | 이름, 대장이면 `대장`, `체력 1,234`, `도력 56` | 없음 |
| `family:listing`의 `online` | `당신은 [낭인] 패거리에 …` 머리줄 / `이용중 3명` | 이름, 신청자면 `신청중` | 없음 |
| `family:listing`의 `roster` | 명부의 머리줄 / `12명` | 이름, 직업 | 없음 |
| `family:listing`의 `all` | `모든 패거리` / `4개` | 패거리 이름, `두목 <이름>` 또는 `*해체*` | 없음 |
| `family:composing`의 `join` | `가입할 수 있는 패거리` / `4개` | `all`과 같다. 목록 아래에 질문 두 줄 | 없음 |

- 상품이나 글이 없는 목록은 표가 아니라 `상품들:`, `등록된 게시물이 없습니다.` 한 줄이다. 빈 패거리 목록도 원문의 글로 보인다.
- 품목의 종류는 `감정`과 같은 말(`도`, `방어구`, `약`)이고, 이름의 표는 `describeAppraise.ts`의 `ITEM_KIND_NAMES` 하나다. 서버가 종류를 `null`로 보낸 상품은 요소를 두지 않아 접근 이름이 `보석 12,480냥`이고, 종류가 있으면 `단검 검 300냥`이다. 넓은 화면에서는 세 칸이 줄마다 맞고, 종류가 없어도 값의 오른쪽 끝은 같다. 폭 1080px 이하에서는 이름 아래의 한 줄에 종류와 값을 왼쪽부터 놓고, 다 들지 않으면 값이 다음 줄로 내려간다.
- 표도 보이는 항목이라 자동 스크롤, 탭, 채널 표시의 규칙이 줄과 같다.
- 날짜는 서울 시각이다. 지운 글은 조회 대신 `삭제됨`으로 적고, 글 목록의 줄은 흐리게 둔다. 빈 값은 이음표 `·`와 함께 뺀다.
- 다음 글은 이 글보다 앞서 받은 가장 최근 목록에서 이 글 아래의 첫 글이다. 지운 글은 건너뛴다. 그 목록에 이 글이 없거나 그 목록을 다른 방에서 받았으면 더 앞선 목록을 보지 않고 버튼을 두지 않는다.
- 이름, 제목, 올린이, 본문은 다른 사람이 쓴 글이라 저마다 다른 요소에 글자로만 그린다. 명령 글에는 번호와, 해석기로 확인한 부름말만 넣는다.

**누르기**

- 설정의 줄은 아래 「설정의 표」를 따른다.
- 글 목록의 줄(`<번호> 읽어`)과 할 일 버튼은 그 글을 친 것과 같다. `편지 지우기`는 다르고 아래 「편지의 표」를 따른다. 먼저 로그를 바닥으로 내리고, 입력줄에 쓰던 글은 지우지 않는다. 이어서 누른 클릭과 Enter를 누르고 있어 되풀이되는 누름은 보내지 않는다.
- 품목의 줄은 프레임을 보내지 않고 부름말을 입력줄에 채운다. 채운 그대로 Enter를 누르면 보내지 않는다. 부름말로 살 수 없는 이름의 줄은 누르지 못한다.
- 상품을 고른 동안 추천은 `도망`과 `사`뿐이다. 이름이 같은 소지품이 있어도 그렇다. `사`는 `<부름말> 사`를 친 것과 같다.
- 고른 줄은 `aria-pressed`가 참이다. 입력줄을 고치거나 비우거나 보내거나, 다른 방으로 옮기면 풀린다. 방을 옮겨도 채운 글은 남는다.
- 글쓰기 중에는 표의 버튼을 모두 못 쓴다. 미연결이면 보내는 버튼과 `편지 지우기`만 못 쓰고 품목과 도망수치의 줄은 쓸 수 있다. 편지의 `그만두기`는 두 때 모두 쓸 수 있다.

**그룹과 패거리의 표** — 읽기만 하는 표다. 줄은 버튼이 아닌 목록의 항목이라 Tab으로 가지 않고, 다른 방에서 받은 표도 흐려지지 않는다.

- 그룹은 대장이 첫 줄이고 나머지는 받은 순서다. 이름은 `이름님`, 투명하면 `이름(*)님`, 가려졌으면 `누군가`다. 패거리는 이름만 쓴다.
- 체력과 도력은 명령을 친 때의 값이다. 뒤에 바뀌어도 표를 고치지 않는다.
- 직업은 `classLabel`의 글을 자르지 않고 쓴다.
- `<이름> 패거리누구`(`whois`)와 `family:composing`의 `leave`·`news`는 표가 아니라 글이다. `gameLogRows.ts`의 `tableEventOf`가 가른다.
- 가입의 질문에는 입력줄로 답한다. 표의 줄을 눌러 답하지 않는다.

**편지의 표** — 이벤트 하나가 로그 항목 하나이고, 그 안에 편지마다 제목으로 이름을 붙인 구역을 받은 순서(오래된 것부터)대로 둔다. 본문은 받은 줄 그대로이고 빈 줄과 들여쓰기를 지킨다.

- `답장 쓰기`는 `<보낸 사람> 편지보내기`를 친 것과 같다. 서버가 허락하면 글쓰기 칸이 열리고, 거부하면 까닭이 로그에 `알림` 줄로 남는다.
- 버튼의 접근성 이름은 `나래에게 답장 쓰기`다.
- 그 글을 `interpretCommandLine`으로 풀어 받는 사람이 보낸 사람과 같을 때만 버튼을 둔다(`mailCommandText`). 우체국의 추천 `편지보내기`도 이 함수를 쓴다(§추천). 영문 대소문자의 차이는 같은 것으로 본다. 입력란이 이름을 소문자로 바꾸고 서버가 되돌려 찾는다. 공백이 든 이름, 숫자뿐인 이름, `!`로 시작하는 이름에는 버튼이 없다. `;`가 든 이름도 줄임말이 명령을 나눌 수 있어 버튼을 두지 않는다.
- 우체국은 방에 붙어 있어 아래 「다른 방의 표」의 규칙을 따른다. Tab은 지금 방에서 받은 가장 최근 편지 묶음의 버튼에만 간다.
- `편지 지우기`는 마지막 편지 구역의 밖에 있고 편지가 한 통이어도 하나다. 누르면 아무것도 보내지 않고 바로 아래에 묻는 줄을 연다. 열린 채 다시 눌러도 그대로다. 열림은 `aria-expanded`로 알린다.
- 묻는 줄의 글은 한 통이면 `이 편지를 지울까요? 되살릴 수 없습니다.`, 여러 통이면 `위의 편지 3통을 지울까요? 되살릴 수 없습니다.`다. 버튼은 `지우기`와 `그만두기`이고 `그만두기`가 오른쪽 끝이다. 좁으면 글만 줄을 바꾼다. 줄은 `편지 지우기`를 이름으로 가진 묶음(`role="group"`)이다.
- `지우기`는 그 항목에 보인 모든 편지의 id로 `mail:delete{letterIds}`를 보낸다. 읽은 뒤에 온 편지는 지우지 않는다. 보냈으면 줄을 닫고 로그를 바닥으로 내린다. 보내지 못했으면 줄과 읽던 자리를 그대로 둔다. 결과나 거부는 로그에 나온다.
- `지우기`도 표의 버튼 규칙을 따라, 줄을 연 채 다른 방으로 가면 듣지 않는다. `그만두기`는 보내는 것이 없어 다른 방에서 받은 항목, 미연결, 글쓰기 중에도 누를 수 있다.
- 줄이 닫히면 초점은 `편지 지우기`로 가고 로그는 초점을 따라 움직이지 않는다. 줄의 상태는 항목마다 따로이고 저장하지 않아, 탭을 바꾸면 닫힌다.
- 열린 줄이 로그 칸의 아래쪽에 가려지면 다 보일 만큼만 로그를 내린다. 바닥 근처에서 열었으면 바닥으로 내린다.
- 줄이 열리거나 로그가 바닥으로 내려가면 누르던 자리로 다른 버튼이 온다. 그래서 로그 하나가 막음(`useStrayTapGuard`)을 갖고 편지 항목들의 `답장 쓰기`, `편지 지우기`, `지우기`, `그만두기`가 함께 쓴다. 누른 뒤 700ms 안에 같은 자리(24px 안)로 온 다른 일의 버튼은 다른 항목의 것이어도 듣지 않고, 막힌 누름부터 다시 잰다. 배치와 상관없이 막고, 키보드로 누른 것은 이 규칙으로 막지 않는다. Enter를 누르고 있어 되풀이되는 누름은 따로 막는다.
- 지운 편지의 글과 버튼은 로그에 그대로 남는다. 다시 지워도 그 id의 편지만 대상이라 새 편지가 사라지지 않는다.

**설정의 표** — 서버는 `설정`을 친 때와 값을 바꾼 때 모두 `character:options`를 보낸다. 받을 때 아래 순서로 처음 맞는 것을 골라 그 이벤트에 적어 둔다(`optionsDisplay`). 로그의 상한으로 앞의 이벤트가 빠져도 이미 그린 것이 바뀌지 않는다.

| 조건 | 그리는 것 |
|---|---|
| 바로 앞에 받은 이벤트가 `character:optionSet` | 없음. 그 이벤트의 줄이 이미 결과를 말한다 |
| 앞의 값을 모른다 | 표 |
| 앞의 값과 다르다 | 바뀐 것만 `알림` 한 줄(`이야기듣기: 미설정`, `도망수치: 50`). 여럿이면 표의 순서로 ` · `로 잇는다 |
| 앞의 값과 같다 | 표. `설정`을 친 것이다 |

지금의 설정은 스냅샷 `options`다. 모르면 `null`이다.

| 이벤트 | 지금의 설정 |
|---|---|
| `character:options` | 받은 다섯 값 |
| `character:optionCleared` | 아는 때만 그 값을 바꾼다. `wimpy`와 `familyRecall`은 꺼짐, `tells`와 `broadcast`는 듣는 중이다. `manualAttack`은 목록에 없어 바꾸지 않는다 |
| `session:entered` | `null` |
| `session:resumed` | 직전과 같은 캐릭터면 그대로, 다른 캐릭터면 `null` |

| 줄 | 누르면 |
|---|---|
| `이야기듣기`, `잡담듣기`, `환호듣기` | `<이름> 설정`. 서버가 켜고 끄기를 번갈아 한다 |
| `패거리귀환` | 꺼져 있으면 `패거리귀환 설정`, 켜져 있으면 `패거리귀환 해제` |
| `도망수치` | 입력줄에 `도망수치 `를 채운다. 이름 버튼과 같고, 다시 누르면 다시 채운다 |

- 값은 지금 값이다. 표가 여럿이면 모두 같은 값을 보인다. 지금 값을 모르면 받을 때의 값을 보이고 줄은 듣지 않는다(`aria-disabled`).
- 명령을 보내는 줄은 친 것과 같지만 먼저 로그를 내리지 않아 바뀐 값이 누른 자리에 보인다. 바닥에서 40px 이내였으면 이어 붙는 줄을 따라 내려간다. 이어서 누른 클릭과 되풀이되는 Enter는 보내지 않는다.
- 설정은 방에 붙어 있지 않아 다른 방에서 받은 표도 듣는다. Tab은 가장 최근의 설정 표에만 간다.
- 값의 칸에는 `aria-live="off"`를 둔다. 바뀐 것은 따로 남는 줄이 읽힌다.

**다른 방의 표** — 상점과 게시판, 우체국은 방에 붙어 있다. 아래의 규칙은 설정의 표에 걸리지 않는다. 지금 방과 다른 방에서 받은 표의 버튼은 눌러도 보내거나 채우지 않고 로그도 내리지 않는다. 그 방으로 돌아가면 다시 듣는다.

- 표를 받은 방은 `gameLogRows.ts`가 정한다. 표보다 앞선 가장 최근 `world:room`의 방이고, 로그 상한으로 빠져 없으면 그 뒤 첫 `world:room`이 적어 둔 앞의 방(`previousRoom`), 그것도 없으면 지금 방이다.
- 거르기 전의 이벤트로 정하므로 탭과 채널 표시가 결과를 바꾸지 않는다. 가려진 방도 방 번호로 견준다.
- 버튼은 `disabled`가 아니라 `aria-disabled`다. 초점을 둔 채 방을 옮겨도 초점이 남는다. 글쓰기 중이나 미연결일 때의 `disabled`는 방과 상관없이 위의 규칙대로다.

**접근성과 다시 그리기**

- 표는 제목으로 이름을 붙인 구역(`<section>`)이고, 제목은 제목 요소, 줄은 목록이다. 편지는 항목 하나에 구역이 여럿일 수 있다.
- 종류마다 지금 방에서 받은 가장 최근 표의 버튼만 Tab으로 간다. 지금 방에서 받은 앞선 표의 버튼도 누를 수는 있다.
- 가진 돈은 지금 값이다. 바뀔 때마다 로그가 다시 읽지 않게 `aria-live="off"`를 둔다. 스탯을 받기 전에는 비우고 모든 상품을 살 수 있는 것으로 그린다.
- 표마다 메모한다. 가진 돈은 품목 표에만, 지금의 설정은 설정 표에만, 고른 상품은 그 상품이 있는 표에만 넘겨 글 목록과 글을 다시 그리지 않는다. 받은 방의 번호가 아니라 지금 방의 표인지만 넘겨, 방을 옮기면 그것이 바뀐 표만 다시 그린다.

알려진 한계:

- 투명한 상품은 목록에 이름이 오지만 볼 수 없는 사람은 살 수 없고, 서버는 별칭(`keys`)의 앞부분도 맞는 것으로 센다. 두 경우 부름말의 번호가 서버와 어긋나 다른 상품을 살 수 있다. 추천의 이름 버튼과 같은 한계다. 산 아이템은 결과 줄에 보인다.
- 지금 방의 표인지는 누를 때 본다. 방을 옮기는 줄임말의 나머지가 대기열에 남아 있거나 이동의 결과가 오기 전에 누르면, 보낸 글이 옮긴 방에서 풀린다. `써`면 그 방의 게시판에 쓰게 된다.
- `편지 지우기`로 지우면 로그에는 `편지삭제`가 남는다. 이 글을 그대로 치면 보이지 않는 편지까지 모두 지운다.
- 같은 로그에 남은 다른 캐릭터의 편지에서 `지우기`를 누르면 지워지는 것이 없는데도 `편지가 삭제되었습니다.`가 나온다.
- 폭 390px보다 좁으면 묻는 줄의 `지우기`가 위의 `편지 지우기`와 가로로 겹칠 수 있다. 잰 값은 360px에서 많게는 26px, 320px에서 16~66px이다. 같은 자리를 이어 두드린 것은 막지만, 줄이 열리고 700ms가 지나 같은 자리를 누르면 `지우기`가 눌린다.
- 편지의 막음은 편지 표의 버튼을 누른 것만 적는다. 글 목록이나 설정 같은 다른 표의 버튼을 누른 뒤 그 자리로 온 편지의 버튼은 막지 않는다. 이어 누른 것으로 브라우저가 센 누름은 `지우기`에서 버린다.
- `편지 지우기`와 묻는 줄을 누르는 느낌은 실기기에서 확인하지 않았다.
- 로그는 최근 200건만 남긴다. 밀려난 사람의 말만 100건 더 두고, 표는 두지 않는다. 앞선 글 목록이 빠지면 이미 그린 글의 다음 글 버튼도 사라진다.
- 표를 많이 쌓으면 무겁다. 로그 200건이 모두 100줄짜리 글 목록이면 줄이 2만 개다. 글자를 칠 때는 다시 그리지 않지만, 탭을 바꾸거나 글쓰기를 시작하고 끝낼 때와 연결이 끊길 때는 모두 다시 그린다. 브라우저에서 걸리는 시간은 재지 않았다.
- 상품을 고른 채 한 줄씩 받는 대화를 시작하면 채운 부름말이 입력줄에 남고, Enter를 누르면 대화의 답으로 들어간다. 이름 버튼과 같다. 편지와 게시글은 칸이 따로라 섞이지 않고, 칸을 닫으면 채운 글이 돌아온다.
- 답장은 보낸 사람의 이름으로만 찾는다. 중간에 대문자가 든 이름은 서버가 찾지 못해 거부 문구가 보인다. 이름 규칙이 생기기 전에 저장되어 대소문자만 다른 이름이 둘이거나, 서버가 금지 문자를 지우거나 `누군가`로 바꿔 보낸 이름이면 같은 이름의 다른 캐릭터에게 쓰게 될 수 있다. 받는 사람은 글쓰기 칸의 머리에 보인다.
- 같은 캐릭터로 재개하면 설정을 다시 받지 않는다. 끊긴 사이에 바뀐 값은 `설정`을 다시 치거나 줄을 눌러 결과를 받을 때까지 옛 값으로 보이고, 이때 켜고 끄는 줄을 누르면 보이는 것과 반대로 바뀔 수 있다.

### 처음 들어온 사람의 안내

안내를 닫은 적이 없는 브라우저로 들어오면 `전체` 탭에서 처음 본 방의 바로 뒤에 기본 명령을 치는 법을 다섯 줄로 보인다. 입력줄 없이 시작하는 터치 배치에서는 화면에 보이는 버튼으로 하는 법을 보인다. 모양의 기준은 [`DESIGN.md`](../../DESIGN.md)의 "처음 들어온 사람의 안내"다.

| 칠 글 | 하는 일 |
|---|---|
| `봐` | 지금 있는 곳을 둘러봅니다 |
| `동` `서` `남` `북` | 그쪽으로 갑니다 |
| `늑대 공격` | 대상을 먼저 쓰고 할 일을 뒤에 씁니다 |
| `안녕하세요 말` | 같은 방에 있는 사람에게 말합니다 |
| `도움말` | 명령을 모두 봅니다 |

터치 배치의 글:

| 앞 칸 | 하는 일 |
|---|---|
| `봐` | 지금 있는 곳을 둘러봅니다 |
| `동` `서` `남` `북` | 그쪽으로 갑니다 |
| `늑대 ›` | 이름을 누르면 할 일이 나옵니다 |
| `입력` | '안녕하세요 말'처럼 써서 말합니다 |
| `메뉴` | 지도, 소지품, 도움말을 엽니다 |

- 글은 좁은 폭이 아니라 터치 배치인지로 고른다. 마우스로 쓰는 좁은 창에는 입력줄이 늘 있어 칠 글을 보인다. 터치 배치인지가 바뀌면 글도 바로 바뀐다. 닫은 상태는 두 배치가 함께 쓴다.
- 앞 칸은 두 배치 모두 버튼이 아니다. `늑대` 뒤의 `›`는 이름 버튼처럼 스크린 리더에 읽히지 않는다.
- 칠 글은 테스트가 `interpretCommandLine`으로 모두 아는 명령인지 본다. 터치 배치의 글에서는 `봐`, 방향 넷, `안녕하세요 말`이다. 터치 배치의 앞 칸에 적은 `봐`, `입력`, `메뉴`와 몬스터의 이름이 실제 버튼과 같은지, 마지막 줄의 `지도`, `소지품`, `도움말`이 `메뉴` 안에 있는지도 테스트가 본다.
- 처음 본 방은 로그가 그려진 뒤 처음 온 방의 띠나 가려진 방의 문구다. 로그를 그릴 때 이미 여러 방이 있으면(재접속) 바닥에 가장 가까운 방이다. 그 항목의 번호를 기억해, 다른 방으로 옮겨도 안내는 자리를 바꾸지 않는다. 방이 아직 없거나 그 항목이 상한으로 빠졌으면 첫 항목이다. 안내를 닫았거나 다른 탭을 보는 동안에는 자리를 찾지 않는다.
- 기록이 아니므로 `gameLogItems`의 항목에 넣지 않는다. 그래서 로그의 상한으로 빠지지 않고, 새 글의 수, 안 본 이야기, 자동 스크롤의 판정에 끼지 않는다. 글이 쌓이면 함께 위로 밀려 올라간다. 다른 탭에는 없다.
- `다시 보지 않기`를 누르면 바로 사라지고 초점은 로그의 스크롤 칸으로 간다. 바닥을 따라가던 중이면 바닥에 남는다. 올려 읽던 중이면 안내의 위쪽이 가려져 있을 때만 안내가 있던 자리가 스크롤 칸의 맨 위에 오고, 아니면 움직이지 않는다. 안내가 빠져 아래에 남은 내용이 모자라면 바닥에 맞춘다. 미연결이거나 글을 쓰는 중에도 닫을 수 있다.
- 닫은 것은 `localStorage`의 `muhan:firstSteps:dismissed:v1`에 `true`로 저장한다. 다른 값은 닫지 않은 것으로 본다. 저장소를 못 쓰면 새로 고칠 때까지만 닫혀 있다.

알려진 한계:

- 버튼에 초점을 둔 채 안내가 보이지 않을 만큼 내려가 Enter를 누르면, 안내가 닫히고 안내가 있던 자리로 올라간다.
- 재접속하면 새 방이 오기 전에 옛 기록의 마지막 방으로 자리를 정할 수 있다. 그 뒤에 글이 많이 쌓였거나 다른 방으로 들어오면 안내가 화면 밖에서 시작한다.

### 처음 생긴 일의 안내

아래의 일이 이 브라우저에서 처음 생기면, 다음에 할 일을 로그의 끝에 `도움` 줄 하나로 알린다. 글은 칠 명령을 적고, 입력줄 없이 시작하는 터치 배치에서는 누를 버튼을 적고 명령은 `입력`을 누른 뒤에 쓰게 한다. 원본에 없는 글이라 게임의 글이 쓰지 않는 분류 이름과 색으로 구분한다. 색은 [`DESIGN.md`](../../DESIGN.md)의 "로그 한 줄"이 기준이다.

| 종류 | 처음 생긴 때 | 글 | 함께 보이는 탭 |
|---|---|---|---|
| `fight` | `combat:attacked`에서 몬스터가 죽지 않았다. 또는 `combat:round`에서 내가 맞는 쪽이고(`received`가 있음) 나와 몬스터가 모두 살아 있다 | 위험하면 '도망'을 치거나 '도망' 버튼을 누르세요 | 전투 |
| `tell` | `chat:told` | '고마워요 대답'처럼 할 말 뒤에 '대답'을 쓰면 답장이 갑니다 | 대화 |
| `mail` | `mail:waiting` | 우체국에 가서 '편지받기'를 치면 읽을 수 있습니다 | 없음 |
| `item` | `item:got` | 가진 물건은 '소지품'으로 봅니다. 옷은 '입어', 무기는 '무장'을 물건 이름 뒤에 쓰세요 | 없음 |
| `train` | `character:stats`에서 레벨이 100보다 낮고 경험치가 `neededExp(level)` 이상이다 | 경험치가 찼습니다. 직업에 맞는 수련장에서 '수련'을 치면 레벨이 오릅니다. 돈이 듭니다 | 없음 |

터치 배치의 글. 처음 생긴 때와 함께 보이는 탭은 위와 같다.

| 종류 | 글 |
|---|---|
| `fight` | 위험하면 '도망' 버튼을 누르세요 |
| `tell` | '입력'을 누르고 '고마워요 대답'처럼 할 말 뒤에 '대답'을 쓰면 답장이 갑니다 |
| `mail` | 우체국에 가서 '편지받기' 버튼을 누르면 읽을 수 있습니다 |
| `item` | 가진 물건은 '메뉴'의 '소지품'에 있습니다. 물건 옆의 '입어'나 '무장'을 누르면 장비를 씁니다 |
| `train` | 경험치가 찼습니다. 직업에 맞는 수련장에서 '수련' 버튼을 누르면 레벨이 오릅니다. 돈이 듭니다 |

- 글은 안내를 남길 때 터치 배치인지로 고른다. 남긴 글은 기록이라 뒤에 배치가 바뀌어도 그대로이고, 배치가 바뀌었다고 안내를 새로 남기지도 않는다. 보인 종류는 두 배치가 함께 쓴다.
- 모든 안내는 `전체` 탭에 보이고, 표의 탭에도 함께 보인다. 일에 제 줄이 있으면 그 뒤에 온다. `character:stats`는 제 줄이 없다.
- 글에 적은 명령과 버튼의 이름은 누르는 버튼이 아니다. 테스트가 명령이 모두 아는 명령인지 본다. 터치 배치의 글에서는 작은따옴표 안의 말을 버튼의 이름(`도망`, `입력`, `메뉴`, `소지품`, `입어`, `무장`, `수련`, `편지받기`)과 명령으로 나눠 적어 두고, 빠지거나 남는 말이 없는지와 그 버튼이 터치 배치에 실제로 있는지 본다.
- 명령 줄, 알림 줄과 같은 기록(`commands`)이라 번호와 상한이 같다. 새 글의 수에는 알림처럼 세고, 채널 표시로 거르지 않는다.
- 이벤트가 그려진 뒤 `useFirstTimeTips`의 effect가 새로 온 것만 한 번씩 판정한다. 판정한 자리는 `seq`로 기억하므로, 상한으로 앞이 빠지거나 재접속해도 지난 이벤트를 다시 보지 않는다. 한 번에 여러 이벤트가 와도 종류마다 한 줄이다.
- 채널 표시에서 `이야기`를 끈 동안 온 이야기는 세지 않는다. 켠 뒤에 온 이야기에서 안내가 나온다.
- 보인 종류는 `localStorage`의 `muhan:firstTimeTips:seen:v1`에 JSON 배열(예: `["fight","mail"]`)로 저장한다. 모르는 종류는 버리고, 값이 깨졌으면 아무것도 보이지 않은 것으로 본다. 저장할 때는 저장소의 지금 값과 합친다. 저장소를 못 쓰면 새로 고칠 때까지만 기억한다.
- 저장소는 시작할 때 읽고, 그 뒤에는 새로 생긴 종류가 있을 때만 다시 읽어 이 창의 기억과 합친다. 다른 창이 이미 보인 종류는 남기지 않는다.
- 처음 들어온 사람의 안내를 닫았는지와 상관없다.

알려진 한계:

- 두 창에 같은 이벤트가 거의 함께 오면 두 창이 모두 같은 안내를 남길 수 있다. 저장소를 잠그지 않는다.
- 터치 배치에서 입력줄을 연 동안에는 `도망`, `메뉴`, `수련`, `편지받기` 버튼이 없다. 그때 나온 안내가 적은 버튼은 입력줄을 닫아야 보인다. `입력`도 없지만 쓸 입력줄이 이미 있다. 한 줄씩 받는 대화 중에도 `입력`은 없다.
- 폭 320px, 높이 640px의 `더 크게`에서는 긴 안내가 로그의 칸보다 높아 스크롤해서 읽는다.

### 설정 버튼

`설정` 버튼은 설정의 표를 연다. 게임 화면에만 있고 한 번에 하나만 그린다. 넓은 화면은 머리글의 연결 상태 옆이고, 좁은 화면은 `설정` 패널의 `캐릭터 설정`이다.

- 누르면 `설정`을 친 것과 같다. 입력줄에 쓰던 글은 지우지 않는다. 표가 전체 탭에만 있으므로 로그를 `전체` 탭으로 바꾸고 바닥으로 내린다.
- `캐릭터 설정`은 먼저 `설정` 패널을 닫는다.
- 미연결이거나 글쓰기 중이면 못 쓴다. 이어서 누른 클릭과 되풀이되는 Enter는 보내지 않는다.
- 초점이 있는 채로 폭이 바뀌면 다음 절의 표대로 옮긴다. 못 쓰게 된 뒤에는 옮기지 않는다.

### 좁은 화면의 메뉴와 설정 패널

폭이 1080px 이하인 게임 화면에서는 가끔 쓰는 버튼을 출구 줄 끝의 `메뉴`에 모은다. 모양과 자리의 기준은 [`DESIGN.md`](../../DESIGN.md)의 "모바일"이다.

| 버튼 | 누르면 | 못 쓰는 때 |
|---|---|---|
| `지도` | 지역 지도를 연다([`region-map.md`](region-map.md)) | 미연결 |
| `소지품` | `나` 패널을 연다 | 없음 |
| `방` | 방 패널을 연다 | 없음 |
| `주문` | 주문 서랍을 여닫는다 | 배운 주문의 목록을 모르거나 비었을 때, 한 줄 대화 중 |
| `도움말` | `도움말`을 친 것과 같다. 로그를 `전체` 탭의 바닥으로 옮기고 입력줄의 글은 지우지 않는다 | 미연결, 한 줄 대화 중 |
| `설정` | `설정` 패널을 연다 | 없음 |

**메뉴**

- `메뉴`는 `aria-expanded`를 가진 버튼이다. 열린 동안 이름이 `닫기`이고, 그동안만 `aria-controls`로 묶음을 가리킨다. 묶음은 `role="group"`, 이름 `메뉴`다. Tab은 엄지에 가까운 `지도`부터 `설정`까지 간다.
- 묶음은 로그 위에 겹쳐 떠 로그의 크기와 스크롤을 바꾸지 않는다. 자리는 그릴 때마다와 창의 크기가 바뀔 때 잰다. 연 채로 입력 영역을 스크롤하면 따라가지 않는다.
- 열어도 초점은 `메뉴`에 있다. 버튼을 고르면 초점을 `메뉴`로 옮기고, 닫고, 일을 한다. 초점이 있던 버튼을 못 쓰게 되어도 `메뉴`로 옮긴다.
- `닫기`나 바깥을 누르거나, 버튼을 고르거나, Esc를 누르거나, 초점이 벗어나면 닫힌다. 글쓰기 칸이나 지도가 열리거나 화면이 넓어져도 닫힌다. 창이 초점을 잃은 것으로는 닫히지 않는다. 못 쓰는 버튼이나 버튼 사이를 눌러도 닫히지 않는다.
- 바깥을 누른 것은 막지 않아 누른 자리에도 그대로 간다. Esc는 메뉴만 닫고 입력줄의 글을 남긴다.
- 방 패널을 연 동안에는 출구 줄과 함께 `메뉴`도 감춰진다. 지도는 방 패널의 `지도` 버튼으로 연다. 글쓰기 칸이 열렸거나 지도가 화면 전체를 덮은 동안에는 `메뉴`를 못 쓴다.

**방 패널을 여는 길** — `메뉴`의 `방`과, 터치 배치의 추천 줄에 있는 `더 보기` 둘이다. 여닫는 규칙과 초점은 같다.

- `더 보기`로 열면 패널이 누른 자리를 덮는다. 누른 때부터 700ms 안에 마우스나 손가락으로 누른 것은 `닫기`까지 모두 버리고, 버린 누름부터 다시 잰다(§터치 화면의 입력줄 여닫기의 두드리던 손가락). 키보드와 보조 기술로 누른 것과 Esc는 막지 않는다.
- `메뉴`로 연 패널의 첫 누름은 바로 나간다. `더 보기`로 열었다가 닫고 `메뉴`로 다시 열어도 같다. 다만 패널 안에서 버튼을 눌러 보낸 뒤 700ms 안에 닫았다 열면, 그 자리로 온 다른 일의 버튼은 막는다(§터치 화면의 입력줄 여닫기의 두드리던 손가락).

**설정 패널** — `role="group"`, 이름 `설정`이다. 여닫는 규칙은 `나`, 방 패널과 같고 한 번에 하나만 연다.

- 위에서부터 `캐릭터 설정`(§설정 버튼), `채널 표시`, `글자 크기`, `이야기가 오면 소리 내기`, 터치 배치에서만 `자주 쓰는 명령`, `로그아웃`이다. `캐릭터 설정`을 뺀 나머지는 미연결이어도 쓸 수 있다.
- `자주 쓰는 명령`은 넣은 명령의 목록과 `최근에 쓴 명령`의 목록이다. 넣은 명령은 넣은 차례이고 행마다 `빼기`가, 최근에 쓴 명령은 최근 것부터이고 행마다 `넣기`가 있다. 접근 이름은 `모두 주워 넣기`처럼 글을 함께 읽는다. 후보의 조건은 §추천의 자주 쓰는 명령에 있다.
- 비었으면 각각 `아래에서 골라 넣으면 버튼으로 나옵니다`, `명령을 한 번 쓰면 여기서 고를 수 있습니다`를 보인다. 다섯 개가 차면 `넣기`를 모두 못 쓰고 `다섯 개까지 넣을 수 있습니다`를 보인다.
- `넣기`는 목록의 끝에 더한다. 차례를 바꾸는 조작은 없고, 빼고 다시 넣으면 끝으로 간다. 누른 버튼이 사라지거나 못 쓰게 되면 초점은 패널로 간다.
- `넣기`나 `빼기`를 누르면 다른 행이 그 자리로 온다. 이어 두드린 누름은 막는다(§터치 화면의 입력줄 여닫기의 두드리던 손가락).
- `캐릭터 설정`과 `로그아웃`은 패널을 닫고 제 일을 한다. 로그아웃을 받지 않는 구성이면 `로그아웃`을 그리지 않는다.
- 이 두 버튼이나 서랍의 `닫기`를 더블클릭하면, 둘째 클릭이 그 자리에 드러난 로그의 버튼을 누르지 않게 막는다. 휴대폰의 연속 탭은 탭마다 `event.detail`이 1일 수 있어 막지 못한다.

**초점** — 세 패널 모두 닫으면 `메뉴`로 간다. `더 보기`로 연 방 패널도 같다. 폭이 바뀌면 사라지는 쪽의 초점을 다음으로 옮긴다.

| 초점이 있던 곳 | 바뀐 뒤 |
|---|---|
| 좁은 화면의 `메뉴`와 묶음 | 방 패널의 `지도`. 못 쓰면 방 패널 |
| 좁은 화면의 `설정` 패널 | 머리글의 `설정`. 못 쓰면 `로그아웃`, 그것도 없으면 `나` 패널 |
| 넓은 화면의 두 옆 패널, 머리글의 `설정`과 `로그아웃`, `추가 입력` | `메뉴`. 글쓰기 칸이 열려 있으면 글 칸 |

넓은 화면에서 펼친 `추가 입력`은 좁아졌다가 다시 넓어지면 접힌 채다. 그 안에서 고른 값은 남는다.

### 연결 아이콘

폭이 1080px 이하이면 모든 단계의 머리글에서 연결 상태를 `ConnectionPlug` 하나로 보인다. 모양과 색의 기준은 [`DESIGN.md`](../../DESIGN.md)의 "모바일"이다.

| 상태 | 버튼의 이름 | 짧게 누름 | 1초 누름 |
|---|---|---|---|
| `ready` | `연결됨, 길게 눌러 끊기` | 안내 칸을 여닫는다 | 끊는다 |
| `connecting`, `connected`, `negotiating` | `연결 중, 길게 눌러 끊기` | 안내 칸을 여닫는다 | 끊는다 |
| `disconnected` | `끊김, 눌러서 다시 연결` | 다시 연결한다 | 떼면 다시 연결한다 |

- 끊기는 `WsClient.disconnect()`를 부른다. 스스로 끊은 뒤에도 자동으로 다시 연결하지 않는다.
- 떼기, 버튼 밖으로 벗어남, 포인터 취소, 창이 초점을 잃음, 문서가 가려짐, 연결 상태가 바뀜에서 길게 누르기를 취소한다. 연결 중의 세 값은 한 상태로 보아 그 사이의 변화로는 취소하지 않는다.
- 창이 초점을 잃거나 문서가 가려져 취소된 누름은 어느 상태에서든 손을 떼도 아무 일도 하지 않는다.
- 누르기 시작한 때와 상태가 달라졌으면 뒤따르는 click을 버린다. 다 차서 끊긴 뒤나 누르는 사이 서버가 끊은 뒤에 손을 떼도 다시 연결되지 않는다. 키보드의 click은 버리지 않는다.
- 휴대폰은 길게 누른 터치에 click을 내지 않을 수 있어, 0.3초 이상 누른 것은 뗄 때 바로 처리하고 뒤따르는 click을 버린다.
- 더블클릭은 한 번으로 본다.
- 안내 칸에는 `길게 누르면 끊깁니다`(연결 중이면 앞에 `연결하는 중입니다.`)와 `끊기` 버튼이 있다. 글은 스크린 리더에 바로 알리고 초점은 아이콘에 남는다. `끊기`를 누르면 끊고 초점을 아이콘으로 돌린다. 아이콘을 다시 짧게 누름, 칸 밖을 누름, Esc, 초점이 벗어남, 연결 상태가 바뀜에서 닫는다.
- 체력과 도력은 끊긴 때부터 새 `character:stats`를 받을 때까지 흐리다(스냅샷의 `statsStale`). 다시 연결된 것만으로는 돌아오지 않는다.

### 글자 크기

`글자 크기`에서 `보통`, `크게`, `더 크게`를 고른다. 넓은 화면은 `추가 입력`, 좁은 화면은 `설정` 패널에 있다. 이 브라우저의 표시 설정이라 서버로 보내지 않는다.

- 고르면 `<html>`의 `data-text-size`가 `large`나 `larger`가 되고, `styles/tokens.css`가 글자 변수 다섯 개만 덮어쓴다. `보통`은 속성이 없다. 단계별 값은 [`DESIGN.md`](../../DESIGN.md)의 "글자 크기"에 있다.
- `localStorage`의 `muhan:textSize:v1`에 `normal`, `large`, `larger` 가운데 하나를 저장한다. 저장소를 못 쓰거나 모르는 값이면 `보통`으로 시작한다. 저장하지 못한 크기는 새로 고칠 때까지만 남는다.
- 속성은 첫 화면을 그리기 전에 단다. 접속 화면도 같은 크기다. 연결이 끊겨도 고를 수 있다.
- 로그가 바닥을 따라가던 중이면 크기를 바꿔도 바닥에 남는다.
- 글자가 들어가지 않는 곳만 배치가 바뀐다. 새 글 버튼은 탭 아래로, 글쓰기 칸의 두 버튼은 안내 아래로 내려가고(빠듯한 화면에서는 안내를 감춘다. §글쓰기 칸), 메뉴의 버튼은 모두 함께 넓어진다. 글 목록의 제목 칸은 세 글자를 지킨다.
- 오류 배너의 안내와 문구는 서로 다른 `<p>`지만 한 글처럼 이어 흐르고, `닫기`를 뺀 폭을 함께 쓴다. 낱말 가운데서는 줄을 바꾸지 않고, 문구 안의 줄바꿈은 그대로 보인다. 넓은 화면의 짧은 오류는 한 줄이다.

### 오류 배너와 안내

어떤 코드를 어느 화면에 어떤 모양으로 보이는지는 [`session-entry.md`](session-entry.md#에러-표면화)가 기준이다.

- 놓인 칸의 위쪽 끝에 폭을 맞춰 겹친다. 문서의 흐름 밖이라 뜨고 사라져도 다른 요소의 자리와 크기는 그대로다. 새 글의 수, 초점, 자동 스크롤도 바뀌지 않는다.
- 게임에서는 로그의 스크롤 칸이다. 탭 줄을 가리지 않고 로그의 가장 오래된 윗부분을 가린다. 넓은 화면에서 지도를 열었으면 제목 줄과 조작 줄 아래의 내용이고, 진입 화면에서는 머리글 아래의 본문이다.
- 높이는 놓인 칸을 넘지 않는다. 넘치는 문구는 안에서 스크롤하고 `닫기`는 스크롤해도 남는다. 로그아웃 실패와 함께 뜨면 아래의 오류를 먼저 줄이고, 저마다 `닫기`의 높이는 남긴다. 그것도 모자란 칸은 반씩 나눈다.
- 폭 1080px 이하이거나 높이 600px 이하인 화면에서는 탭 줄과 로그를 합친 높이를 110px 아래로 줄이지 않는다. 자리가 모자라면 입력 영역이 줄어들어 안에서 스크롤한다. 그래서 넓고 낮은 창에서 글을 쓰는 동안에도 배너를 닫을 수 있다.
- 휴대폰 키보드가 올라온 화면처럼 로그가 낮으면 배너가 보이는 로그를 다 덮을 수 있다. 닫으면 보인다.
- `닫기`로 초점을 가진 버튼이 사라져도 초점을 따로 옮기지 않는다.
- 높이가 600px쯤보다 낮은 휴대폰에서 `나`나 `방` 패널을 열고 있으면 패널이 배너를 덮을 수 있다. 패널을 닫으면 보인다. 그사이 지워진 일시 오류는 로그의 `전체` 탭에서 읽는다.
- 배너가 뜬 채 넓은 화면에서 지도를 열거나 닫으면 배너가 자리를 옮기며 새로 그려져, 스크린 리더가 같은 글을 다시 읽을 수 있다.

### 이야기 소리

`추가 입력`(좁은 화면은 `설정` 패널)의 `이야기가 오면 소리 내기`를 켜면, 안 보는 사이에 나에게 온 이야기에 짧은 소리가 난다. 기본은 끔이다. 이 브라우저의 설정이라 서버로 보내지 않는다.

- 안 본 이야기에 새로 더해질 때 난다. 보는 중에 온 이야기, 내가 보낸 이야기, 다른 채널의 말, 이야기 채널을 끈 동안 온 이야기, 로그가 마운트될 때 이미 있던 이야기에는 나지 않는다.
- 마지막으로 낸 때부터 5초 안에 온 이야기에는 나지 않는다. 미뤄 두었다가 내지도 않는다.
- 소리는 두 음이고 모두 0.3초다. 가장 큰 음량은 0.15다.
- 켜면 어떤 소리인지 바로 한 번 들려준다. 이 소리는 5초 제한과 무관하다. 브라우저가 1초 안에 소리를 풀어 주지 않거나 그사이에 끄면 버린다.
- 브라우저는 사람이 조작하기 전에는 소리를 막는다. 켜져 있는 동안 누름과 키마다 막혀 있는지 보고 풀어 달라고 한다. 막혀 있던 동안 온 이야기의 소리는 풀린 뒤에도 나지 않는다.
- `AudioContext`는 켜진 상태에서 처음 필요할 때 하나만 만들어 계속 쓴다. 끈 뒤에도 닫지 않는다. API가 없거나 만들고 내는 중에 오류가 나면 조용히 넘어간다.
- `localStorage`의 `muhan:tellSound:v1`에 `on`이나 `off`를 저장한다. 저장소를 못 쓰거나 모르는 값이면 끔으로 시작한다. 저장하지 못한 값은 새로 고칠 때까지만 남는다. 연결이 끊겨도 바꿀 수 있다.

### 글쓰기 칸

편지와 게시글은 명령 입력란의 자리에 열리는 여러 줄 칸에서 쓴다. 모양의 기준은 [`DESIGN.md`](../../DESIGN.md)의 "글쓰기 칸"이고, 여닫는 상태는 [`mail.md`](mail.md) §composer 계약이 맡는다. 대장간, 직업전환, 투표, 패거리는 입력란에서 한 줄씩 받고 아래의 규칙이 걸리지 않는다.

**글을 줄로 나누기** — 아래 순서로 초안 하나를 만든다. 보이는 줄 수, 보낼 수 있는지의 판정, 버튼과 Enter로 보내는 줄이 모두 이 결과다. 1은 `withoutEndMark`가, 나머지는 `draftLines`가 맡는다.

1. 마지막 줄(마지막 줄바꿈 뒤의 글)이 `.` 하나면 끝내는 표시로 보고 그 줄만 한 번 뺀다. `..`, 앞뒤에 공백이 있는 `.`, 뒤에 줄바꿈이나 다른 글이 있는 `.`은 본문이다.
2. 줄바꿈으로 나누고 줄마다 본문 금지 문자를 지운다. 탭도 지워진다.
3. 바이트 상한(편지 79, 게시글 255)을 넘는 줄은 글자 경계에서 다음 줄로 나눈다. 낱말의 경계는 따지지 않는다. 이모지처럼 묶인 글자는 가르지 않고, 묶음 하나가 상한보다 길 때만 코드 포인트로 가른다.
4. 끝의 빈 줄은 뺀다. 처음과 가운데의 빈 줄, 줄 앞뒤의 공백은 남긴다.

**보내기** — 아래의 때에는 보내는 버튼을 못 쓴다. 글을 쓰기 시작한 뒤면 까닭을 안내 자리(빠듯한 화면에서는 칸의 제목 자리)에 보이고, 여럿이면 위의 것을 보인다. 상한을 넘은 글을 막거나 지우지는 않는다.

| 때 | 까닭 |
|---|---|
| 줄 수가 상한을 넘음 | `40줄까지 쓸 수 있습니다.` / `100줄까지 쓸 수 있습니다.` |
| 제목이 40바이트를 넘음 | `제목은 한글로 20자까지 쓸 수 있습니다.` |
| 제목이 빔(금지 문자와 공백뿐인 것 포함) | `제목을 써야 합니다.` |
| 글이 빔 | `내용을 써야 합니다.` |

- 미연결이면 버튼으로도 `.`으로도 보내지 않는다.
- 글의 마지막 줄이 `.` 하나일 때 그 끝에 줄바꿈 하나가 더해지면 보낸다. 보낼 수 없는 글이면 칸의 글은 `.`까지 그대로 두고 까닭을 보인다. 고친 뒤 Enter를 다시 치거나 버튼을 누르면 `.` 줄 없이 나간다.
- 게시글은 마지막 줄이 `!!` 하나일 때 같은 방법으로 그만둔다. 버튼으로 보내면 `!!`는 본문이다. 편지의 `!!`는 늘 본문이다.
- 끝내는 것은 키가 아니라 글의 변화로 가린다. 한글 조합을 끝내는 Enter로는 보내지 않고, Enter 키를 알리지 않는 휴대폰 키보드에서도 된다. 붙여 넣거나(인용으로 붙여 넣기 포함) 끌어다 놓거나 되붙인(`insertFromYank`) 줄바꿈과, 실행 취소나 다시 실행으로 되살아난 줄바꿈은 끝내지 않는다.

**그만두기** — `그만두기`를 누르면 다시 묻지 않고 글을 버리며, 로그에 `편지 쓰기를 그만두었습니다.`나 `게시물 작성을 취소합니다.`를 `알림` 줄로 남긴다. Esc로는 그만두지 않는다.

**쓰는 동안의 화면**

- 옆 패널, 넓은 화면의 `추가 입력`, `메뉴`가 든 좁은 화면의 출구 줄은 `inert`다. 좁은 화면의 열린 패널은 닫는다. 추천 줄의 `주문` 버튼과 주문 서랍은 감춘다. 로그와 탭, 연결 상태, 오류 배너, `도망`은 그대로 쓴다.
- 칸이 열리면 편지는 글 칸에, 게시글은 제목 칸에 초점을 둔다. 제목 칸에서 Enter를 누르면 글 칸으로 간다.
- 입력줄에 치던 글은 칸을 닫으면 돌아온다. 닫히면 입력줄에 초점을 두되, 좁은 화면에서 손가락으로 버튼을 눌러 닫았으면 옮기지 않는다. 터치 배치에서는 손가락으로 닫아도 `입력`에 둔다.
- 칸을 닫은 Enter를 누르고 있거나 이어서 클릭해도 돌아온 입력줄의 글은 나가지 않는다.
- 오류 배너는 로그 위에 겹쳐 글쓰기 칸의 자리를 줄이지 않는다(§오류 배너와 안내).
- 입력 영역이 스크롤하는 화면(폭 1080px 이하이거나 높이 600px 이하)에서는 치고 있는 줄이 아래에 남는 버튼 줄 뒤에 가리지 않게 스크롤한다.
- 폭 1080px 이하이고 높이 600px 이하인 화면에서는 글쓰기 칸과 상관없이 `재접속됨` 줄을 숨긴다. 화면이 다시 커지면 보인다.
- 폭 600px 미만이고 높이 600px 이하이면서, 폭이 380px 이하이거나 글자 크기가 `보통`보다 크면 빠듯한 화면이다. CSS가 가르고, 칸을 격자로 바꾼다. 높이 450px에서 폭 320px부터 모든 글자 크기로 쓰고 있는 한 줄이 `도망`과 버튼에 가리지 않는다.
  - 마침표 안내를 화면에서 감추고 스크린 리더에는 남긴다. 아래에는 두 버튼만 한 줄로 붙는다.
  - 까닭은 칸의 제목 대신 그 자리에 보이고, 줄 수는 오른쪽에 그대로 있다. 감춘 제목은 높이를 차지하지 않고 칸의 이름으로는 남는다. 까닭이 없어지면 돌아온다. 까닭이 한 줄이면 두 버튼은 움직이지 않는다.
  - 자리가 모자라면 영역이 스크롤한다. 글 칸이 초점을 받을 때와, 초점을 가진 채 까닭이 바뀌거나 영역의 크기가 바뀔 때(화면 키보드가 올라올 때) 글 칸이 버튼 뒤에 걸치지 않게 스크롤한다. 제목 칸을 쓰는 동안에는 하지 않는다.
- 글의 끝에 커서를 두고 끝줄을 보며 쓰는 동안 글 칸이 낮아지면(머리글이 두 줄이 되거나 키보드가 올라올 때) 끝줄까지 내린다. 가운데를 고치거나 글을 골랐거나 위로 올려 읽는 동안에는 그대로 둔다.
- 칸은 제목으로 이름을 갖는 `<section>`이다. 줄 수는 바뀔 때마다 읽지 않고, 보낼 수 없는 까닭은 `role="status"`로 읽는다.

알려진 한계:

- 보낸 뒤 서버가 거부했거나 쓰는 중에 연결이 끊기면 글을 되살리지 않는다(#62).
- 마지막 줄의 `.` 하나는 본문으로 보낼 수 없다. 마침표가 필요하면 앞 줄에 붙여 쓴다.
- `.` 옆에 보이지 않는 금지 문자가 붙은 줄은 끝내는 표시로 보지 않는다. 금지 문자만 지워져 `.`이 본문으로 나간다.
- 바뀐 까닭(`inputType`)을 알리지 않는 브라우저에서는 `.` 뒤에 줄바꿈 하나만 붙여 넣어도 친 Enter와 가리지 못해 글이 나간다. 되붙이기(macOS의 Ctrl+Y)는 `insertFromYank`로 알리면 붙여 넣기처럼 치지 않은 줄바꿈으로 보고, 다른 까닭으로 알리는 브라우저에서는 가리지 못한다.
- 높이가 450px보다 낮은 세로 화면에서는 글 한 줄이 다 보이지 않을 수 있다. 영역을 스크롤해서 본다.
- 폭 1080px과 높이 600px을 모두 넘는 창에서 연 칸은 창을 줄여도 영역의 크기를 지켜보지 않는다. 까닭이 바뀌거나 글 칸이 다시 초점을 받을 때만 스크롤한다.

### 이름 뒤 조사

화면 문구에서 캐릭터·몬스터·아이템 이름과 그 목록 뒤에 오는 조사는 앞말의 받침으로 고른다. 원본이 `%j`로 고르던 자리와 한쪽으로 고정한 자리(`%M이`)를 가리지 않는다.

- **함수**: `packages/shared/src/naming/josa.ts`의 `withJosa(word, pair)`는 앞말에 조사를 붙이고, `josaFor(word, pair)`는 조사만 준다. 클라이언트는 `shared/naming`에서, 서버는 `shared`에서 가져온다. `pair`는 `은/는`·`이/가`·`을/를`·`과/와`·`으로/로`·`이라면/라면` 여섯 가지다.
- **받침을 볼 글자**: 끝의 공백·문장부호·기호를 건너뛴다. `)`로 끝나고 짝 `(` 앞에 글자나 숫자가 있으면 괄호 묶음을 건너뛰고, 없으면 `)`만 건너뛴다. 남은 끝 글자가 한글 음절이면 받침을 보고, 영문·숫자·자모·한자이거나 글자가 없으면 받침이 없는 것으로 본다. 앞말 자체는 바꾸지 않는다. 예: `무적 칼(+15)이`, `기쁨 -초류향-을`, `hill giant가`.
- **목록**은 이어 붙인 문자열의 끝, 곧 마지막 항목으로 고른다(`단검, 방패를`). 같은 이름을 묶었으면 `개`를 본다(`단검 2개를`). 가려진 이름은 `누군가가`가 된다.
- **고정하는 자리**: `님`, 대명사(`그`·`그녀`), `<N>냥`, 경험치 숫자, 고정 낱말 뒤는 문구에 적은 조사를 그대로 쓴다.
- **표기**: 기준 문서와 주석의 `<이름>이/가`, `{I}을/를` 같은 틀은 둘 중 받침에 맞는 하나가 나온다는 뜻이다.

원본(`io.c`의 `print`, `command1.c`의 `under_han`)과 다른 점은 셋이다.

| 항목 | 원본 | 포트 | 까닭 |
|---|---|---|---|
| ㄹ 받침 뒤 `으로/로` | `칼으로` | `칼로` | 맞춤법을 따른다 |
| 문장부호로 끝나는 이름 | 받침 없음 | 부호 앞 글자의 받침 | `-초류향-` 같은 이름을 읽는 소리에 맞춘다 |
| 고정 조사 | `나래이` | `나래가` | 한 화면에서 `나래가`와 `나래이`가 섞이지 않게 한다 |

### G4 — 로컬 Docker 검증

`docker compose up`이 `mongo`(healthcheck 통과 대기) 뒤에 `server`를 시작한다. 서버 컨테이너는 `MONGODB_URI=mongodb://mongo:27017`(외부 Atlas 비의존), `WS_ALLOWED_ORIGINS=http://localhost:5173`, `DEV_LOGIN_ENABLED=true` + 시드 값을 env로 받는다.

dev 로그인으로 부팅한 서버는 `buildApp`·listen 전에 시드 캐릭터 `dev-char-1`을 `characters` 컬렉션에 보장한다. 그래야 인메모리 인증 목록(`DEV_SEED_CHARACTER`)과 hydrate 소스(DB)가 같은 캐릭터를 본다. 순서는 dev 어댑터 조립(쿠키·계정 ID 검증) → 시드 → `buildApp`이라, 설정이 잘못되면 시드를 쓰기 전에 부팅이 멈춘다. 부팅 시 DB 상태별 결과는 다음과 같다.

| 부팅 시 `dev-char-1` | 결과 |
|---|---|
| 없음 | 삽입, `inserted` 로그 |
| 시드 계정 소유, 정규화한 `status`가 `active`(필드가 없는 옛 문서 포함) | 바꾸지 않음, `kept` 로그. 쌓인 진행 상태를 보존한다 |
| 다른 계정 소유 | 부팅 실패. 오류에 문서 id, 기대·실제 `accountId`, 해결 방법(문서 삭제 또는 `DEV_SEED_ACCOUNT_ID` 수정)을 담는다 |
| `status: 'deleted'` | 부팅 실패. 되살리지 않고 해결 방법(문서 삭제)을 담는다 |
| 다른 `_id`가 시드 이름을 가짐 | `name` unique 인덱스의 E11000을 전파해 부팅 실패 |

정합 실패 메시지는 `dev 시드 캐릭터 정합 실패:`로 시작한다. `assembleSessionAuth`는 `getConfig()`와 같은 `NODE_ENV`(development·test) 조건을 직접 확인해, 다른 경로로 만든 config로도 dev 경로가 열리지 않게 한다.

Playwright e2e(`e2e/transport.spec.ts`)는 호스트에서 실행하며 compose(server+mongo)를 SUT로 삼는다 — `playwright.config.ts`의 `webServer`는 호스트 Vite(5173)만 실행하고, compose 스택은 caller가 `docker compose up -d --build`로 미리 띄운다. compose는 서버 listen을 기다리지 않으므로 README 절차의 2단계가 `/health`를 폴링해(전체 기한 60초, 요청마다 `--max-time 2`) `status`가 `ok`가 된 뒤에만 `pnpm --filter client e2e`를 실행한다. 시드가 listen 전에 끝나므로 `/health`가 `ok`라는 것은 시드도 끝났다는 뜻이다. 대기는 서브셸 안에서 돌아, 시간 초과(실제 최대 약 63초) 시 사용자의 셸을 닫지 않고 종료 코드 1로 끝나며 e2e는 실행되지 않는다. 각 테스트는 `beforeEach`에서 `/dev/login`으로 쿠키를 먼저 심은 뒤 앱을 로드하고(순서가 바뀌면 쿠키 없는 upgrade가 401이 난다), 캐릭터 목록이 도착하면 시드 캐릭터의 '선택' 버튼을 눌러(autoSelect 스텁 제거 후 진입은 사용자 조작 기반 — [`session-entry.md`](session-entry.md)) `연결 상태`의 `data-status`가 `ready`에 도달함(G1+G2)과 로그(`기록`)에 `"<에코 텍스트>": 이런 명령어는 없네요.`가 나타남(G3), 명령 입력란에 `사과 버려`를 넣으면 `item:drop{target:'사과'}`가 나가 아이템 없는 시드 캐릭터에 대한 서버 거부 문구 "당신은 그런것을 갖고 있지 않습니다."가 로그에 보임(G4, #264)을 web-first assertion(자동 재시도, 고정 sleep 없음)으로 단언한다.

`resetStack()`을 쓰는 스펙(위 `e2e/stackReset.ts` 줄의 목록)은 위 절차와 달리 스택을 스스로 초기화한다. 호스트에 docker CLI가 있어야 하며, `test.beforeAll`이 `stackReset.ts`의 `resetStack()`을 불러 `docker compose -f <저장소 루트>/docker-compose.yml up -d --force-recreate --renew-anon-volumes --wait mongo server`를 `execFileSync`에 인자 배열로 실행한다(셸을 거치지 않는다). `--force-recreate`가 서버의 메모리 월드(방 몬스터·바닥 아이템)를 부팅 상태로 되돌리고, `--renew-anon-volumes`가 mongo 익명 볼륨을 새로 만들어 시드 캐릭터의 저장 위치를 지운다. 그래서 최초·반복·재시도 모두 각 스펙에서 처음 도는 테스트는 시작 방 1번의 같은 출발 상태에서 돌고, **dev 스택의 DB가 이때 초기화된다**. server 서비스에는 healthcheck가 없어 컨테이너 시작까지만 보장되므로, 이어서 `http://localhost:3000/dev/login`이 200을 줄 때까지 폴링한다(요청별 2초, 전체 60초, 간격 500ms). `up`에 `--build`가 없으므로 소스를 바꿨다면 먼저 `docker compose up -d --build`로 이미지를 새로 만들어야 하고, 다른 체크아웃의 스택이 3000·27017 포트를 쥐고 있으면 `up`이 실패한다. 경로 통과 가능성(닫힌 문·0~23시 시간 게이트)과 `생쥐`에 `MUNKIL`·`MGUARD`·`MAGGRE`가 없다는 점은 서버 단위 테스트 `packages/server/src/world/e2eAttackRoute.test.ts`가 같은 월드 데이터로 고정한다.

compose는 선택적 `test` profile로 `docker compose --profile test run --rm test`가 `shared`·`client`·`server`(mongodb-memory-server 통합 테스트 제외) 유닛 스위트를 클린 컨테이너에서 실행하는 도커 재현 경로를 제공한다. 기본 `up`에는 포함되지 않으며, 커버리지 게이트는 호스트/CI가 담당한다.

### e2e CI 실행

`.github/workflows/ci.yml`의 `e2e` job이 위 로컬 절차를 push·PR마다 실행한다. `verify` job과 `needs` 없이 병렬로 돌고, 트리거(`develop`·`main` push와 모든 `pull_request`)와 `permissions: contents: read`를 `verify`와 공유하며 경로 필터·`concurrency`는 두지 않는다. 스텝은 다음 순서다.

1. Checkout → 2a Setup pnpm(`packageManager` 단일 출처) → 2b Setup Node 24 → 3 `pnpm install --frozen-lockfile` → 4 `playwright install --with-deps chromium`
5. Start stack — 저장소 루트에서 `docker compose up -d --build`. `set -o pipefail`과 `tee`로 출력을 `<runner.temp>/e2e-logs/stack-up.log`에 남긴다. 로그를 워크스페이스 밖에 두는 것은 `Dockerfile.dev`의 `COPY . .` 빌드 컨텍스트에 쓰는 중인 로그가 섞이지 않게 하기 위해서다. 루트에서 기본 프로젝트 이름으로 띄우므로 `attack.spec.ts`의 `resetStack()`(`-f <루트>/docker-compose.yml`)과 같은 compose 프로젝트·이미지를 쓴다.
6. Wait for server — README 2단계와 같은 `/health` 폴링(전체 60초, 요청마다 2초).
7. Run e2e — `pnpm --filter client e2e`. 러너가 `CI=true`를 설정하므로 재시도 1회(재시도에서 통과하면 `flaky`로 보고되고 job은 green), `globalTimeout` 18분(스텝 7 상한 21분보다 먼저 끊어 결과 출력·trace 기록 시간을 남긴다), `trace: 'retain-on-failure'`(실패한 각 시도의 trace 보존)가 적용된다. 로컬은 `globalTimeout` 0(무제한)과 `on-first-retry`를 유지한다.
8. Collect compose logs(`if: failure()`) — `docker compose ps -a`와 `docker compose logs --no-color --timestamps`를 `compose.log`에 남긴다. 컨테이너가 없거나 목록 조회가 실패하면 그 사유를, logs 명령의 종료 코드를 함께 적고, 스텝 자체는 항상 성공으로 끝난다.
9. Upload diagnostics(`if: failure()`) — `packages/client/test-results/`와 `<runner.temp>/e2e-logs/`를 `e2e-diagnostics-<run_attempt>` artifact로 올린다. 보존 7일, `if-no-files-found: warn`. 성공 런에서는 올리지 않는다.
10. Stop stack(`if: always()`, `continue-on-error: true`) — `docker compose down -v`. 정리 실패는 job 결과에 영향을 주지 않는다.

e2e는 turbo 태스크로 두지 않는다. 결과가 Docker 스택이라는 외부 상태에 달려 있어 turbo 캐시 적중이 회귀를 숨기고, 태스크로 두면 `verify-turbo-hash.mjs` 계약도 함께 늘어나기 때문이다. 브라우저·Docker 레이어 캐시도 두지 않는다 — 아래 실측상 e2e job이 `verify`보다 짧다.

실패 유형별 artifact는 다음과 같다. artifact 안에서는 두 업로드 경로의 공통 상위 기준으로 `_temp/e2e-logs/`와 `<repo>/<repo>/packages/client/test-results/`로 나뉜다.

| 실패 유형 | CI 결과 | artifact 내용 |
|---|---|---|
| 정상 통과(재시도 통과 포함) | green | 업로드 없음 |
| 테스트 본문 최종 실패(재시도 후에도 단언·조작 실패) | red | 실패한 각 시도의 trace(`test-results/**/trace.zip`, 재시도는 `-retry1` 디렉토리), `stack-up.log`, `compose.log` |
| 준비 스텝 실패 — Checkout·pnpm/Node 설정·install·브라우저 설치(스텝 1~4) | red | `compose.log`만 올라간다. Checkout 실패면 compose 파일이 없어 컨테이너 목록 조회 실패 사유(ps 종료 코드)가, 그 뒤 스텝 실패면 컨테이너 없음 사유가 수집 명령 종료 코드와 함께 기록된다. 원인은 job 로그에 남는다 |
| 컨테이너 생성 전 실패 — 이미지 빌드·`up` 실패 | red | `stack-up.log`(실패 원인 메시지 포함). `compose.log`에는 컨테이너 로그가 없다는 사유와 수집 명령 종료 코드 |
| trace 미생성 실패 — `/health` 대기 실패, Vite 부팅 실패, `resetStack()`을 쓰는 스펙 `beforeAll`의 스택 재생성 실패 | red | `stack-up.log`, `compose.log`(서버·mongo 로그). Vite·Playwright 오류 출력은 job 로그에 남는다. `test-results/`가 비어도 업로드는 실패하지 않는다 |
| 실행 중 시간 초과 — Playwright `globalTimeout` 또는 스텝 7 상한 | red | `stack-up.log`, `compose.log`는 보장한다. 중단 시점까지 생성된 `test-results/`는 포함하되 trace 생성은 보장하지 않는다 |

job이 취소되거나 job 상한(70분)으로 끊기면 `failure()` 조건인 스텝 8·9의 실행은 보장되지 않는다(스텝 10은 `always()`라 실행될 수 있으나 역시 보장하지 않는다). 시간 초과는 스텝별 `timeout-minutes`로 먼저 끊어 실패 후 스텝이 돌게 한다. `resetStack()`을 쓰는 스펙은 시작하거나 재시도할 때 스택을 다시 만들므로 `compose.log`에는 마지막으로 만든 컨테이너의 로그만 남는다(첫 실패 시점 로그 보존은 후속 과제).

스텝 상한과 실측(2026-12-08, PR #243의 정상 런 [47992967287](https://github.com/smalljiny/muhan/actions/runs/47992967287)·[47997567070](https://github.com/smalljiny/muhan/actions/runs/47997567070), 8·9는 실패 관찰 런의 최대값)은 다음과 같다. 모두 상한의 50% 이하다. 7의 실측은 테스트가 적던 때의 값이다. 410개를 돌린 2026-12-31 무렵에는 8.1~11.2분이 걸렸고, 느린 러너에서 12분을 넘겨 상한을 늘렸다. job 상한 70분은 스텝 상한 합 62분에 여유 8분을 더한 값이다.

| # | 스텝 | 상한 | 실측 최대 | 비율 |
|---|------|------|----------|------|
| 1 | Checkout | 3분 | 6초 | 3% |
| 2a | Setup pnpm | 3분 | 2초 | 1% |
| 2b | Setup Node | 5분 | 7초 | 2% |
| 3 | Install dependencies | 5분 | 2초 | 1% |
| 4 | Install Playwright browser | 5분 | 34초 | 11% |
| 5 | Start stack | 10분 | 58초 | 10% |
| 6 | Wait for server | 2분 | 2초 | 2% |
| 7 | Run e2e | 21분 | 13초 | 1% |
| 8 | Collect compose logs | 2분 | 1초 | 1% |
| 9 | Upload diagnostics | 3분 | 2초 | 1% |
| 10 | Stop stack | 3분 | 1초 | 1% |

e2e job 전체는 1분 39초~1분 52초, 같은 런의 `verify` job은 2분 3초~2분 10초였다.

## 제약사항

- **dev/test 전용** — `DEV_LOGIN_ENABLED`·시드 인증·`Dockerfile.dev`·compose 스택은 모두 dev/test 하네스다. 운영용 이미지와 compose 구성은 [`production-stack.md`](production-stack.md)가, 프로덕션 Firebase 인증의 서버 쪽은 [`auth-session.md`](auth-session.md)가 담당한다.
- **첫 클릭의 팝업이 막힐 수 있다** — 데스크톱에서는 SDK가 첫 클릭 때 `authDomain`의 iframe을 불러오므로 망이 느리면 브라우저가 팝업을 막을 수 있다. 다시 누르면 열릴 것으로 보지만 실제 구글에서는 확인하지 않았다.
- **배포로 SDK 파일이 없어지면 새로 고쳐야 한다** — 열어 둔 로그인 화면이 옛 파일을 찾으면 `다시 시도`로 풀리지 않는다.
- **수동 재연결만** — `WsClient.reconnect()`는 사용자가 트리거하는 명시 호출뿐이다. 스스로 끊는 버튼은 좁은 화면에만 있고, 끊은 뒤에도 사용자가 다시 연결한다. 자동 재연결·백오프·`session:resumed`를 통한 상태 복원 흐름은 이 토픽에 없다.
- **캐릭터 선택과 게임 화면의 동작은 다루지 않는다** — [`session-entry.md`](session-entry.md)·[`world-view.md`](world-view.md)·[`social-chat-ui.md`](social-chat-ui.md)가 담당한다. E9-1이 두었던 자동 `selectCharacter` 스텁은 E10이 사용자 조작 기반 선택으로 대체했다.
- **e2e CI는 실행만** — e2e는 CI `e2e` job이 push·PR마다 실행한다. 브라우저·Docker 레이어 캐시와 브랜치 보호 필수 체크 지정은 범위 밖이다.
- **모양은 이 문서가 정하지 않는다** — 색, 글자, 간격, 배치의 기준은 [`DESIGN.md`](../../DESIGN.md)이고 값은 `packages/client/src/styles/tokens.css`에 있다.
- **인증·세션·핸드셰이크 로직은 소비만** — `preValidation` 게이트·버전 협상 상태표·세션 FSM 자체의 기준은 [`transport-protocol.md`](transport-protocol.md)·[`auth-session.md`](auth-session.md)이며, 이 문서는 그 계약을 client가 어떻게 소비하는지만 기술한다.

## Decisions

| Decision | Rationale |
|---|---|
| 조사 `으로/로`: ㄹ 받침 뒤에는 `로`를 쓴다 | 맞춤법을 따른다. 원본 `under_han`은 ㄹ을 가리지 않아 `칼으로`가 나온다 |
| 한글로 끝나지 않는 이름: 받침이 없는 것으로 본다 | 원본과 같다. 영문과 숫자를 읽는 법을 정하면 규칙이 커지고 틀리기 쉽다 |
| 문장부호로 끝나는 이름: 부호를 건너뛰고 앞 글자를 본다 | 실데이터에 `-초류향-`, `…입니다.` 같은 이름이 있다. 원본은 받침 없음으로 보지만 읽는 소리와 맞지 않는다. 괄호 규칙은 원본에도 있다 |
| 원문이 고정한 조사: 이름 뒤면 함께 받침으로 고른다 | 같은 화면에서 `나래가`와 `나래이`가 섞이지 않게 한다 |
| 조사 함수의 위치: `shared/naming` | 클라이언트가 Node 전용 코드 없이 쓰는 경로다 |
| 글꼴: 전체 글자를 담은 WOFF2 두 개를 저장소에 둔다(#455) | 외부 요청이 없고 어떤 이름도 빠지지 않는다. 글자를 덜어 내면 예약된 글꼴 이름을 쓸 수 없다. npm 패키지는 파일이 394개다 |
| 스타일 도구: CSS 변수와 CSS Modules를 쓴다(#455) | Vite가 그대로 지원하고 의존성이 늘지 않는다 |
| 채널 표시: 넓은 화면에서는 `추가 입력`에 접어 둔다(#455) | 이 브라우저의 표시 설정이라 설정의 표에 넣지 않는다. 말 폼은 추천의 `말`이, 도망수치 폼은 설정의 표가, 주문 폼은 주문 서랍과 대상 버튼이 대신한다(#459, #507) |
| 명령의 자리: 이벤트 배열에 섞지 않고 `commands`에 따로 둔다(#459) | `events`는 서버가 보낸 것만 담는다는 계약을 여러 곳이 쓴다 |
| 버튼의 글: 전체 이름 대신 다시 칠 수 있는 글을 적는다(#459) | 로그에서 배운 명령이 그대로 통해야 한다. 바로 아래 결과 줄에 전체 이름이 나온다 |
| 남기는 때: 입력줄은 받을 때, 버튼은 보낸 뒤(#459) | 입력줄은 거부돼도 무엇을 쳤는지 보여야 한다. 주문의 대상 버튼은 보내지 못해도 고른 주문이 남아 다시 누르므로 두 줄이 되지 않게 한다. 결과는 소켓으로 나중에 오므로 순서는 바뀌지 않는다 |
| 추천은 친 것과 같다: 버튼이 프레임을 따로 만들지 않고 글을 입력줄 경로로 넘긴다(#459) | 로그, 이전 명령, 줄임말이 한 규칙으로 돈다. 버튼을 보고 명령을 배운다 |
| 사람 이름으로 시작하는 문장: 흔한 말과 같은 이름을 가려내지 않고 이야기, `말`, `잡담`을 다 보인다(#459) | 이름인지 문장인지는 쓴 사람만 안다 |
| 이야기를 받을 사람: 쓰던 상대를 기억하지 않고, 버튼 이름에 `<이름>에게 이야기`로 적는다(#459) | 추천은 지금의 글과 방만으로 정한다. 기억을 두면 글을 고칠 때마다 언제 잊을지도 정해야 한다. 쓰던 상대가 나가 다른 사람이 골라지면 이름에서 드러난다. 버튼 뒤의 안내에 적으면 좁은 화면에서 이름이 잘린다 |
| 대화 속 넓은 공백: 줄이거나 지우지 않고, 이어진 줄을 들여 가른다(#459) | 글자를 바꾸면 그림 글자 같은 정상 글도 깨진다 |
| 이어진 줄을 들이는 대상: 말 줄만 고르지 않고, 체력 막대가 있는 줄을 뺀 한 줄짜리 문장 모두에 둔다(#459) | 말 줄을 목록으로 고르면 새 이벤트가 빠질 수 있다. 다른 문장도 어디까지가 한 줄인지 잘 보인다 |
| 체력 막대가 있는 줄: 들이지 않는다(#553) | 들이면 막대가 음수 `text-indent`를 물려받아 앞 글자와 겹친다. 막대만 0으로 되돌리면 폭 320px의 `더 크게`에서 막대(170px)가 남은 자리(152px)를 넘는다. 이름 말고는 다른 사람이 쓴 글이 없는 줄이라 대화로 꾸밀 수 없다 |
| 여러 줄 문장: 들이지 않는다(#459) | 정렬 공백으로 맞춘 목록이다. 줄마다 따로 들이려면 문장을 줄로 나눠 그려야 한다 |
| 내 명령 줄: 다른 문장처럼 들인다(#459) | 공통 모양에서 빼는 예외를 만들 까닭이 없다 |
| 이름 버튼: 전체 이름 대신 부름말을 채운다(#459) | 명령은 공백에서 인자를 나눈다. `늙은 해적 공격`은 첫 번째 `늙은`을 공격해 고른 대상과 다를 수 있다 |
| 채운 글: 고치지 않고 제출하면 보내지 않는다(#459) | 채운 글은 공백으로 끝나 원작의 규칙으로 말하기가 된다. 이름을 누르고 Enter를 치면 그 이름을 방에 말하게 된다. 끝의 공백을 직접 친 줄은 그대로 말한다 |
| 말하기로 나가는 줄을 알리는 자리: 보내는 버튼(#62) | 누르는 자리에서 결과를 알린다. 추천 줄의 안내는 좁은 화면에서 잘리고, 줄을 더하면 배치가 흔들린다 |
| 말하기로 나가는 줄을 다루는 법: 끝 공백을 떼거나, 막거나, 되묻지 않는다(#62) | 끝 공백으로 말하는 것은 원본의 동작이다. 말하기는 가장 자주 쓰는 일이라 한 번 더 묻는 것이 방해가 된다 |
| `말하기`로 바꾸는 대상: 말하기가 되는 모든 줄(#62) | 실수로 붙은 공백과 일부러 붙인 공백을 가릴 수 없다. 규칙이 하나면 새로 온 사람이 문장 부호의 뜻도 배운다 |
| 버튼의 이름: `말하기`(#62) | `보내기`와 글자 수가 같아 버튼의 폭이 같다 |
| 줄임말이 펼치는 줄: `보내기`로 둔다(#62) | 펼친 조각마다 결과가 달라 한마디로 적을 수 없다 |
| 막 온 대상의 판정: 누름을 세지 않고 버튼이 온 때로 정한다(#459) | 빈자리나 못 쓰는 버튼의 누름은 줄이 받지 못한다. 온 때는 늘 안다 |
| 줄이 바뀐 직후의 첫 누름: 화면의 자리가 바뀐 버튼이면 막는다(#459) | 자리가 바뀐 버튼만 700ms 막으므로 드물고, 읽지 않은 사람에게 걸려 싸움이 되는 피해가 더 크다 |
| 막 옮겨 온 `수련`과 `잠력격발`: 주문 버튼처럼 700ms 막는다(#560) | `수련`을 이어 누르다 직업이 바뀌면 `잠력격발`이 그 자리로 온다. 한 번 쓰면 다시 기다려야 하는 명령이 뜻하지 않게 나간다 |
| 막 온 대상의 표시: 버튼을 흐리게 하지 않는다(#459) | 대상이 자주 드나드는 방에서 줄이 깜박인다 |
| 연타를 막는 기준: 줄이 바뀌었는지와 마지막 누름의 시각을 함께 본다(#459) | 연타만 보면 대상을 바꿔 빠르게 거는 것이 막힌다 |
| 연타를 푸는 기준: 주문의 이름이 아니라 입력줄의 글이 바뀌었는지를 본다(#459) | 글은 사람만 바꾼다. 같은 주문에서 대상의 이름만 고쳐 쓴 뒤의 누름도 나간다 |
| 연타의 간격: 700ms 상수로 둔다(#459) | 연속 탭의 간격은 보통 300ms 안쪽이고, 바뀐 이름을 읽고 누르는 데는 그보다 오래 걸린다 |
| 바뀐 대상의 확인 창: 두지 않는다(#459) | 싸우는 중에 한 번 더 누르게 하면 주문을 쓰기 어렵다 |
| 사람의 표기: 몬스터에게 걸 수 있는 주문이면 이름을 견주지 않고 늘 붙인다(#459) | 이름을 견주는 방식은 몬스터가 사라지거나 번호처럼 지은 이름에서 틈이 남는다 |
| 사람만 고르는 주문: `나`만 견준다(#459) | 몬스터의 버튼이 없어 헷갈릴 것이 없다 |
| `도망`: 글을 쓰는 중에도 늘 맨 앞에 둔다(#459) | 급할 때 누르는 버튼은 사라지거나 움직이지 않아야 한다 |
| `숨어`, `수련`, `잠력격발`: 입력줄이 비었을 때의 끝에 남긴다(#459) | 빼면 있던 버튼을 잃는다. 교전 표시가 생긴 뒤에도 지금 자리를 유지한다 |
| `수련`과 `잠력격발`: 직업과 방이 맞을 때만 보인다(#560) | 수련장은 방 2341곳 가운데 8곳뿐이고 `잠력격발`은 무적부터 쓴다. 쓸 수 없는 버튼이 늘 자리를 차지했다 |
| 경험치, 돈, 대기: 버튼을 감추는 조건으로 쓰지 않는다(#560) | 누르면 서버가 무엇이 모자란지 알려 준다. 감추면 수련장에서 왜 수련할 수 없는지 알 수 없다 |
| 다른 캐릭터로 들어오면 스탯을 비운다(#560) | 방 정보가 스탯보다 먼저 와서, 앞 캐릭터의 직업으로 버튼을 정하게 된다 |
| 초인의 `수련`: 보이지 않는다(#560) | 원본에서 초인은 어디서도 수련할 수 없다 |
| `숨어`: 입력줄이 비었을 때 늘 보인다(#560) | 직업 제한이 없고 어디서나 해 볼 수 있다. 실명과 대기는 잠깐이라 서버의 답으로 충분하다 |
| 버튼의 자격을 정하는 곳: 서버는 사실을 보내고 화면이 맞춰 본다(#560) | 방 정보는 관찰자끼리 나눠 쓰는 투영이다. 서버가 사람마다 쓸 수 있는 버튼을 계산하면 나눠 쓸 수 없고, 직업이 바뀔 때 방 정보도 다시 보내야 한다 |
| 직업을 알리는 이벤트: `character:stats`에 싣는다(#560) | 진입할 때와 직업이 바뀔 때 이미 온다. 새 이벤트를 만들면 출처와 순서를 따로 맞춰야 한다. 캐릭터 목록의 직업은 접속 중에 바뀌지 않는다 |
| 해칠 수 없는 몬스터: `이야기 상대`로 따로 묶는다(#557) | 싸울 상대인지 한눈에 보인다. 목록에서 빼면 말을 걸 상대가 있는지 알 수 없다 |
| 이야기 상대의 버튼: 방 패널에는 `대화` 하나만 둔다(#557) | 배치된 76마리 모두 답할 글이 있고, 대화로 적이 되는 대상이 없다. 상점의 `품목`은 추천 줄에 있다 |
| 이야기 상대의 레벨: 방 패널에 보이지 않는다(#557) | 싸울 수 없는 상대의 레벨은 쓸 데가 없다 |
| `MMGONL`, `MENONL` 몬스터: `몬스터`로 둔다(#557) | 조건을 갖추면 공격할 수 있다 |
| 이야기 상대와 주문: 주문의 대상 버튼에서 뺀다(#557) | 공격 주문과 디버프 6종 가운데 4종을 서버가 거절한다. `MUNKIL`을 보지 않는 이혼대법과 백치술은 글로 쳐서 쓴다. 두 주문만 남기려면 주문마다 표시가 더 필요하다 |
| 버튼 줄: 줄을 바꾸지 않고 옆으로 스크롤한다(#459) | 글자마다 높이가 바뀌면 로그가 흔들리고 좁은 화면에서 로그가 줄어든다 |
| 편지의 표: 편지마다 표를 나누고, 로그 항목은 이벤트 하나로 둔다(#459) | 답장 버튼이 그 편지 바로 아래에 온다. 자동 스크롤, 최근 표, 로그의 상한이 이벤트를 단위로 센다 |
| 편지의 표: 우편함 전체를 지우는 버튼은 두지 않고, 보인 편지만 지우는 `편지 지우기`를 둔다(#559) | 버튼을 보고 누르는 사람은 보이는 편지를 지운다고 여긴다. 읽지 않은 편지를 잃게 하지 않는다 |
| `편지 지우기`의 자리: 편지를 읽은 표의 끝. 추천과 편지마다에는 두지 않는다(#559) | 무엇을 지우는지 보인 자리에서 누른다. 추천에 두면 읽기 전에 누를 수 있고, 편지마다 두면 버튼이 통마다 둘로 늘어난다 |
| 편지를 지우기 전의 확인: 아래에 줄을 펴고 한 번 더 묻는다(#559) | 전당포와 같은 방법이다. 화면을 막지 않는다 |
| 편지의 막음: 로그 하나가 갖고 편지 항목들이 함께 쓴다. 배치와 상관없이 켠다(#559) | 로그가 움직이면 다른 편지 항목의 `지우기`가 누르던 자리로 올 수 있다. 줄이 열리며 로그가 움직이는 것은 배치와 상관없다 |
| 편지의 날짜: 해를 적는다(#459) | 편지는 오래 남는다. 게시판의 글과 같다 |
| 긴 줄: 자르지 않고 나눈다(#459) | 원작은 한 줄씩 쳐서 넘친 것을 바로 알았다. 칸에서는 화면이 줄을 접어 보여, 자르면 잃은 것을 모른다 |
| `.`과 `!!`: 그 글자만 있는 줄로 좁힌다(#459) | 원작은 첫 글자만 본다. 칸에서는 `...`로 시작하는 문장이 본문일 수 있다 |
| 끝내는 `.` 줄: 거절할 때 칸에서 지우지 않고, 보낼 글을 만들 때 뺀다(#459) | 버튼과 Enter, 줄 수와 까닭이 같은 규칙이 되고, 칸의 글이 저절로 바뀌지 않는다 |
| 마지막 줄의 `.`: 본문으로 보낼 수 없다(#459) | 원작에서도 할 수 없었다. 마침표가 필요하면 앞 줄에 붙여 쓴다 |
| 게시글의 `!!`: 버튼으로 올리면 본문으로 둔다(#459) | 원작의 `!!`는 그만두는 표시라 올리는 뜻과 맞지 않는다. 버리거나 빼면 글이 달라진다 |
| 상한을 넘은 글: 막지 않고 알린다(#459) | 넘은 만큼 지우며 줄일 수 있다 |
| 패거리 공지: 한 줄 입력을 그대로 둔다(#459) | `DESIGN.md`가 정한 칸은 편지와 게시글이다 |
| 설정을 바꿀 때: 표를 새로 그리지 않고 바뀐 것만 한 줄로 남긴다(#459) | 누를 때마다 표가 쌓이면 로그가 밀리고 누른 버튼이 멀어진다 |
| 설정 표의 값: 받을 때의 값으로 굳히지 않고 지금 값을 보인다(#459) | 옛 값을 보고 누르면 뒤집는 명령이라 바라는 것과 반대가 된다 |
| 설정 목록을 그리는 방법: 그릴 때 로그를 훑지 않고 받을 때 정한다(#459) | 앞의 이벤트가 상한으로 빠지면 줄이 표로 바뀐다. 방 띠도 같은 까닭으로 앞의 방을 적어 둔다 |
| 다른 캐릭터로 재개하면 설정을 비운다(#459) | 앞 캐릭터의 값을 지금 값으로 보이면 누른 것과 반대로 바뀔 수 있다 |
| 채널 표시: 설정의 표로 옮기지 않는다(#459) | 서버의 설정이 아니라 이 브라우저의 표시 설정이고, 미연결이어도 바꿀 수 있어야 한다 |
| 수동공격: 설정의 표에 줄을 두지 않는다(#459) | 서버가 상태를 보내지 않는다 |
| 상품의 `사`: 표에서 고른 상품에만 추천한다(#459) | 방 정보로 상점인지는 알지만, 친 글이 그 상점의 상품인지는 알 수 없다. 표에서 골랐으면 상점의 상품임이 분명하다 |
| 품목 표의 가진 돈: 지금 값을 보인다(#459) | 산 뒤에 남은 돈으로 무엇을 더 살 수 있는지 보여야 한다 |
| 지금 방의 앞선 표: 누를 수 있게 두고 Tab만 막는다(#459) | 누르지 못하게 바꾸면 누른 버튼이 초점을 잃는다. 같은 상점이나 게시판의 표라 눌러도 보이는 것에 작용한다 |
| 다른 방의 표: 듣지 않게 한다(#459) | 다른 게시판에 글이 올라가는 것은 되돌리기 어렵다. 필요하면 지금 방에서 목록을 다시 받으면 된다 |
| 다른 방의 표: 숨기지 않고 로그에 남긴다(#459) | 로그는 지나간 일의 기록이다 |
| 받은 방으로 돌아온 표: 다시 듣는다(#459) | 상점과 게시판은 방에 붙어 있다. 글이 지워졌으면 서버가 거부한다 |
| 첫 단어에 `;`가 있는 이름: `;`를 빼지 않고 명령을 만들지 않는다(#459) | 빼면 다른 대상을 부를 수 있다 |
| 다음 글: 번호를 하나 빼지 않고 받은 목록에서 찾는다(#459) | 그 번호는 지운 글이거나 없는 글일 수 있다 |
| 품목 표의 종류: `감정`의 말로 이름과 값 사이에 둔다(#459) | 이름만으로는 무엇인지 알기 어려운 상품이 많고, 무기는 종류를 보고 골라야 한다. 같은 아이템을 두 이름으로 부르지 않는다 |
| 종류가 없는 상품: `모르겠음`을 적지 않고 비운다(#459) | 보석 같은 상품의 줄마다 `모르겠음`이 있으면 오류처럼 보인다 |
| 고른 상품: 방이 바뀌면 푼다(#459) | 다른 상점에서는 같은 부름말이 다른 아이템을 부를 수 있고, `사`는 돈을 쓴다 |
| 동사로 끝나는 여러 단어의 글: `말`을 보인다. 한 단어일 때만 숨긴다(#459) | `오늘 뭐 먹어`를 그대로 보내면 `먹어` 명령이 된다. 이때 `말` 버튼이 가장 필요하다 |
| 아래쪽 방향키: 다음 명령을 부른다(#459) | 위쪽을 한 번 더 눌렀을 때 돌아올 길이 필요하다 |
| 치던 글로 시작하는 이전 명령이 없을 때: 글을 그대로 두고 모든 명령으로 넓히지 않는다(#459) | 친 글과 상관없는 명령이 나오면 그대로 보내기 쉽다. 모두 보려면 Esc로 비우고 누른다 |
| 이전 명령을 찾을 때 견주는 곳: 명령의 앞부분만(#459) | 대상이 앞에 오는 어순이라 대상의 앞글자로 그 대상에게 한 명령을 좁힐 수 있다 |
| 이전 명령을 찾는 중이라는 표시: 두지 않는다(#459) | 나온 글이 친 글로 시작해 까닭이 보인다 |
| 글을 치고 찾을 때 보이는 글이나 쓰던 글과 같은 명령: 건너뛴다(#459) | 화면의 글이 그대로면 키가 듣지 않는 것처럼 보인다. 쓰던 글은 아래쪽 방향키로 돌아온다 |
| 좁은 화면에서 연 패널이 덮은 입력 영역에 초점이 갈 때: 패널을 닫는다(#459) | 패널이 닫혀야 초점이 보인다 |
| 이름과 칭호를 싣는 곳: `character:stats`에 더한다(#459) | 직업 번호(#560)와 같다. 입장할 때와 레벨, 직업이 바뀔 때 이미 오고, 패널이 보는 출처가 하나로 남는다. 새 이벤트를 만들면 입장 순서와 비우는 규칙을 따로 맞춰야 한다 |
| 패널의 칭호: 35바이트에서 자르고, 비었거나 직업과 같으면 적지 않는다(#459) | 고른 칭호는 78바이트까지라 패널에서 서너 줄이 된다. 전체는 `정보`에서 본다. `무적 · 무적`은 알려 주는 것이 없다 |
| 패널에 종족을 적지 않는다(#459) | 시안에 없고 접속 중에 바뀌지 않는다. `정보`에서 본다 |
| 같은 방의 `world:room`: 방 띠를 그리지 않는다(#455) | 몬스터가 죽을 때마다 같은 설명이 쌓인다 |
| 교전 중 표시(#459): `combat:state`로 보이고 `world:room`은 바꾸지 않는다 | 필요한 값이 이미 본인에게 온다. 방 정보에 실으면 싸움이 바뀔 때마다 방 전체를 다시 보내야 한다 |
| 몬스터 행의 `교전 중`: 레벨 아래의 둘째 줄에 둔다 | 레벨 옆에 두면 이름의 폭이 줄어 접힌다. 레벨을 바꿔 적으면 싸우는 동안 레벨을 볼 수 없다 |
| `교전 중`의 자리: 싸우지 않을 때도 폭과 높이를 같게 둔다 | 싸움은 먼저 덤비는 몬스터 때문에 아무 때나 시작된다. 그때 행이 밀리면 다른 몬스터의 `공격`을 눌러 새 싸움을 걸 수 있다 |
| 추천 버튼 앞의 `교전 중`: 두지 않는다 | 추천 줄의 맨 앞은 급할 때 누르는 `도망`이다. 싸움이 시작될 때 글자가 끼면 바로 그때 `도망`이 밀린다 |
| 교전 중 표시의 배치: 터치 배치와 넓은 화면이 같다 | 배치마다 규칙을 나눌 까닭이 없다 |
| 연결이 끊겼을 때의 교전 중 표시: 지운다 | 끊긴 동안 싸움이 끝날 수 있어 마지막 값은 틀릴 수 있다 |
| 남의 싸움: 보이지 않는다 | `combat:state`는 본인의 것만 싣는다. 원본의 `봐`는 남의 싸움도 알렸지만 그러려면 프로토콜을 바꿔야 한다 |
| 주문의 대상 지목: 글이 아니라 id로 보낸다(#507) | 공격 주문은 몬스터를 먼저, 일부 디버프는 사람을 먼저 찾는다. 이름의 앞부분이 같은 몬스터와 사람이 있으면 글로는 다른 쪽에 걸릴 수 있다 |
| 주문을 건 뒤의 입력줄: 고른 주문을 남긴다(#507) | 싸울 때는 같은 주문을 거듭 건다 |
| 모자란 도력: 서랍에서만 막고 대상 버튼은 막지 않는다(#507) | 도력 값이 늦게 올 수 있다. 마지막 판정과 까닭은 서버가 준다 |
| 주문을 고른 뒤의 초점: 좁은 화면에서는 입력줄에 두지 않는다(#507) | 화면 키보드가 서랍과 로그를 가린다 |
| 배우지 않은 주문: 추천하지 않는다(#507) | 걸면 거절된다. 글로 치는 것은 전과 같다 |
| 공격 주문의 자신: 버튼이 없다(#507) | 서버가 `targets`에 싣지 않는다. 글로 치면 된다 |
| 서랍의 여닫은 상태: 저장하지 않는다(#507) | 새로 열면 닫혀 있다. 로그의 자리가 먼저다 |
| 새 글 버튼의 자리: 로그 위에 띄우지 않고 탭 줄에 둔다(#516) | 화면 키보드가 올라온 휴대폰에서는 로그가 두세 줄만 남아 44px 버튼이 읽던 글을 가린다 |
| 새 글의 개수: 저장해 두지 않고 지금 보이는 항목에서 센다(#516) | 숨긴 줄 개수를 두지 않는 [`social-chat-ui.md`](social-chat-ui.md)의 결정과 맞고, 눌렀을 때 실제로 볼 줄의 수와 같다 |
| 새 글과 내 명령 줄: 세지 않는다(#516) | 방금 친 사람이 이미 안다. 그 결과는 센다 |
| 새 글이 없을 때: 버튼을 두지 않는다(#516) | 알릴 것이 없으면 화면을 조용히 둔다 |
| 새 글의 알림: 라이브 영역으로 두지 않는다(#516) | 새 줄은 로그가 이미 읽는다. 개수까지 읽으면 두 번 읽힌다 |
| 모르는 명령의 문구: 원본의 문구를 쓴다(#518) | `해석하지 못한 명령`은 포트가 정한 진단용 문구다 |
| 아직 옮기지 않은 명령: 원본의 문구를 쓰지 않는다(#518) | 원본에 있는 명령을 없다고 하면 틀린 말이다 |
| 고쳐 쓴 글: 채우기만 한다(#518) | 엉뚱한 대상을 공격하거나 아이템을 버릴 수 있다 |
| 모르는 명령과 앞글자 해석: 앞글자 해석을 바꾸지 않는다(#518) | 앞글자만 쳐도 되는 것은 원본의 규칙이고, 제안은 그 해석이 실패한 뒤에만 나온다 |
| 막은 주문을 아는 방법: 입력 영역이 `onCast`의 반환값으로 알린다(#459) | 고쳐 쓴 글의 연타는 입력 영역 한 곳에서만 판정한다. 추천 줄이 같은 시각을 따로 재면 두 규칙이 어긋난다 |
| 고쳐 쓴 글의 자리: 로그가 아니라 추천 버튼 줄에 둔다(#518) | 로그의 줄은 흘러가고, 지난 줄의 버튼은 낡은 명령을 채운다 |
| 안 본 것의 표시 대상: 나에게 온 이야기만 센다(#516) | [`social-chat-ui.md`](social-chat-ui.md)는 채널마다 나눈 버퍼와 숨긴 줄 개수를 두지 않는다. 모든 채널을 세면 늘 켜져 있어 알림이 되지 않는다 |
| 안 본 이야기의 탭 표시: 수가 아니라 점을 둔다(#516) | 수를 적으면 탭이 넓어져 폭 320px에서 새 글 버튼의 자리가 없다. 수는 접근성 이름에 있다 |
| 보는 중과 창의 초점: 초점은 보지 않는다(#516) | 창 두 개를 나란히 두고 게임을 보는 사람에게 점이 계속 켜진다 |
| 안 본 이야기의 알림 수단: 소리만 두고 브라우저 알림은 두지 않는다(#62) | 브라우저 알림은 따로 허락을 받아야 하고, 안드로이드는 서비스 워커가, 아이폰은 홈 화면에 추가한 앱이 필요하다 |
| 이야기 소리의 기본: 끔(#62) | 원본에 없는 소리다. 원하는 사람만 켠다 |
| 이야기 소리의 대상: 안 보는 사이에 나에게 온 이야기만(#62) | 점, 제목, 소리의 기준이 하나다. 잡담까지 울리면 알림이 되지 않는다 |
| 잇따른 이야기의 소리: 5초에 한 번(#62) | 여러 번 이야기해 소리로 괴롭히는 것을 막는다 |
| 이야기 소리의 출처: 코드로 만든다(#62) | 파일의 저작권과 내려받는 시간이 없다 |
| 이야기 소리의 저장: 이 브라우저(#62) | 채널 표시와 글자 크기와 같다. 소리는 기기마다 다르게 두는 것이 맞다 |
| 밀려난 대화의 자리: `events`에 섞지 않고 `olderChat`에 따로 둔다(#62) | 섞으면 번호가 크게 건너뛴 줄이 `전체` 탭의 맨 위에 남고, 방 띠와 표의 방 판정이 틀어진다 |
| 밀려난 대화가 보이는 탭: `대화`만(#62) | `전체` 탭은 일이 일어난 순서를 보이는 곳이다. 대화만 남으면 앞뒤가 끊긴다 |
| 밀려난 대화의 상한: 한 묶음으로 100건(#62) | `대화` 탭이 이벤트 300줄까지라 `전체` 탭과 비슷한 크기다 |
| 밀려난 공지: 남기지 않는다(#62) | 접속과 사망의 공지가 대화를 밀어낸다 |
| 밀려난 대화의 저장: 메모리에만 둔다(#62) | 새로 고치면 사라지는 것은 로그와 같다 |
| 그룹과 패거리의 목록의 자리: 로그 안의 표. 옆 패널을 만들지 않는다(#62) | 서버는 명령을 친 때의 목록만 보낸다. 패널에 두면 낡은 체력이 지금 값처럼 보인다. 계속 고치려면 와이어를 바꿔야 한다 |
| 그룹과 패거리의 표를 누르기: 없음(#62) | 목록에서 할 일은 대부분 두목이나 대장만 할 수 있거나 되돌리기 어렵다(추방, 내보내) |
| 가입 목록: 표로 보이되 줄을 눌러 답하지 않는다(#62) | 답은 이어서 묻는 한 줄이라 표가 남은 뒤에 누르면 다른 뜻의 글이 된다 |
| 패거리 표의 제목: 내 소속을 알리는 원본의 머리줄은 그대로 쓴다(#62) | 신청 중인지 소속인지가 그 문장에만 있다 |
| 결혼: 표를 만들지 않는다(#62) | 목록이 없고 한 줄짜리 결과뿐이다 |
| 넘친 버튼 줄의 표시: 화살표 버튼이 아니라 끝을 흐리게 한다(#459) | 버튼은 좁은 줄의 자리를 차지하고 `도망`의 자리를 옮긴다 |
| 넘친 쪽의 판정: CSS의 스크롤 연동 애니메이션이 아니라 스크립트로 한다(#459) | 지원하지 않는 브라우저가 있다 |
| 넘친 버튼 줄과 스크린 리더: 따로 알리지 않는다(#459) | 가려진 버튼도 읽히고 초점이 간다 |
| 좁은 화면의 출구 줄: 추천 줄과 함께 흐리게 한다(#459) | 같은 모양의 줄이고 같은 문제가 있다 |
| 안내를 보일 사람: 캐릭터의 레벨이 아니라 이 브라우저에서 닫았는지로 정한다(#518) | 서버와 와이어를 바꾸지 않는다. 하던 사람에게는 한 번 보이고 닫으면 끝난다 |
| 안내의 모양: 덮는 창이 아니라 로그 안의 상자(#518) | 행동을 막지 않고, 화면의 줄을 늘 차지하지 않는다 |
| 안내의 자리: 첫 항목이 아니라 처음 본 방의 뒤(#518) | 로그는 바닥부터 보여, 첫 항목이면 휴대폰에서 들어오자마자 화면 밖에 있다 |
| 안내의 명령: 누르는 버튼으로 만들지 않는다(#518) | 대부분 추천 줄에 버튼이 있다. 여기서는 치는 법을, 터치 배치에서는 누를 버튼을 보인다. 진짜 버튼의 자리를 배우게 하고, 같은 이름의 버튼을 둘로 만들지 않는다 |
| 안내를 저절로 닫기: 하지 않는다(#518) | 아직 읽지 않은 사람에게서 사라질 수 있다. 밀려 올라가므로 두어도 방해가 적다 |
| 안내를 다시 열기: 두지 않는다(#518) | 같은 내용을 `도움말`과 추천 줄이 알려 준다 |
| 처음 생긴 일: 캐릭터가 아니라 브라우저마다 센다(#518) | 서버와 와이어를 바꾸지 않는다. 하던 사람도 종류마다 한 줄이면 끝난다 |
| 처음 생긴 일의 안내의 자리: 로그의 줄(#518) | 행동을 막지 않고, 그 일의 글 바로 뒤에서 읽는다 |
| 처음 생긴 일의 안내 끄기: 두지 않는다(#518) | 모두 합쳐 다섯 줄이고 저절로 끝난다 |
| 처음 생긴 일의 종류: 다섯 가지만 둔다(#518) | 할 일이 명령이나 버튼 하나로 답해지는 일이다. 더하려면 표에 한 줄을 더한다 |
| 사람과의 싸움: `fight`에 넣지 않는다(#518) | 사람에게 맞는 때의 도망은 규칙이 다르고 처음 겪을 일이 드물다 |
| 수련의 안내: 돈이 모자라도 보이고, 레벨 100부터는 보이지 않는다(#518) | 값은 수련장에서 알려 준다. 100부터는 승급 규칙이 따로 있고, 이 안내는 레벨과 경험치만 본다 |
| 경험치 표: `shared/progression` 하위 경로로 가져온다(#518) | 표가 두 곳에 있으면 어긋난다. 서버의 수련과 같은 함수를 쓴다 |
| 두 안내의 글을 고르는 기준: 좁은 폭이 아니라 터치 배치(#559) | 입력줄 없이 시작하는 화면이 터치 배치뿐이다. 마우스로 쓰는 좁은 창에는 입력줄이 늘 있다 |
| 터치 배치의 안내에서 `도움말`: `메뉴` 줄에 합친다(#559) | 다섯 줄을 지켜 낮은 화면에 다 보이게 한다. `메뉴`에는 소지품과 지도도 있어 먼저 알아야 한다 |
| 로그에 남은 안내: 배치가 바뀌어도 그대로 둔다(#559) | 기록의 글을 나중에 바꾸면 새 줄로 다시 읽히거나 내용이 달라진다 |
| 안내를 닫거나 본 상태: 배치마다 나누지 않는다(#559) | 닫은 안내가 다른 배치에서 되살아나지 않는다 |
| 두 창의 겹친 안내: 남기기 전에 저장소를 다시 읽는다(#518) | `storage` 이벤트를 듣는 것보다 작고, 새로 생긴 종류가 있을 때만 읽는다 |
| 글자 크기의 방법: 비율이 아니라 단계마다 값을 적는다(#459) | 정수 px라 글꼴이 고르게 보이고, 단계마다 배치를 시험할 수 있다 |
| 글자 크기의 자리: 넓은 화면에서는 `추가 입력` 안(#459) | 서버의 설정 표는 캐릭터의 값이다. 글자 크기는 채널 표시처럼 이 브라우저의 값이다 |
| 글자를 키울 때의 간격과 버튼 높이: 그대로 둔다(#459) | 글자만 키워 화면에 남는 줄을 지킨다. 모자란 곳만 늘어난다 |
| `보통`보다 작은 글자: 두지 않는다(#459) | 가장 작은 글자가 14px이다. 더 줄이면 읽기 어렵다 |
| 오류 배너의 자리: 화면을 밀지 않고 로그의 위쪽 끝에 겹친다(#556) | 밀면 체력 표시와 탭이 움직여 다른 버튼을 누르게 된다. 위쪽은 가장 오래된 글이라 새 글을 가리지 않는다 |
| 거절 줄의 탭: 모든 탭(#556). 진입 전에 받은 것은 `전체` 탭에만(#568) | 거절은 오류 배너로 뜨지 않아 로그에서 읽어야 한다. `전투` 탭을 보는 사람도 명령이 왜 안 됐는지 알아야 한다. 진입 전의 거절은 게임 중의 일이 아니다 |
| 오류 배너의 배치: 안내와 문구를 이어 흘린다(#459) | 위아래로 쌓으면 낮은 화면에서 안내만 보인다. 이어 흘리면 첫 줄부터 폭을 다 쓴다 |
| 빠듯한 화면에서 감출 것: 마침표 안내(#459) | 처음부터 끝까지 떠 있는데 버튼으로 대신할 수 있다. 까닭은 버튼을 못 누르는 이유라 남긴다 |
| 빠듯한 화면의 까닭: 칸의 제목 자리에 둔다(#459) | 새 줄을 만들지 않고 글 칸 가까이에 있다. 무엇을 쓰는지는 연 사람이 안다 |
| 빠듯한 화면의 기준: 폭과 글자 크기(#459) | 안내가 버튼 옆에 들지 않는 때다. 가장 흔한 390px의 `보통`은 안내가 들어 그대로 둔다 |
| 눕힌 휴대폰의 `재접속됨`: 숨긴 채로 둔다(#459) | 연결 상태는 머리글에 있다. 줄 하나를 로그에 쓰는 쪽이 낫다 |
| 머리글의 체력과 연결 아이콘을 쓰는 폭: 좁은 화면의 기준(1080px)과 같다(#559) | 한 단 배치가 이미 이 기준이다. 넓은 화면은 바꾸지 않는다 |
| 끊기의 확인: 짧게 누르면 누구에게나 `끊기`가 있는 안내 칸을 연다(#559) | 입력 방식을 가려 다르게 움직이면, 스크린 리더가 손가락 누름처럼 보내는 기기에서 끊을 방법이 없다. `끊기`가 다른 자리에 있어 두 번 눌러도 실수로 끊기지 않는다 |
| 연결 중의 누름: 다시 연결하지 않고, 길게 누르거나 `끊기`로 그만둔다(#559) | 요청이 거듭 나가지 않고, 연결이 멈춘 채 끝나지 않아도 끊었다가 다시 연결할 수 있다 |
| 끊으려고 누르는 시간: 1초(#559) | 이슈의 제안값이다. 상수 하나라 실기기에서 보고 바꾸기 쉽다 |
| 체력과 도력을 줄이는 순서: 최대치를 먼저 감추고, 다음에 두 줄로 나눈다(#559) | 싸울 때 필요한 것은 지금 값이다. 최대치의 비율은 막대가 보이고 자세한 값은 메뉴의 `소지품`으로 여는 `나` 패널에 있다 |
| 체력과 도력의 폭이 모자란지 정하는 방법: CSS의 flex 줄바꿈(#559) | 내용의 폭으로 정해져 글자 크기나 자릿수가 바뀌어도 바로 맞는다. 컨테이너 쿼리는 내용이 드는지 모르고, `ResizeObserver`는 한 프레임 늦다 |
| 지금 값이 아닌 체력: 새 값을 받을 때까지 흐리게 둔다(#559) | 연결 상태로만 정하면 재개 직후의 옛 값이 지금 값처럼 보인다 |
| 움직임 줄이기에서의 고리: 네 단계로 찬다(#559) | 움직임을 모두 끄면 얼마나 남았는지 보이지 않는다 |
| 안내 칸의 가로 자리: 머리글의 오른쪽 끝(#559) | 진입 화면에서는 아이콘의 오른쪽에 다른 버튼이 있어, 아이콘에 맞추면 폭 320px의 큰 글자에서 왼쪽으로 넘칠 수 있다 |
| 좁은 화면의 캐릭터 설정 다섯 가지의 자리: 로그 안의 표를 그대로 쓰고 `설정` 패널에는 여는 버튼만 둔다(#559) | 표에는 도망수치를 입력줄에 채우는 줄이 있고, 값은 명령의 답으로만 온다. 패널로 옮기려면 청하고 기다리는 상태를 새로 만들어야 한다. 넓은 화면과도 같은 표를 쓴다 |
| `설정` 패널의 모양: 다른 두 패널과 같은 아래에서 여는 패널(#559) | 여닫기, 높이, 초점의 규칙을 이미 갖췄다 |
| 넓은 화면의 `추가 입력`: 그대로 둔다(#559) | 이슈는 휴대폰만 다룬다. PC는 키보드 중심으로 둔다 |
| 추천 줄의 `주문`: 좁은 화면에서는 메뉴로 옮긴다(#559) | 이슈가 정한 자리다. 서랍은 열어 둔 채 주문을 되풀이해 걸 수 있어, 싸우는 중에 메뉴를 거듭 열지 않는다 |
| 서랍의 `닫기`: 좁은 화면의 서랍에 둔다(#559) | 여는 버튼이 메뉴 안에 있어, 없으면 닫으려고 두 번 눌러야 한다 |
| 추천 줄의 `도움말`: 그대로 둔다(#559) | 추천 줄을 "지금 할 일" 줄로 다시 만들 때 함께 정한다 |
| 낮은 화면의 메뉴: 두 열(#559) | 한 열은 294px이라 높이 600px 이하에서 `메뉴` 위에 들어가지 않는다 |
| `나` 패널을 여는 버튼의 이름: `소지품`. 패널의 이름 `나`는 그대로다(#559) | 이슈가 정한 이름이다. 96px에 들어간다 |
| 메뉴와 원본의 관계: 해당 없음(#559) | 원본은 글만 있는 클라이언트라 버튼의 자리에 견줄 것이 없다. `도움말`과 `캐릭터 설정`은 친 명령과 같은 길로 보낸다 |
| 입력줄을 감추는 화면: 폭 1080px 이하이고 주된 입력이 터치인 화면(#559) | 이슈는 PC를 키보드 중심으로 둔다. 폭만 보면 좁은 PC 창에서 입력줄이 사라진다 |
| 눕힌 휴대폰과 태블릿: 폭이 1080px 이하이면 같은 규칙(#559) | 화면 키보드가 자리를 빼앗는 것은 같다. 나눌 근거가 없다 |
| 보낸 뒤의 키보드: 그대로 둔다(#559) | 이야기를 이어 쓸 때는 두는 편이 낫다. 한 번만 칠 때는 `닫기` 한 번이면 된다 |
| 키보드가 내려간 것을 아는 방법: 보이는 높이가 120px 이상 커짐(#559) | 초점은 Android의 뒤로 가기에서 바뀌지 않고, 초점으로 닫으면 누르는 중에 화면이 밀린다. 주소 막대가 바뀌는 높이보다 크고 화면 키보드보다 작은 값이다 |
| 고른 대상의 표시: 추천 줄의 지우는 버튼(#559) | 입력줄이 없으면 무엇을 골랐는지 볼 곳도 물릴 곳도 없다 |
| 입력 중의 추천: 이야기 버튼만 남긴다(#559) | 이슈는 두 줄을 숨기라고 한다. 귓속말이 방 말하기로 나가는 것은 되돌릴 수 없어 예외로 둔다 |
| 입력 중의 `도망`: 감춘다(#559) | 이슈가 두 줄을 숨기라고 정했다. `닫기`를 누르면 바로 나오고, 글로도 칠 수 있다 |
| 싸움 중에 되풀이할 것: 직전 명령이 아니라 `공격`과 마지막에 쓴 기술 하나(#559) | 싸우다 `봐`를 누르면 직전 명령이 `봐`가 된다. 기다림이 긴 기술만 되풀이하면 그동안 `공격`이 다시 두 번 누름이 된다. 직전 글을 그대로 보내면 상대가 죽은 뒤 같은 이름의 싸우지 않는 몬스터에게 간다 |
| 싸움 버튼의 상대: 나와 싸우는 몬스터 가운데서만 고른다(#559) | 잘못 눌러도 새 싸움을 걸지 않는다. 기술은 글로 보내 드물게 예외가 있다(알려진 한계) |
| 마지막에 쓴 것: 결과 이벤트에서 센다(#559) | 어떤 길로 썼든 같고, 새 상태를 들지 않으며, 거부된 것은 저절로 빠진다 |
| 싸움 버튼과 흐린 `도망`: 터치 배치에만 둔다(#559) | 이슈가 휴대폰만 다루고 PC는 키보드 중심으로 둔다. PC는 위쪽 방향키로 다시 부른다 |
| 싸움 상태를 모를 때의 `도망`: 막지 않는다(#559) | 급할 때 못 누르는 것이 헛누름보다 나쁘다 |
| 도력이 모자란 싸움 버튼의 주문: 흐리게 두지 않고 감춘다(#559) | 이슈가 흐리게 두는 예외를 `도망`과 메뉴의 `주문`으로 정했다. 줄의 뒤쪽이라 `공격`의 자리는 바뀌지 않는다 |
| 추천 줄의 `마셔`에 보일 약: 마지막에 마신 것과 이름이 같은 것만(#459) | 클라이언트는 약의 효과를 모른다. 마실 것에는 해로운 것, 자리를 옮기는 것, 수백만 냥짜리가 있어 사람이 고른 약만 내놓는다. 마지막에 쓴 기술을 다시 보이는 것과 같은 원리다 |
| 회복약인지를 서버가 알려 `마셔`에 쓰는 안: 하지 않는다(#459) | 소지품 항목에 필드를 더하면 프로토콜이 바뀌고, 약의 종류를 알아보는 것은 원본에서 도둑의 `감정`이 하는 일이다 |
| 처음 마시는 약의 `마셔`: 추천 줄에 두지 않는다(#459) | 소지품 패널이나 글로 한 번 마시면 나온다. 사람이 고른 약만 내놓는 원칙의 값이다 |
| 추천 줄의 `마셔`를 놓는 곳: 싸움 버튼의 끝(#459) | `도망`과 `공격`은 급할 때 누르므로 자리가 바뀌지 않아야 한다 |
| 추천 줄의 `마셔`를 거듭 누른 것: 700ms에 한 번만 보낸다(#459) | 약은 누를 때마다 줄어들고 서버에는 거듭 마시는 대기 시간이 없다. 소지품 패널은 약을 보고 여는 곳이라 이름이 같은 물약을 누르는 대로 보내지만, 추천 줄의 버튼은 다른 것을 두드리던 자리로 온다 |
| 자주 쓰는 명령을 고르는 사람: 사용자가 직접 고른다(#559) | 저절로 고르면 버튼의 종류와 차례가 바뀌어 잘못 누른다 |
| 자주 쓰는 명령을 고르는 방법: 최근에 쓴 명령에서 고르고, 글을 치는 칸은 두지 않는다(#559) | 이미 통한 명령이라 틀릴 일이 적고, 패널 안에서 화면 키보드를 다루지 않아도 된다 |
| 줄임말 표에서 고르기: 따로 두지 않는다(#559) | 줄임말도 한 번 쓰면 후보에 나온다 |
| 자주 쓰는 명령의 후보에서 `암호`나 낱말 `암`이 든 글: 명령으로 풀려도 뺀다(#559) | 저장소에 암호가 남는 것은 되돌리기 어렵다. `암호`라는 말이 든 다른 명령을 버튼으로 둘 일은 드물다 |
| 자주 쓰는 명령을 저장하는 곳: 이 브라우저, 캐릭터마다(#559) | 쓰는 명령은 직업마다 다르다. 표시 설정과 같은 방법이라 서버와 프로토콜이 바뀌지 않는다 |
| 자주 쓰는 명령의 개수: 다섯 개(#559) | 더 많으면 이름 버튼이 너무 멀리 밀린다 |
| 자주 쓰는 명령을 놓는 곳: 싸움 버튼의 뒤(#559) | 급할 때 누르는 `도망`과 `공격`의 자리를 지킨다 |
| 자주 쓰는 명령의 줄을 하나 더 두는 안: 두지 않는다(#559) | 글이 보이는 높이가 줄어든다 |
| 자주 쓰는 명령을 거듭 누른 것: 같은 버튼은 700ms에 한 번만 보낸다(#559) | 무엇을 하는 명령인지 모르므로 `마셔`와 같이 조심스러운 쪽을 고른다 |
| 자주 쓰는 명령의 배치: 터치 배치에만 둔다(#559) | 넓은 화면은 키보드로 이전 명령을 바로 부른다 |
| 누르면 이어지는 버튼의 표시: 채우는 버튼의 끝에 `›`를 붙인다(#559) | 색 없이 구분되고 "다음으로 간다"는 뜻이 널리 쓰인다. 바로 보내는 버튼은 그대로라 자주 누르는 자리의 폭이 늘지 않는다. 점선 테두리는 못 쓰는 버튼처럼 보일 수 있다 |
| 버튼으로 보이지 않은 대상: 방 패널에서 고른다(#559) | 목록과 `공격`, `대화`, `주워`가 이미 있다. 줄에 이름을 모두 놓으면 `숨어`와 뒤의 버튼이 멀어진다 |
| 시설의 명령의 자리: `소지품` 뒤, `도움말` 앞(#559) | 처음 정한 자리는 `도움말` 뒤였다. 390px 폭의 터치 배치에서 재니 `품목`이 266~316px이라 줄의 끝(314px)에서 잘렸다. 지금 자리에서는 194~244px이고, 글자를 키워도 흐린 자리 앞에 다 있다(크게 204~258px, 더 크게 214~272px). `봐`와 `소지품`의 자리는 그대로이고 `도움말`만 시설이 있는 방에서 밀린다. `도움말`은 `메뉴`에도 있다. `DESIGN.md`의 예전 구상처럼 맨 앞에 두면 셋의 자리가 모두 바뀐다 |
| 시설의 명령: 대상 없이 쓰는 것만 버튼으로 둔다(#559) | 누르면 바로 결과가 나온다. 어느 명령도 가진 것을 바꾸지 않아 잘못 눌러도 잃는 것이 없다. `써`는 글쓰기 칸을 열 뿐이고, 글은 제목과 본문을 쓰고 `올리기`를 누르거나 마침표만 있는 줄로 끝내야 올라간다 |
| 우체국의 `편지보내기`: 방에 없는 이름도 한 단어면 이름으로 보고 둔다(#459) | 편지를 받는 사람은 대개 방에 없다. 방에 있는 사람에게만 두면 쓸 일이 거의 없다 |
| `편지보내기`의 받는 사람: 있는 이름인지 미리 묻지 않는다(#459) | 물으려면 프로토콜을 바꿔야 하고, 누르면 서버가 바로 답한다. 거부돼도 잃는 것이 없다 |
| `편지보내기`의 차례: 한 단어에서는 `말`, `잡담` 앞, 방에 있는 사람에서는 `봐`, `따라` 뒤(#459) | 우체국에서 한 단어를 쓰면 받는 사람일 때가 많고, 좁은 화면에서 뒤에 두면 줄 밖으로 밀린다. 같은 방의 사람에게 편지를 쓸 일은 드물어 어느 방에서나 쓰는 두 버튼의 자리를 지킨다 |
| 방에 없는 이름 뒤에 글이 이어짐: `편지보내기`를 두지 않는다(#459) | 이름인지 문장인지 알 수 없다 |
| 빈 입력줄의 `편지보내기`: 두지 않는다(#459) | 받는 사람이 없으면 서버가 거부한다. 시설의 명령은 대상 없이 쓰는 것만 둔다는 규칙과 같다 |
| 게시판의 `써`: 버튼으로 둔다(#559) | 글이 없는 게시판에는 표가 없어 `써`를 누를 곳이 없다. 새 서버의 게시판은 모두 비어 있다 |
| 게시판의 `글삭제`와 `읽어`: 버튼으로 두지 않는다(#559) | 번호가 있어야 한다. 읽기는 목록의 표에서 누른다. 지운 글은 되살리지 못한다 |
| 시설이 있는 방의 이름 버튼: 빼지 않는다(#559) | 예전 구상은 이름을 빼는 것이었다. 시설이 있는 방에도 말을 걸거나 싸울 대상이 있다 |
| `더 보기`의 개수: 적지 않는다(#559) | 몬스터가 드나들 때마다 글자가 바뀌고, 이름이 같은 것을 하나로 세어 패널의 줄 수와 다를 수 있다 |
| 이름을 치는 중에 더 있는 이름: 버튼 대신 안내를 둔다(#559) | 소지품과 주문도 섞여 있어 방 패널에 다 있지 않다. 한 글자 더 쓰면 줄어든다 |
| `›`, `더 보기`, 더 있다는 안내: 터치 배치에만 둔다(#559) | 이슈가 휴대폰만 다룬다. 넓은 화면은 방 패널이 늘 보인다 |
| `더 보기`로 연 방 패널: 700ms 동안 누름을 막는다(#559) | 둘째 탭이 `공격`에 떨어지면 되돌릴 수 없다 |
| 막 나타난 `더 보기`: 막 온 버튼의 규칙을 쓰지 않는다(#559) | 명령을 보내지 않고, 연 패널이 이어진 누름을 막는다 |
| 상대만 바뀌어 옮겨진, `공격`이 아닌 싸움 버튼과 `수련`, `잠력격발`: 막 온 것으로 센다(#559) | 이름표의 길이가 달라지면 `봐`나 `숨어`를 두드리던 자리로 올 수 있다. 앞의 몬스터가 떠나 번호만 바뀐 주문 버튼은 세지 않는다 |
| 방이 바뀌어 옮겨진 출구: 자리를 고정하지 않고 누름을 막는다(#559) | 출구의 이름은 방마다 다르고 `문`, `나가는길` 같은 것도 있어 고정할 자리를 정할 수 없다. 방위마다 자리를 고정하면 빈자리가 생겨 390px에 다 들지 않는다 |
| 이름이 같은 출구: 막지 않는다(#559) | 같은 방향으로 이어 걷는 것이 가장 흔한 조작이다. 방이 바뀔 때마다 모두 막으면 걷는 속도가 준다 |
| 옮겨 온 `숨어`: 자리는 그대로 두고 누름을 막는다(#559) | 이름 앞으로 옮기면 움직이지 않지만, 390px에서 자주 쓰는 이름 버튼이 화면 밖으로 더 밀린다 |
| `숨어`: 손가락과 마우스로 누른 것만 막는다(#559) | 키보드의 초점은 버튼을 따라가 엉뚱한 버튼을 누르지 않는다 |
| 출구와 `숨어`의 막음: 터치 배치에만 둔다(#559) | 이슈가 휴대폰만 다룬다. 마우스는 이어 누르기 전에 버튼이 바뀐 것을 본다 |
| 방 패널에서 이름이 같은 다른 몬스터의 `공격`: 막는다(#559) | 아직 싸우지 않는 상대라 새 싸움이 시작되고, 체력이 모자란 채 다음 싸움에 들어갈 수 있다. 추천 줄의 싸움 버튼은 이미 싸우는 상대만 골라 막지 않아도 된다 |
| 방 패널의 `주워`: 물건이 달라도 막지 않는다(#559) | 떨어진 물건을 이어 줍는 것은 흔한 조작이고, 잘못 주워도 버리면 된다. 물건마다 막으면 하나 주울 때마다 쉬어야 한다 |
| `메뉴`로 연 방 패널: 누르던 자리로 온 버튼을 같은 규칙으로 막는다(#559) | 여는 방법과 상관없이 생기는 문제다. 패널을 연 누름은 기억하지 않아 첫 누름은 바로 나간다 |
| 누르던 자리로 온 버튼을 가리는 훅: 출구 줄, 방 패널, 소지품 패널, 자주 쓰는 명령을 고르는 구역이 함께 쓴다(#559) | 규칙이 같고 비교하는 키만 다르다. 따로 만들면 700ms와 다시 재는 규칙이 여러 벌이 된다 |
| 방 패널에서 누르던 자리의 막음: 터치 배치에만 둔다(#559) | 이슈가 휴대폰만 다룬다. 출구 줄과 같다 |
| 소지품 패널에서 같은 일: 버튼의 종류와 물건의 이름으로 정한다(#559) | 회복 물약을 이어 마시는 것은 급할 때 하는 조작이라 느려지면 안 된다. `id`로 비교하면 한 병을 마실 때마다 0.7초를 쉬어야 한다 |
| 소지품 패널의 `버려`: 물건이 다르면 막는다(#559) | 방 패널의 `주워`와 달리 잘못 누르면 물건을 잃을 수 있다. 모두 보내면 여러 물건을 이어 버리기 편하지만 두 번 두드린 것과 가를 수 없다 |
| 소지품 패널의 `벗어`: 물건이 다르면 막는다(#559) | 벗는 데는 한 번이면 되고, 되돌리려면 소지품에서 찾아 다시 입어야 한다. 모두 보내면 싸우는 중에 방어구를 잃을 수 있다 |
| 소지품 패널의 기억: 방 패널과 나눈다(#559) | 패널은 한 번에 하나만 열리고, 바꿔 여는 데 `메뉴`를 거친다. 화면 전체에서 하나로 두면 기억을 위로 올려 여러 컴포넌트를 거쳐 넘겨야 한다 |
| 소지품 패널에서 누르던 자리의 막음: 터치 배치에만 두고, 전당포와 수리점에서만 데스크톱까지 넓힌다(#559) | 이슈가 휴대폰만 다룬다. 방 패널과 같다. 묻는 줄이 닫히며 행이 올라오는 것은 두 시설에서만 생긴다 |
| 소지품에서 바로 누르는 버튼: `가치`만 두고 `팔아`, `수리`는 값을 본 뒤에 나온다(#559) | 물건을 잃는 명령이다. 얼마인지 모르고 팔게 하지 않는다. 행에 늘어나는 버튼도 하나다 |
| 물건 값을 보이는 곳: 묻는 줄에도 보인다(#559) | 휴대폰에서는 연 패널이 로그의 아래쪽을 덮어 로그에 나온 값이 안 보인다 |
| 전당포와 수리점의 버튼이 대상을 가리키는 법: `objectId`(#559) | 이름과 번호는 투명한 물건이 있으면 다른 물건을 가리킨다. 되돌릴 수 없는 명령에서는 받아들일 수 없다 |
| `value` 결과의 `objectId`: 싣는다(#559) | 이름이 같은 물건의 값을 섞지 않는다 |
| 팔거나 고치기 전의 확인: 확인 창을 쓰지 않고 행 아래에 줄을 편다(#559) | 화면을 막지 않고, 어느 물건인지 그 자리에서 보인다 |
| 수리점에서 `가치`를 두는 행: `equipVerb`가 있는 것(#559) | 와이어에 종류를 더하지 않고 대부분의 헛된 물음을 없앤다 |
