# 소셜·채팅 UI (E13)

> 에픽 #62 "E13: 웹 클라이언트 UI — 소셜·채팅"의 기준 문서다. 웹 클라이언트가 채팅·소셜 이벤트를 어떻게 보이고 다루는지를 정한다. 서버 동작과 와이어는 [`social-chat.md`](social-chat.md)·[`freechat-permission-seam.md`](freechat-permission-seam.md)·[`protocol-commands.md`](protocol-commands.md)·[`protocol-events.md`](protocol-events.md)가 담당한다.

## 개요

| 범위 | 상태 |
|---|---|
| 채널 스트림 필터 | 구현됨(아래 절) |
| 입력 보조(채널·귓속말·감정표현) | 후속. 이 문서에 절을 더한다 |
| 소셜 패널 | 후속. 이 문서에 절을 더한다 |

## 채널 스트림 필터

`채널 표시` 체크박스 11개로 보고 싶은 채팅 채널만 고른다. 넓은 화면은 입력 영역의 `추가 입력`에 접어 두고, 좁은 화면은 메뉴에서 여는 `설정` 패널에 있다. **클라이언트 표시 필터**다. 서버는 이벤트를 그대로 보내고, 숨긴 줄은 이벤트 버퍼에 남아 다시 켜면 원래 자리로 돌아온다. 와이어·서버·shared를 바꾸지 않으므로 `PROTOCOL_VERSION`과 무관하다.

### 구성 요소

모두 `packages/client/src/components/`에 있다.

| 파일 | 역할 |
|---|---|
| `streamChannel.ts` | 채널 순서·라벨 표 `CHAT_STREAM_CHANNELS`(채널 id의 단일 출처, `ChatStreamChannel` 타입을 여기서 끌어낸다), 분류 `streamChannelOf(event)`·`streamChannelOfType(type)`, 본인 발화 판정 `isSelfAuthored`, 필터 `filterEventStream`. 순수 함수이고 다른 모듈에서는 타입만 import한다 |
| `channelFilterStorage.ts` | 끈 채널 목록의 읽기 `loadHiddenChannels`·쓰기 `saveHiddenChannels`. 실패를 모두 삼킨다 |
| `useChannelFilter.ts` | 상태 훅. 마운트할 때 저장소를 한 번 읽고, 토글마다 새 `ReadonlySet`을 만들어 저장한다. `{ hidden, toggle }`을 돌려주며 `toggle` 참조는 바뀌지 않는다 |
| `ChannelFilter.tsx` | 체크박스 묶음 순수 컴포넌트(props `hidden`·`onToggle`) |

### 채널 분류

모든 `ServerEvent`는 채널 12개 중 하나에 든다. 표의 순서가 체크박스 순서다(방 → 개인 → 전역 → 서버).

| id | 라벨 | 이벤트 |
|---|---|---|
| `say` | 말 | `chat:said{channel:'say'}` |
| `pose` | 표현 | `chat:said{channel:'pose'}` |
| `action` | 감정표현 | `chat:acted`(세 시점 모두) |
| `yell` | 외침 | `chat:said{channel:'yell'}`, `chat:yellEchoed`(인접 방 전파) |
| `tell` | 이야기 | `chat:tellSent`, `chat:told` |
| `group` | 그룹말 | `group:said` |
| `family` | 패거리말 | `family:said` |
| `marriage` | 사랑말 | `marriage:said` |
| `broadcast` | 잡담 | `chat:said{channel:'broadcast'}` |
| `cheer` | 환호 | `chat:said{channel:'cheer'}` |
| `notice` | 공지 | `chat:notice`(모든 kind) |
| `game` | (체크박스 없음) | 그 밖의 모든 타입. 늘 보인다 |

- 채팅 채널에는 사람이 보낸 채팅과 전 서버 공지만 넣는다. 듣기거부 목록·토글 결과(`chat:ignoreList`·`chat:ignoreChanged`)는 본인 명령의 결과이고, 편지 도착(`mail:waiting`)과 게시판 관찰(`board:observed`)은 게임 상태 통지라 `game`이다.
- `chat:said`는 `channel` 값으로 가른다. 이 표는 채널 열거 전체를 키로 요구해, 열거가 늘면 소스가 컴파일되지 않는다.
- 나머지 타입은 채팅 8타입만 적은 희소 표로 가르고, 표에 없으면 `game`이다.

