# 채널 메시지 스트림 필터 — 이벤트 로그에서 채팅 채널 골라 보기 Spec

**Status**: Draft
**Date**: 2026-12-22
**Author**: @mario
**Issue**: #62 (partial)

> **Scope**: 에픽 #62 "E13: 웹 클라이언트 UI — 소셜·채팅"의 남은 범위 중 **"채널 메시지 스트림 필터"** 하나만 다룬다. 이벤트 로그(`EventLog`)에 그리는 줄을 **채널**(말·표현·감정표현·외침·이야기·잡담·환호·공지, 그 밖은 "게임")로 분류하고, 사용자가 채팅 채널 여덟 개를 체크박스로 켜고 끄게 한다. **클라이언트 표시 필터**다 — 서버는 그대로 보내고, 숨긴 줄은 이벤트 버퍼에 남아 다시 켜면 돌아온다(D6). 본인이 보낸 줄은 채널을 꺼도 보인다(D5). 설정은 브라우저 `localStorage`에 남는다(D7). 와이어·서버·shared를 바꾸지 않으므로 **`PROTOCOL_VERSION`을 올리지 않는다**(D13). 서버 쪽 수신 거부(원본 `이야기듣기`·`잡담듣기`·`환호듣기` 설정)는 #37 첫 토픽이 이미 옮겼고 이 토픽은 건드리지 않는다(D2). 기준 문서는 새 `docs/specs/social-chat-ui.md`다(D15).

## 1. Overview

### 1.1 Background

#### 1.1.1 지금 클라이언트 (develop 00aafe65)

- `App.tsx`(270줄)가 `snapshot.events`(WsClient가 seq를 매긴 최근 `EVENT_LOG_LIMIT` = 200건)를 `splitCombatEvents`로 **전투 로그 대상과 나머지 둘로만** 나눈다(:53-64, :158-161). 나머지는 모두 `EventLog`(:246)에 간다. 채팅·공지·명령 결과·방 상태 요약이 한 목록에 섞여, 잡담이 많으면 게임 줄이 묻힌다.
- 분류 선례: `components/combatLogFilter.ts`의 `COMBAT_LOG_TYPES: Record<ServerEvent['type'], boolean>`(193줄)와 `transport/errorLifetime.ts`의 `CLEARS_TRANSIENT_ERROR`가 이벤트 타입 전체를 키로 요구해, 새 이벤트가 생기면 컴파일 오류가 난다. 테스트 `combatLogFilter.test.ts`(645줄)는 `EXPECTED: Record<EventType, boolean>`와 `FIXTURES: { [K in EventType]: Extract<…> }` 두 표로 모든 타입을 대조한다.
- 표시: `EventLog.tsx`(102줄)는 받은 배열을 거르지 않고 seq 키의 memo 행으로 그린다. `chat:said` 머리말은 `chatSaidParts.ts`의 `CHANNEL_LABEL`(`say` 말·`yell` 외침·`pose` 표현·`broadcast` 잡담·`cheer` 환호)이다.
- 상태 저장: 클라이언트에 `localStorage`·`sessionStorage`를 쓰는 곳이 **없다**(grep 0건). 이 토픽이 첫 사용이다.
- composer(`useComposer`)는 `snapshot.events` 전체를 읽어 쓰기 허락 이벤트로 열린다(App.tsx:107-112). 표시 필터가 이 입력을 바꾸면 안 된다.
- e2e(Playwright, `packages/client/e2e/`)는 compose 스택 + 시드 캐릭터 하나로 돈다(`session.ts`의 `loginWithDevCookie`·`enterAsSeedCharacter`). 다른 접속자가 없어 남의 채팅을 실제로 받을 수 없다.

#### 1.1.2 채널 이벤트 (shared `protocol/chatEvents.ts`)

| 이벤트 | 내용 | 수신 범위 |
|---|---|---|
| `chat:said{channel}` | `say` 말·`yell` 외침·`pose` 표현(방 채널), `broadcast` 잡담·`cheer` 환호(전역 채널). 본인 발화도 돌아온다 | 방 점유자 / 수신 거부를 켜지 않은 접속자 전원 |
| `chat:yellEchoed` | 외침의 인접 방 1홉 익명 전파 | 인접 방 점유자 |
| `chat:tellSent`·`chat:told` | 이야기·대답 보냄 확인 / 받음 | 본인 / 대상 |
| `chat:ignoreList`·`chat:ignoreChanged` | 듣기거부 목록·토글 결과 | 본인(명령 결과) |
| `chat:acted{perspective}` | 감정표현 결과(행위자·대상·관찰자 시점) | 방 점유자 |
| `chat:notice{notice.kind}` | 전 서버 공지(입장·퇴장·사망·레벨 상승·초인 승급) | 접속자 전원(입장·퇴장은 잡담듣기 거부자 제외) |

그 밖의 채팅성 통지: `mail:waiting`(접속 때 편지 도착 알림, 본인), `board:observed`(방 관찰자 통지). 둘 다 사람이 보낸 채팅이 아니라 게임 상태 통지다(D3).

#### 1.1.3 원본 (`legacy/muhan/src`)

