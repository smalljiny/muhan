# 채팅 채널과 이야기(잡담·환호·외쳐·표현·얘기·대답·듣기거부) 연결 Spec

**Status**: Draft
**Date**: 2026-12-21
**Author**: mario
**Issue**: #37 (partial)

> **Scope**: 에픽 #37 "E7: 소셜·채널"의 첫 토픽이다. 플레이어끼리 실시간으로 말을 주고받는 채널을 원본 판정대로 연결한다. 대상은 전역 채널 `잡담`(별칭 `잡`)·`환호`(HP 비용 곡선, 레벨 20, 침묵, 수신 거부 필터), 공간 채널 `외쳐`의 인접 방 1홉 익명 전파, 자유 표현 `표현`, 개인 채널 `얘기`·`이야기`·`대답`(별칭 `/`)과 접속 단위 개인 거부 목록 `듣기거부`, 기존 방 채팅(`말`·`외쳐`·`감정표현`)의 침묵(PSILNC) 거부, 그리고 수신 거부 설정 키 `이야기듣기`·`잡담듣기`·`환호듣기`(`설정`·`해제`)다. 와이어를 바꾸므로 프로토콜 버전을 develop+1로 올린다(D13). 감정표현 37동사 표, 입장·퇴장·사망 전역 공지, 우편·게시판, 패거리·결혼·추종은 뒤 토픽이다(§1.3).

## 1. Overview

### 1.1 Background