**새 이벤트 타입을 더할 때**: `streamChannel.test.ts`의 `EXPECTED`가 `chat:said`를 뺀 이벤트 타입 전체를 키로 요구하므로 `type-check`가 실패한다. 이 표에 행을 더한다. 게임 결과라면 `'<type>': 'game'` 한 줄이면 되고 소스는 고치지 않는다. 사람이 보낸 채팅이면 `streamChannel.ts`의 `CHAT_TYPE_CHANNEL`에도 넣는다.

### 보이는 줄의 규칙

`filterEventStream(events, hidden, selfCharacterId)`는 다음 중 하나에 드는 줄만 수신 순서대로 남긴다.

1. `game` 채널의 줄
2. 끄지 않은 채널의 줄
3. 본인이 보낸 줄 — `chat:said`·`group:said`·`family:said`의 화자 id가 본인, `chat:tellSent`, `chat:acted`의 `actor` 시점, `marriage:said`의 `sent` 방향

본인이 보낸 줄을 남기는 까닭은 돌아온 줄이 유일한 송신 확인이기 때문이다. 대상 시점(`chat:acted`의 `target`, `chat:told`, `marriage:said`의 `received`)은 남이 보낸 것이라 채널을 따른다. 화자가 가려진 줄(`speakerCharacterId`가 `null`)은 본인으로 보지 않는다.

끈 채널이 없으면 입력 배열 참조를 그대로 돌려준다.

숨긴 줄도 `WsClient`의 이벤트 버퍼(`EVENT_LOG_LIMIT` 200건, 모든 이벤트 공용)를 차지한다. 상한에 밀려 버퍼에서 빠진 줄 가운데 사람의 말은 끈 채널의 것까지 한 묶음으로 최근 100건을 더 두고(`olderChat`), `대화` 탭에만 보인다([`transport-shell.md`](transport-shell.md)). 채널을 다시 켜면 이 줄도 `대화` 탭에 돌아온다. 공지와 100건 밖으로 밀려난 말은 돌아오지 않는다.

### 저장

- 저장소는 `localStorage`, 키는 `muhan:eventLog:hiddenChannels:v1`, 값은 끈 채널만 담은 `{"hidden":["broadcast","cheer"]}`이다. 끈 쪽을 저장하므로 나중에 더해진 채널은 켜진 채로 시작한다.
- 저장 단위는 브라우저(origin)다. 캐릭터별로 나누지 않고, 열려 있는 다른 탭과 실시간으로 맞추지 않는다.
- 키 없음·JSON 파싱 실패·형식 불일치·읽기 예외는 모두 "모두 켬"으로 시작한다. 알 수 없는 채널 이름은 그것만 버린다.
- 쓰기 예외(용량·보안 정책)는 삼키고 화면 상태를 유지한다. `window.localStorage` 접근 자체가 막혀 있거나 값이 `undefined`이면 저장소가 없는 것으로 보고, 읽기와 쓰기 없이 메모리에서만 동작한다.

### 로그의 탭과의 관계

로그(`GameLog`)는 하나이고, 채널 표시와 보기 탭(`전체`·`전투`·`대화`)이 같은 이벤트를 차례로 거른다.

1. 채널 표시에서 끈 채널의 줄을 뺀다(`filterEventStream`). 모든 탭에 걸린다. 끈 채널의 줄은 `대화` 탭에서도 나오지 않는다(본인이 보낸 줄은 남는다).
2. 고른 탭에 맞는 줄만 남긴다(`logCategoryOf`의 `tab`). `대화`에는 위 표의 채팅 채널 11개가, `전투`에는 전투 이벤트(`isCombatLogEvent`)가 보인다. 아이템·이동·알림 줄과 방 띠는 `전체`에만 보인다. 게임 중에 받은 거절의 `알림` 줄만 모든 탭에 보인다. 게임에 들어가기 전에 받은 거절은 `전체`에만 보인다.

- 전투 이벤트는 모두 `game` 채널이라 채널 표시로 숨길 수 없다. 방 띠도 채널 표시와 무관하다([`world-view.md`](world-view.md) §로그의 방 띠).
- 채팅 줄의 분류 이름은 위 표의 라벨(`말`·`이야기`·`잡담` 등)과 같다. 분류마다 쓰는 색은 [`DESIGN.md`](../../DESIGN.md)의 "로그 한 줄"이 기준이다.
- 고른 탭은 저장하지 않는다. 새로 열거나 다시 접속하면 `전체`다.

### App 연결과 UI

