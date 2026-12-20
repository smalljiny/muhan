# 계정·환경 명령(끝·저장·암호·목매달기·설정·해제·줄임말) 연결 Spec

**Status**: Draft
**Date**: 2026-12-21
**Author**: mario
**Issue**: #206 (partial)

> **Scope**: 에픽 #206 "명령 어휘 이식"의 **계정·환경 명령** 줄에 있는 일곱 동사(`끝`·`저장`·`암호`·`목매달기`·`설정`·`해제`·`줄임말`(별칭 `줄`))를 명령별로 "이식 / 포트에서 대체됨 / 범위 밖"으로 판정하고, 이식할 것을 라이브 세션에 연결한다. 이식 대상은 `끝`(전투 직후 20초 게이트, 서버 주도 세션 종결), `저장`(라이브 문서 재마킹과 원문), `설정`·`해제`의 확장(목록 표시, `패거리귀환` writer와 귀환 목적지 분기, `수동공격` 문구, 원본의 무인자·미지정 키 경로)이다. `암호`·`목매달기`는 Firebase 인증과 캐릭터 선택 화면의 삭제 흐름이 이미 대체했으므로 클라이언트 안내로 끝낸다. `줄임말`은 저장·확장 엔진·연쇄 실행이 따로 필요해 하위 토픽으로 나눈다(§1.3). 와이어 변경이 있어 `PROTOCOL_VERSION`을 46으로 올린다(D12).

## 1. Overview

### 1.1 Background

**일곱 동사는 지금 passthrough이거나 일부만 연결돼 있다.** 웹 클라이언트 동사 표(`packages/client/src/commandLine/oracleVerbTable.ts`)에 `끝`→`quit`(:80), `설정`→`set`(:121), `해제`→`clear`(:122), `저장`→`savegame`(:150), `목매달기`→`ply_suicide`(:183), `암호`→`passwd`(:184), `줄임말`·`줄`→`ply_aliases`(:189-190)가 원본 순서대로 있다. 해석 핸들러 표(`commandLine/interpretCommandLine.ts:21-60`)에는 일곱 handler가 모두 없어 `debug:echo`로 간다. `설정 도망수치`·`해제 도망수치`만 #198이 와이어(`character:setOption`·`character:clearOption`, 옵션 키 `wimpy` 하나)와 도망수치 폼(`components/OptionsForm.tsx`)으로 연결했다.

**명령 테이블** (`legacy/muhan/src/global.c`, EUC-KR — `iconv -f euc-kr -t utf-8 -c`). 빌드 대상은 `command5.o`·`command8.o`·`command11.o`·`alias.o`다(`Makefile:15-20`). `comman5_old.c`는 빌드에서 빠진 옛 사본이다.

| 동사 | 줄 | cmdno | 함수 |
|---|---|---|---|
| `끝` | :253 | 3 | `quit` (`command5.c:1076-1095`) |
| `설정` | :294 | 27 | `set` (`command5.c:892-971`) → `flag_list` (`command5.c:843-883`) |
| `해제` | :295 | 28 | `clear` (`command5.c:980-1066`) |
| `저장` | :323 | 52 | `savegame` (`command8.c:715-752`) |
| `목매달기` | :361 | 77 | `ply_suicide` (`command5.c:653-658`) → `suicide` (`command5.c:667-732`) |
| `암호` | :362 | 78 | `passwd` (`command11.c:82-94`) → `chpasswd` (`command11.c:105-180`) |
| `줄임말`·`줄` | :367-368 | 82 | `ply_aliases` (`alias.c:153-228`), 확장은 `alias_cmd` (`alias.c:93-128`) |

#### 1.1.1 오라클 판정 표

**끝** — `quit` (`command5.c:1076-1095`) → `command`의 DISCONNECT 처리 (`command1.c:473-477`)

| 순서 | 줄 | 조건 | 결과 |
|---|---|---|---|
| 1 | c5:1085-1086 | — | `t = time(0)`, `i = LT(LT_ATTCK) + 20` (마지막 공격 대기 끝 + 20초) |
| 2 | c5:1088-1091 | `ply_is_attacking`(c1:820-836, 방 안 몬스터의 적 목록에 있음) **그리고** `t < i` | `please_wait(i - t)` 끝 |
| 3 | c5:1093 | — | `update_ply`(player.c:348-, 만료된 시간제 효과 해제와 그 문구) |
| 4 | c5:1094 → c1:473-476 | — | `scwrite("안녕히 가십시요!\n\n\n")` → `disconnect(fd)` |
| 5 | io.c:824-870 (`disconnect`) | — | 줄임말 해제(`close_alias`) → 소켓 닫기 → `uninit_ply` → `save_ply` |
| 6 | player.c:271-339 (`uninit_ply`) | — | 방에서 제거(`del_ply_rom`), 따르기 해제와 통지, 착용품 내림, `update_ply` |
| 7 | player.c:326-329 | PDMINV 아님, class ≤ SUB_DM, SUICD 아님 | 전체(PNOBRD 제외) "\n### %s님이 나가셨습니다." |

끝 메모: 전투 중이어도 대기가 끝난 지 20초가 지났으면 나갈 수 있다. 전투 중이 아니면 대기와 무관하게 나간다. 2의 문구는 `please_wait`(1초면 "1초만 기다리세요.", 아니면 "%d초동안 기다리세요.")다. 줄임말 연쇄 실행 안의 `끝`은 `handle_commands`(io.c:771-780)가 `process_cmd` 반환값을 버려 접속이 끊기지 않는다(줄임말 하위 토픽의 사실).

**저장** — `savegame` (`command8.c:715-752`)

| 순서 | 줄 | 조건 | 결과 |
|---|---|---|---|
| 1 | c8:724-733 | — | 플레이어 사본을 만들고 착용품을 소지품으로 내린다 |
| 2 | c8:735 | 이름이 빔 | 조용히 끝 (도달 불가) |
| 3 | c8:737-740 | `save_ply` 실패 | 오류 로그(NONFATAL), 계속 |
| 4 | c8:748 | — | "저장하였습니다." |

저장 메모: 게이트·대기시간·비용이 없다. 실패해도 같은 문구를 낸다. 동기 파일 쓰기다.

**암호** — `passwd` (`command11.c:82-94`) → `chpasswd` (`command11.c:105-180`)

| 순서 | 줄 | 조건 | 결과 |
|---|---|---|---|
| 1 | c11:118-121 | — | "현재 암호를 입력하십시요: " (입력 대기) |
| 2 | c11:124-135 | 현재 암호 불일치 | "암호가 틀렸습니다." "암호가 변경되지 않았습니다." 끝 |
| 3 | c11:138-151 | 새 암호 < 3바이트 / > 14바이트 | "암호가 너무 짧습니다." / "암호가 너무 깁니다." + 미변경 문구 끝 |
| 4 | c11:154 | — | "새 암호를 다시 넣으십시요: " |
| 5 | c11:161-174 | 두 입력 일치 / 불일치 | "암호가 변경되었습니다." + `save_ply` / "암호가 서로 틀립니다." + 미변경 문구 |

**목매달기** — `ply_suicide` → `suicide` (`command5.c:653-732`)

| 순서 | 줄 | 조건 | 결과 |
|---|---|---|---|
| 1 | c5:684-688 | — | "당신에 관한 데이터를 완전히 삭제합니다." "당신의 현재 암호를 넣어주십시요 : " |
| 2 | c5:690-700 | 암호 불일치 | "암호가 틀립니다.\n삭제되지 않았습니다." 끝 |
| 3 | c5:693 | 일치 | "찐짜로? (찐짜로/뻥으로)" |
| 4 | c5:727-729 | 답이 정확히 "찐짜로"가 아님 | "삭제되지 않았습니다." 끝 |
| 5 | c5:703-721 | "찐짜로" | 패거리원이면 명부에서 제거(`edit_member`) → 전체 "\n### %s님이 자살신청을 하였습니다." → `disconnect` → 플레이어·줄임말·은행 파일을 `suic/`로 `mv` |