**포트의 채팅은 방 단위까지만 동작한다.** 라이브 월드 foundation(PR #115)이 `assembleRoomChannelPort`(`packages/server/src/ws/roomChannelPortAssembly.ts`)를 실 주입해 `chat:message` → `chat:said` 방 fan-out이 돈다. 그러나 `chat:message.channel`의 `broadcast`·`yell`도 같은 어댑터(`ws/roomChannelAdapter.ts`)를 지나 발화자의 방에만 간다(`docs/specs/freechat-permission-seam.md` §제약사항). 채팅 핸들러(`ws/handlers/chat.ts`)는 게이트 메타 `CHANNEL_METADATA`(`ws/channelPort.ts:46-51`)를 읽지 않고 무조건 전달하며, 침묵 검사도 없다. 개인 채널(이야기·대답)과 거부 목록, 환호, 자유 표현은 명령이 없다. 웹 클라이언트 동사 표(`packages/client/src/commandLine/oracleVerbTable.ts`)에는 `얘기`·`이야기`(:104-105)·`표현`(:118)·`외쳐`(:123)·`잡담`·`잡`(:160-161)·`환호`(:162)·`듣기거부`(:175)·`대답`·`/`(:269-270)가 있으나 해석 핸들러 표(`commandLine/interpretCommandLine.ts:21-60`)에 항목이 없어 모두 `debug:echo`로 간다.

**#62(E13)의 막힌 절반이 이 토픽에 걸려 있다.** #62 본문은 "`chat:emote` 커맨드는 있으나 대응 ServerEvent가 없다"고 적었으나 지금은 `chat:said.channel`에 `emote`가 있다(`shared/src/protocol/events.ts:283-284`). 실제로 비어 있는 것은 전역 채널 fan-out, 이야기·대답·거부 목록의 와이어, 외침 인접 전파다. 이 토픽이 그 와이어와 서버 판정을 놓으면 #62는 채널별 스트림·이야기 UI를 얹을 수 있다.

**명령 테이블** (`legacy/muhan/src/global.c`, EUC-KR — `iconv -f euc-kr -t utf-8 -c`):

| 동사 | 줄 | cmdno | 함수 |
|---|---|---|---|
| `말`·`"`·`'` | :254-256 | 4 | `say` (`command2.c:639-685`) |
| `얘기`·`이야기` | :277-278 | 17 | `sendman` (`command4.c:393-480`) |
| `표현` | :291 | 25 | `emote` (`command11.c:29-75`) |
| `외쳐` | :296 | 29 | `yell` (`command6.c:21-67`) |
| `잡담`·`잡` | :333-334 | 59 | `broadsend` (`command4.c:493-554`) |
| `환호` | :335 | 70 | `broadsend2` (`command4.c:556-616`) |
| `듣기거부` | :348 | 68 | `ignore` (`command9.c:566-640`) |
| `감정표현` 외 36개 | :251, :390-428 | 100 | `action` (`action.c:43-276`) — 이 토픽은 침묵 판정만(§1.3) |
| `대답`·`/` | :450-451 | 153 | `resend` (`command12.c:500-558`) |

방송 원시연산은 `io.c`에 있다: `broadcast`(:895-909, PNOBRD인 수신자 제외), `broadcast2`(:911-924, PNOBR2 제외), `broadcast_eaves`(:975-991, class > CARETAKER이고 PEAVES인 수신자), `broadcast_rom`(:1002-1018, 방 한정, 첫 인자 fd 제외). 플래그는 `mtype.h`의 PNOBRD 3(:348), PEAVES 15(:360), PIGNOR 35(:380), PSILNC 44(:389), PLECHO 46(:391), PBRSND 49(:394), PNOBR2 50(:395)이다.

#### 1.1.1 오라클 판정 표

**잡담·환호** — `broadsend`·`broadsend2` (`command4.c:490-616`). 두 함수는 문구와 방송 함수만 다르다. 비용 기준 시각 `broad_time[fd]`(:490)는 두 함수가 공유하는 접속(fd) 단위 배열이다.

| 순서 | 줄 | 조건 | 결과 |
|---|---|---|---|
| 1 | c4:507-513 / 570-576 | 동사를 뗀 본문 길이 0 | "무슨 말을 하시려구요?" |
| 2 | c4:515-523 / 578-586 | `now − all_broad_time > 10`, PBRSND, class < SUB_DM | `dec_daily(DL_BROAD)` 실패면 "당신은 오늘 잡담의 한계를 넘겼습니다." (환호도 같은 문구) |
| 3 | c4:525-528 / 588-591 | PSILNC, class < SUB_DM | "당신의 목소리가 너무 작아 잡담을 할 수 없습니다." / "…환호를 할 수 없습니다." |
| 4 | c4:530-533 / 593-596 | level < 20, class < CARETAKER | "당신의 레벨로는 잡담을 할 수 없습니다." / "…환호를 할 수 없습니다." |
| 5 | c4:535-538 / 598-601 | `t = now − broad_time[fd]` | `t < 0` 또는 `t > 30`이면 비용 2, 아니면 `dc_table[t]` |
| 6 | c4:540-541 / 603-604 | INVINCIBLE ≤ class < SUB_DM | 비용 += 비용 × level / 60 (정수 나눗셈) |
| 7 | c4:543-546 / 606-609 | hpcur ≤ 비용, class < SUB_DM | "당신의 목숨이 위태로워 잡담을 할 수 없습니다." / "…환호를 할 수 없습니다." |
| 8 | c4:547-548 / 610-611 | — | class < SUB_DM이면 hpcur −= 비용. `broad_time[fd] = now`(SUB_DM 이상도 기록) |
| 9 | c4:550 / 613 | — | 잡담: `broadcast("\n%s> %s")`(초록, PNOBRD 수신자 제외). 환호: `broadcast2("\n%s님이 \"%s\"라고 환호를 합니다.")`(PNOBR2 제외). 발화자도 수신자 필터를 통과하면 받는다 |

`dc_table[31]`(c4:501-504): 60, 57, 54, 51, 48, 45, 42, 40, 38, 36, 34, 32, 30, 28, 26, 24, 22, 20, 18, 16, 14, 12, 10, 8, 7, 6, 5, 4, 3, 2, 2.

잡담 메모: 비용이 피해 판정처럼 사망으로 이어지지 않는다 — hpcur > 비용일 때만 차감하므로 차감 뒤 hp ≥ 1이다. 이름은 `%s`(c4:550)로 넘겨 투명 가림(`crt_str`)을 거치지 않는다. 은신(PHIDDN)을 풀지 않는다. 2의 일일한도는 PBRSND 보유자에게만 걸린다. PBRSND를 켜는 코드는 없고(전체 소스 검색), 운영자 플래그 설정 명령으로만 켜진다. `all_broad_time`은 잡담이 아니라 입장 공지(player.c:88-89)와 다른 전역 공지(command5.c:708, command7.c:633·659, creature.c:505, dm6.c:66)가 갱신하는 서버 전역 시각이다. 한도 max는 로그인 때 `25 + ((level+3)/4)/2`(player.c:62)다. 본문은 `fullstr[255] = 0`(c4:508)으로 255바이트(EUC-KR)에서 자른다.

**외쳐** — `yell` (`command6.c:21-67`)

| 순서 | 줄 | 조건 | 결과 |
|---|---|---|---|
| 1 | c6:33-45 | 첫 공백이 없거나 그 뒤가 빔 | "무슨말을 외치려구요?" |
| 2 | c6:46-49 | PSILNC | "당신의 목소리가 너무 약해서 외칠수 없습니다." |
| 3 | c6:50-51 | — | PHIDDN 해제, 본인에게 "예. 좋습니다." |
| 4 | c6:53-54 | — | 현재 방(본인 제외) "\n%M이 \"%s!\"라고 외칩니다." |
| 5 | c6:56-63 | 현재 방의 출구마다, 목적 방이 로드돼 있으면 | 그 방(본인 fd 제외) "\n누군가가 \"%s!\"라고 외쳤습니다." |

외쳐 메모: 클래스 예외가 없다. 4·5의 본문은 `&cmnd->fullstr[0]`이라 동사까지 들어간다(원본 결함 — `"안녕 외쳐!"라고 외칩니다`). 5는 출구 목록을 그대로 돌아 같은 방으로 가는 출구가 둘이면 두 번 보내고, 현재 방으로 돌아오는 출구가 있으면 현재 방 사람도 익명 문구를 받는다. 닫힌 문도 가리지 않는다. "로드된 방"은 사람이 있는 방을 포함한다.

**말** — `say` (`command2.c:639-685`): 빈 본문 "뭘 말하고 싶으세요?"(:663-666) → PSILNC "말을 해 보았지만 이 방 밖의 사람들은 들리지 않는듯 하군요."(:667-670) → PHIDDN 해제(:672) → 방 방송(:679-680). 포트는 이미 연결돼 있고 이 토픽은 2의 침묵 판정만 더한다.

**표현** — `emote` (`command11.c:29-75`)

| 순서 | 줄 | 조건 | 결과 |
|---|---|---|---|
| 1 | c11:40-55 | 동사를 뗀 본문 길이 0 | "무슨말을 표현하시려구요?" |
| 2 | c11:56-59 | PSILNC | "당신은 지금당장 그것을 할 수 없습니다." |
| 3 | c11:60-68 | — | PHIDDN 해제, PLECHO면 본인에게 ":%M이 %s.", 아니면 "예. 좋습니다." |
| 4 | c11:70-71 | — | 현재 방(본인 제외) "\n:%M이 %s." |

**감정표현** — `action` (`action.c:43-63`): PHIDDN을 **먼저** 풀고(:58) PSILNC면 "한마디도 할수 없습니다!"(:60-63). 동사 표 해석과 3시점 문구(:106-274)는 뒤 토픽이다.

**얘기·이야기** — `sendman` (`command4.c:393-480`)

| 순서 | 줄 | 조건 | 결과 |
|---|---|---|---|
| 1 | c4:404-407 | 인자 없음 | "누구에게 말을 전하시려구요?" |
| 2 | c4:409-420 | — | 첫 인자 첫 글자를 대문자로(`up`). 접속자 표를 fd 순서로 돌며 PDMINV 대상은 class < DM 발신자에게서 건너뛰고, 이름 접두 일치면 후보를 갱신하고(마지막 접두 일치가 남는다), 완전 일치면 즉시 멈춘다. `fd == -1`(연결 없음) 항목은 건너뛴다 |
| 3 | c4:421-428 | 후보 없음, 또는 class < DM이고 대상 PINVIS이고 발신자 PDINVI 없음 | "누구에게 말을 전하시려구요?" |
| 4 | c4:429-432 | 대상 PIGNOR, class < DM | "%s님은 이야기 듣기 거부 상태입니다." |
| 5 | c4:434-441 | 대상의 개인 거부 목록에 발신자 이름 | "%s is ignoring you." |
| 6 | c4:443-455 | 대상 뒤 본문 없음 | "무슨 말을 전하시려구요?" |
| 7 | c4:456-459 | 발신자 PSILNC | "당신은 말을 할 수 없습니다." |
| 8 | c4:460-464 | — | PLECHO면 "당신은 %M에게 \"%s\"라고 이야기합니다.", 아니면 "%s님에게 말을 전달하였습니다." |
| 9 | c4:466-469 | — | 대상에게 "\n%M%j 당신에게 \"%s\"라고 이야기합니다."(빨강). 대상 접속의 `talksend` = 발신자 이름 |
| 10 | c4:471-475 | 양쪽 모두 class ≤ CARETAKER | `broadcast_eaves("\n--- %s님이 %s님에게 \"%s\"라고 이야기합니다.")` |

이야기 메모: 자기 자신에게도 보낼 수 있다. 은신을 풀지 않는다. 대상 이름 `%M`은 발신자를 기준으로 그린다.

**대답** — `resend` (`command12.c:500-558`)

| 순서 | 줄 | 조건 | 결과 |
|---|---|---|---|
| 1 | c12:511-515 | `find_who(talksend)` 실패(완전 일치, 연결 있는 접속자, player.c:1291-1302) | "누구에게 말을 전하시려구요?" |
| 2 | c12:516-519 | class < DM이고 대상 PINVIS이고 발신자 PDINVI 없음 | "누구에게 말을 전하시려구요?" |
| 3 | c12:520-523 | 대상 PIGNOR, class < DM | "%s님은 이야기 듣기 거부 상태입니다." |
| 4 | c12:525-532 | 대상의 거부 목록에 발신자 | "%s님은 이야기 거부중입니다." |
| 5 | c12:534-540 | 동사를 뗀 본문 길이 0 | "무슨 말을 전하시려구요?" |
| 6 | c12:541-544 | 발신자 PSILNC | "당신은 말을 할 수 없습니다." |
| 7 | c12:545-554 | — | 이야기 8·9와 같은 문구(비-에코 문구만 "…전하였습니다."). 대상의 `talksend` = 발신자 |

대답 메모: PDMINV 검사가 없고 도청 방송도 없다. 본문은 동사를 뗀 줄 전체다.

**듣기거부** — `ignore` (`command9.c:560-640`). 목록은 접속 구조체(`Ply[fd].extr->first_ignore`)에 있고 "접속이 끝나면 사라진다"(c9:563-564).

| 순서 | 줄 | 조건 | 결과 |
|---|---|---|---|
| 1 | c9:577-595 | 인자 없음 | "듣기 거부된 사용자: a, b." 또는 "듣기 거부된 사용자: 없음." (최근 추가가 앞) |
| 2 | c9:597-625 | 첫 글자 대문자화한 이름이 목록에 있음(완전 일치) | 목록에서 빼고 "%s님을 이야기 듣기 거부 대상에서 삭제합니다." |
| 3 | c9:627-634 | `find_who(name)`이 있고 PDMINV 아님 | 목록 앞에 넣고 "%s님을 이야기 듣기 거부 대상에 추가합니다." |
| 4 | c9:636-637 | 그 밖 | "그 사용자는 접속중이 아닙니다." |

**설정·해제의 수신 거부 키** (`command5.c:843-1066`): `설정 이야기듣기`·`잡담듣기`·`환호듣기`는 각각 PIGNOR·PNOBRD·PNOBR2를 **토글**하고(c5:901-903·926-935) 설정 목록을 낸다. 목록 줄은 "  이야기듣기: %s", "  잡담듣기  : %s", "  환호듣기  : %s"이고 비트가 켜져 있으면 "미설정", 꺼져 있으면 " 설정 "이다(c5:852-854, 도망수치 줄 앞). `해제 잡담듣기거부`는 PNOBRD를 끄고 "이제부터 잡담을 듣습니다."(c5:993-996), `해제 이야기듣기거부`는 PIGNOR를 끄고 "이제부터 개인적인 이야기를 듣습니다."(c5:1045-1048)다. 환호의 해제 키는 없다(c5:1062 "잘못 지정되었습니다."). 세 비트는 플레이어 파일에 저장된다.

#### 1.1.2 포트 현황

- **방 채팅 seam**: `chat:message{channel: 'say'|'yell'|'broadcast', text}`·`chat:emote{emote, target?, text?}`(`shared/src/protocol/commands.ts:325-342`) → `createChatHandler`(`ws/handlers/chat.ts`) → `ChannelPort.deliver` → `assembleRoomChannelPort`가 방 점유자 전원(발화자 포함)에게 `chat:said`(`events.ts:274-320`)를 보낸다. 투명 화자 가림(#259)은 `broadcast`를 뺀 채널에 적용된다. 은신 해제(#247)는 `broadcast`를 뺀 채널에서 이름 해석 전에 일어난다. 본문은 `normalizeChatText`(`protocol/chatText.ts`)로 한 줄로 만든다.
- **침묵**: PSILNC는 `statusEffects.silence`에서 `composeCharacterFlags`가 합성한다(`docs/specs/character-flags.md`). 채팅 경로는 읽지 않는다.
- **접속자 목록·이름 찾기**: `liveRegistry.list()`(`world/liveCharacterRegistry.ts`)와 `findWhoTarget`(`info/whoList.ts:94-101`, ASCII 대소문자 무시 완전 일치 — `find_who` 이식)이 있다. 세션 바인딩(`ws/sessionRegistry.ts`)은 `characterId → { connection, link }`이고 연결마다 새 객체다.
- **전송**: `createSendToCharacter`(`roomChannelPortAssembly.ts:47-58`)가 characterId → 소켓으로 보낸다. 바인딩이 없거나 소켓이 정리됐으면 건너뛴다. 같은 참조가 시전 deps `sendToCharacter`로 핸들러에 들어간다.
- **HP 권위**: 세션 중 hp는 등록된 전투상태 `hpCurrent`가 권위다. 문서 확정은 `commitRefreshedCharacter`(`ws/commitRefreshedCharacter.ts`)가 재조립 → hp·mp 동기 → register → 마킹 순서로 한다.
- **시계**: 핸들러 deps의 `now()`는 1Hz 절대 틱이다(`ws/liveWorldWiringBundle.ts:117-122`).
- **PermissionPort fail-open 제약**: `freechat-permission-seam.md` §제약사항은 "전역 broadcast fan-out을 붙이는 시점에는 반드시 게이트를 함께 강제하라"고 적었다.
- **설정·해제**: 병행 토픽 account-environment-commands가 옵션 스키마를 `protocol/accountCommands.ts`·`accountEvents.ts`, 표시를 `client/components/describeAccountEvent.ts`로 옮겼고(그 토픽 Story 1, 완료), 수신 거부 키는 "소비자가 생기는 토픽이 더한다"(그 스펙 D10)고 정했다.
- **파일 상한 근접**(2026-12-21 `wc -l`, develop): `shared/protocol/events.ts` 743, `commands.ts` 707, `client/components/describeEvent.ts` 718, `server/ws/plugin.ts` 743. account-environment-commands worktree에서는 앞의 셋이 736·691·699다. `ws/router.ts` 399, `ws/commandRegistryDeps.ts` 99, `ws/handlers/chat.ts` 81, `ws/roomChannelPortAssembly.ts` 137.
- `PROTOCOL_VERSION`은 develop 45(`shared/src/protocol/version.ts:7`)이고 account-environment-commands가 46을 예정한다.

#### 1.1.3 명령별 판정

| 명령 | 판정 | 근거 |
|---|---|---|
| `잡담`·`잡`·`환호` | **이식** | 비용 곡선·레벨·침묵·수신 필터는 콘텐츠(A10 §2.1). 일일한도(순서 2)는 범위 밖(D4) |
| `외쳐` 인접 전파 | **이식** | 1홉 익명 전파는 콘텐츠(A10 §2.2). 중복·되돌이 출구 송신과 동사 포함 본문은 구현 결함이라 재현하지 않는다(D6) |
| `말`·`외쳐`·`감정표현`의 침묵 | **이식** | 모든 채널이 PSILNC로 막힌다(A10 §9) |
| `표현` | **이식** | 방 채널의 한 갈래(D7) |
| `얘기`·`이야기`·`대답` | **이식** | 개인 채널과 차단 규칙은 콘텐츠(A10 §3.1). 도청(순서 10)은 범위 밖(D10) |
| `듣기거부` | **이식** | 접속 단위 목록(D9) |
| `설정`·`해제`의 이야기듣기·잡담듣기·환호듣기 | **이식** | 소비자(필터)가 이 토픽에서 생긴다(account-environment-commands D10의 위임) |
| `감정표현` 동사 표 | **뒤 토픽** | §1.3 |

### 1.2 Purpose

플레이어가 원본과 같은 비용·자격·차단 규칙으로 전 서버에 잡담·환호하고, 외침이 옆방에 들리고, 특정 사람에게 이야기하고 대답하고, 원치 않는 사람과 채널을 막을 수 있게 한다. 웹 클라이언트 명령 입력에서 이 동사들이 구조화 명령으로 나가고 결과가 원문으로 보이게 해, #62가 채널 UI를 얹을 와이어를 마련한다.

### 1.3 결합 근거와 분할 (Mergeable Unit Check)

**E7 분할안** — 에픽은 채널·우편·게시판·패거리·결혼·추종을 담는다. 서로 공유하는 코드가 적은 네 토픽으로 나눈다.

| 순서 | 토픽 | 범위 | 의존 |
|---|---|---|---|
| 1 | `chat-channels-and-tell` (이 스펙) | 잡담·환호(비용·레벨·침묵·수신 필터), 외쳐 1홉, 표현, 이야기·대답·듣기거부, 방 채팅 침묵, 수신 거부 설정 키 | account-environment-commands 병합(D14) |
| 2 | `social-actions-and-world-notices` | 감정표현 37동사 표(`action.c` 3시점 문구, 방 몬스터·플레이어 대상 해석, `chat:emote.emote` 허용 목록과 `target` 사칭 방지 — freechat-permission-seam §제약사항), 전역 공지(입장 player.c:87-90, 퇴장 player.c:326-329, 플레이어 사망 — `ws/assembleDeathSeams.ts` D3의 알려진 차이, #37 코멘트), 공지가 `all_broad_time`을 갱신하는지와 일일한도(PBRSND) 재검토 | 1의 전역 fan-out(`globalChatBroadcast`)과 수신 필터 |
| 3 | `mail-and-boards` | 우편(우체국 방, 메시지 단위 문서, 받기·삭제), 게시판(방 객체 부착, 패거리별 분리, 소프트삭제, 조회수, 작성자·운영자 삭제권), 패거리 공지, 사용자정보의 편지 알림. 전역 불변식 6(`system()`·셸 인젝션 제거)을 이 토픽이 진다 | 없음(패거리 게시판 권한은 패거리 소속 필드만 읽는다) |
| 4 | `family-marriage-follow` | 패거리(가입·축하금·탈퇴비·추방·두목 임명 규칙 — 에픽 Open Q 5, 패거리말·패거리누구·모든패거리), 결혼(나이·이성 게이트, 2단계, 이혼, 초대, 사랑말), 추종·그룹말 | 1의 채널 전송, 3의 패거리 게시판. 스펙 단계에서 패거리와 결혼·추종으로 더 나눌 수 있다 |

1을 먼저 두는 이유: #62의 막힌 절반(전역·채널 ServerEvent, 이야기, 표현 표시)을 연다. 2·4가 쓰는 전역 fan-out과 수신 필터를 1이 만든다.

**이 토픽 안의 결합 근거** — 목표가 여섯이지만 한 PR로 둔다.

- **와이어 버전이 한 번만 바뀐다.** G1~G5가 모두 와이어를 바꾼다(`chat:message.channel` 축소, 명령 4개·이벤트 5개 추가, 옵션 키 3개). 나누면 버전을 여러 번 올리고 `protocol/index.ts`·클라이언트 이벤트 분류표(`errorLifetime.ts`·`combatLogFilter.ts`)·`transport-protocol.md`를 여러 번 고친다.
- **전역 fan-out은 게이트와 같은 PR이어야 한다.** fan-out만 먼저 들어가면 레벨·비용 없이 전 서버 방송이 열린다(freechat-permission-seam §제약사항의 fail-open).
- **수신 필터와 설정 키는 짝이다.** 필터만 들어가면 비트를 켤 방법이 없고, 키만 들어가면 효과가 없다(account-environment-commands D10의 판단 기준).
- **#62가 기다리는 것은 채널 와이어 묶음 전체다.** 일부만 열면 #62는 다시 기다린다.

| 기준 | 판정 |
|---|---|
| Independently deployable | 예 — 방 채팅은 그대로 동작하고 새 명령만 늘어난다 |
| Independently revertible | 예 — 되돌리면 `broadcast`는 다시 방 fan-out이 된다. 다른 기능은 이 파일들을 쓰지 않는다 |
| Independent of other PRs | **아니오** — 수신 거부 키(G5)가 account-environment-commands의 `accountCommands.ts`·`accountEvents.ts`·`ws/handlers/options.ts`·`describeAccountEvent.ts`를 고친다. 그 토픽 병합 뒤 develop에서 토픽 브랜치를 만든다(D14) |
| Coupling Rationale | 위 네 항목 |

## 2. Goals

1. **G1 채팅 와이어 분리.** `chat:message`·`chat:emote` 스키마를 `protocol/chatCommands.ts`로, `chat:said`를 `protocol/chatEvents.ts`로, 클라이언트 `chat:said` 표시를 `components/describeChatEvent.ts`로 옮긴다. `chat:message.channel`에서 `broadcast`를 빼고 `pose`(표현)를 더한다. 새 명령 `chat:global`·`chat:tell`·`chat:reply`·`chat:ignore`와 새 이벤트 `chat:yellEchoed`·`chat:tellSent`·`chat:told`·`chat:ignoreList`·`chat:ignoreChanged`를 두 파일에 둔다. `chat:said.channel`에 `pose`·`cheer`를 더한다.
2. **G2 방 채팅 판정.** `말`·`외쳐`·`표현`·`감정표현`이 PSILNC면 원문으로 거부한다(감정표현은 은신 해제 뒤, 나머지는 앞). 빈 본문은 원문으로 거부한다. `외쳐`는 현재 방의 출구가 가리키는 서로 다른 인접 방(현재 방 제외)의 점유자에게 `chat:yellEchoed`를 보낸다.
3. **G3 전역 채널.** `chat:global{channel: 'broadcast'|'cheer'}`가 §1.1.1 잡담·환호 1·3~9를 판정한다. HP 비용은 접속 단위 마지막 전역 발화 시각으로 곡선을 고르고 전투상태 hp에서 뺀다. 통과하면 라이브 접속자 중 수신 거부(`noBroadcast`·`noCheer`)가 아닌 전원(발화자 포함)에게 `chat:said{channel}`를 보낸다.
4. **G4 개인 채널.** `chat:tell`·`chat:reply`가 §1.1.1 이야기 1~9·대답 1~7을 판정하고, 대상에게 `chat:told`, 발신자에게 `chat:tellSent`를 낸다. `chat:ignore`가 듣기거부 1~4를 한다. 거부 목록·대답 상대·마지막 전역 발화 시각은 세션 연결 단위로 둔다.
5. **G5 수신 거부 설정 키.** 캐릭터 문서에 `noTells`(PIGNOR)·`noBroadcast`(PNOBRD)·`noCheer`(PNOBR2)를 두고, `설정 이야기듣기|잡담듣기|환호듣기`는 토글하고 설정 목록에 세 줄을 더한다. `해제 이야기듣기거부|잡담듣기거부`는 끈다.
6. **G6 클라이언트·문서·테스트.** 명령 입력이 일곱 동사를 구조화 명령으로 보내고 결과·거부를 원문으로 보인다. 프로토콜 버전을 develop+1로 올린다(D13). `transport-protocol.md`·`freechat-permission-seam.md`·`character-flags.md`·`account-character.md`를 고친다.

## 3. Architecture

### 3.1 구성 요소

| 파일 | 패키지 | 역할 |
|---|---|---|
| `protocol/chatCommands.ts` (신규) | shared | `chat:message`(`say`·`yell`·`pose`)·`chat:emote`를 `commands.ts`에서 옮기고 `chat:global`·`chat:tell`·`chat:reply`·`chat:ignore`를 더한다. `CHAT_EMOTE_MAX`도 옮긴다 |
| `protocol/chatEvents.ts` (신규) | shared | `chat:said`를 `events.ts`에서 옮기고(channel에 `pose`·`cheer`) `chat:yellEchoed`·`chat:tellSent`·`chat:told`·`chat:ignoreList`·`chat:ignoreChanged`를 더한다 |
| `protocol/commands.ts`·`events.ts`·`index.ts`·`version.ts` | shared | union에 이름만 등록, export, 버전 develop+1 |
| `protocol/accountCommands.ts`·`accountEvents.ts` | shared | 옵션 키 `tells`·`broadcast`·`cheer`, `character:options`의 세 boolean, `character:optionCleared`의 두 키(D12) |
| `schema/character.ts` | shared | optional `noTells`·`noBroadcast`·`noCheer: boolean`(D11) |
| `chat/globalChatCost.ts` (신규) | server | `dc_table`과 비용 공식 순수 함수 `globalChatCost({ secondsSinceLast, level, class })` |
| `chat/tellTarget.ts` (신규) | server | `findTellTarget(entries, query, senderClass)` — 완전 일치 우선, 아니면 마지막 접두 일치, PDMINV 제외(§1.1.1 이야기 2) |
| `chat/ignoreList.ts` (신규) | server | 거부 목록 순수 연산(토글·포함 검사·목록 문자열), ASCII 대소문자 무시 비교 |
| `chat/chatMessages.ts` (신규) | server | 거부 원문 상수(§1.1.1의 문구) |
| `ws/chatSessionState.ts` (신규) | server | `WeakMap<ConnectionContext, ChatSessionState>` — `ignored: readonly string[]`, `replyTo: string \| null`, `lastGlobalAt: number \| null`(D9) |
| `ws/chatChannelDeps.ts` (신규) | server | `SocialChatDeps` 타입과 `assembleSocialChatDeps(castDeps, resolveConnection)` — 받은 참조를 그대로 싣는다(`teachDeps.ts` 선례) |
| `ws/globalChatBroadcast.ts` (신규) | server | 라이브 접속자 fan-out(수신 필터 적용, 수신자별 실패 격리) |
| `ws/handlers/globalChat.ts`·`tell.ts`·`ignore.ts` (신규) | server | §3.3~§3.5 흐름 |
| `ws/handlers/chat.ts` | server | 침묵·빈 본문 거부, `pose` 매핑, `broadcast` 갈래 삭제(§3.2) |
| `ws/channelPort.ts` | server | `ChannelDeliveryContext.channel` = `say`·`yell`·`pose`·`emote`. `CHANNEL_METADATA`에서 `broadcast`를 빼고 `pose`를 더한다 |
| `ws/roomChannelPortAssembly.ts` | server | 외침 인접 전파(`resolveRoomById` deps 추가), `broadcast` 가림 예외 삭제 |
| `ws/router.ts`·`ws/commandRegistryDeps.ts` | server | `GameCommandDeps.social?`와 등록 블록 4개, `ChatCommandDeps.resolveActorFlags` |
| `ws/plugin.ts` | server | 방 채널 포트에 `resolveRoomById`, `buildGameCommandDeps`에 `resolveConnection`(registry.get → live 바인딩의 connection) 각 한 줄 |
| `ws/handlers/options.ts`·`character/personalityFlags.ts`·`repo/characterSchemas.ts` | server | 세 키의 토글·해제와 목록 필드(D12) |
| `commandLine/interpretChatCommand.ts` (신규) | client | `broadsend`·`broadsend2`·`yell`·`emote`·`sendman`·`resend`·`ignore` 해석. 소문자화·조각 분리를 거치지 않은 원문 줄을 받는다(§3.11, D20) |
| `commandLine/interpretCommandLine.ts` | client | 자유 텍스트 채팅 동사면 `tokenizeCommandLine` 결과 대신 원문 줄을 `interpretChatCommand`에 넘기는 갈래 추가(§3.11). `HANDLERS`에는 토크나이저 경로를 쓰는 `듣기거부`(`ignore`) 1개만 추가한다 |
| `components/describeChatEvent.ts` (신규)·`describeEvent.ts`·`chatSaidParts.ts` | client | 새 이벤트 원문, `chat:said` 표시를 옮기고 위임 한 줄, 채널 머리말(D8) |
| `components/describeAccountEvent.ts` | client | 설정 목록 세 줄, 해제 문구 두 개 |
| `transport/errorLifetime.ts`·`components/combatLogFilter.ts` | client | 새 이벤트 분류 |

### 3.2 와이어 계약 (프로토콜 develop+1 예정)

**명령**

| type | 필드 | 메모 |
|---|---|---|
| `chat:message` | `channel: 'say'\|'yell'\|'pose'`, `text`(1..`CHAT_TEXT_MAX`), `id?` | `broadcast` 삭제(하위 비호환), `pose` 추가 |
| `chat:emote` | 그대로 | 파일만 옮긴다 |
| `chat:global` | `channel: 'broadcast'\|'cheer'`, `text`(1..`CHAT_TEXT_MAX`), `id?` | 잡담·환호 |
| `chat:tell` | `target`(1..`CHARACTER_NAME_MAX`), `text`(1..`CHAT_TEXT_MAX`), `id?` | 얘기·이야기 |
| `chat:reply` | `text`(1..`CHAT_TEXT_MAX`), `id?` | 대답 |
| `chat:ignore` | `target?`(1..`CHARACTER_NAME_MAX`), `id?` | 생략하면 목록 |

**이벤트** (상태 이벤트 — `correlationId` 없음. 거부는 `error{rule_rejected, message, correlationId}`)

| type | 필드 | 수신자 |
|---|---|---|
| `chat:said` | `channel`에 `pose`·`cheer` 추가. 나머지 그대로(`speakerCharacterId`·`speakerName` null 쌍 규칙 포함) | 방 채널: 방 점유자 / `broadcast`·`cheer`: 수신 필터를 통과한 라이브 접속자 |
| `chat:yellEchoed` | `text` | 인접 방 점유자 |
| `chat:tellSent` | `targetName`, `text` | 발신자 |
| `chat:told` | `speakerName: string \| null`, `text` | 대상. 발신자가 대상에게 투명이면 null(D8) |
| `chat:ignoreList` | `names: string[]` | 본인 |
| `chat:ignoreChanged` | `name`, `change: 'added'\|'removed'` | 본인 |

`text`·`targetName`·`speakerName`·`name`에는 `chat:said`와 같은 금지 문자 refine(`containsForbiddenChatChars`·`containsForbiddenNameChars`)을 건다. 옵션 와이어 변경(account-environment-commands 병합 뒤 기준): `optionKeySchema`에 `tells`·`broadcast`·`cheer`, `character:clearOption`은 `cheer`를 refine으로 거부, `character:options`에 `tells`·`broadcast`·`cheer: boolean`(듣는 중이면 true), `character:optionCleared.option`에 `tells`·`broadcast`.

### 3.3 방 채팅 흐름 (`ws/handlers/chat.ts`)

1. 명령별 순서를 원본대로 둔다. `say`·`yell`·`pose`: 본문 정규화 → 빈 본문이면 `error{rule_rejected}`(말 "뭘 말하고 싶으세요?", 외쳐 "무슨말을 외치려구요?", 표현 "무슨말을 표현하시려구요?") → PSILNC면 거부(§1.1.1 각 원문) → 은신 해제 → 이름 해석 → 전달. `chat:emote`: 은신 해제 → PSILNC면 "한마디도 할수 없습니다!" → 정규화·이름 해석 → 전달(빈 본문은 지금처럼 조용히 버린다 — 감정표현 동사 해석은 뒤 토픽).
2. PSILNC는 `ChatCommandDeps.resolveActorFlags(characterId)`(시전 deps와 같은 참조)로 읽는다. 클래스 예외가 없다.
3. 이름 미해석이면 지금처럼 전달하지 않는다(응답 없음).
4. `assembleRoomChannelPort`는 `yell`이면 방 fan-out 뒤에 발화자 방의 `exits`에서 `targetRoomId`를 모아 중복과 현재 방을 빼고(D6), 각 방 점유자(발화자 제외)에게 `chat:yellEchoed{text}`를 보낸다. 방은 `resolveRoomById`로 찾고, 못 찾으면 그 방만 건너뛴다. 수신자별 전송은 기존 `createSendToCharacter`다.

### 3.4 전역 채널 흐름 (`ws/handlers/globalChat.ts`)

1. 라이브 엔트리·세션 연결을 해석한다. 라이브가 없으면 `error{internal}`. 연결이 없으면 `lastGlobalAt`을 null로 본다.
2. 본문 정규화 → 빈 본문 "무슨 말을 하시려구요?".
3. flags를 합성해 PSILNC이고 class < SUB_DM이면 채널별 침묵 원문.
4. level < 20이고 class < CARETAKER이면 채널별 레벨 원문.
5. `t = now − lastGlobalAt`(null이면 31로 본다)로 `globalChatCost`를 구한다.
6. hp는 등록된 전투상태 `hpCurrent`, 없으면 라이브 문서 값이다. class < SUB_DM이고 hp ≤ 비용이면 채널별 목숨 원문.
7. class < SUB_DM이면 `applyVitals(live.character, { hpCurrent: hp − 비용, mpCurrent })`를 `commitRefreshedCharacter`로 확정한다. 연결 상태의 `lastGlobalAt = now`(클래스 무관).
8. `globalChatBroadcast`가 `liveRegistry.list()`를 돌며 `broadcast`면 `noBroadcast`, `cheer`면 `noCheer`가 true인 캐릭터를 빼고 `chat:said{channel, speakerCharacterId, speakerName, text}`를 보낸다(가림 없음, D8). 수신자별 예외는 로그를 남기고 다음 수신자로 잇는다.
9. 반환: 비용을 뺐으면 `[character:stats]`, 아니면 없음.

은신은 풀지 않는다. 일일한도는 판정하지 않는다(D4).

### 3.5 이야기·대답·듣기거부 흐름 (`ws/handlers/tell.ts`·`ignore.ts`)

**이야기** (`chat:tell`)

1. 후보 = 라이브 엔트리 중 세션 바인딩이 `live`인 캐릭터(§1.1.1 이야기 2의 `fd == -1` 제외). `findTellTarget`으로 찾는다. 없으면 "누구에게 말을 전하시려구요?".
2. 발신자 class < DM이고 대상 PINVIS이고 발신자 PDINVI가 없으면 같은 문구.
3. 대상 `noTells`이고 발신자 class < DM이면 "<대상>님은 이야기 듣기 거부 상태입니다.".
4. 대상 연결 상태의 거부 목록에 발신자 이름이 있으면 "<대상>님은 이야기 거부중입니다."(D17).
5. 본문 정규화 → 빈 본문 "무슨 말을 전하시려구요?".
6. 발신자 PSILNC면 "당신은 말을 할 수 없습니다.".
7. 대상에게 `chat:told{speakerName, text}`(가림은 `isInvisibleTo`, D8)를 보내고, 대상 연결 상태의 `replyTo` = 발신자 이름. 발신자에게 `[chat:tellSent{targetName, text}]`를 반환한다.

**대답** (`chat:reply`): 발신자 연결의 `replyTo`를 `findWhoTarget`(live 바인딩 후보)로 찾는다. 이후 이야기 2·3·4·5·6·7과 같다(PDMINV 검사 없음, 원문 순서 §1.1.1 대답).

**듣기거부** (`chat:ignore`): `target` 생략 → `[chat:ignoreList{names}]`(최근 추가가 앞). 목록에 있으면(대소문자 무시) 빼고 `[chat:ignoreChanged{removed}]`. 아니면 `findWhoTarget`(live 후보)이 찾았고 대상이 `dmInvisible`이 아니면 그 캐릭터 이름을 앞에 넣고 `[chat:ignoreChanged{added}]`. 그 밖은 `error{rule_rejected, "그 사용자는 접속중이 아닙니다."}`. 연결이 없으면 `error{internal}`.

### 3.6 수신 거부 설정 키

> 클라이언트 `설정`·`해제` 키 해석은 account-environment-commands가 추가하는 계정 명령 해석 파일(`interpretAccountCommand.ts`)에 키를 더하는 방식이다(병합 뒤 계획에서 파일 확정). 서버 `ChatCommandDeps`의 새 의존(`resolveActorFlags` 등)은 wiring 없이도 `chat` 명령이 등록되므로 optional로 두고 미주입 시 기본값으로 폴백한다(`releaseStealth`의 `noReleaseStealth` 선례).

`설정 이야기듣기|잡담듣기|환호듣기` → `character:setOption{option: tells|broadcast|cheer}` → 핸들러가 해당 필드를 뒤집어(키 부재 = false) 확정하고 `[character:options{…, tells, broadcast, cheer}]`를 반환한다. `해제 이야기듣기거부|잡담듣기거부` → `character:clearOption{option: tells|broadcast}` → 필드를 false로 확정하고 `[character:optionCleared{option}]`. 확정은 기존 옵션 경로(register → 마킹 1회)다. 클라이언트 해석은 키 이름 `이야기듣기`·`잡담듣기`·`환호듣기`(설정)와 `이야기듣기거부`·`잡담듣기거부`(해제)만 받는다. 설정 목록은 원본 순서로 세 줄을 도망수치 줄 앞에 그린다. 해제 문구는 §1.1.1 원문이다.

### 3.7 저장 영향

`noTells`·`noBroadcast`·`noCheer`는 optional이라 `schemaVersion`을 올리지 않고 backfill하지 않는다(account-environment-commands D7 `familyRecall` 선례). HP 비용은 기존 write-behind 마킹으로 저장된다. 거부 목록·대답 상대·마지막 전역 발화 시각은 저장하지 않는다(D9).

### 3.8 바꾸지 않는 것

`ws/liveWorldWiring.ts`·`ws/fsm/sessionFsm.ts`는 바꾸지 않는다 — 새 deps는 `castDeps`(이미 `commandRegistryDeps.ts`가 받는 묶음)와 plugin의 세션 레지스트리에서 조립한다. `ws/assembleDeathSeams.ts`·`ws/roomChannelAdapter.ts`·`save/*`·`legacy/`·`packages/port`도 바꾸지 않는다. `composeCharacterFlags`에 PIGNOR·PNOBRD·PNOBR2를 넣지 않는다 — 핸들러가 필드를 직접 읽는다(`familyRecall` 선례).

### 3.9 파일 상한·병행 토픽

| 파일 | 현재 | 변화 | 처리 |
|---|---|---|---|
| `shared/protocol/events.ts` | 743 (worktree 736) | 감소 | `chat:said`(약 47줄)를 `chatEvents.ts`로 옮기고 union 이름 6개 |
| `shared/protocol/commands.ts` | 707 (worktree 691) | 감소 | `chat:message`·`chat:emote`·`CHAT_EMOTE_MAX`를 옮기고 union 이름 6개 |
| `client/components/describeEvent.ts` | 718 (worktree 699) | 감소 | `chat:said` 표시 주석·분기를 옮기고 위임 한 줄 |
| `server/ws/plugin.ts` | 743 (+account-env 2) | +2 | 한 줄씩 두 곳 |
| `server/ws/router.ts` | 399 | +25 안팎 | deps 필드·등록 블록 |
| 새 파일 | — | — | 각 400줄 미만 |

**account-environment-commands와의 겹침**: 그 토픽은 PROTOCOL_VERSION 46, `accountCommands.ts`·`accountEvents.ts`·`describeAccountEvent.ts` 신설, `events.ts`·`commands.ts`·`describeEvent.ts`의 옵션 부분 이동, `router.ts`·`commandRegistryDeps.ts`·`plugin.ts:628`·`interpretCommandLine.ts`·`errorLifetime.ts`·`combatLogFilter.ts`·`transport-protocol.md` 수정, `ws/handlers/options.ts` 분기 확장을 한다(그 계획 Story 1~7). 이 토픽은 세 상한 파일에서 채팅 부분만 옮겨 옵션 부분과 다른 hunk를 건드린다. 옵션 키(G5)는 그 토픽이 만든 파일을 고치므로 그 토픽 병합 뒤 develop에서 시작한다(D14). 공유 등록 지점(`router.ts`·`commandRegistryDeps.ts`·`interpretCommandLine.ts`·분류표)은 항목 추가라 병합 뒤 develop 위에서 충돌 없이 쌓인다. 병행 토픽 bank-property-test-flakiness(#323)는 병합됐다(a1e8fdc6).

### 3.10 테스트 전략

**shared**
- `chatCommands.test.ts`: `chat:message` — `say`·`yell`·`pose` 통과, `broadcast` 거부. `chat:global` 두 channel 통과·`shout` 거부·빈 text 거부·상한+1 거부. `chat:tell` target 상한, `chat:reply`·`chat:ignore`(target 생략 통과) strict.
- `chatEvents.test.ts`: 기존 `events.chat.test.ts` 단언 유지(파일 이동만), `chat:said`의 `pose`·`cheer`, `chat:told` speakerName null 통과, 새 이벤트 금지 문자 거부, strict·`correlationId` 거부.
- 옵션: 세 키 통과, `clearOption{cheer}` 거부, `character:options`의 세 boolean 필수. 버전 단언 develop+1.

**server 단위**
- `globalChatCost.test.ts`: t = 0 → 60, 29 → 2, 30 → 2, 31·음수 → 2; class 9·level 60·t 0 → 60 + 60 = 120; class 10·level 30·t 10 → 34 + 17 = 51; class 8 → 가중 없음; class 11 → 호출자가 면제(함수는 값만).
- `tellTarget.test.ts`: 완전 일치가 앞선 접두 일치보다 우선, 접두 일치 둘이면 뒤 항목, PDMINV 대상은 class 11 발신자에게 안 보이고 class 12에게 보임, 영문 첫 글자 대소문자 무시.
- `ignoreList.test.ts`: 추가는 앞에, 삭제는 대소문자 무시, 목록 문자열 두 형태(원문 마침표 포함).
- `handlers/chat.test.ts`: 세 채널 PSILNC 원문·은신 해제 순서(say는 해제 0회, emote는 해제 1회), 빈 본문 원문, `pose` 매핑.
- `roomChannelPortAssembly.test.ts`: 출구 3개 중 2개가 같은 방·1개가 현재 방 → 인접 방 1개에만 `chat:yellEchoed` 1회, 발화자 방 점유자는 받지 않음, 미해석 방 건너뜀, `say`는 인접 전파 없음.
- `handlers/globalChat.test.ts`: §1.1.1 순서별 거부 원문, SUB_DM은 침묵·hp·비용 면제이나 `lastGlobalAt` 갱신, CARETAKER 레벨 1 통과, 비용 차감이 전투상태·라이브 문서·마킹에 일치, hp = 비용이면 거부, 직전 발화 10틱 뒤 비용 34, 잡담·환호가 같은 시각을 공유, 수신 필터(`noBroadcast` 발화자 본인도 못 받음, `noCheer`는 잡담에 영향 없음), link-dead 수신자 건너뜀, 수신자 하나의 전송 예외가 나머지를 막지 않음.
- `handlers/tell.test.ts`·`ignore.test.ts`: 판정 순서별 원문(대상 없음 → 투명 → noTells → 거부 목록 → 빈 본문 → 침묵), DM 발신자 예외, 자기 자신에게 이야기, `replyTo` 기록과 대답 경로, 대답의 PDMINV 미검사, 투명 발신자 → `chat:told.speakerName === null`, 듣기거부 추가·삭제·목록·미접속·`dmInvisible` 대상, 새 연결(같은 캐릭터 재로그인) 뒤 목록 초기화.
- `chatChannelDeps.test.ts`: 조립 필드가 입력과 같은 인스턴스(`toBe`). `router.chat.test.ts`: deps 유무에 따른 등록·`unknown_type`.

**server 통합** — `pluginLiveWorld` 하네스로 실소켓 두세 개: 레벨 20 캐릭터의 잡담이 다른 방 캐릭터에게 도착하고 `character:stats.hpCurrent`가 줄어듦, 레벨 19 거부, 외침이 인접 방에 익명으로 도착, 이야기·대답 왕복, `설정 잡담듣기` 뒤 잡담 미수신(실데이터 방 그래프 사용).

**client**
- `interpretChatCommand.test.ts`(SOV 입력): `안녕 잡담` → `chat:global{broadcast}`, `잡담` → 로컬 거부 "무슨 말을 하시려구요?", `철수 안녕 얘기` → `chat:tell{target: '철수', text: '안녕'}`, `철수 얘기` → 로컬 거부 "무슨 말을 전하시려구요?", `얘기` → "누구에게 말을 전하시려구요?", `고마워 /` → `chat:reply`, `듣기거부`·`철수 듣기거부`, `웃는다 표현` → `chat:message{pose}`, `도와줘 외쳐` → `chat:message{yell, text: '도와줘'}`. 원문 보존: `Hello World 123 #1 a b c 잡담` → `text: 'Hello World 123 #1 a b c'`, `Kim Hi There 얘기` → `target: 'Kim', text: 'Hi There'`, 513자 본문 → 송신 없음·로컬 거부(§3.11).
- `describeChatEvent.test.ts`: 새 이벤트 원문, `chat:said` 기존 단언 유지와 새 머리말.
- `describeAccountEvent` 설정 목록 세 줄(원문 정렬 공백), 해제 문구 두 개.

### 3.11 클라이언트 자유 텍스트 채팅 원문 전달

`tokenizeCommandLine`은 ASCII 소문자화, `[ #]` 조각 분리, 서수 흡수, 7슬롯 절단을 하므로 본문 원문(대소문자·숫자·`#`·5단어 이상)을 잃는다. 원본도 자유 텍스트 명령은 parse 결과가 아니라 원문 줄(`cmnd->fullstr`)에서 본문을 읽는다(c4:503·566, c4:401·429). 그래서 다음처럼 한다.

1. `interpretCommandLine`은 원문 줄을 trim한 뒤 마지막 공백으로 나눈다. 마지막 단어(ASCII 소문자화해서 비교)가 자유 텍스트 채팅 동사(`잡담`·`잡`·`환호`·`외쳐`·`표현`·`얘기`·`이야기`·`대답`·`/`)이면 토크나이저를 거치지 않고 `interpretChatCommand(verb, head)`를 부른다. `head`는 동사 앞 원문 그대로(앞뒤 공백만 제거)다. 말하기 줄(끝 글자가 공백·`.`·`!`·`?`) 판정은 지금처럼 이 갈래보다 앞선다.
2. `잡담`·`환호`·`외쳐`·`표현`·`대답`: `head` 전체가 본문이다. 빈 문자열이면 §3.4·§3.5의 빈 본문 문구로 로컬 거부한다.
3. `얘기`·`이야기`: `head`의 첫 공백 앞 조각이 `target`, 그 뒤 원문(앞뒤 공백 제거)이 `text`다. `head`가 비면 "누구에게 말을 전하시려구요?", `text`가 비면 "무슨 말을 전하시려구요?"로 로컬 거부한다. `target`은 서버가 대소문자 무시로 맞추므로(D16) 원문 그대로 보낸다.
4. 상한: `text`가 `CHAT_TEXT_MAX`(512자)를 넘거나 `target`이 `CHARACTER_NAME_MAX`를 넘으면 송신하지 않고 로컬 거부한다(문구 "너무 깁니다."). 자르지 않는다 — 잘린 본문이 다른 사람에게 그대로 전달되는 것보다 다시 쓰게 하는 편이 낫고, 서버 스키마도 같은 상한으로 거부한다(D20).
5. `듣기거부`는 본문이 없는 명령이라 기존 토크나이저 경로를 그대로 쓴다(`args[0]?.word`가 대상).

## 4. Decisions

| Item | Decision | Rationale |
|---|---|---|
| D1 전역 채널 명령 | 새 명령 `chat:global{channel}`로 받고 `chat:message.channel`에서 `broadcast`를 뺀다 | 전역 채널은 게이트·비용·응답(거부·stats)이 있어 fire-and-forget인 `ChannelPort`와 성격이 다르다. 옛 경로를 남기면 게이트 없는 우회로가 된다(freechat-permission-seam fail-open). `chat:said`는 그대로 써서 표시·가림 계약을 하나로 둔다 |
| D2 전역 fan-out 위치 | `ChannelPort`를 거치지 않고 `ws/globalChatBroadcast.ts`가 `liveRegistry.list()` + `sendToCharacter`로 보낸다 | 방 어댑터는 방 점유자 집합이 단위다. 전역은 접속자 전원이 단위이고 수신 필터가 다르다. 기존 `sendToCharacter`가 미등록·정리된 소켓을 건너뛰므로 link-dead 처리가 따로 필요 없다 |
| D3 비용 곡선과 hp | `dc_table`·초인 가중·SUB_DM 면제를 그대로 이식한다. hp는 전투상태 권위값에서 빼고 `commitRefreshedCharacter`로 확정한다 | 콘텐츠(A10 §2.1). 세션 중 hp 권위가 전투상태라 문서만 고치면 다음 되쓰기가 덮는다. 차감 뒤 hp ≥ 1이라 사망 경로가 없다 |
| D4 일일한도 | 판정하지 않는다. `CHANNEL_METADATA`의 `dailyLimit: 10` 선언도 지운다 | 원본은 PBRSND 보유자에게만 걸고 PBRSND를 켜는 게임 경로가 없다(운영자 플래그 명령뿐). 포트에 그 생산자가 없어 판정은 죽은 코드다. 기준 시각 `all_broad_time`은 전역 공지가 갱신하므로 공지를 들이는 토픽 2가 다시 본다 |
| D5 비용 기준 시각 단위 | 세션 연결 단위 `lastGlobalAt`(잡담·환호 공유, 처음은 null → 비용 2) | 원본 `broad_time[fd]`는 fd 배열이고 두 함수가 공유한다. 재접속하면 새 fd라 초기화된다 |
| D6 외침 인접 전파 | 출구의 목적 방을 중복 없이 모으고 현재 방을 뺀다. 닫힌 문도 포함한다. 본문은 동사를 뗀 텍스트다 | 1홉 익명 전파는 콘텐츠다. 같은 방 출구 둘에 두 번 보내는 것, 되돌이 출구로 현재 방에 익명 문구를 보내는 것, 동사가 본문에 섞이는 것은 출구 리스트 순회·`fullstr[0]` 사용에서 나온 구현 결함이다. 문 상태를 보지 않는 것은 원본 규칙이라 유지한다 |
| D7 표현 | `chat:message{channel: 'pose'}`로 방 채널을 탄다. 가림·은신 해제는 say와 같다 | 원본 `emote`는 방 방송 하나다. 기존 방 채널 seam을 쓰면 투명 가림(#259)이 그대로 적용된다. `chat:emote`는 감정표현(action) 몫이라 섞지 않는다(freechat-permission-seam) |
| D8 표시와 가림 | `chat:said`는 지금의 `[머리말] 화자: 본문` 행을 유지하고 머리말을 말·외침·표현·감정·잡담·환호로 바꾼다. 전역 채널은 가리지 않는다. `chat:told`는 발신자가 대상에게 투명이면 이름을 null로, 클라이언트는 "누군가"로 그린다. 새 이벤트는 원문 문장으로 그린다(`당신은 X에게 "…"라고 이야기합니다.`, `X이(가) 당신에게 "…"라고 이야기합니다.`, `누군가가 "…!"라고 외쳤습니다.`) | 화자를 본문과 다른 요소로 그리는 규칙(#237)을 지킨다. 원본 잡담은 `%s`라 가림이 없고(c4:550, #259 D8), 이야기 수신 문구는 `%M`이라 가림이 있다(c4:466). 채널별 스트림 UI는 #62가 정한다 |
| D9 접속 단위 상태 | 거부 목록·대답 상대·마지막 전역 발화 시각을 `WeakMap<ConnectionContext, …>`에 둔다. 핸들러는 `resolveConnection(characterId)`(세션 바인딩이 `live`일 때의 connection)로 찾는다 | 원본 세 값은 모두 접속 구조체·fd 배열에 있고 접속이 끝나면 사라진다(c9:563-564). 연결 객체에 묶으면 세션 종료 훅 없이 수명이 맞고 GC된다. 라이브 문서에 두면 저장 대상이 되고 재로그인 뒤에도 남는다. link-dead 뒤 재연결은 새 연결이라 목록이 비는데, 원본에는 link-dead 유예가 없어 재접속과 같게 본다 |
| D10 운영자 도청 | 이식하지 않는다 | 수신자 조건(PEAVES)을 켜는 `설정 eavesdropper`는 account-environment-commands D10이 운영자용으로 뺐고, 포트에 운영자 도구가 없다. 수신자가 없는 방송이다 |
| D11 수신 거부 저장 | 캐릭터 문서 optional `noTells`·`noBroadcast`·`noCheer: boolean`. 키 부재 = 꺼짐 | 원본 비트는 플레이어 파일에 저장된다. 비트 의미(켜면 안 들음)를 이름에 그대로 둔다. `dmInvisible`·`familyRecall` 같은 비-타이머 성격 플래그 선례다 |
| D12 설정·해제 의미 | 설정은 토글, 해제는 끄기. 해제 키는 `이야기듣기거부`·`잡담듣기거부` 둘뿐이고 환호 해제는 미지정 키다. 목록은 원문 표기(켜져 있으면 "미설정")를 따른다 | c5:926-935·993-996·1045-1048·1062. account-environment-commands D10이 "원본 설정의 토글 의미는 소비자 토픽이 지킨다"고 넘겼다 |
| D13 프로토콜 번호 | develop+1을 예정한다(account-environment-commands가 먼저 병합하면 47). 규칙: 병합 직전 develop의 `PROTOCOL_VERSION` + 1. 와이어를 바꾸는 병행 토픽과 겹치면 나중에 병합하는 쪽이 develop을 병합한 뒤 자기 값을 develop+1로 고친다(`version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`·스키마 테스트 단언) | `chat:message.channel` 축소는 하위 비호환이다. #310·#324·account-environment-commands D12의 재번호 방식과 같다 |
| D14 착수 조건 | account-environment-commands 병합 뒤 develop에서 토픽 브랜치를 만든다 | G5가 그 토픽이 만든 옵션 파일을 고친다. 먼저 시작하면 옵션 파일을 두 번 고치거나 rebase 충돌을 푼다 |
| D15 와이어·표시 파일 배치 | 채팅 스키마는 `chatCommands.ts`·`chatEvents.ts`, 표시는 `describeChatEvent.ts`에 두고 기존 채팅 부분도 옮긴다. 원래 파일에는 union 등록·재노출·위임만 남긴다 | 상한 근접 세 파일에 새 스키마를 넣지 않는다. 옵션 부분을 옮긴 병행 토픽과 다른 블록을 옮겨 hunk가 겹치지 않는다(account-environment-commands D13 선례) |
| D16 이야기 대상 찾기 | 완전 일치(ASCII 대소문자 무시) 우선, 없으면 라이브 등록 순서의 마지막 접두 일치. class < DM 발신자에게서 `dmInvisible` 대상을 뺀다. 후보는 live 바인딩만 | c4:409-420. 접속자 표 fd 순서를 라이브 레지스트리 등록 순서로 옮긴다. 대상 규칙(`matchTarget`, 순수 접두)·주문명 규칙과 다른 세 번째 규칙이라 따로 둔다(name-matching.md의 비통합 원칙) |
| D17 이야기의 거부 목록 문구 | 이야기·대답 모두 "%s님은 이야기 거부중입니다."를 쓴다 | 원본 이야기(c4:437)만 영문 "%s is ignoring you."다. 같은 규칙의 대답(c12:528)은 한글이다. 영문은 원본 코드베이스의 잔재로 보고 한글 사용자에게 같은 판정은 같은 문구로 낸다 |
| D18 에코 문구 | 발신자 확인은 PLECHO가 켜진 문구(`당신은 X에게 "…"라고 이야기합니다.`)로 고정한다 | 새 캐릭터는 PLECHO를 켠 채 만들어지고(command1.c:394) 포트는 반향 설정을 이식하지 않는다(account-environment-commands D10). 방 채팅도 발화자가 자기 말을 본다 |
| D19 빈 본문·침묵 응답 | 방 채팅도 빈 본문·침묵을 `error{rule_rejected}` 원문으로 돌려준다 | 지금은 정규화 뒤 빈 본문을 조용히 버린다. 원본은 모든 갈래에 문구가 있고, 침묵은 상태 효과라 사용자가 이유를 알아야 한다. 감정표현 빈 본문은 동사 해석과 함께 토픽 2가 정한다 |
| D20 자유 텍스트 원문 전달 | 자유 텍스트 채팅 동사는 토크나이저를 거치지 않고 동사 앞 원문을 그대로 해석기에 넘긴다. 얘기·이야기는 첫 공백으로 target과 text를 나눈다. 상한 초과는 자르지 않고 로컬 거부한다 | 원본은 본문을 `fullstr`에서 읽어 parse의 소문자화·절단을 받지 않는다(c4:503·566·401·429). 토크나이저를 거치면 대소문자·숫자·`#`·5단어 이상이 사라진다. 절단은 의도와 다른 말을 남에게 전하므로 거부가 안전하고, 서버 스키마 상한과 같은 값이라 거부 기준이 일치한다 |

## 5. Non-goals

- **감정표현 37동사 표**(`action.c:106-274`)와 `chat:emote` 허용 목록·`target` 검증 — 토픽 2. 이 토픽은 감정표현의 침묵 판정만 한다.
- **전역 공지**(입장·퇴장·사망·패거리·결혼)와 `all_broad_time`·일일한도(PBRSND) — 토픽 2(D4).
- **운영자 도청·운영자 방송**(`broadcast_eaves`·`broadcast_wiz`·`*공지`) — D10, 운영자 도구 없음.
- **그룹말**(`gtalk`, command10.c:244)·**패거리말**·**사랑말** — 토픽 4(소속 모델이 먼저 필요).
- **우편·게시판과 셸 인젝션 제거(전역 불변식 6)** — 토픽 3.
- **채널별 스트림·필터 UI, 이야기 입력 UI** — #62. 이 토픽의 클라이언트 변경은 명령 입력 해석과 로그 문구까지다.
- **방 채팅 명령 입력 `말`** — #194(구조화 명령 UI)가 맡는다. 지금 `말`은 passthrough다.
- **본문 255바이트 자르기** — 프로토콜 상한 `CHAT_TEXT_MAX`(512자)를 유지한다(기존 방 채팅과 같다).
- **PLECHO·반향 설정** — D18.

## 6. Open Questions

1. **라이브 레지스트리 순서와 fd 순서** — D16은 "마지막 접두 일치"를 등록 순서로 옮긴다. 재연결(rebind)이 레지스트리 순서를 바꾸는지 확인하지 않았다. 순서가 바뀌어도 완전 일치 우선 규칙은 그대로라 영향은 접두가 둘 이상 겹칠 때만이다. 계획 단계에서 `liveCharacterRegistry`의 rebind 경로를 확인한다.
2. **`resolveConnection`의 link-dead 처리** — D9는 link-dead 바인딩의 연결을 "없음"으로 본다. 이야기 후보도 live 바인딩만 본다. link-dead 동안 다른 사람이 보낸 이야기를 거부("누구에게…")하는 것이 맞는지(원본 `fd == -1` 건너뜀과 같다고 보았다) 확인이 필요하다.
3. **수신 필터의 저장 타이밍** — `설정 잡담듣기` 토글이 write-behind라 저장 전 크래시면 되돌아간다. 기존 옵션 경로와 같다고 보았으나 account-environment-commands 병합본의 옵션 확정 순서를 계획 단계에서 다시 본다.
4. **`chat:told`의 대상 쪽 PDINVI** — 가림은 대상의 PDINVI로 판정한다(D8). 원본 `%M`의 가림 기준이 수신자 PDINVI인지 `crt_str` 구현을 확인하지 않았다(방 채팅 #259는 같은 판단으로 확정됐다).
5. **거부 목록 크기 상한** — 원본은 malloc 리스트로 상한이 없다. 포트는 접속 중 캐릭터만 넣을 수 있어 접속자 수가 상한이다. 별도 상한이 필요한지 계획 단계에서 `ws-resource-guard.md` 기준으로 본다.

## 7. Related Documents

- 에픽: #37 (E7 소셜·채널), #62 (E13 웹 UI 소셜·채팅), #194 (구조화 명령 UI — 방 채팅 입력)
- 분석: `docs/notes/game-analysis-20260625/a10-social-world.md` §1·§2·§3·§9, `a2-command-catalog.md`
- 기준 문서: `docs/specs/freechat-permission-seam.md`, `docs/specs/transport-protocol.md`, `docs/specs/live-world-foundation.md`, `docs/specs/character-flags.md`, `docs/specs/account-character.md`, `docs/specs/name-matching.md`, `docs/specs/session-lifecycle.md`, `docs/specs/ws-rate-limit.md`
- 병행 토픽: `docs/topics/account-environment-commands/spec.md`(D10·D12·D13), `implementation-plan.md`(Story 1~7) — worktree `muhan.worktrees/account-environment-commands`
- 선례: #259(투명 화자 가림), #247(채팅 은신 해제), #237(화자 사칭 방지)
- 원본: `legacy/muhan/src/global.c:251-256,277-278,291,296,333-335,348,390-428,450-451`, `command2.c:639-685`, `command4.c:393-616`, `command6.c:21-67`, `command9.c:560-640`, `command11.c:29-75`, `command12.c:500-558`, `action.c:43-63`, `command5.c:843-1066`, `io.c:895-924,975-1018`, `player.c:62,87-90,1291-1302`, `command1.c:394,670-685`, `mtype.h:148,348,360,380,389-395`