- `App.tsx`가 `useChannelFilter`의 상태를 가지고, `GameScreen`이 끈 채널을 `GameLog`에 넘긴다. `useComposer`와 오류 배너는 거르지 않은 입력을 받고, 거절의 `알림` 줄은 채널 표시로 거르지 않는다. 그래서 채널을 꺼도 편지·게시판 쓰기 composer가 정상으로 열린다.
- `ChannelFilter`는 넓은 화면에서는 `InputArea`의 `추가 입력`, 좁은 화면에서는 `SettingsPanel` 안에 있다. `<fieldset>`의 첫 자식은 `<legend>채널 표시</legend>`이고, 그다음 `<div>` 하나가 `<label>`로 감싼 네이티브 체크박스를 담는다. 체크가 보임이다.
- 배치 스타일(`flex`)은 안쪽 `<div>`에만 준다. `<legend>`가 `<fieldset>`의 특별한 자식이라 `<fieldset>`에 주면 배치가 브라우저마다 다를 수 있다. 이 `<div>`에는 역할과 이름을 주지 않는다.
- 연결 상태와 무관한 로컬 설정이라 미연결이어도 막지 않는다.

### 서버 수신 거부와의 차이

서버에는 원본에서 옮긴 수신 거부(`이야기듣기`·`잡담듣기`·`환호듣기`, [`character-flags.md`](character-flags.md)의 "수신 거부" 항목)가 따로 있다. 둘은 연결하지 않는다.

| | 서버 수신 거부 | 채널 표시 필터 |
|---|---|---|
| 동작 | 받지 않는다 | 받되 숨긴다 |
| 다시 켰을 때 | 그동안의 줄은 없다 | 버퍼에 남은 줄이 돌아온다. 버퍼에서 밀려난 사람의 말은 최근 100건까지 `대화` 탭에 돌아온다 |
| 상대에게 | 이야기 발신자에게 거부 문구가 간다 | 영향이 없다 |
| 저장 | 캐릭터 | 브라우저 |
| 대상 | 이야기·잡담·환호 | 체크박스가 있는 채팅 채널 모두(11개) |

### 두지 않는 것

채널마다 나눈 버퍼, 숨긴 줄 개수, 모두 켜기·끄기 버튼, `game` 채널 세분은 두지 않는다. 색은 말, 이야기, 그 밖의 채널 세 묶음으로만 나눈다. 로그의 새 글 버튼은 지금 보이는 줄만 세므로 숨긴 줄의 수를 알리지 않는다([`transport-shell.md`](transport-shell.md)). 안 본 것의 표시는 나에게 온 이야기에만 두고 다른 채널에는 두지 않는다. 이야기를 껐으면 이 표시도 보이지 않는다.

### 테스트

경로는 `packages/client/` 기준이다.

| 파일 | 보는 것 |
|---|---|
| `src/components/streamChannel.test.ts` | 이벤트 타입 전수 분류, 본인 발화 판정, 필터 |
| `src/components/streamChannel.property.test.ts` | 부분 수열·보존·단조성 불변식 |
| `src/components/channelFilterStorage.test.ts` | 저장 형식, 깨진 값, 저장소 예외 |
| `src/components/useChannelFilter.test.tsx` | 복원, 토글 저장, 연속 토글, `localStorage` 접근 거부와 `undefined` |
| `src/components/ChannelFilter.test.tsx` | 묶음 이름, 라벨, 클릭·Space, 배치 요소 |
| `src/App.channelFilter.test.tsx` | 숨김·원래 자리 복귀, 전투 줄·composer 불변, 보존, 미연결 상태의 조작 |
| `e2e/channelFilter.spec.ts` | 실브라우저에서 본인 발화 표시와 다시 로드한 뒤 복원 |

전역 테스트 셋업(`src/test/setup.ts`)은 테스트마다 `localStorage`를 비운다.

## 관련 문서

- [`social-chat.md`](social-chat.md) — 감정표현과 전 서버 공지의 서버 동작·와이어
- [`freechat-permission-seam.md`](freechat-permission-seam.md) — 방·전역 채널 전달
- [`transport-shell.md`](transport-shell.md) — 클라이언트 모듈 목록, `GameLog`
- [`mail.md`](mail.md)·[`bulletin-boards.md`](bulletin-boards.md) — composer를 여는 쓰기 허락 이벤트

## Decisions