- **채널 끄기는 서버 수신 거부 비트 세 개뿐이다.** `mtype.h:348` PNOBRD(잡담, "Don't show broadcasts"), `:380` PIGNOR(이야기, "Ignore all send"), `:395` PNOBR2(환호 — 주석은 "경매 안듣기"). `set`의 키 표(`command5.c:900-915`)에 `이야기듣기`·`잡담듣기`·`환호듣기`가 있고 `flag_list`(`:852-854`)가 보여 준다. 전달 쪽은 `io.c:895-924` `broadcast`(PNOBRD 거름)·`broadcast2`(PNOBR2 거름), `broadcast_all`(`:926-940`, 거르지 않음 — 사망·레벨·초인 공지), 이야기는 `command4.c:429` PIGNOR 검사.
- **말·외침·표현·감정표현·공지를 끄는 수단은 원본에 없다.** 방 채널 출력은 telnet 화면에 섞여 나오고, 원본의 채널 구분은 색(잡담·환호 모두 `%C`"32" 녹색, `command4.c:550·613`)뿐이다.
- 포트 현황: 세 비트는 캐릭터 문서 `noTells`·`noBroadcast`·`noCheer`로 옮겨졌고(`character-flags.md` §수신 거부, #331 PROTOCOL 47), 입력란 `이야기듣기 설정`·`잡담듣기 설정`·`환호듣기 설정`과 `character:options`의 `tells`·`broadcast`·`cheer`로 켜고 끈다(`transport-protocol.md:227-232`). 즉 **서버 수신 거부는 이미 있다.**

#### 1.1.4 와이어 규칙

`transport-protocol.md` §version: `PROTOCOL_VERSION`(지금 64)은 "계약이 하위 비호환으로 바뀔 때" 올린다. 이 토픽은 `packages/shared/**`와 서버를 바꾸지 않고 클라이언트 표시만 바꾸므로 번호를 올릴 근거가 없다(D13).

### 1.2 Purpose

사용자가 이벤트 로그에서 보고 싶은 채팅 채널만 골라 보게 한다. 잡담·환호가 많아도 게임 결과 줄을 놓치지 않고, 보고 싶을 때 다시 켜면 숨겼던 줄이 버퍼에 남은 만큼 돌아온다. 분류 표는 이벤트 union 전체를 테스트로 대조해, 앞으로 이벤트가 늘어도 분류 누락이 조용히 지나가지 않게 한다.

### 1.3 Mergeable Unit Check

| 기준 | 판정 |
|---|---|
| 독립 배포 | 된다. 기본값이 모든 채널 켬(D7)이라 설정을 건드리지 않은 사용자의 화면은 지금과 같다(체크박스 묶음 하나가 더 보일 뿐). 서버·와이어 변경이 없어 서버와 클라이언트를 따로 배포해도 된다 |
| 독립 되돌림 | 된다. 되돌리면 이벤트 로그가 지금처럼 전부 보인다. `localStorage`에 남은 키는 읽는 곳이 없어 무해하다 |
| 다른 PR과 독립 | 된다. 병행 토픽 `title-description-commands`·`offline-memo-notes`(#346, 둘 다 PROTOCOL 65)와 **소스 파일이 겹치지 않는다**(§3.7). 유일한 접점은 이 토픽의 새 전수 표 테스트 `streamChannel.test.ts`에 그 토픽들이 더한 이벤트 행을 넣는 일이고, 나중에 병합하는 쪽이 넣는다(D12) |
| 결합 근거 | G1~G4는 한 사슬이다 — 분류(G1)는 UI(G2) 없이는 쓰이지 않고, UI는 보존(G3) 없이 새로고침마다 풀려 쓸모가 반감된다. 나누면 쓰는 곳 없는 모듈이나 매번 풀리는 토글이 배포된다. 세 갈래 모두 작아(새 소스 4개·새 테스트 7개·새 문서 1개, 기존 코드 2개·문서 3개 소폭) 한 PR이 적당하다 |

## 2. Goals

- **G1 채널 분류**: 모든 `ServerEvent`를 채널 9개(채팅 8 + `game`) 중 하나로 분류하는 순수 함수 `streamChannelOf(event)`. `chat:said`는 `channel` 값으로 가르고, 나머지는 타입으로 가른다. 분류 표는 §3.2의 전체 표와 같고, 테스트가 이벤트 union 133타입 전부를 대조한다.
- **G2 표시 필터 UI**: 이벤트 로그 바로 위에 체크박스 묶음 `채널 표시`(채팅 채널 8개)를 두고, 끈 채널의 줄을 이벤트 로그에서 숨긴다. `game` 채널과 본인 발화는 늘 보인다. 전투 로그·composer·오류 배너는 영향받지 않는다.
- **G3 보존**: 끈 채널 목록을 `localStorage`에 저장하고 앱을 다시 열면 복원한다. 저장소가 없거나 깨졌거나 던지면 기본값(모두 켬)으로 메모리에서만 동작한다.
- **G4 기준 문서**: 새 `docs/specs/social-chat-ui.md`(#62 기준 문서)를 만들고 `transport-shell.md` 모듈 목록과 `glossary.md`에 항목을 더한다.

## 3. Architecture

### 3.1 구성 요소

| 파일 | 종류 | 역할 | 상한 |
|---|---|---|---|
| `packages/client/src/components/streamChannel.ts` | 새 | `StreamChannel` 타입, 채팅 채널 순서·라벨 표 `CHAT_STREAM_CHANNELS`, `streamChannelOf(event)`, `streamChannelOfType(type)`(chat:said 제외 타입용), `isSelfAuthored(event, selfCharacterId)`, `filterEventStream(events, hidden, selfCharacterId)` | < 150줄 |
| `packages/client/src/components/channelFilterStorage.ts` | 새 | 저장 키·타입 가드(`isStoredHiddenChannels`), `loadHiddenChannels(storage)`·`saveHiddenChannels(storage, hidden)`. 예외를 삼키고 기본값을 돌려준다 | < 100줄 |
| `packages/client/src/components/useChannelFilter.ts` | 새 | React 훅. 초기값을 저장소에서 읽고(lazy init), 토글마다 새 `ReadonlySet`을 만들어 저장한다. `storage` 주입 seam(기본 `window.localStorage`를 try로 얻음) | < 100줄 |
| `packages/client/src/components/ChannelFilter.tsx` | 새 | `<fieldset><legend>채널 표시</legend>` + 채널마다 `<label><input type="checkbox">라벨</label>`. props `hidden`·`onToggle` 순수 컴포넌트 | < 100줄 |
| 위 넷의 테스트 + `streamChannel.property.test.ts` + `App.channelFilter.test.tsx` + `e2e/channelFilter.spec.ts` | 새 | §3.9 | 각 < 400줄 |
| `packages/client/src/App.tsx` | 수정 | 훅 호출, `otherEvents`를 `filterEventStream`으로 한 번 더 거름, `CombatLog`와 `EventLog` 사이에 `ChannelFilter` 렌더 | B + 14 |
| `packages/client/src/test/setup.ts` | 수정 | `afterEach`에 `localStorage.clear()` 1줄(테스트 사이 설정 누수 방지) | B + 2 |

`streamChannel.ts`는 `shared/protocol`의 타입만 import한다(`wsClient.ts`를 import하지 않음 — `combatLogFilter.ts` 선례, 순환 회피). `LoggedEvent`는 `import type`으로만 받는다(타입 import는 런타임 순환을 만들지 않는다; `EventLog.tsx` 선례).

### 3.2 채널 분류 표 (전체, union 133타입)

채널 id와 라벨(체크박스 순서 = 이 표 순서, D9):

| id | 라벨 | 이벤트 |
|---|---|---|
| `say` | 말 | `chat:said{channel:'say'}` |
| `pose` | 표현 | `chat:said{channel:'pose'}` |
| `action` | 감정표현 | `chat:acted`(세 시점 모두) |
| `yell` | 외침 | `chat:said{channel:'yell'}`, `chat:yellEchoed` |
| `tell` | 이야기 | `chat:tellSent`, `chat:told` |
| `broadcast` | 잡담 | `chat:said{channel:'broadcast'}` |
| `cheer` | 환호 | `chat:said{channel:'cheer'}` |
| `notice` | 공지 | `chat:notice`(모든 `notice.kind`) |
| `game` | (토글 없음, 늘 보임) | 아래 127타입 |

`game` 127타입(네임스페이스별, 개수):

| 네임스페이스 | 수 | 타입 |
|---|---|---|
| (없음) | 1 | `error` |
| `alias` | 1 | `alias:table` |
| `bank` | 3 | `bank:list`·`bank:result`·`bank:observed` |
| `board` | 6 | `board:listing`·`board:composing`·`board:posted`·`board:article`·`board:deleted`·`board:observed` |
| `character` | 5 | `character:stats`·`character:options`·`character:optionCleared`·`character:optionSet`·`character:saved` |
| `chat` | 2 | `chat:ignoreList`·`chat:ignoreChanged` |
| `combat` | 11 | `combat:attacked`·`combat:round`·`combat:observed`·`combat:aggro`·`combat:flee`·`combat:upDmgResult`·`combat:upDmgObserved`·`combat:upDmgExpired`·`combat:pvpAttacked`·`combat:pvpReceived`·`combat:pvpObserved` |
| `debug` | 1 | `debug:echo:result` |
| `forge` | 3 | `forge:composing`·`forge:made`·`forge:observed` |
| `info` | 2 | `info:result`·`info:observed` |
| `inventory` | 4 | `inventory:snapshot`·`inventory:added`·`inventory:removed`·`inventory:updated` |
| `item` | 22 | `item:gotGold`·`item:observed`·`item:got`·`item:dropped`·`item:droppedGold`·`item:put`·`item:taken`·`item:gotAll`·`item:equipped`·`item:unequipped`·`item:burned`·`item:incinerated`·`item:incinerateObserved`·`item:renamed`·`item:renameObserved`·`item:remembered`·`item:rememberObserved`·`item:bounced`·`item:consumed`·`item:given`·`item:received`·`item:giveObserved` |
| `magic` | 9 | `magic:cast`·`magic:received`·`magic:observed`·`magic:debuffObserved`·`magic:buffReceived`·`magic:buffObserved`·`magic:pvpReceived`·`magic:pvpObserved`·`magic:debuffReceived` |
| `mail` | 5 | `mail:composing`·`mail:sent`·`mail:letters`·`mail:deleted`·`mail:waiting` |
| `merchant` | 3 | `merchant:list`·`merchant:result`·`merchant:observed` |
| `progress` | 7 | `progress:trained`·`progress:studied`·`progress:taught`·`progress:learned`·`progress:teachObserved`·`progress:classChangeComposing`·`progress:classChanged` |
| `session` | 5 | `session:prompt`·`session:characterList`·`session:entered`·`session:resumed`·`session:farewell` |
| `shop` | 3 | `shop:list`·`shop:result`·`shop:observed` |
| `skill` | 8 | `skill:selfBuffResult`·`skill:selfBuffObserved`·`skill:selfBuffExpired`·`skill:meleeResult`·`skill:meleeReceived`·`skill:meleeObserved`·`skill:turnCooldownResult`·`skill:turnCooldownObserved` |
| `system` | 2 | `system:hello`·`system:reload` |
| `world` | 24 | `world:unveiled`·`world:room`·`world:presence`·`world:hid`·`world:hideObserved`·`world:searched`·`world:searchObserved`·`world:tracked`·`world:trackObserved`·`world:peeked`·`world:peekNoticed`·`world:peekObserved`·`world:stole`·`world:stealNoticed`·`world:stealObserved`·`world:doorResult`·`world:doorObserved`·`world:fell`·`world:fellObserved`·`world:recalled`·`world:recallObserved`·`world:prepared`·`world:prepareObserved`·`world:stealthFailed` |

합계: 채팅 채널 6타입(`chat:said`·`chat:yellEchoed`·`chat:tellSent`·`chat:told`·`chat:acted`·`chat:notice`) + `game` 127타입 = 133. 전투 로그 대상 29타입도 `game`이다 — 어차피 `EventLog`에 오지 않고(§3.5), 필터는 `EventLog` 입력에만 걸린다.

### 3.3 `streamChannel.ts`

```ts
export type ChatStreamChannel =
  'say' | 'pose' | 'action' | 'yell' | 'tell' | 'broadcast' | 'cheer' | 'notice'
export type StreamChannel = ChatStreamChannel | 'game'

// 체크박스 순서·라벨 — 방 범위 → 개인 → 전역 → 서버 공지 순(D9).
export const CHAT_STREAM_CHANNELS: readonly { id: ChatStreamChannel; label: string }[]

// chat:said.channel → 채널. 키가 채널 열거 전체라 열거가 늘면(예: 패거리말) 컴파일 오류가 난다(D10).
const SAID_CHANNEL: Readonly<Record<ChatSaidEvent['channel'], ChatStreamChannel>>

// chat:said를 뺀 채팅 채널 타입만 적는 희소 표. 여기 없는 타입은 'game'이다(D10·D12).
const CHAT_TYPE_CHANNEL: Readonly<Partial<Record<Exclude<ServerEvent['type'], 'chat:said'>, ChatStreamChannel>>>

export function streamChannelOfType(type: Exclude<ServerEvent['type'], 'chat:said'>): StreamChannel
export function streamChannelOf(event: ServerEvent): StreamChannel
export function isSelfAuthored(event: ServerEvent, selfCharacterId: string | null): boolean
export function filterEventStream(
  events: readonly LoggedEvent[],
  hidden: ReadonlySet<ChatStreamChannel>,
  selfCharacterId: string | null,
): readonly LoggedEvent[]
```

- `isSelfAuthored`: `chat:said`는 `selfCharacterId !== null && event.speakerCharacterId === selfCharacterId`, `chat:tellSent`는 늘 참, `chat:acted`는 `perspective === 'actor'`, 그 밖은 거짓(D5).
- `filterEventStream`: `hidden`이 비면 **입력 배열 참조를 그대로** 돌려준다(기본 상태에서 `EventLog`에 넘기는 배열이 지금과 같은 참조 의미를 갖는다). 아니면 `channel === 'game' || !hidden.has(channel) || isSelfAuthored(...)`인 항목만 순서대로 담은 새 배열이다. 입력과 `LoggedEvent` 객체는 바꾸지 않는다(불변).

### 3.4 저장 (`channelFilterStorage.ts`)

- 키 `muhan:eventLog:hiddenChannels:v1`, 값 `{"hidden":["broadcast","cheer"]}`(끈 채널만 저장, D7).
- 읽기: `storage.getItem` → `JSON.parse` → 타입 가드 `isStoredHiddenChannels`(객체이고 `hidden`이 문자열 배열인지 — 클라이언트 패키지는 `zod`에 의존하지 않고 shared도 `z`를 재노출하지 않으므로 의존성을 더하지 않는다) → 알려진 `ChatStreamChannel`만 남기고 중복 제거. 키 없음·파싱 실패·스키마 불일치·`getItem` 예외는 모두 빈 집합(모두 켬)이다. 알 수 없는 채널 이름은 버린다(다른 버전이 쓴 값에 관대).
- 쓰기: 토글마다 `setItem`. 예외(용량·보안 정책·사생활 모드)는 삼키고 메모리 상태는 유지한다. `console` 출력 없음.
- 저장 단위는 브라우저(origin)다. 캐릭터별로 나누지 않는다(D8). 다른 탭의 `storage` 이벤트로 동기화하지 않는다(§5).

### 3.5 App 연결

1. 최상위(훅 규칙상 `renderPhase` 밖)에서 `const channelFilter = useChannelFilter()`.
2. 기존 `splitCombatEvents` 뒤에 `const visibleOtherEvents = useMemo(() => filterEventStream(otherEvents, channelFilter.hidden, snapshot.session.characterId), [otherEvents, channelFilter.hidden, snapshot.session.characterId])`.
3. 진입 분기에서 `<CombatLog …/>`(:245)와 `<EventLog …/>`(:246) 사이에 `<ChannelFilter hidden={channelFilter.hidden} onToggle={channelFilter.toggle} />`, `EventLog`의 `events`를 `visibleOtherEvents`로 바꾼다.
4. `useComposer`의 `events`(:108)·`CombatLog`·오류 배너는 그대로 `snapshot.events`·`combatEvents`를 받는다 — 필터는 표시 전용이다.

`EventLog.tsx`는 고치지 않는다. 행이 seq 키 memo라 토글로 다시 나타난 행은 그 행만 새로 계산되고, 계속 보이던 행은 다시 직렬화하지 않는다.

### 3.6 UI (`ChannelFilter.tsx`)

- `<fieldset>` + `<legend>채널 표시</legend>` — 스크린리더가 묶음 이름을 읽는다. 체크박스 8개는 각각 `<label>`로 감싸 라벨 클릭·이름 계산이 된다. 체크 = 보임(`checked = !hidden.has(id)`).
- 탭(`role="tablist"`)을 쓰지 않는다 — 탭은 한 번에 하나만 고르는 패턴이라 여러 채널을 동시에 보는 이 필터와 의미가 맞지 않는다(D9).
- `disabled`를 두지 않는다. 연결 상태와 무관한 로컬 표시 설정이다.
- 라이브 영역·숨긴 줄 개수 표시는 두지 않는다(§5).
- 스타일은 인라인 최소(가로 나열 `display: flex; flex-wrap: wrap; gap`)이고 모듈 상수로 둔다(EventLog 선례 — 스타일시트 없음).

### 3.7 공유 파일 자리·동결·줄 수

행 번호는 develop 00aafe65 기준이고 착수 때 다시 잰다.

| 파일 | 이 토픽 자리 |
|---|---|
| `packages/client/src/App.tsx` | import: `./components/CastForm`(:10) 바로 뒤 `ChannelFilter` 1줄, `./components/SessionPrompt`·`StatsPanel`(:22-23) 뒤 `streamChannel`·`useChannelFilter` 2줄. 훅: `dismissError`(:154) 바로 뒤 주석 + 1줄. 필터: `splitCombatEvents` `useMemo`(:158-161) 바로 뒤 주석 + 4줄. 렌더: `CombatLog`(:245)·`EventLog`(:246) 사이 주석 + 1줄, `EventLog` `events` prop 수정 1줄 |
| `packages/client/src/test/setup.ts` | `cleanup()`(:10) 바로 뒤 1줄(+주석 1줄) |
| `docs/specs/transport-shell.md` | §클라이언트 목록의 `combatLogFilter.ts` 항목(:28) 바로 뒤 4항목(새 모듈), `App.tsx` 항목(:18) 끝에 한 문장 |
| `docs/glossary.md` | §소셜·채팅 용어 표 끝(`전 서버 공지` 행 :103) 바로 뒤 1행 `채널 표시 필터` |
| `docs/specs/social-chat.md` | :182 "범위 밖" 줄의 `채널별 스트림·감정표현 UI(#62)`를 `감정표현 UI(#62), 채널별 스트림은 social-chat-ui.md` 로 수정(줄 수 불변) |

**동결 파일(merge-base 대비 diff 0)**: `packages/shared/**` 전부, `packages/server/**` 전부, `packages/client/src/transport/**`(`wsClient.ts`·`appendBounded.ts`·`errorLifetime.ts` 포함), `packages/client/src/components/EventLog.tsx`·`CombatLog.tsx`·`combatLogFilter.ts`·`combatLogFilter.test.ts`·`describeEvent.ts`·`describe*Event.ts` 전부·`chatSaidParts.ts`·`ChatSaidLine.tsx`·`SayInput.tsx`, `packages/client/src/commandLine/**`, `packages/client/e2e/session.ts`·`stackReset.ts`·`seedObject.ts`, 기존 `App.*.test.tsx` 전부, `docs/specs/transport-protocol.md`.

**기존 파일 줄 수 상한**(B = merge-base 줄 수, 코드 상한 800):

| 파일 | B | 상한 |
|---|---|---|
| `packages/client/src/App.tsx` | 270 | B + 14 |
| `packages/client/src/test/setup.ts` | 11 | B + 2 |
| `docs/specs/transport-shell.md` | 164 | B + 5 |
| `docs/glossary.md` | 170 | B + 1 |
| `docs/specs/social-chat.md` | 191 | B + 0 |

새 파일은 테스트 포함 모두 400줄 미만이다. 가장 큰 `streamChannel.test.ts`는 `EXPECTED` 132행 + `chat:said` 5갈래라 약 220줄로 예상한다.

### 3.8 병행 토픽과의 관계

`title-description-commands`(#346 칭호·묘사)와 `offline-memo-notes`(#346 메모)가 같은 시기에 진행되고, 둘 다 새 `ServerEvent` 타입을 shared events와 클라이언트 `describeEvent`·분류 표(`combatLogFilter.ts`·`errorLifetime.ts` 및 그 테스트)에 더한다(PROTOCOL 65).

- **소스 분류는 깨지지 않는다.** 이 토픽의 소스 표는 희소 표 + 기본값 `game`(D12)이라 그 토픽들의 새 타입은 손대지 않아도 `game`(늘 보임)으로 분류된다. 그 토픽들의 새 이벤트는 칭호·묘사·메모 결과로 사람이 보낸 채팅이 아니므로 `game`이 맞다.
- **전수 표 테스트는 나중에 병합하는 쪽이 행을 더한다.** `streamChannel.test.ts`의 `EXPECTED`는 `Record<Exclude<EventType,'chat:said'>, StreamChannel>`이라 union이 늘면 `type-check`가 실패한다.
  - 이 토픽이 **먼저** 병합되면: 병행 토픽이 develop을 병합할 때 자기 새 타입마다 `'<type>': 'game',` 1행을 `EXPECTED`의 같은 네임스페이스 묶음 끝에 더한다(이미 `combatLogFilter.test.ts` `EXPECTED`에 하는 일과 같다). 이 파일은 그 토픽에 "이벤트 타입 전수 표 테스트 행 추가만 허용"하는 기존 파일 수정 예외로 넣는다.
  - 이 토픽이 **나중에** 병합되면: 이 토픽이 develop을 병합한 뒤 그 타입들의 행을 더한다.
  - 메모 토픽이 접속 때 "메모가 있습니다" 같은 알림을 더해도 `mail:waiting` 선례대로 `game`이다(D3).
- **겹치는 클라이언트 파일**: 이 토픽이 고치는 기존 소스는 `App.tsx`·`test/setup.ts` 둘뿐이고, 병행 토픽이 고칠 것으로 보이는 파일(`describeEvent.ts`·`combatLogFilter.ts`(+test)·`errorLifetime.ts`(+test)·`EventLog.tsx`의 `MULTILINE_EVENT_TYPES`·`interpretCommandLine.ts`·`interpretCoreVerbCommand.ts`·`commandLine/composer.ts`·새 `describe*Event.ts`)은 이 토픽이 모두 동결한다. 병행 토픽 스펙이 `App.tsx`를 동결 목록에 두면(지금까지 #346 토픽들의 관례 — class-change-command §3.8) 텍스트 충돌은 없다. 묘사 composer 등으로 `App.tsx`를 고쳐야 하면 이 토픽 자리(`CombatLog`·`EventLog` 사이, `dismissError` 뒤)와 변경되지 않은 줄 둘 이상 떨어진 자리를 쓰도록 그 스펙에 적는다.
- **`PROTOCOL_VERSION`**: 이 토픽은 번호를 쓰지 않으므로 병행 토픽의 65 경합에 끼지 않는다.
- **문서**: 이 토픽은 `transport-shell.md`·`glossary.md`·새 `social-chat-ui.md`를 고친다. 병행 토픽 기준 문서(`growth-personal-commands.md`)·`transport-protocol.md`와 겹치지 않는다. `glossary.md`는 병행 토픽도 용어를 더할 수 있으나 이 토픽 자리는 §소셜·채팅 용어 표 끝이라 성장 용어 자리와 떨어져 있다.

### 3.9 테스트 계획

**단위 — 분류 (`streamChannel.test.ts`)**
- `EXPECTED: Readonly<Record<Exclude<EventType, 'chat:said'>, StreamChannel>>` 132행이 §3.2 표와 같고, 각 타입에 `streamChannelOfType(type) === EXPECTED[type]`(`it.each`). 표 머리 주석에 "새 타입을 더하면 이 표에 행을 더한다. 사람이 보낸 채팅이면 `streamChannel.ts` `CHAT_TYPE_CHANNEL`에도 넣는다"를 적는다.
- `SAID_EXPECTED: Record<ChatSaidEvent['channel'], ChatStreamChannel>` 5행 — 갈래마다 `serverEventSchema`를 통과하는 `chat:said` 픽스처로 `streamChannelOf`를 본다(`combatLogFilter.test.ts` FIXTURES의 와이어 유효성 단언 선례).
- 채팅 6타입은 와이어 유효 픽스처로 `streamChannelOf(event) === streamChannelOfType(type)`(두 진입점 일치).
- `CHAT_STREAM_CHANNELS`가 8개, id 중복 없음, 순서·라벨이 §3.2와 같음.
- `isSelfAuthored`: say/broadcast 본인·타인·`selfCharacterId` null·화자 null(투명), `tellSent` 참, `told` 거짓, `acted` actor/target/observer.
- `filterEventStream`: 빈 `hidden`이면 같은 참조, `game` 줄 보존, 끈 채널의 타인 줄 제거·본인 줄 보존, 순서 보존, 입력 불변(`Object.freeze` 입력).

**property (`streamChannel.property.test.ts`, fast-check)** — 생성기는 채팅 6타입(가능한 모든 `chat:said` 채널·`acted` 시점 포함) + `game` 대표 타입 몇 개의 와이어 유효 이벤트, 임의 `hidden ⊆ 채팅 채널 8개`, `selfCharacterId ∈ {null, 화자 id 중 하나, 무관 id}`.
1. 결과는 입력의 부분 수열(seq 순서 보존, 항목 참조 동일).
2. `game` 항목과 본인 항목은 모두 남는다.
3. 항목이 빠지는 것 ⇔ 채널이 `hidden`에 있고 본인 항목이 아님.
4. `hidden = ∅`이면 결과 === 입력.
5. 단조성: `hidden₁ ⊆ hidden₂`면 `filter(hidden₂)` ⊆ `filter(hidden₁)`. 한 채널을 껐다 켜면 원래 결과와 같다.

**단위 — 저장 (`channelFilterStorage.test.ts`)**: 왕복(save → load), 키 없음·`"{"`·`{"hidden":"x"}`·`null`·알 수 없는 채널·중복 → 정의대로, `getItem`·`setItem`이 던지는 가짜 저장소에서 예외가 새지 않음. property: 임의 문자열을 넣어도 `load`가 던지지 않고 결과가 알려진 채널의 부분집합.

**단위 — 훅·컴포넌트**: `useChannelFilter.test.tsx`(초기 복원, 토글이 새 Set 참조·저장 호출, 저장소 미주입·`window.localStorage` 접근 예외 시 메모리 동작). `ChannelFilter.test.tsx`(`group` 이름 `채널 표시`, 체크박스 8개가 라벨 이름으로 찾아짐, 체크 상태 = `!hidden.has`, 클릭·Space 키로 `onToggle(id)`).

**통합 — App (`App.channelFilter.test.tsx`)**, 가짜 소켓(`appHarness.testutil.ts` `driveToEntered`·`emit`) 사용:
- 다른 화자의 `chat:said` broadcast·say, `chat:notice`, `chat:told`, `world:presence`를 emit → 모두 이벤트 로그에 보임(기본 모두 켬).
- `잡담` 체크 해제 → 잡담 줄만 사라지고 나머지·전투 로그 그대로. 이어서 본인 화자 broadcast emit → 보임(D5). 다시 체크 → 숨겼던 줄이 원래 자리(seq 순)에 돌아옴.
- 해제 상태가 `localStorage`에 기록되고, 언마운트 뒤 다시 렌더하면 해제가 복원됨. 저장 값이 깨져 있으면 모두 켬.
- 공지를 끈 상태에서 `mail:composing`이 와도 composer가 열림(필터가 composer 입력을 바꾸지 않음).

**e2e (`e2e/channelFilter.spec.ts`)** — 시드 캐릭터 하나뿐이라 남의 채팅 숨김은 App 통합 테스트가 맡고, e2e는 실브라우저의 보존·연결을 본다.
1. 진입 → `채널 표시` 묶음과 체크박스 8개가 모두 체크로 보임.
2. `말` 해제 → 말 입력란으로 발화 → 본인 `[말]` 줄이 이벤트 로그에 보임(D5), `system:hello` 줄도 그대로(`game`).
3. 새로고침 → 다시 진입 → `말`이 해제 상태로 복원(`localStorage`).
4. `말` 다시 체크 → 새로고침 뒤에도 체크.
Playwright는 테스트마다 새 브라우저 컨텍스트라 저장소가 비어 시작한다.

**회귀**: 기존 `App.*.test.tsx`·`EventLog*.test.tsx`·e2e 세 스펙은 수정 없이 통과해야 한다(기본값 모두 켬, `EventLog` 동결). 커버리지 80% 게이트 유지.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 범위 | #62 "채널 메시지 스트림 필터" 한 항목. 이벤트 로그 표시 필터·분류·보존만 한다. 입력 보조·소셜 패널·E7 남은 토픽 UI는 별도 | 이슈 체크리스트의 한 줄이 한 토픽이다. 다른 항목은 각자 입력 해석·패널 설계가 필요하다 |
| D2 서버 수신 거부와의 경계 | 클라이언트 표시 필터만 한다. 서버 수신 거부(`이야기듣기`·`잡담듣기`·`환호듣기`, PIGNOR·PNOBRD·PNOBR2)는 #331에서 이미 이식됐으므로 고치지도 연결하지도 않는다. 체크박스와 서버 설정을 동기화하지 않는다 | 원본에서 끌 수 있는 채널은 이 셋뿐이고 이미 포트에 있다(1.1.3). 둘은 의미가 다르다 — 서버 거부는 **받지 않음**(다시 켜도 그동안 것은 없음, 이야기는 발신자에게 거부 문구, 캐릭터에 저장), 표시 필터는 **받되 숨김**(다시 켜면 돌아옴, 브라우저에 저장). 묶으면 체크박스 하나가 원본 비용 규칙(잡담 HP)과 상관없는 서버 상태를 바꾸고, 이야기 발신자에게 거부 문구가 가는 부작용이 생긴다. 원본에 없는 말·외침·표현·감정표현·공지 끄기를 서버 수신 거부로 새로 만드는 것은 원본 이탈이라 후속으로도 떼지 않는다 |
| D3 채널 분류 | §3.2 표. 채팅 채널 8개는 사람이 보낸 채팅과 서버 공지만, 그 밖(명령 결과·방 상태·거래·전투·듣기거부 결과·편지 도착·게시판 관찰)은 `game` | 이슈가 고르려는 대상이 "전역 잡담·환호·외침·이야기·방 말·공지"다. `chat:ignoreList`·`chat:ignoreChanged`는 본인 명령 결과라 숨기면 명령이 무시된 것처럼 보인다. `mail:waiting`은 본인 한 사람에게 오는 상태 통지라 전 서버 공지와 다르다 |
| D4 표현·감정표현 분리 | `pose`(표현)와 `chat:acted`(감정표현)를 따로 두고, 말(`say`)과도 나눈다. 외침 전파(`chat:yellEchoed`)는 외침에 넣는다 | `glossary.md`가 "표현"과 "감정표현"을 섞어 쓰지 말라고 정한다. 감정표현은 정해진 동사의 반복 문구라 말과 따로 끄고 싶은 수요가 있다. 외침 전파는 같은 외침의 다른 수신자 줄이다 |
| D5 본인 발화 | 채널을 꺼도 본인이 보낸 줄(`chat:said` 화자 = 본인, `chat:tellSent`, `chat:acted` actor 시점)은 보인다 | 말 입력란은 성공 때 초안만 비우고 따로 확인을 주지 않아, 돌아온 줄이 유일한 송신 확인이다. 잡담·환호는 체력을 쓰므로 보냈는지 모르면 다시 보내 손해를 본다. 대상 시점(`acted` target, `told`)은 남이 보낸 것이라 채널을 따른다 |
| D6 숨긴 줄 처리 | 숨긴 줄도 WsClient 버퍼(`EVENT_LOG_LIMIT` 200, 전투·이벤트 로그 공용)에 그대로 남고 다시 켜면 돌아온다. 채널별 버퍼·상한 변경은 하지 않는다 | 표시 필터는 렌더 직전에만 걸어 `wsClient.ts`를 동결한다. 숨긴 줄도 200건 상한을 차지하지만 지금도 같은 줄이 보이는 채로 상한을 차지하므로 회귀가 아니다. 채널별 버퍼는 상한 의미를 바꾸는 별도 설계다(§5) |
| D7 기본값·저장 형식 | 기본은 모두 켬. **끈 채널만** 저장한다(`{"hidden":[…]}`) | 기본 화면이 지금과 같아 회귀가 없다. 켠 채널 대신 끈 채널을 저장하면 나중에 채널이 늘 때(패거리말 등) 새 채널이 기본으로 켜진다 |
| D8 보존 범위 | `localStorage`, origin 단위. 캐릭터별로 나누지 않고 세션 저장(`sessionStorage`)도 쓰지 않는다 | 보고 싶은 채널은 화면 앞 사람의 취향이라 브라우저에 두는 것이 자연스럽다. 새로고침·재접속마다 풀리면 매번 다시 꺼야 한다. 캐릭터별 키는 캐릭터 전환 시 상태 교체 로직을 더하는 비용에 비해 이득이 적다 |
| D9 UI 형태 | 이벤트 로그 바로 위 `fieldset`/`legend` 체크박스 8개, 순서 말·표현·감정표현·외침·이야기·잡담·환호·공지. 탭·토글 버튼(`aria-pressed`)·드롭다운은 쓰지 않는다 | 여러 채널을 동시에 켜는 다중 선택이라 네이티브 체크박스가 의미·키보드(Tab·Space)·스크린리더 이름을 그대로 준다. 탭은 단일 선택 패턴이다. 순서는 범위가 좁은 것(방) → 개인 → 전역 → 서버다 |
| D10 분류 누락 방지 | `chat:said` 채널 표는 `Record<channel, …>` 전수(소스 컴파일 오류), 타입 표는 테스트 `EXPECTED`가 union 전수(테스트 컴파일 오류). 소스 타입 표는 희소 + 기본 `game` | 채팅 채널 열거가 늘면(패거리말·결혼말) 반드시 분류를 정하게 한다. 새 이벤트 타입은 대부분 게임 결과라 기본값이 맞고, 전수 테스트가 추가자에게 한 번은 분류를 보게 한다 |
| D11 전투 로그와의 관계 | 기존 전투/나머지 분리는 그대로 두고, 채널 필터는 그 뒤 `EventLog` 입력에만 건다. 전투 로그 필터 UI는 만들지 않는다. `combatLogFilter.ts`는 동결 | 채팅 이벤트는 전투 로그 대상이 아니다. 두 분류는 축이 다르다(패널 배치 vs 채팅 채널) — 한 표로 합치면 병행 토픽이 매번 고치는 `combatLogFilter.ts`와 충돌한다 |
| D12 병행 토픽 | 소스 희소 표 + 기본 `game`으로 병행 토픽의 새 이벤트가 이 토픽 소스를 건드리지 않게 한다. 전수 표 테스트 `EXPECTED`는 나중에 병합하는 쪽이 행을 더한다(§3.8) | 병행 두 토픽은 이 토픽과 PR 순서가 정해져 있지 않다. 소스 충돌 0, 테스트는 1행씩이라 `combatLogFilter.test.ts` `EXPECTED`에 이미 하는 일과 비용이 같다 |
| D13 프로토콜 | 와이어·shared·서버 변경 없음, `PROTOCOL_VERSION` 유지, `transport-protocol.md` 동결 | 번호는 계약이 하위 비호환으로 바뀔 때만 올린다(1.1.4). 이 토픽은 받은 이벤트의 표시만 바꾼다 |
| D14 필터 함수 위치 | 분류·필터 순수 함수는 `components/streamChannel.ts`, 저장은 `components/channelFilterStorage.ts`, 상태는 훅 `useChannelFilter`. App은 연결만 | `combatLogFilter.ts`와 같은 자리·형태다. App.tsx에 로직을 넣지 않아 줄 수 증가를 14줄 안으로 묶는다. 순수 함수라 property 테스트가 쉽다 |
| D15 기준 문서 | 새 `docs/specs/social-chat-ui.md`(#62 웹 클라이언트 소셜·채팅 UI 기준 문서)를 만들고 §채널 스트림 필터 절을 둔다. `transport-shell.md`는 모듈 목록 항목만, `social-chat.md`는 범위 밖 줄의 가리킴만 고친다 | 이슈 하나에 기준 문서 하나(thief-search-skills·growth-personal-commands 선례). #62의 다음 부분(입력 보조·소셜 패널)이 같은 문서에 절을 더한다. `social-chat.md`는 E7 서버·와이어 기준이라 UI 절을 섞지 않는다 |
| D16 용어 | 사용자에게 보이는 이름은 "채널 표시"(묶음), 문서 용어는 "채널 표시 필터". `glossary.md`에 "듣기 거부(서버, 받지 않음)와 다르다"를 적는다 | 원본 `잡담듣기` 등과 이름이 겹쳐 보이지 않게 "듣기"를 쓰지 않는다 |

## 5. Non-goals

- 서버 수신 거부 변경·연동(D2), 원본에 없는 채널 수신 거부 신설.
- 채널별 버퍼·`EVENT_LOG_LIMIT` 변경·숨긴 줄 개수 표시·"모두 켜기/끄기" 버튼(D6).
- 탭별 별도 로그 패널, 채팅 전용 창, 채널별 색(원본 ANSI 색 재현 포함).
- 전투 로그 필터, `game` 채널 세분(명령 결과·방 상태 숨기기).
- 캐릭터별·서버 저장, 다른 탭 사이 실시간 동기화(`storage` 이벤트).
- 패거리말·결혼말 등 E7 토픽 4의 채널(그 토픽이 `chat:said` 열거를 늘리면 D10이 분류를 강제한다).
- 입력 보조(채널·귓속말·감정표현), 소셜 패널(#62 다른 항목).

## 6. Open Questions

없음. 작성 중 나온 질문은 결정으로 닫았다.

- 서버 수신 거부를 이 토픽에서 다루거나 후속으로 떼는가 → 원본의 세 거부는 이미 이식됐고 나머지 채널은 원본에 거부가 없다. 다루지도 떼지도 않는다(D2).
- 표현·감정표현을 말과 묶는가 → 셋 다 나눈다(D4, 용어집).
- 본인 발화도 숨기는가 → 보인다(D5).
- 숨긴 줄을 버리는가 → 버퍼에 남긴다(D6).
- 캐릭터별 저장인가 → 브라우저 단위(D8).
- 병행 토픽 새 이벤트로 분류 테스트가 깨지는가 → 소스는 기본값, 테스트는 나중 병합 쪽이 행 추가(D12).
- `PROTOCOL_VERSION`을 올리는가 → 올리지 않는다(D13).

## 7. Related Documents

- 원본: `legacy/muhan/src/mtype.h:348`(PNOBRD)·`:380`(PIGNOR)·`:395`(PNOBR2), `command5.c:850-915`(`flag_list`·`set` 키 표), `io.c:895-940`(`broadcast`·`broadcast2`·`broadcast_all`), `command4.c:429`(이야기 PIGNOR)·`:550`(잡담)·`:613`(환호)
- [`docs/specs/social-chat.md`](../../docs/specs/social-chat.md) — 감정표현·전 서버 공지 와이어와 송신 조건
- [`docs/specs/freechat-permission-seam.md`](../../docs/specs/freechat-permission-seam.md) — 방·전역 채널 전달, 수신 거부 fan-out
- [`docs/specs/character-flags.md`](../../docs/specs/character-flags.md) §수신 거부 — `noTells`·`noBroadcast`·`noCheer`
- [`docs/specs/transport-protocol.md`](../../docs/specs/transport-protocol.md) — `chat:*` 이벤트, 설정 키, 버전 규칙
- [`docs/specs/transport-shell.md`](../../docs/specs/transport-shell.md) — 클라이언트 모듈 목록, `EventLog`·`CombatLog`·`combatLogFilter`
- [`docs/specs/mail.md`](../../docs/specs/mail.md)·[`docs/specs/bulletin-boards.md`](../../docs/specs/bulletin-boards.md) — `mail:waiting`·`board:observed`, composer 계약
- `docs/glossary.md` §소셜·채팅 용어
- 이슈 #62(E13), #37(E7), 병행 토픽 `title-description-commands`·`offline-memo-notes`(#346)