**설정** — `set` (`command5.c:892-971`)

| 순서 | 줄 | 조건 | 결과 |
|---|---|---|---|
| 1 | c5:920-923 | 인자 없음 | `flag_list` 끝 |
| 2 | c5:926-935 | 키가 `setkeys` 14개 중 하나 | 해당 비트를 **토글**(켜져 있으면 끔) — 문구 없음 |
| 3 | c5:937-942 | `도망수치` | PWIMPY 켬, `WIMPYVALUE = (val == 1 ? 10 : val)`, 최소 2 (#198이 이식) |
| 4 | c5:943-949 | `패거리귀환` | PFAMIL이면 PFRTUN 켬 + "패거리 존으로 귀환을 합니다.", 아니면 "당신은 패거리에 가입되어 있지 않습니다." |
| 5 | c5:950-961 | `hexline`·`eavesdropper`·`~robot~` | 해당 비트 켬 + 영어 문구 |
| 6 | c5:962-965 | `수동공격` | PNOAAT 켬 + "수동으로 공격합니다." |
| 7 | c5:967 | 항상(미지정 키 포함) | `flag_list` |

`setkeys`(c5:904-919): 이야기듣기 PIGNOR, 잡담듣기 PNOBRD, 환호듣기 PNOBR2, 묘사보기 PDSCRP, 소환 PNOSUM, 행삽입 PNOCMP, 상태 PPROMP, 반향 PLECHO, 색 PANSIC, 밝은색 PBRIGH, 방이름 PNORNM, 짧은설명 PNOSDS, 긴설명 PNOLDS, 출구 PNOEXT. 키 비교는 `strcmp`(정확 일치)다.

`flag_list`(c5:843-883): "현재 설정 상태:" 다음 16줄 — 이야기듣기·잡담듣기·환호듣기·묘사보기·소환·도망수치(`%-6d` 또는 "미설정")·행삽입·상태·반향·색·밝은색·방이름·짧은설명·긴설명·출구·패거리귀환(" 설정 "/"미설정") — 그리고 "[설정 도움말]이라고 치시면 자세한 설정사항을 볼 수 있습니다.".

**해제** — `clear` (`command5.c:980-1066`)

| 순서 | 줄 | 조건 | 결과 |
|---|---|---|---|
| 1 | c5:988-991 | 인자 없음 | "[해제 도움말]이라고 치시면 모든 설정사항들을 볼 수 있습니다." 끝 |
| 2 | c5:993-1060 | 키 18개 중 하나 | 비트를 끄거나 켜고 키별 원문 한 줄. 이식 대상: `도망수치` PWIMPY 끔 "도망수치 설정이 해제되었습니다."(c5:1021-1024, #198), `수동공격` PNOAAT 끔 "이제부터 자동으로 공격합니다."(c5:1049-1052), `패거리귀환` PFRTUN 끔 "광장으로 귀환합니다."(c5:1057-1060) |
| 3 | c5:1061-1062 | 그 밖 | "잘못 지정되었습니다." |

해제의 나머지 15키(잡담듣기거부·행삽입·반향·방이름·간단·일반·hexline·eavesdropper·상태·~robot~·색·소환거부·이야기듣기거부·밝은색)는 설정의 키 이름과 다르고, `방이름`·`간단`·`일반`은 끄는 게 아니라 "보지 않음" 비트를 켠다.

**줄임말** — `ply_aliases` (`alias.c:153-228`)와 확장

| 순서 | 줄 | 조건 | 결과 |
|---|---|---|---|
| 1 | al:163-171 | 인자 없음 | 목록 없으면 "설정된 줄임말이 없습니다.", 있으면 "줄임말:" + 줄마다 `  %-14s: %s` |
| 2 | al:175-177 | 첫 인자가 "숫자"로 시작하고 뒤가 있음 | 접두 4바이트를 뗀다(숫자 이름 허용) |
| 3 | al:178-192 | 인자 하나 | 일치하면 삭제 + 파일 저장 + "줄임말이 삭제되었습니다.", 없으면 "그 이름으로 설정된 줄임말이 없습니다." |
| 4 | al:195-207 | 추가: 이름 "~!" / 14바이트 초과 / 중복 | "그 코드로는 줄임말로 설정할 수 없습니다." / "줄임말의 길이가 너무 깁니다." / "그 줄임말은 이미 설정되어 있습니다." |
| 5 | al:209-214 | 동사 앞 전체 70바이트 초과 | "줄임말의 전체적 길이가 너무 깁니다." |
| 6 | al:216-227 | — | 본문 = 첫 공백 뒤부터 동사 앞까지(끝 공백 제거). 50개 초과면 "더이상 줄임말을 설정할 수 없습니다."(al:139), 아니면 "줄임말이 설정되었습니다." → 파일 저장(실패 시 "화일로 저장하는데 실패하였습니다") |

확장: 입력의 동사(마지막 단어)가 줄임말 이름과 정확히 같으면 명령보다 먼저 확장한다(c1:469 `alias_cmd`가 `process_cmd` 앞). 본문의 `$1`~`$16`은 동사 앞 단어, `$*`는 동사 앞 전체로 치환하고(`command_separate`, al:268-318), `;`로 최대 64개(`MAX_ALIAS_BUF`, mextern.h:92)로 나눠 버퍼에 쌓는다. 쌓인 명령은 주 루프 한 바퀴에 하나씩 `process_cmd`로 실행된다(io.c:771-780 — 다시 확장하지 않고, 반환값을 버린다). 파일은 `player/alias/<이름>`이고 사용자 칭호(`칭호`, al:320-)와 같은 파일을 쓴다.

#### 1.1.2 포트 현황

- **세션 종결은 서버 주도 경로가 하나다.** `createResolveDisconnect`(`ws/resolveDisconnect.ts`)가 identity 가드 → 레지스트리 선-제거 → 타이머 정리 → `SessionLifecyclePort.onSessionEnd` → transport 정리·`socket.close()` 순서로 정확히 한 번 종결한다. 사유는 `DisconnectReason = 'evictedByNewLogin' | 'graceExpired' | 'idleTimeout' | 'shutdown'`(`ws/sessionRegistry.ts:27`)이다. 라이브 어댑터(`ws/liveSessionLifecycleAdapter.ts`)는 사유를 보지 않고 전투상태 hp·mp 되쓰기 → register → `markCharacterDirty` → release(방 점유 해제·`exited` presence·적 목록 정리)를 한다. `docs/specs/session-lifecycle.md:195`는 "원작 무한에 quit 명령이 없어 명시적 logout이 없다"고 적었는데 원본에는 `끝`이 있다(위 표) — 이 토픽이 고친다.
- **명령 디스패치는 `ws/plugin.ts:624`의 `dispatch` 결과를 safeSend로 보낼 뿐**, 핸들러가 세션을 끝낼 길이 없다. `resolveDisconnect`는 `plugin.ts:392`에서 `buildGameCommandDeps`(:381)보다 뒤에 만들어진다.
- **클라이언트는 자동 재접속하지 않는다.** 소켓이 닫히면 상태가 `disconnected`가 되고 사용자가 재접속 버튼을 누른다(`transport/wsClient.ts:221-258`, `App.tsx:104`).
- **저장은 write-behind다.** `markDirty` → 주기 flush(기본 120초) → 비동기 큐(`docs/specs/save-policy.md`). `saveNow`는 프로덕션 호출자가 0이고, checkout 뒤 수락 대기 상태의 낡은 엔트리를 막지 못하는 틈이 열려 있다(`save/saveEngine.ts:42-47`).
- **게임 비밀번호가 없다.** 인증은 Firebase 세션 쿠키(`__session`)이고 계정·캐릭터 스키마·프로토콜 어디에도 비밀번호를 두지 않는다(`docs/specs/account-character.md:9,118`). 클라이언트에도 로그인·비밀번호 UI가 없다(쿠키 발급은 이 계층 밖).
- **캐릭터 삭제는 선택 화면의 soft-delete 흐름이 이식했다.** `characterSelect`의 `DELETE_SENTINEL` → 대상 선택 → 정확히 "찐짜로" 확인 → `deleteCharacter`(소유권 재확인 후 `status: 'deleted'`)다(`account-character.md:97-101`). 원본 암호 확인과 `system("mv")`는 제거했다.
- **설정·해제는 `wimpy` 하나다.** `optionKeySchema = z.enum(['wimpy'])`(`shared/src/protocol/commands.ts:26`), 핸들러 `ws/handlers/options.ts`(키 망라 `assertNeverOption`), 이벤트 `character:options{wimpy}`·`character:optionCleared{option}`(`events.ts:706-719`), 클라이언트 표시는 머리와 도망수치 줄만(`components/describeEvent.ts:140-144`, #198 D8). 명령 입력란의 `설정`·`해제`는 해석되지 않는다.
- **패거리 귀환이 이 토픽으로 넘어와 있다.** 귀환 목적지는 항상 1001이고 PFRTUN 분기는 "`설정·해제 패거리귀환`을 연결하는 토픽이 writer와 함께 넣는다"(`docs/specs/movement-rooms.md:265,434`, `world/recall.ts:15-16`). 캐릭터 문서에 `family: {id ≥ 1} | null`이 있고(`schema/character.ts:176-179`) `setFamily`는 프로덕션 호출자가 없다(패거리 가입 명령 미이식 — `가입`·`탈퇴`는 원본 표에서도 주석). 원본 귀환은 1001 검사 뒤 PFRTUN이면 `3300 + daily[DL_EXPND].max`로 간다(`command1.c:810-815`). `data/world`에 3300-3315는 있고 3316은 없다(MAXFAMILY 16, mtype.h:156).
- **설정 키 대부분은 포트에 소비자가 없다.** PNOAAT는 원본에서도 읽는 곳이 주석이다(update.c:502). PNOBRD(잡담)는 포트 `broadcast` 채널이 아직 방 점유자 fan-out이라(`ws/roomChannelAdapter.ts`) 세계 방송이 없다. PIGNOR(이야기)·PNOBR2(환호)는 대응 명령이 미이식이다. PNOSUM은 소환 주문이 seam이고(`magic-progression.md:183`) 원본은 접속마다 켠다(player.c:69). PNOCMP·PPROMP·PLECHO·PANSIC·PBRIGH·PHEXLN은 터미널 입출력이다. PNORNM·PNOSDS·PNOLDS·PNOEXT·PDSCRP는 텍스트 방 묘사(room.c:551-666)의 표시 선택이고 웹 클라이언트는 방 패널로 그린다. PEAVES·PROBOT은 운영자·디버그용이다.
- **전투 판정과 대기**: `isFightingInRoom(room, id)`(`world/moveGates.ts:165-167`)가 `ply_is_attacking`이다. `LT_ATTCK`는 전투상태 `nextAttackAt`(초, 비영속, `combat/playerState.ts:73-77`, 공격 성공 `handlers/attack.ts:365`·라운드 `combat/combatTick.ts:475`·질병 `healthPulseWiring.ts:218`이 대입)이다. 대기 문구는 `pleaseWaitMessage`(`ws/castGates.ts:172-174`)다.
- **파일 상한 근접**(2026-12-21 `wc -l`): `ws/plugin.ts` 743, `ws/assembleDeathSeams.ts` 737, `shared/src/protocol/events.ts` 743, `shared/src/protocol/commands.ts` 707, `client/src/components/describeEvent.ts` 718. `ws/router.ts` 399, `ws/commandRegistryDeps.ts` 99, `ws/liveWorldWiring.ts` 566.
- `PROTOCOL_VERSION`은 develop 45(`shared/src/protocol/version.ts:7`)다.

#### 1.1.3 명령별 판정

| 명령 | 판정 | 근거 |
|---|---|---|
| `끝` | **이식** | 원본 의미(전투 직후 게이트 → 저장 → 접속 종료)가 포트 세션 종결 경로와 그대로 맞는다. 새 종결 사유 `quit`만 더하면 저장·점유 해제·presence가 기존 어댑터로 따라온다(D1, D2) |
| `저장` | **이식**(문구 + 재마킹) | 원문과 "지금 상태를 저장 대기열에 싣는" 효과는 옮길 수 있다. 동기 쓰기는 `saveNow`의 열린 틈 때문에 옮기지 않는다(D4) |
| `설정`·`해제` 목록·무인자·미지정 키 | **이식** | 원본 분기 그대로(D6) |
| `설정`·`해제 패거리귀환` | **이식** | 귀환 분기와 함께 넣기로 이미 넘겨받았다(D7, D8) |
| `설정`·`해제 수동공격` | **이식**(문구만) | 원본에서도 효과가 없고 목록에도 없어 관찰 가능한 것은 문구뿐이다(D9) |
| `설정`·`해제`의 나머지 키 | **범위 밖**(미지정 키 경로) | 소비자가 없거나(잡담·이야기·환호·소환) 웹 UI가 대체했거나(터미널·방 묘사 표시) 운영자용이다(D10) |
| `암호` | **포트에서 대체됨** | 게임 비밀번호가 없다(Firebase). 클라이언트가 안내 문구로 로컬 거부한다(D11) |
| `목매달기` | **포트에서 대체됨** | 캐릭터 선택 화면의 삭제 흐름이 같은 확인("찐짜로")을 이식했다. 클라이언트가 안내 문구로 로컬 거부한다(D11) |
| `줄임말`·`줄` | **하위 토픽으로 분리** | 영속 저장·이름 규칙·치환·연쇄 실행·명령보다 앞선 우선순위가 한 묶음이라 다른 명령보다 크다(§1.3). 이 토픽에서는 passthrough로 둔다 |

### 1.2 Purpose

- `끝`이 원본 게이트와 원문으로 동작하고, 통과하면 서버가 세션을 바로 종결한다(grace 없이). 저장·방 점유 해제·관찰자 presence는 다른 종결과 같은 경로를 탄다.
- `저장`이 원문을 내고 그 시점 라이브 상태(전투상태 hp·mp 포함)를 저장 대기열에 싣는다.
- `설정`·`해제`가 원본 분기(무인자·미지정 키·키별 문구)대로 동작하고, 설정 목록에 패거리귀환 줄이 생긴다. 패거리귀환이 켜진 캐릭터의 귀환은 원본처럼 패거리 방으로 간다.
- `암호`·`목매달기`는 echo로 떨어지지 않고 포트의 대체 경로를 알려 준다.

### 1.3 결합 근거와 분할 (Mergeable Unit Check)

이슈 #206의 한 줄은 일곱 동사지만 한 PR로 묶기에는 `줄임말`이 크다. 줄임말은 (1) 캐릭터 문서의 새 배열 필드와 이름·본문 상한, (2) 목록·추가·삭제 와이어, (3) 접속 때 목록 전달, (4) 클라이언트 해석 앞단의 확장 엔진(`$n`·`$*` 치환, 동사 정확 일치가 명령보다 우선), (5) `;` 최대 64개 연쇄 실행과 인바운드 유량 상한(`docs/specs/ws-rate-limit.md`)의 충돌 해소, (6) 원본에서 같은 파일을 쓰는 사용자 칭호(`칭호`·`칭호삭제`)와의 관계를 함께 정해야 한다. 나머지 여섯 동사의 합보다 설계 면이 넓고, 다른 동사와 공유하는 코드가 interpretCommandLine 표 한 줄뿐이다.

**권고: 두 토픽으로 나눈다.**

| 토픽 | 범위 | 와이어 |
|---|---|---|
| `account-environment-commands` (이 스펙) | 끝·저장·설정·해제(목록·패거리귀환·수동공격)·암호·목매달기 안내 | v46 |
| `command-aliases` (후속, `#206 (partial)`) | 줄임말·줄 — 저장, 확장, 연쇄 실행. 칭호 동반 여부는 그 스펙이 정한다 | 그 토픽 병합 시점 develop+1 |

이 스펙 안의 목표(§2)는 G1(끝)·G2(저장)·G3(설정·해제)·G4(안내)로 나뉘고 각각 독립 배포가 가능해 분할 신호에 걸린다. 그래도 한 토픽으로 둔다.

- **와이어 버전이 한 번만 바뀐다.** G1·G2·G3 모두 와이어를 바꾼다. 나누면 버전을 세 번 올리고 공유 파일(`router.ts`·`commandRegistryDeps.ts`·`interpretCommandLine.ts`·`describeEvent.ts`·`errorLifetime.ts`·`combatLogFilter.ts`·`transport-protocol.md`)을 세 번 고친다.
- **각 명령이 작다.** 끝은 게이트 하나와 종결 신호, 저장은 재마킹 하나, 설정·해제는 기존 핸들러의 키 두 개 추가다. G4는 와이어가 없다.
- **G3의 패거리귀환은 귀환 핸들러(#324)를 조금 고친다.** 다른 목표와 독립이지만 크기가 작다.

리뷰에서 크다고 판정되면 자를 자리: Story를 G1+G2(세션) → G3(설정·해제·귀환) → G4 순서로 두고, 앞 묶음 PR이 버전을 올린다.

| Criterion | 판정 |
|---|---|
| Independently deployable | 예 — 새 명령을 더하고, 기존 설정·해제 와이어는 키·필드만 늘어난다 |
| Independently revertible | 예 — 되돌리면 동사가 passthrough로 돌아간다. 캐릭터 필드 `familyRecall`은 optional이라 남은 값은 무시된다 |
| Independent of other PRs | 예 — 병행 토픽 bank-property-test-flakiness(#323)는 은행 property 테스트와 `docs/specs/property-testing.md`만 바꾼다. 겹치는 파일이 없다(§3.9) |
| Coupling Rationale | 위 세 항목 |

## 2. Goals

1. **G1 끝.** `session:quit` 명령이 원본 판정 2·4를 따른다. 방 안 몬스터와 전투 중이고 `now < nextAttackAt + 20`이면 대기 문구로 거부한다. 통과하면 본인에게 `session:farewell`("안녕히 가십시요!")을 보내고 서버가 사유 `quit`으로 세션을 종결한다 — 전투상태 hp·mp 되쓰기, 저장 마킹, 방 점유 해제, 출발 방 관찰자 `world:presence{exited}`가 기존 종결 경로로 일어나고 link-dead grace에 들어가지 않는다.
2. **G2 저장.** `character:save` 명령이 전투상태 hp·mp를 얹은 라이브 문서를 register·마킹하고 `character:saved`("저장하였습니다.")를 돌려준다.
3. **G3 설정·해제.** `설정`(무인자·미지정 키)은 설정 목록만, `설정 패거리귀환`은 PFAMIL 판정과 원문 뒤 목록, `설정 수동공격`은 원문 뒤 목록을 낸다. `해제`(무인자)는 도움말 문구, `해제 패거리귀환`·`해제 수동공격`은 원문, 미지정 키는 "잘못 지정되었습니다."를 낸다. 설정 목록에 패거리귀환 줄을 더한다. 패거리귀환이 켜진 캐릭터의 귀환 목적지는 `3300 + (family?.id ?? 0)`이다.
4. **G4 대체 안내.** `암호`·`목매달기`는 송신하지 않고 포트의 대체 경로를 알리는 문구로 로컬 거부한다.
5. **G5 와이어·테스트·문서.** 명령 2개·이벤트 3개를 더하고 옵션 키·설정 목록 이벤트를 늘려 `PROTOCOL_VERSION`을 46으로 올린다(D12). 판정 단위 테스트, 실소켓 종결 통합 테스트, 실데이터 패거리 방 테스트를 더한다. `session-lifecycle.md`·`transport-protocol.md`·`character-flags.md`·`movement-rooms.md`·`account-character.md`를 고친다.

## 3. Architecture

### 3.1 구성 요소

```
client  interpretAccountCommand ── session:quit / character:save / character:setOption / character:clearOption ──▶ router
        (암호·목매달기·해제 무인자·해제 미지정 키는 로컬 거부)
                                                                                        │
      ┌────────────────────────────┬───────────────────────────┬────────────────────────┴───────────┐
      ▼                            ▼                           ▼                                    ▼
 createQuitHandler            createSaveHandler        createSetOptionHandler                createRecallHandler
  judgeQuit(fighting, now,     applyVitals → register   (familyRecall·manualAttack·목록)      recallDestination(character)
   nextAttackAt)               → markCharacterDirty    createClearOptionHandler               (1001 | 3300 + family.id)
  → [session:farewell]         → [character:saved]
      │
 plugin: dispatch 결과에 session:farewell이 있으면 송신 뒤 endSessionOnFarewell → resolveDisconnect(binding, 'quit')
                                                       → liveSessionLifecycleAdapter(되쓰기·마킹·release) → socket.close()
```

| 파일 | 패키지 | 역할 |
|---|---|---|
| `protocol/accountCommands.ts` (신규) | shared | `session:quit`·`character:save` variant. `optionKeySchema`와 `character:setOption`·`character:clearOption` variant를 `commands.ts`에서 옮겨 온다(D13) |
| `protocol/accountEvents.ts` (신규) | shared | `session:farewell`·`character:saved`·`character:optionSet` 스키마. `character:options`·`character:optionCleared`를 `events.ts`에서 옮겨 온다(D13) |
| `protocol/commands.ts`·`events.ts`·`index.ts`·`version.ts` | shared | union 등록, `optionKeySchema` 재노출, 버전 46 |
| `schema/character.ts` | shared | `familyRecall?: boolean`(D7) |
| `character/personalityFlags.ts` | server | `setFamilyRecall(c, on)` 불변 갱신 |
| `world/recall.ts` | server | `recallDestination(character)`(D8) |
| `ws/handlers/recall.ts` | server | 목적지 상수 대신 `recallDestination` |
| `world/quitGate.ts` (신규) | server | `QUIT_COMBAT_GRACE_SECONDS = 20`, 순수 판정 `judgeQuit({ fighting, now, nextAttackAt })` |
| `ws/handlers/quit.ts` (신규) | server | `createQuitHandler` |
| `ws/handlers/save.ts` (신규) | server | `createSaveHandler`, 원문 상수 |
| `ws/handlers/options.ts` | server | `familyRecall`·`manualAttack` case, 옵션 생략(목록) 분기, 원문 상수 |
| `ws/accountCommandDeps.ts` (신규) | server | `QuitHandlerDeps`·`SaveHandlerDeps`, `assembleQuitDeps`·`assembleSaveDeps`(attackDeps·moveDeps 참조 복사) |
| `ws/sessionQuit.ts` (신규) | server | `endSessionOnFarewell(events, binding, terminate)` — 종결 신호 판정과 호출을 plugin 밖에 둔다(D2) |
| `ws/sessionRegistry.ts` | server | `DisconnectReason`에 `'quit'` |
| `ws/plugin.ts` | server | dispatch 결과 송신 뒤 `endSessionOnFarewell` 한 줄(+import) |
| `ws/router.ts` | server | `GameCommandDeps`에 `quit`·`save` 필드와 등록 두 블록 |
| `ws/commandRegistryDeps.ts` | server | `assemble*` 두 줄 |
| `commandLine/interpretAccountCommand.ts` (신규)·`interpretCommandLine.ts` | client | `quit`·`savegame`·`set`·`clear`·`passwd`·`ply_suicide` 해석 |
| `components/describeAccountEvent.ts` (신규)·`describeEvent.ts` | client | 새 이벤트 표시. `character:options`·`character:optionCleared` 표시를 옮겨 온다(D13) |
| `transport/errorLifetime.ts`·`components/combatLogFilter.ts` | client | 새 이벤트 세 개 항목 |
| `transport/wsClient.ts` | client | `OptionKey` 타입이 늘어난 키를 따른다(메서드 추가 없음) |

`ws/liveWorldWiring.ts`·`ws/fsm/sessionFsm.ts`·`ws/liveSessionLifecycleAdapter.ts`·`ws/resolveDisconnect.ts`·`save/*`는 바꾸지 않는다.

### 3.2 와이어 계약 (프로토콜 v46 예정)

```ts
// 명령
{ type: 'session:quit', id?: string }
{ type: 'character:save', id?: string }
{ type: 'character:setOption', option?: 'wimpy' | 'familyRecall' | 'manualAttack', value?: int32, id?: string }
//   option 생략 = 원본 무인자·미지정 키(목록만). value는 option === 'wimpy'일 때만 허용(refine)
{ type: 'character:clearOption', option: 'wimpy' | 'familyRecall' | 'manualAttack', id?: string }

// 이벤트 (상태 이벤트 — correlationId 없음. 거부는 error{rule_rejected, 원문}이 id를 반향)
{ type: 'session:farewell' }                                                    // 본인, 종결 직전 마지막 프레임
{ type: 'character:saved' }                                                     // 본인
{ type: 'character:optionSet', option: 'familyRecall' | 'manualAttack', outcome: 'set' | 'notInFamily' }
//   notInFamily는 familyRecall에서만 유효(refine). 목록보다 먼저 보낸다
{ type: 'character:options', wimpy: int ≥ 2 | null, familyRecall: boolean }    // 설정 목록(필드 추가 — 하위 비호환)
{ type: 'character:optionCleared', option: 'wimpy' | 'familyRecall' | 'manualAttack' }
```

- `session:` 네임스페이스는 세션 수명 메시지(`session:entered`·`session:resumed`)와 같은 축이다. `session:quit`은 command 상태에서 라우터가 받는다(FSM 앞 단계 프레임과 섞이지 않는다 — command 상태 프레임은 모두 라우터로 간다, `plugin.ts:601`).
- `해제` 무인자·미지정 키는 서버 상태를 보지 않는 고정 문구라 클라이언트가 로컬 거부한다(D6). 와이어에 "미지정 키" 값을 두지 않는다.

### 3.3 끝 흐름 (`ws/handlers/quit.ts`)

1. `now` 1회 → 라이브 엔트리·현재 방 해석. 없으면 `error{internal}`(종결하지 않는다).
2. `judgeQuit({ fighting: isFightingInRoom(room, id), now, nextAttackAt: combatRegistry.get(id)?.nextAttackAt ?? 0 })` — `fighting && now < nextAttackAt + 20`이면 `pleaseWaitMessage(ceil(nextAttackAt + 20 - now))`를 `error{rule_rejected}`로 돌려준다.
3. 통과 → `[session:farewell]`을 돌려준다. 핸들러는 상태를 바꾸지 않는다.
4. plugin: `for (event of result.events) safeSend(...)` 뒤 `endSessionOnFarewell(result.events, binding, resolveDisconnect)` — 이벤트 중 `session:farewell`이 있으면 `resolveDisconnect(binding, 'quit')`. 이 종결이 라이브 어댑터로 되쓰기 → 마킹 → release(`exited` presence, 적 목록 정리) → `socket.close()`를 한다. ws는 대기 중인 프레임을 보낸 뒤 close 프레임을 보내므로 farewell이 먼저 도착한다.
5. 이후 소켓 `close`는 identity 불일치로 link-dead를 걸지 않는다(서버 주도 종료 행, `session-lifecycle.md` close 판정 표).

원본 3단계 `update_ply`(만료 효과 해제 문구)는 옮기지 않는다 — 포트 시간제 효과는 각자 만료 경로가 있고, 종결 직전 문구는 소켓이 닫혀 의미가 없다. 7단계 "### 님이 나가셨습니다." 세계 방송은 포트의 어떤 종결에도 없어 범위 밖이다(§5).

### 3.4 저장 흐름 (`ws/handlers/save.ts`)

1. 라이브 엔트리 해석(없으면 `error{internal}`).
2. `character = combat ? applyVitals(live.character, combat) : live.character` → `liveRegistry.register({ ...live, character })` → `markCharacterDirty(id, character)`(세션 종결 어댑터의 1·2단계와 같은 순서·이유).
3. `[character:saved]`.

`saveNow`를 쓰지 않는다(D4). 착용품 내림(원본 1단계)은 포트 문서가 착용을 별도 필드로 저장해 필요 없다.

### 3.5 설정·해제 흐름

> 표기: 이 절과 §3.10의 입력 예시는 읽기 쉽게 동사를 앞에 적었다. 실제 토크나이저(`tokenizeCommandLine.ts`)는 마지막 단어를 동사로 해석하므로(SOV) 실제 입력은 `도망수치 10 설정`·`패거리귀환 해제`·`아무거나 끝` 순서다. `interpretCommandLine` 경유 테스트는 이 순서로 쓴다.

**클라이언트 해석** (`interpretAccountCommand('set' | 'clear', parsed)`, 키는 `parsed.args[0]?.word` 정확 일치)

| 입력 | 결과 |
|---|---|
| `설정` | `character:setOption{}` |
| `설정 도망수치 [N]` | `character:setOption{wimpy, value?}` — 기존 폼과 같은 값 규칙(#198 D9) |
| `설정 패거리귀환` / `설정 수동공격` | `character:setOption{familyRecall}` / `{manualAttack}` |
| `설정 <그 밖>` | `character:setOption{}` (원본 7단계 — 목록만) |
| `해제` | 로컬 거부 "[해제 도움말]이라고 치시면 모든 설정사항들을 볼 수 있습니다." |
| `해제 도망수치` / `해제 패거리귀환` / `해제 수동공격` | `character:clearOption{wimpy | familyRecall | manualAttack}` |
| `해제 <그 밖>` | 로컬 거부 "잘못 지정되었습니다." |

**서버** (`ws/handlers/options.ts`)

- 옵션 생략 → 확정 없이 `[character:options{wimpy, familyRecall}]`.
- `familyRecall` 설정 → `family != null`(PFAMIL)이면 `setFamilyRecall(c, true)` 확정 + `[optionSet{familyRecall, set}, options]`, 아니면 확정 없이 `[optionSet{familyRecall, notInFamily}, options]`.
- `manualAttack` 설정 → 확정 없이 `[optionSet{manualAttack, set}, options]`(D9).
- `familyRecall` 해제 → `setFamilyRecall(c, false)` 확정 + `[optionCleared{familyRecall}]`. 이전 상태를 보지 않는다(원본).
- `manualAttack` 해제 → 확정 없이 `[optionCleared{manualAttack}]`.
- 확정은 기존 `commit`(register → 마킹 1회)을 쓴다.

**귀환 분기** (`world/recall.ts` `recallDestination`): `character.familyRecall === true`면 `3300 + (character.family?.id ?? 0)`, 아니면 1001. 판정 순서는 원본대로 "이미 광장"(1001 검사)이 목적지 계산보다 먼저다 — 패거리귀환이 켜져 있어도 1001에서는 막힌다. 목적지 미해석(예: 패거리 16 → 3316)은 #324 D15대로 상태 변화 전 `error{internal}`이다.

**클라이언트 표시**: `character:optionSet` — familyRecall/set "패거리 존으로 귀환을 합니다.", familyRecall/notInFamily "당신은 패거리에 가입되어 있지 않습니다.", manualAttack/set "수동으로 공격합니다.". `character:options` — "현재 설정 상태:\n  도망수치  : <값>\n  패거리귀환: < 설정 |미설정>"(원본 줄 서식, 다른 14줄과 끝의 도움말 줄은 그리지 않는다 — D10). `character:optionCleared` — wimpy 기존 문구, familyRecall "광장으로 귀환합니다.", manualAttack "이제부터 자동으로 공격합니다.".

### 3.6 대체 안내

`interpretAccountCommand('passwd' | 'ply_suicide')`는 인자와 무관하게 로컬 거부한다. 문구(원본에 대응이 없는 포트 문구, D11):

- 암호: "암호는 로그인 계정에서 관리합니다. 게임 안에서는 바꿀 수 없습니다."
- 목매달기: "캐릭터 삭제는 캐릭터 선택 화면의 삭제에서 합니다."

### 3.7 저장 영향

- 끝: 기존 종결 어댑터의 마킹 1회(사유 무관). 핸들러는 마킹하지 않는다.
- 저장: 마킹 1회.
- 패거리귀환: `familyRecall` optional boolean. `schemaVersion`을 올리지 않고 backfill하지 않는다(키 부재 = 꺼짐, `dmInvisible`·`chaos` 선례). 끄기는 `false` 대입이다(flush가 `$set`만 쓴다). 원시값이라 `markCharacterDirty` 복사 규칙이 바뀌지 않는다. `composeCharacterFlags`에 PFRTUN을 넣지 않는다(읽는 곳이 귀환 하나이고 문서 필드를 직접 읽는다).
- 귀환: #324 경로 그대로(목적지만 다르다).

### 3.8 바꾸지 않는 것

- `ws/liveWorldWiring.ts`, `ws/fsm/sessionFsm.ts`, `ws/sessionFsm` 삭제 흐름, `ws/liveSessionLifecycleAdapter.ts`, `ws/resolveDisconnect.ts`, `save/*`.
- `ws/assembleDeathSeams.ts`(737줄), `world/tryMove.ts`, `world/presence.ts`.
- `components/OptionsForm.tsx`(도망수치 폼 — 버튼을 늘리지 않는다).
- `legacy/muhan`, `data/world`, `packages/port`.

### 3.9 파일 상한·병행 토픽

| 파일 | 현재 | 변화 | 처리 |
|---|---|---|---|
| `ws/plugin.ts` | 743 | +2~3 | 종결 판정·호출은 `ws/sessionQuit.ts`에 두고 plugin은 호출 한 줄과 import 한 줄만 |
| `shared/protocol/events.ts` | 743 | 감소 | 옵션 이벤트 두 개를 `accountEvents.ts`로 옮기고 union에 한 줄 |
| `shared/protocol/commands.ts` | 707 | 감소 | 옵션 명령 두 개와 `optionKeySchema`를 `accountCommands.ts`로 옮기고 재노출 |
| `client/components/describeEvent.ts` | 718 | 감소 | 옵션 표시를 `describeAccountEvent.ts`로 옮기고 위임 한 줄 |
| `ws/handlers/options.ts` | ~127 | +60 내외 | 상한과 멀다 |

병행 토픽 bank-property-test-flakiness(#323, develop 96c02efc에 스펙 확정)는 `packages/server/src/bank/*.property.test.ts`와 `docs/specs/property-testing.md`만 바꾼다. 이 토픽의 변경 예정 파일과 겹치지 않는다. 그 토픽은 와이어를 바꾸지 않아 버전 충돌도 없다. 그 밖에 와이어를 바꾸는 병행 토픽이 생기면 D12 재번호 규칙을 따른다.

위험:
- **plugin의 종결 호출 위치.** `endSessionOnFarewell`은 바인딩 신원 가드(`plugin.ts:613-622`)를 통과한 `binding`으로만 부른다. 밀려난 소켓의 `session:quit`은 가드에서 무시되어 새 세션을 끝내지 못한다.
- **사유 추가의 망라성.** `DisconnectReason`을 분기하는 코드는 현재 없다(어댑터는 사유를 읽지 않는다). 로그에 사유가 실리는 곳의 테스트가 `quit`을 받아들이는지 확인한다.
- **`character:options` 필드 추가**는 구 클라이언트에 하위 비호환이라 버전을 올린다(D12).

### 3.10 테스트 전략

**server 단위**
- `world/quitGate.test.ts`: 전투 아님 → 통과(대기 중이어도), 전투 중 `now == nextAttackAt + 20` 통과·`now < …` 거부, 남은 초 올림과 1초 문구, 전투상태 없음(`nextAttackAt` 0) 통과.
- `handlers/quit.test.ts`: 거부 시 이벤트·문서·마킹 불변, 통과 시 `[session:farewell]`만 돌려주고 상태를 바꾸지 않음, 라이브 미등록 internal.
- `ws/sessionQuit.test.ts`: farewell이 있으면 terminate(binding, 'quit') 1회, 없으면 0회.
- `handlers/save.test.ts`: 전투상태 hp·mp가 문서·라이브 엔트리에 반영, 마킹 1회, 전투상태 없으면 문서 그대로, 응답 `[character:saved]`.
- `handlers/options.test.ts` 추가: 옵션 생략 목록(확정 없음), 패거리귀환 설정(패거리원 확정·비패거리원 미확정과 notInFamily), 수동공격 설정·해제 미확정, 패거리귀환 해제(이미 꺼져도 같은 결과·같은 확정), 이벤트 순서(optionSet → options), 키 망라 컴파일 검사 유지.
- `world/recall.test.ts`·`handlers/recall.test.ts` 추가: 패거리귀환 + family 3 → 3303, family null → 3300, 패거리귀환 + 1001 → "이미 광장", 목적지 미해석 internal·상태 불변.

**server 통합** (실소켓, 라이브 월드 묶음)
- 두 캐릭터 같은 방: A가 `session:quit` → A는 `session:farewell` 뒤 close를 받는다, B는 `world:presence{exited}`를 받는다, 레지스트리·방 점유에서 A가 사라진다, 저장 대기열 A 문서에 전투상태 hp가 실린다, grace 타이머가 걸리지 않는다.
- A가 같은 계정으로 다시 접속해 선택하면 `session:entered`(resumed 아님)다.
- 몬스터와 전투 직후 `session:quit` → 대기 문구 거부, 세션 유지.
- `character:save` 뒤 저장 대기열 문서 일치.
- 실데이터: `data/world`에 3300-3315가 있고 3316이 없음을 고정(패거리 귀환 목적지 사실). 패거리원 캐릭터(fixture `family: {id: 1}`)의 `설정 패거리귀환` → 귀환 도착 `world:room.roomId === 3301`.

**shared**
- `session:quit`·`character:save` strict, `setOption`의 option 생략 수락·`value`만 있는 입력 거부(refine)·키 3종, `optionSet`의 `notInFamily`+`manualAttack` 거부, `character:options`의 `familyRecall` 필수, `PROTOCOL_VERSION === 46`.

**client**
- `interpretAccountCommand.test.ts`: §3.5 표 전 행, `끝 아무거나`·`저장 아무거나`는 인자를 버림, `암호`·`목매달기` 로컬 거부 문구, `줄임말`·`줄`은 passthrough 유지(`interpretCommandLine.test.ts`).
- `describeAccountEvent.test.ts`: 원문(마침표·느낌표·정렬 공백 포함), 설정 목록 두 줄 서식.
- `errorLifetime`·`combatLogFilter` 항목.

**가드**: `wc -l packages/server/src/ws/plugin.ts` ≤ 750, `events.ts`·`commands.ts`·`describeEvent.ts`가 현재값 이하, `git diff --name-only -- packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/fsm/sessionFsm.ts packages/server/src/ws/assembleDeathSeams.ts packages/server/src/save legacy/muhan data/world packages/port` 빈 출력.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 끝의 게이트 | `isFightingInRoom && now < nextAttackAt + 20`이면 `pleaseWaitMessage(올림 초)`로 거부한다. 전투상태가 없으면 `nextAttackAt = 0`으로 본다 | 원본 c5:1085-1091 그대로다. `nextAttackAt`이 원본 `LT(LT_ATTCK)`(ltime + interval)에 해당한다(공격·라운드·질병이 같은 필드를 쓴다). 올림은 `castWaitMessage` 관례다 |
| D2 끝의 종결 경로 | 핸들러는 `[session:farewell]`만 돌려주고, plugin이 송신 뒤 그 이벤트를 보고 `resolveDisconnect(binding, 'quit')`를 부른다. 판정·호출은 `ws/sessionQuit.ts`에 둔다. `DisconnectReason`에 `'quit'`을 더한다 | 종결의 단일 수렴점(`resolveDisconnect`)과 저장·점유 해제 어댑터를 그대로 쓴다. 핸들러 deps에 종결 함수를 넣으려면 plugin 조립 순서(`buildGameCommandDeps`가 `resolveDisconnect`보다 앞)를 바꿔야 한다. 이벤트를 신호로 쓰면 plugin 변경이 두 줄로 끝나 743줄 파일이 상한에 닿지 않는다. 송신 뒤 종결이라 farewell이 close보다 먼저 간다 |
| D3 끝과 grace | `quit` 종결은 link-dead grace를 거치지 않는다. 재접속은 새 진입(`session:entered`)이다 | 원본 `disconnect`는 즉시 캐릭터를 내리고 저장한다. 서버 주도 종결이 close 판정보다 먼저라 기존 규칙만으로 grace가 걸리지 않는다 |
| D4 저장의 쓰기 방식 | 라이브 문서를 전투상태 hp·mp와 함께 register·마킹하고 원문을 낸다. `saveNow`(동기 쓰기)를 쓰지 않는다 | `saveNow`는 프로덕션 호출자가 없고 수락 대기 엔트리를 막지 못하는 틈이 열려 있다(`saveEngine.ts:42-47`). 그 틈을 닫는 일은 세이브 엔진 토픽의 몫이다. 마킹이면 최대 flush 간격(120초) 안에 영속되고 크래시 손실 모델은 다른 write-behind 상태와 같다. 원본도 실패해도 같은 문구를 내므로 관찰 가능한 결과가 같다 |
| D5 끝·저장의 시간제 효과 | 원본 `update_ply`(만료 효과 해제와 문구)를 부르지 않는다 | 포트의 시간제 효과(은신·잠력격발·상태이상)는 각자 만료 경로가 있고 문서에 만료 시각으로 남는다. 접속 종료 직전 문구는 볼 수 없다 |
| D6 설정·해제의 무인자·미지정 키 | `설정`(무인자·미지정 키)은 서버가 목록만 돌려준다. `해제` 무인자·미지정 키는 클라이언트가 원문으로 로컬 거부한다 | 원본 분기(c5:920-923·967, 988-991·1061-1062) 그대로다. 설정 목록은 서버 상태라 서버가 내고, 해제의 두 문구는 상태를 보지 않는 고정 문구라 로컬 거부로 충분하다(문 명령 서수 로컬 거부 선례) |
| D7 패거리귀환 상태 | 캐릭터 문서 optional `familyRecall: boolean`. 설정은 `family != null`일 때만 켜고, 해제는 이전 상태와 무관하게 끈다. 패거리 탈퇴·해체 때 함께 끄지 않는다 | 원본 PFRTUN(58)은 플레이어 파일에 저장되는 비트이고 c5:943-949·1057-1060 판정이 그렇다. 원본은 해체 때 PFAMIL만 끄고 PFRTUN은 남긴다(player.c:72-76) — 그 뒤 귀환은 `3300 + 0`이 된다. `chaos`·`dmInvisible` 같은 비-타이머 성격 플래그 선례다 |
| D8 귀환 목적지 분기 | `familyRecall`이면 `3300 + (family?.id ?? 0)`, 아니면 1001. "이미 광장" 판정이 먼저다. 미해석 목적지는 #324 D15대로 internal | 원본 c1:782-785·810-815 순서다. #324 D2가 이 토픽에 넘긴 일이다. `family`는 writer가 없어 지금은 fixture·운영 도구로만 도달하지만, 패거리 가입 토픽이 오면 바로 동작한다 |
| D9 수동공격 | 설정·해제 모두 원문만 내고 상태를 남기지 않는다 | 원본에서 PNOAAT를 읽는 곳은 주석 처리돼 효과가 없고(update.c:502) 설정 목록에도 없다(c5:871-880 주석). 관찰 가능한 결과가 문구뿐이라 비트를 저장할 이유가 없다 |
| D10 나머지 설정 키 | 이식하지 않는다. `설정 <키>`는 미지정 키와 같이 목록만, `해제 <키>`는 "잘못 지정되었습니다."다. 설정 목록도 도망수치·패거리귀환 두 줄과 머리만 그리고, 끝의 "[설정 도움말]…" 줄은 그리지 않는다 | 잡담듣기는 세계 방송이 없고(포트 `broadcast`는 방 fan-out), 이야기듣기·환호듣기는 명령이 없고, 소환은 주문이 seam이다 — 소비자가 생기는 토픽이 키를 더한다. 행삽입·상태·반향·색·밝은색은 터미널 입출력이라 웹 UI가 대체했다. 방이름·짧은설명·긴설명·출구·묘사보기는 텍스트 방 묘사의 표시 선택이고 방 패널이 대체했다. hexline·eavesdropper·~robot~은 터미널·운영자용(A13)이다. 효과 없는 원문을 내면 사용자를 속인다. 도움말 명령이 없어 도움말 줄은 가리킬 곳이 없다(#198 D8 연장) |
| D11 암호·목매달기 | 클라이언트가 포트 문구로 로컬 거부한다(와이어 없음). 문구는 §3.6 | 게임 비밀번호가 없고(`account-character.md:118`) 클라이언트에 비밀번호 UI도 없다. 캐릭터 삭제는 선택 화면 흐름이 "찐짜로" 확인까지 이식했다. 게임 안 삭제 대화를 만들려면 command 상태에서 FSM 삭제 상태로 가는 전이를 새로 만들어야 해 `sessionFsm.ts`를 바꾼다. echo로 떨어지게 두면 사용자가 명령이 고장 났다고 본다 |
| D12 프로토콜 번호 | 46을 예정한다. 규칙: 병합 직전 develop의 `PROTOCOL_VERSION` + 1. 와이어를 바꾸는 병행 토픽과 겹치면 **나중에 병합하는 쪽**이 develop을 병합한 뒤 자기 값을 develop+1로 고친다(`version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md` 버전 절·스키마 테스트 단언) | 새 명령·이벤트와 `character:options` 필드 추가를 모르는 클라이언트를 핸드셰이크에서 막는다. #310·#324가 쓴 재번호 방식과 같다 |
| D13 와이어·표시 파일 배치 | 새 스키마는 `accountCommands.ts`·`accountEvents.ts`에 두고, 기존 옵션 명령·이벤트·`optionKeySchema`와 클라이언트 옵션 표시도 그 파일들(`describeAccountEvent.ts`)로 옮긴다. 원래 파일에는 union 등록과 재노출만 남긴다 | `events.ts`(743)·`commands.ts`(707)·`describeEvent.ts`(718)가 상한에 가깝다. 옵션 명령·이벤트를 늘리는 김에 옮기면 세 파일이 줄어든다(bankCommands·doorEvents 선례) |
| D14 조립 위치 | `ws/accountCommandDeps.ts`의 `assemble*`가 `attackDeps`(liveRegistry·combatRegistry)와 `moveDeps`(resolveRoom·markCharacterDirty·now)를 참조 그대로 싣고 `commandRegistryDeps.ts`가 부른다. 옵션 deps는 기존 `optionsDeps` 그대로다 | #324 D12 선례다. 새 원재료가 없어 `liveWorldWiring.ts`를 바꾸지 않는다 |
| D15 줄임말 분리 | 이 토픽에서 이식하지 않고 하위 토픽 `command-aliases`로 나눈다. 그 전까지 `줄임말`·`줄`은 passthrough다 | §1.3. 영속 필드·와이어·확장 엔진·연쇄 실행·유량 상한·칭호 파일 공유를 함께 정해야 하고 다른 여섯 동사와 공유하는 코드가 거의 없다 |
| D16 클라이언트 입력 | 명령 입력란 해석만 더한다. 버튼·폼은 더하지 않는다(도망수치 폼 유지) | #198 D10·#324 D13 선례다. 새 명령은 인자가 없거나 키 하나다 |

## 5. Non-goals

- **줄임말·줄**(D15) — 하위 토픽. 원본 사실(§1.1.1 줄임말 표, 연쇄 실행 안 `끝`이 끊기지 않는 점, 칭호 파일 공유)은 그 스펙의 입력이다.
- **사용자 칭호** `칭호`·`칭호삭제`(`alias.c:320-` `set_title`·`clear_title`) — #206 계정·환경 줄에 없다. 줄임말 토픽이 파일 공유 사실과 함께 판단한다.
- **접속·종료 세계 방송** "### %s님이 나가셨습니다."(player.c:327), "### %s님이 자살신청을 하였습니다."(c5:707) — 포트의 어떤 종결·진입에도 세계 방송이 없다. 세계 방송 채널을 만드는 토픽 몫이다.
- **게임 안 캐릭터 삭제 대화**와 패거리 명부 제거(`edit_member`) — D11. 선택 화면 삭제 흐름은 바꾸지 않는다.
- **게임 비밀번호와 변경 흐름** — Firebase 계정 관리 밖이다.
- **잡담듣기·이야기듣기·환호듣기·소환·표시 설정 키** — D10. 각 소비자 토픽(세계 잡담 방송, 이야기, 환호, 소환 주문, 방 묘사 표시 선택)이 설정·해제 키와 목록 줄을 함께 더한다. 원본 `설정`의 토글 의미(c5:926-935)는 그 토픽들이 지킨다.
- **`saveNow` 틈 해소와 동기 저장** — D4, 세이브 엔진 토픽.
- **패거리 가입·탈퇴와 `family` writer** — 원본 표에서도 주석이다. 운영 명령(A13)이나 패거리 토픽 몫이다.
- **`update_ply` 만료 문구** — D5.

## 6. Open Questions

1. **OQ1 `nextAttackAt`과 `LT(LT_ATTCK)`의 동치.** 원본 `quit`은 `lasttime[LT_ATTCK].ltime + interval + 20`을 본다. 포트 `nextAttackAt`은 공격 성공(`attack.ts:365` `now + base`)·라운드(`combatTick.ts:475`)·질병(`healthPulseWiring.ts:218`)이 대입한다. 몬스터에게 맞기만 하고 공격하지 않은 플레이어의 원본 LT_ATTCK가 갱신되는지와 포트 값이 같은지 계획 단계에서 원본 `attack_crt`·`update.c` 대입 지점과 대조한다. 다르면 D1을 "포트 값 기준"으로 적고 차이를 기록한다.
2. **OQ2 같은 방 귀환.** 패거리귀환이 켜진 캐릭터가 이미 자기 패거리 방에 있으면 원본은 `del_ply_rom` → `add_ply_rom`으로 같은 방에 다시 들어간다(문구 모두 나감). 포트 `relocateOccupant(source === target)`는 `onRoomLeft`가 빈 방을 비활성화한 뒤 `onRoomEntered`가 다시 활성화·상주 리스폰을 할 수 있다. 원본 `add_ply_rom`도 상주 몬스터를 채우므로 결과가 비슷할 것으로 보이나, 계획 단계에서 테스트로 확인하고 다르면 D8에 처리를 적는다.
3. **OQ3 대체 안내 문구.** §3.6의 두 문구는 원본에 대응이 없는 포트 문구다. 문구를 사용자와 확정한다. 대안은 (a) 원본 첫 문구("현재 암호를 입력하십시요:" 등)를 내지 않고 안내만, (b) `목매달기`를 `끝` + 선택 화면 삭제 진입으로 잇는 것(FSM 변경 필요 — D11에서 배제)이다.
4. **OQ4 도망수치 입력값 범위.** 명령 입력란 `설정 도망수치 N`의 N이 int32 밖이거나 `-` 단독일 때 처리(원본은 `atol` 결과를 `short`에 넣는다). 폼은 범위 밖을 로컬 거부한다(#198 D9). 입력란도 같은 거부를 쓸지 원본처럼 잘라 보낼지 계획 단계에서 #198 스펙과 대조해 정한다. `tokenizeCommandLine.ts`의 `toOrdinal`은 `-` 단독을 이미 `0`으로 바꾸므로, 토크나이저 출력(`args[0].ordinal`) 기준으로 확정한다.
5. **OQ5 패거리 16.** MAXFAMILY 16인데 3316이 없다(#324 OQ3). 포트 `family.id`가 16이 될 수 있는지(가져온 데이터·운영 도구)는 family writer 토픽의 사실이다. 이 토픽은 미해석 internal로 둔다(D8).

## 7. Related Documents

- 이슈: #206 (E14 명령 어휘 이식 — 계정·환경 명령 줄), #198 (도망수치 설정·해제), #324 (이동 확장 — 귀환 PFRTUN 위임), #323 (병행, 은행 property 테스트)
- `docs/specs/session-lifecycle.md` — `resolveDisconnect`·종결 사유·close 판정, "명시적 logout 없음"(:195, 이 토픽이 고친다)
- `docs/specs/account-character.md` — Firebase 인증·게임 비밀번호 없음·soft-delete 삭제 흐름
- `docs/specs/auth-session.md` — 세션 쿠키 게이트·3층 FSM
- `docs/specs/save-policy.md` — write-behind·`saveNow`
- `docs/specs/character-flags.md` — 성격 플래그 필드·`setWimpy` 선례
- `docs/specs/movement-rooms.md` — 귀환(§귀환, 결정 표 D2·D15)
- `docs/specs/transport-protocol.md` — 와이어 버전 이력
- `docs/specs/ws-rate-limit.md` — 줄임말 연쇄 실행과 겹칠 유량 상한(하위 토픽)
- 선례 스펙: `git show 9b3e9342:docs/topics/movement-command-extensions/spec.md`
- 원본: `legacy/muhan/src/global.c:253,294-295,323,361-362,367-368`, `command5.c:653-732,843-1095`, `command8.c:715-752`, `command11.c:82-180`, `alias.c:93-318`, `command1.c:469-477,820-836`, `io.c:771-780,824-870,895-909`, `player.c:69-76,271-339`, `update.c:502`, `room.c:551-666`, `mtype.h:156,348-408`