| Decision | Rationale |
|---|---|
| 서버 수신 거부와의 경계: 클라이언트 표시 필터만 하고 서버 수신 거부와 동기화하지 않는다 | 원본에서 끌 수 있는 채널은 이야기·잡담·환호 셋뿐이고 이미 옮겨져 있다. 거부는 받지 않는 것, 필터는 받되 숨기는 것이라 묶으면 체크박스가 이야기 발신자에게 거부 문구를 보내는 부작용을 낳는다 |
| 채널 분류: 채팅 채널에는 사람이 보낸 채팅과 서버 공지만 넣고 나머지는 `game`으로 늘 보인다 | 본인 명령의 결과를 숨기면 명령이 무시된 것처럼 보인다. 편지 도착은 본인 한 사람에게 오는 상태 통지라 전 서버 공지와 다르다 |
| 표현·감정표현 분리: 말·표현·감정표현을 따로 두고 외침의 인접 방 전파는 외침에 넣는다 | [`glossary.md`](../glossary.md)가 표현과 감정표현을 구분한다. 감정표현은 정해진 문구가 반복돼 따로 끄고 싶을 수 있다. 외침 전파는 같은 외침의 다른 수신자 줄이다 |
| 본인 발화: 채널을 꺼도 본인이 보낸 줄은 보인다 | 돌아온 줄이 유일한 송신 확인이다. 잡담·환호는 체력을 쓰므로 보냈는지 모르면 다시 보내 손해를 본다 |
| 숨긴 줄 처리: 버퍼에 그대로 두고 다시 켜면 돌아온다 | 렌더 직전에만 거르므로 버퍼는 채널 표시를 모른다. 숨긴 줄이 상한을 차지하는 것은 보일 때와 같다 |
| 밀려난 대화: 버퍼의 상한에 밀려난 사람의 말만 한 묶음으로 100건 더 둔다. 채널마다 나누지 않는다(#62) | 전투가 길면 200건이 금방 차서 앞서 나눈 대화가 사라진다. 채널마다 나누면 상태와 규칙이 늘어난다 |
| 밀려난 말의 끈 채널: 끈 채널의 말도 남긴다(#62) | 다시 켜면 돌아온다는 규칙과 같다 |
| 기본값·저장 형식: 기본은 모두 켬이고 끈 채널만 저장한다 | 채널이 늘면 새 채널이 켜진 채로 시작한다 |
| 보존 범위: `localStorage`에 origin 단위로 둔다 | 보고 싶은 채널은 화면 앞 사람의 취향이다. 캐릭터별 키는 전환 때 상태를 바꾸는 비용에 비해 이득이 적다 |
| UI 형태: 탭·토글 버튼·드롭다운이 아니라 네이티브 체크박스 묶음 | 여러 채널을 함께 켜는 다중 선택이다. 이름·키보드 조작·스크린 리더 의미를 그대로 얻는다 |
| 분류 누락 방지: `chat:said` 채널은 소스 표가, 이벤트 타입은 테스트 `EXPECTED`가 전수를 요구한다. 소스 타입 표는 희소 표 + 기본값 `game`이다 | 채팅 채널이 늘면 반드시 분류를 정하게 한다. 새 이벤트 타입은 대부분 게임 결과라 기본값이 맞고, 여러 토픽이 같은 소스 표를 고쳐 충돌하지 않는다 |
| 전투 로그와의 관계: 전투 로그 분리 뒤 `EventLog` 입력에만 걸고 `combatLogFilter.ts`와 표를 합치지 않는다 | 패널 배치와 채팅 채널은 다른 축이다. (두 로그를 합친 뒤에는 아래 "로그 하나와 탭" 행을 따른다. 두 표를 합치지 않는 것은 그대로다) |
| 로그 하나와 탭(#455): 두 로그를 합치고 `전체`·`전투`·`대화` 탭으로 거른다. 채널 표시는 모든 탭에 먼저 건다 | 말과 전투가 일어난 순서로 한곳에 남는다. 끈 채널이 탭에 따라 다시 나오면 끈 뜻이 없어진다 |
| 기준 문서: #62의 소셜·채팅 UI는 이 문서 하나에 절을 더한다 | `social-chat.md`는 서버·와이어 기준이라 UI 절을 섞지 않는다 |
| 이름: 사용자에게는 `채널 표시`, 문서 용어는 "채널 표시 필터" | 원본 `잡담듣기` 등과 겹치지 않게 "듣기"를 쓰지 않는다 |
| 끝 공백 줄 말하기의 안내 표시: 넣지 않는다. 필요한지는 #62(화면 정리)에서 정한다 | 입력란의 모양을 정하는 일이라 화면 정리와 함께 본다. 끝 공백 줄의 해석은 [`command-line-verbs.md`](command-line-verbs.md)의 말하기 절을 따른다 |
