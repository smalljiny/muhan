# 감정표현 동사와 전역 공지(입장·퇴장·사망·레벨) 연결 Spec

**Status**: Draft
**Date**: 2026-12-21
**Author**: mario
**Issue**: #37 (partial)

> **Scope**: 에픽 #37 "E7: 소셜·채널"의 두 번째 토픽이다. (1) 감정표현 동사(원본 `action`, `global.c`의 40개 항목·35갈래)를 원본 3시점 문구(행위자·대상·방 관찰자)와 대상 해석·부사 규칙대로 연결하고, 와이어 `chat:emote`를 허용 목록이 있는 `chat:action`으로 바꿔 자유 문자열 `target` 사칭을 없앤다. (2) 포트에 이미 있는 기능이 원본에서 내는 전 서버 공지 — 입장(`init_ply`)·퇴장(`uninit_ply`)·플레이어 사망(`die`)·레벨 상승·초인 승급(`train`) — 를 `chat:notice` 한 이벤트로 보낸다. (3) 공지를 들인 뒤 일일한도(PBRSND)와 `all_broad_time`을 다시 판정한다(결론: 계속 판정하지 않음, D16). 와이어를 바꾸므로 프로토콜 버전을 develop+1로 올린다(D17). 패거리·결혼·이혼·자살 공지, DM 공지, 우편·게시판은 범위 밖이다(§5). 범위가 둘로 나뉘는 자리는 §1.3에 적는다.

## 1. Overview

### 1.1 Background

**감정표현은 와이어만 있고 판정이 없다.** `chat:emote{emote, target?, text?}`(`shared/src/protocol/chatCommands.ts:39-49`)는 `createChatHandler`(`server/src/ws/handlers/chat.ts:53-79`)를 지나 `ChannelPort`로 방 점유자 전원에게 `chat:said{channel: 'emote', text: <별칭>, target?: <입력 문자열>}`를 보낸다. 별칭은 64자 이하 자유 문자열이고 대상도 실재 확인이 없는 자유 문자열이다 — `freechat-permission-seam.md` §제약사항이 "타인 이름을 넣어 표시상 사칭이 가능하다. 별칭 allowlist와 함께 뒤 토픽에서 좁힌다"고 적었다. 부가 `text`는 버린다. 웹 클라이언트 동사 표(`client/src/commandLine/oracleVerbTable.ts:78, 212-250`)에는 40개 항목이 `handler: 'action'`으로 있으나 해석 핸들러 표(`interpretCommandLine.ts:29-76`)에 `action`이 없어 모두 passthrough(`debug:echo`)로 간다. 클라이언트에서 `chat:emote`를 보내는 경로는 없다(`grep "chat:emote" packages/client/src` 비테스트 0건). 첫 토픽은 감정표현의 침묵 판정(은신 해제 뒤 PSILNC)만 넣었다(`chat.ts:65-70`).

**전역 공지는 하나도 없다.** 사망 seam 헤더가 "사망 전체 방송은 전역 채널이 없어 알려진 차이로 남긴다(E7 #37)"고 적었고(`server/src/ws/assembleDeathSeams.ts:199-202`), `combat.md:555,620`·`items-equipment.md:594`가 같은 차이를 적었다. #37 코멘트(2026-12-01)가 이 차이를 에픽 담당으로 넘겼다. 입장·퇴장 공지와 수련의 레벨 상승·초인 공지는 문서에 차이로도 적혀 있지 않다. 첫 토픽이 전역 fan-out(`ws/globalChatBroadcast.ts`)과 수신 거부 필드(`noBroadcast`·`noCheer`)를 만들었으므로 공지를 얹을 수 있다.

**명령 테이블** (`legacy/muhan/src/global.c`, EUC-KR — `iconv -f euc-kr -t utf-8 -c`): `보아`(:251)와 `감정표현`~`껴안아`(:390-428) 40개 항목이 모두 cmdno 100 `action`(`action.c:43-276`)이다. 분할안(첫 토픽 §1.3)의 "37동사"는 실제로 40개 항목(별칭 5쌍 포함)·35갈래(`감정표현` 1 + 동사 34)다. `a2-command-catalog.md:14,214`는 "40 이모트"로 적었다.

**입력 해석** (`command1.c`): `parse`(:505-580)는 줄 끝 단어를 동사(`str[0]`)로, 앞 단어를 순서대로 인자(`str[1]…`)로 두고 숫자 조각을 직전 항목의 서수(`val`)로 붙인다. 원문 줄은 `fullstr`(:460, 255자)로 따로 남는다. `process_cmd`(:589-635)는 표를 순서대로 돌아 정확 일치를 고르고, 없으면 입력이 접두인 첫 항목을 고른다(`str_compare` :838-850). `action`은 같은 알고리즘으로 동사를 다시 찾는다(:65-79) — 결과는 `process_cmd`와 같다.

#### 1.1.1 오라클 판정 표 — 감정표현

**흐름** — `action` (`action.c:43-276`)

| 순서 | 줄 | 조건 | 결과 |
|---|---|---|---|
| 1 | :58 | — | PHIDDN 해제(침묵이어도 먼저 푼다) |
| 2 | :60-63 | PSILNC | "한마디도 할수 없습니다!" (클래스 예외 없음) |
| 3 | :65-79 | — | 동사 재해석(정확 일치 우선, 아니면 첫 접두 일치) |
| 4 | :81-87 | 인자가 있음(`num ≥ 2`) | 대상 = 방 몬스터 목록에서 `find_crt(str[1], val[1])`, 없으면 방 플레이어 목록에서 같은 질의·서수 |
| 5 | :89-96 | — | 부사 시작점 `i`: 대상이 없거나 자기 자신이거나 동사가 `생각`이면 `-1`(줄 전체), 아니면 줄의 첫 단어 뒤 공백 |
| 6 | :97-103 | — | `msg = fullstr[i+1…]`에서 마지막 단어(동사)를 떼고(`cut_command` :670-685) 남은 것이 있으면 끝에 공백 하나를 붙여 사용자 부사로 쓴다(`msg_ok`). 남은 것이 없으면 갈래별 기본 부사 |
| 7 | :106-274 | 대상이 있고 자기 자신이 아님 | 대상 갈래 출력(`OUT2`·`OUTj2`): 행위자 문구, 대상 문구(대상 fd로), 관찰자 문구(`broadcast_rom2` — 행위자·대상 fd 제외 방 전원) |
| 8 | :106-274 | 그 밖 | 무대상 갈래 출력(`OUT1`): 행위자 문구, 관찰자 문구(`broadcast_rom` — 행위자 fd 제외 방 전원) |

**대상 해석** — `find_crt` (`creature.c:29-60`): class ≥ CARETAKER이고 PDMINV인 대상은 누구에게도 잡히지 않는다(:40-43). 이름 일치(`EQUAL`)하고, 찾는 사람이 PDINVI가 아니면 MINVIS(비트 2 — 플레이어의 PINVIS와 같은 비트, `mtype.h:347,413`) 대상을 건너뛴다(:44-46). 서수는 목록마다 새로 센다. 몬스터 대상은 fd가 −1이라 문구를 받지 않는다(`io.c:608-609`).

**이름 가림** — 출력 형식의 `%M`은 `crt_str(crt, num, flags)`(`misc.c:128-148`)를 탄다. 플레이어는 PINVIS 또는 PDMINV이고 수신자에게 INV(PDINVI)가 없거나, PDMINV이고 수신자가 DM이 아니면 "누군가", 아니면 이름 + (PINVIS면 "(*)") + "님"이다(:137-146, CAP 플래그가 없을 때 "님"). 몬스터는 가리지 않고 이름만 낸다(:150-152). `%j`는 직전 `%M` 결과의 받침으로 조사를 고른다(`io.c:604,672-684` — "3"=을/를, "2"=과/와). 플레이어 이름은 늘 "님"으로 끝나 조사가 "을"·"과"로 정해진다.

**감정표현 문구는 모든 `%M`이 가림 경로를 탄다** — 행위자 이름은 대상·관찰자에게, 대상 이름은 행위자·관찰자에게 수신자 기준으로 가려진다(#332·#325 맥락: 이 경로는 원본도 가린다).

**동사별 문구** (`action.c`, `{대}`=대상 `%M`, `{행}`=행위자 `%M`, `{s}`=부사, `{j}`=`%j`. 대상 갈래는 행위자 / 대상 / 관찰자, 무대상 갈래는 행위자 / 관찰자. 관찰자·대상 문구 앞의 줄바꿈은 생략)

| 갈래 (항목) | 줄 | 대상 갈래 (기본 부사, %j) | 무대상 갈래 (기본 부사) |
|---|---|---|---|
| 감정표현 | :106-108 | 없음 | "당신은 '감정표현 도움'이라 치는게 좋을겁니다." / "{행}이 감정표현을 연구합니다." (부사 없음) |
| 보아 | :109-113 | "당신은 {대}{j} {s}봅니다." / "{행}이 당신을 {s}봅니다." / "{행}이 {대}{j} {s}봅니다." ("", 3) | "당신은 {s}봅니다." / "{행}이 {s}봅니다." ("") |
| 노려봐 | :114-118 | "…{대}{j} {s}노려 봅니다." / "…당신을 {s}노려 봅니다." / "{행}이 {대}{j} {s}노려 봅니다." ("뱁새눈을 하고 ", 3) | "당신은 {s}노려 봅니다." / … ("허공을 뚫어져라 ") |
| 끄덕·응 | :119-123 | "당신은 {대}에게 {s}고개를 끄덕거립니다." / "{행}이 당신에게 …" / "{행}이 {대}에게 …" ("") | "당신은 {s}고개를 끄덕거립니다." / … ("") |
| 아니 | :124-128 | "당신은 {대}에게 {s}고개를 가로 젓습니다." / "{행}이 당신에게 {s}고개를 가로젓습니다." / "{행}이 {대}에게 고개를 가로젓습니다."(부사 없음) ("") | "당신은 {s}고개를 가로젓습니다." / … ("") |
| 감·감사 | :129-133 | "…{대}에게 {s}감사해 합니다." ×3 ("진심으로 ") | "당신은 {s}감사해 합니다." / … ("진심으로 ") |
| 미소 | :134-138 | "당신은 {대}에게 {s}미소를 보냅니다." / "{행}이 당신에게 {s}미소를 짓습니다." / "{행}이 {대}에게 {s}미소를 짓습니다." ("") | "당신은 {s}미소를 짓습니다." / … ("밝은 ") |
| 떨어 | :139-143 | "당신은 {대}을 보고 {s}벌벌 떱니다." / "{행}이 당신을 보고 …" / "{행}이 {대}를 보고 …" ("무서워서 ") | "당신은 {s}벌벌 떱니다." / … ("무서워서 ") |
| 해 | :144-148 | "당신은 {대}을 {s}합니다." / "{행}이 당신을 {s}합니다." / "{행}이 {대}을 {s}합니다." ("보며 심심해 ") | "당신은 {s}합니다." / … ("심심해 ") |
| 하품 | :149-153 | "당신은 {대}을 보고 {s}하품을 합니다. 아함~" / "{행}이 당신을 보고 …" / "{행}이 {대}를 보고 …" ("") | "당신은 {s}하품을 합니다." / … ("자지러지게 ") |
| 청혼 | :154-158 | "…{대}에게 {s}청혼을 합니다." ×3 ("") | "당신은 {s}청혼을 합니다." / … ("혼자서 ") |
| 웃어 | :159-163 | "당신은 {대}{j} 보며 {s}웃습니다." / "{행}이 당신을 보며 …" / "{행}이 {대}{j} 보며 …" ("생긋 ", 3) | "당신은 {s}웃습니다." / … ("생긋 ") |
| 미안 | :164-168 | "…{대}에게 {s}미안해 합니다." ×3 ("") | "당신은 {s}미안해 합니다." / … ("") |
| 악수 | :169-173 | "당신은 {대}{j} {s}악수를 합니다." / "{행}이 당신과 …" / "{행}이 {대}{j} …" ("", 2) | "당신은 손을 내밀어 {s}악수를 청합니다." / … ("") |
| 하이파이브 | :174-178 | "당신은 {대}{j} {s}하이파이브를 합니다." / "{행}이 당신과 {s}하이파이브를 합니다." / "{행}이 {대}{j} 하이파이브를 합니다."(부사 없음) ("손을 높이들어 ", 2) | "당신은 손을 들어 허공에다 {s}휘젓습니다." / … ("") |
| 박수 | :179-183 | "…{대}에게 {s}박수를 칩니다. 짝짝~" ×3 ("") | "당신은 {s}박수를 칩니다. 짝짝~" / … ("") |
| 흡연·담배 | :184-188 | "…{대}에게 {s}담배를 권합니다." ×3 ("") | "당신은 담배를 {s}피웁니다. 푸우~~~~" / "{행}이 담배를 {s}피웁니다. 푸우~~" ("뻐금뻐금 ") |
| 절 | :189-193 | "…{대}에게 {s}절을 합니다." ×3 ("공손히 ") | "당신은 {s}절을 합니다." / … ("공손히 ") |
| 찔러 | :194-198 | "당신은 {대}{j} {s}찌릅니다." / "{행}이 당신을 …" / "{행}이 {대}{j} …" ("쿡쿡 ", 3) | "당신은 손을 올려 허공을 {s}찌릅니다." / … ("쿡쿡 ") |
| 춤 | :199-203 | "당신은 {대}{j} {s}춤을 춥니다. '대구.부산.찍고~광주.턴!'" / "{행}이 당신과 …" / "{행}이 {대}{j} …" ("신나게 ", 2) | "당신은 {s}춤을 춥니다. '…'" / … ("혼자서 ") |
| 노래 | :204-208 | "당신은 {대}{j} 위해 {s}노래를 부릅니다." / "{행}이 당신을 위해 …" / "{행}이 {대}{j} 위해 …" ("즐겁게 ", 3) | "당신은 {s}노래를 부릅니다." / … ("즐겁게 ") |
| 울어 | :209-213 | "…{대}에게 {s}눈물을 보입니다." ×3 ("") | "당신은 {s}웁니다. 아앙~" / … ("슬프게 ") |
| 달래 | :214-218 | "당신은 {대}{j} {s}달래 줍니다." / "{행}이 당신을 …" / "{행}이 {대}{j} …" ("", 3) | "당신은 {s}달래 줍니다." / … ("자신을 ") |
| 당황 | :219-223 | "당신은 {대}{j} 보고 {s}당황해 합니다." / "{행}이 당신을 보고 {s}당황해합니다." / "{행}이 {대}{j} 보고 {s}당황해 합니다." ("", 3) | "당신은 {s}당황해 합니다." / … ("") |
| 윙크 | :224-228 | "…{대}에게 {s}윙크를 합니다." ×3 ("") | "당신은 {s}윙크를 합니다." / … ("") |
| 뽀뽀 | :229-233 | "…{대}에게 {s}뽀뽀를 합니다." ×3 ("") | "당신은 {s}뽀뽀를 합니다." / … ("자기 손바닥에다 ") |
| 바이·잘가 | :234-238 | "…{대}에게 {s}작별인사를 합니다." ×3 ("") | "당신은 {s}작별인사를 합니다." / … ("") |
| 안녕 | :239-243 | "…{대}에게 {s}인사를 합니다. \"안녕하세요~\"" ×3 ("") | "당신은 {s}인사를 합니다. \"안녕하세요~\"" / … ("") |
| 설레 | :244-248 | "당신은 {대}{j} 보고 {s}마음이 설레입니다." / "{행}이 당신을 보고 {s}당황해합니다."(원문 그대로) / "{행}이 {대}{j} 보고 {s}마음이 설레입니다." ("", 3) | "당신은 {s}마음이 설레입니다." / … ("") |
| 놀려 | :249-253 | "당신은 {대}{j} {s}놀립니다. 메롱메롱~~" / "{행}이 당신을 …" / "{행}이 {대}{j} 보고 {s}놀립니다. 메롱메롱~~" ("약오르게 ", 3) | "당신은 {s}놀립니다. 메롱메롱~~" / … ("약오르게 ") |
| 생각 | :254-256 | 없음(대상을 찾아도 쓰지 않는다, :92) | "당신은 {s}생각합니다." / "{행}이 {s}생각합니다." ("조심스럽게 ") |
| 부끄러 | :257-259 | 없음 | "당신은 {s}부끄러워 합니다." / … ("얼굴이 빨개져 ") |
| 구걸 | :260-264 | "…{대}에게 {s}구걸합니다. \"한푼줍쇼~~\"" ×3 ("") | "당신은 바닥에 엎드려 {s}구걸합니다. \"한푼줍쇼~~\"" / … ("") |
| 구박 | :265-269 | "당신은 {대}{j} {s}구박합니다." / "{행}이 당신을 …" / "{행}이 {대}{j} …" ("마구 ", 3) | "당신은 스스로를 {s}구박합니다." / … ("마구 ") |
| 안아·껴안아 | :270-274 | "당신은 {대}{j} {s}껴안습니다." / "{행}이 당신을 …" / "{행}이 {대}{j} …" ("꼭 ", 3) | "당신은 {s}껴안으려 애를 씁니다." / "{행}이 {s}껴안으려 애를 쓰고 있습니다." ("허공을 ") |

"…"·"×3"은 같은 줄의 다른 시점과 같은 꼬리를 쓴다는 뜻이다(행위자 "당신은 {대}에게", 대상 "{행}이 당신에게", 관찰자 "{행}이 {대}에게"). 계획 단계에서 원문 전사표를 만들 때는 `action.c`의 각 줄을 그대로 옮긴다(축약하지 않는다).

감정표현 메모:
- 대상 갈래가 있는 동사는 32갈래, 없는 것은 `감정표현`·`생각`·`부끄러` 3갈래다. `부끄러`는 대상을 찾으면 부사에서 첫 단어(대상)를 떼지만 무대상 문구로 낸다(:89-96이 동사를 가리지 않기 때문). `감정표현`은 부사를 쓰지 않는다.
- 대상을 찾지 못하거나 자기 자신이면 대상 단어까지 부사가 된다(`철수 크게 웃어`에서 철수가 없으면 "당신은 철수 크게 웃습니다.").
- 대상을 찾았고 줄이 `대상 동사` 두 단어뿐이면 부사가 비어 기본 부사를 쓴다. 서수 숫자는 첫 단어 뒤에 있으므로 부사에 남는다(`고블린 2 웃어` → 부사 "2 ").
- 관찰자 문구 셋(`아니`·`하이파이브` 대상 갈래)은 형식에 `%s`가 없어 사용자 부사가 관찰자에게 보이지 않는다. `떨어`·`하품` 관찰자 문구는 `%M를`(고정 조사)이다. `설레`의 대상 문구는 `당황`을 복사한 문구다. `웃어` 관찰자 문구만 앞 줄바꿈이 없고 `노래` 대상·관찰자 문구 끝에 줄바꿈이 있다.
- 방 관찰자 수신에 시야·어둠·은신 판정이 없다(`broadcast_rom`·`broadcast_rom2`, `io.c:1002-1043` — 같은 방, fd > −1).
- 듣기거부 목록을 보지 않는다.

#### 1.1.2 오라클 판정 표 — 전역 공지

방송 원시연산(`io.c`): `broadcast`(:895-909)는 PNOBRD(잡담듣기 거부) 수신자를 빼고, `broadcast_all`(:926-940)은 필터가 없다. 둘 다 `fd > −1`인 접속자 전원이며 공지 주체도 조건을 통과하면 받는다.

| 공지 | 위치 | 조건 | 원문 | 방송 | 이름 가림 | `all_broad_time` |
|---|---|---|---|---|---|---|
| 입장 | `player.c:87-90` (`init_ply`, 로그인 `command1.c:158-181`) | 본인 PDMINV 아님, class ≠ DM | "### %s %s님이 들어오셨습니다." (직업 `class_str`, 이름) | `broadcast` | 없음(`%s`) | 갱신 |
| 퇴장 | `player.c:326-329` (`uninit_ply`, `disconnect` `io.c:825-866`이 부른다) | PDMINV 아님, class ≤ SUB_DM, SUICD(자살 신청) 아님 | "### %s님이 나가셨습니다." | `broadcast` | 없음 | 갱신 |
| 사망(자기) | `creature.c:499-506` (`die`, PLAYER 갈래 :371) | 사망한 방이 RSUVIV(대련장) 아님, 처치자 = 본인(DoT·낙상·함정 등 `die(ply, ply)`) | "### 애석하게도 %s님이 죽었습니다." | `broadcast_all` | 사망자 없음 | 갱신 |
| 사망(처치자) | 같은 줄 | RSUVIV 아님, 처치자 ≠ 본인(몬스터 `update.c:529`, 플레이어 `command5.c:345` 등) | "### 애석하게도 %s님이 %1m에게 죽었습니다." | `broadcast_all` | 사망자 없음, 처치자 `%m`(플레이어면 가림, 몬스터면 이름) | 갱신 |
| 레벨 상승 | `command7.c:640-660` (`train`) | 한 번에 1단계 / 2단계 이상 | "### %s님이 %d레벨로 올랐습니다!" / "### %s님이 %d레벨로 %d단계 올랐습니다!" | `broadcast_all` | 없음 | 갱신 |
| 초인 승급 | `command7.c:617-634` | INVINCIBLE이고 level ≥ 127 | "### %s님께서 초인이 되셨습니다!!" | `broadcast_all` | 없음 | 갱신 |

공지 메모:
- 같은 이름으로 다시 로그인하면 옛 접속을 `disconnect`하고(`command1.c:160-165`) 새로 `init_ply`한다 — 퇴장·입장 공지가 둘 다 나간다. 원본에는 link-dead 유예가 없다.
- `disconnect`는 `FD_CLR`을 먼저 해(`io.c:838`) 떠나는 사람은 자기 퇴장 공지를 받지 않는다. 입장 공지는 본인도 받는다.
- 무적 전환(`command7.c:606-614`)은 level = 1로 만든 뒤 레벨 상승 루프로 떨어져 "2레벨로 올랐습니다!"를 낸다. 포트는 이 fall-through를 재현하지 않고 level 1에서 끝낸다(`progression.md:115`) — OQ1.
- 사망 공지는 플레이어 장비 낙하·부활 방 이동(:519-525)보다 먼저 나간다. `[%s] 패거리의 문주가 죽었습니다`(:509-517)는 패거리 전쟁 몫이다.
- `%1m`은 CAP이라 플레이어 처치자에게 "님"이 붙지 않는다("철수에게 죽었습니다").
- 그 밖의 `broadcast_all`·`broadcast`: 자살 신청(`command5.c:707`), 능력치 향상(`command11.c:1103`), 패거리 가입·탈퇴·선전포고(`command11.c:642,716`, `sp.c:223-240`), 결혼·이혼(`command11.c:1214,1335`), DM 공지·잿더미(`dm4.c:160-164`, `dm6.c:59`), 서버 종료(`update.c:826-832`), 낮·밤·초인의 돌·몹 침공(`update.c:721-802`). §1.1.4에서 판정한다.

**일일한도** (`command4.c:516-523`·579-586): `t = now − all_broad_time`이 10초를 넘고 발화자가 PBRSND이고 class < SUB_DM이면 `dec_daily(DL_BROAD)`를 깎고 실패면 거부한다. `all_broad_time`(:491)은 잡담이 아니라 위 공지들이 갱신한다 — 공지 직후 10초 안의 잡담은 한도를 깎지 않는다. PBRSND(`mtype.h:394`)를 켜는 코드는 전체 소스에 없다(`grep PBRSND legacy/muhan/src` → command4.c 검사 두 줄과 정의뿐).

#### 1.1.3 포트 현황 (재사용 지점)

- **동사 해석**: `resolveVerb`(`client/src/commandLine/resolveVerb.ts`, 20줄)는 `process_cmd`와 같은 순서·접두 규칙이지만 **handler 이름만** 돌려준다. 감정표현은 어느 항목이 걸렸는지(`웃어`·`응`)가 필요하다.
- **원문 갈래**: 첫 토픽이 자유 텍스트 채팅 동사에 동사 앞 원문(`chatHeadOf`, `interpretCommandLine.ts:84-88`)을 넘기는 갈래를 만들었다(D20). 토크나이저(`tokenizeCommandLine.ts`)는 `args[0] = { word, ordinal }`을 준다.
- **대상 해석**: `resolveRoomCreature`(`world/roomTargetResolvers.ts:243-253` — `isCreatureTargetable`로 MINVIS·PDMINV를 거른 뒤 `matchTarget`)와 `createRoomPlayerResolver`(:311-321 — 관찰자 기준 지목 가능 점유자의 `matchTarget`)가 시전 deps(`castDeps.resolveRoomCreature`·`resolveRoomPlayer`)에 있다.
- **방 수신자별 송신**: `SendToRoom(room, event | (observerId) => event, exclude?)`(`ws/roomBroadcast.ts:40-44`)가 수신자별 빌더를 받는다. 시전 deps `sendToRoom`.
- **가림**: `isInvisibleTo(occupantFlags, observerFlags, occupantId, observerId)`(`world/occupantVisibility.ts:25-34`) — PINVIS이고 관찰자가 PDINVI가 아니면 true. PDMINV·DMF 가림은 포트에 없다(#325, PDMINV를 켜는 명령이 없다).
- **은신 해제·침묵**: `releaseStealth`(`castDeps.releaseStealth`), `isSilenced`(`chat/silence.ts`), 거부 원문 `ROOM_CHAT_MESSAGES.emoteSilenced`(`chat/chatMessages.ts:22`).
- **전역 fan-out**: `broadcastGlobalChat`(`ws/globalChatBroadcast.ts:30-38`)가 `liveRegistry.list()`를 돌며 수신 거부 필드로 거르고 `isolateCall`로 수신자별 실패를 격리한다. `sendToCharacter`는 바인딩 없음·정리된 소켓을 건너뛴다(`roomChannelPortAssembly.ts:47-58`).
- **소셜 deps**: `SocialChatDeps`(`ws/chatChannelDeps.ts`)가 시전 deps 부분집합 + 접속 단위 상태다. 라우터는 `deps.social`이 있을 때만 소셜 명령을 등록한다(`ws/router.ts:207-212`).
- **입장 지점**: FSM은 `enterWorld`(등록 'entered' / link-dead 재연결 'resumed') 뒤에 `liveWorld.place`를 부른다(`fsm/sessionFsm.ts:111-121`). `place`는 멱등이라 이미 등록된 엔트리면 그 엔트리를 돌려준다(`world/liveCharacterEntry.ts`, `ws/liveEntryWiring.ts:82,107-113`). 진입 바인딩은 `createLiveWorldWiring`의 `liveWorldBinding`이고 `plugin.ts:342-351`이 `wiring`으로 받는다.
- **퇴장 지점**: 모든 종결(quit·graceExpired·idleTimeout·evictedByNewLogin·shutdown, `sessionRegistry.ts:29`)이 `createResolveDisconnect`(`ws/resolveDisconnect.ts`)로 모여 세션 레지스트리에서 지운 **뒤** `SessionLifecyclePort.onSessionEnd`를 1회 부른다. 라이브 어댑터(`liveSessionLifecycleAdapter.ts`)가 그 안에서 라이브 엔트리를 해제한다. 포트는 `plugin.ts:371-372`에서 `wiring?.lifecyclePort`로 고른다.
- **사망 지점**: 사망 seam은 전송하지 않는다(`assembleDeathSeams.ts` 헤더 D10). 전송 지점은 둘이다 — 라운드 통지기 5단계(`ws/combatRoundNotifier.ts:216-220`, 몬스터 처치·몬스터 주문 사망, 처치 몬스터는 `report.creature`)와 `notifyPlayerDeath`(`ws/playerDeathNotice.ts:45-83` — health-pulse DoT `healthPulseWiring.ts:223`, 등반 낙상 `handlers/move.ts:318`, PvP 근접 `handlers/attackPlayer.ts:127-128`, PvP 주문 `handlers/offensiveAtPlayer.ts:257-258`). 둘 다 `sendRevivalNotice`(`ws/revivalNotice.ts`)로 부활 이동을 알린다. RSUVIV 상수는 `world/moveGates.ts:89`.
- **수련**: `progress:trained`가 `levelsGained`·`prestige: 'invincible'|'caretaker'|'none'`을 싣는다(`shared/protocol/events.ts:281-292`). 수련 deps(`handlers/train.ts:27-30`)에는 송신기가 없다.
- **직업 표기**: `classLabel(code)`(`shared/src/naming/characterLabels.ts:75`, `class_str` 13개).
- **클라이언트 조사 관례**: 받침 판정 유틸이 없어 이름 뒤 조사를 `이(가)`·`을(를)`로 병기하고(`describeEvent.ts:31-32`), 플레이어 이름은 원본처럼 "님"을 붙여 조사를 확정하며(`transport/presence.ts:2-3`), "누군가"는 고정 낱말이라 조사를 확정한다(`describeEvent.ts:601`). PDINVI 수신자에게 붙이는 "(*)"는 싣지 않는다(magic.md:432,511 선례).
- **파일 상한**(2026-12-21 `wc -l`, develop 521d2aa9): `shared/protocol/events.ts` 692, `commands.ts` 672, `client/components/describeEvent.ts` 688, `server/ws/plugin.ts` 747, `ws/assembleDeathSeams.ts` 737, `ws/router.ts` 431, `ws/liveWorldWiring.ts` 566, `ws/fsm/sessionFsm.ts` 427, `docs/specs/transport-protocol.md` 885. 그 밖: `chatCommands.ts` 77, `chatEvents.ts` 100, `ws/handlers/chat.ts` 110, `ws/chatChannelDeps.ts` 50, `ws/commandRegistryDeps.ts` 110, `ws/combatRoundNotifier.ts` 228, `ws/playerDeathNotice.ts` 83, `ws/handlers/train.ts` 155, `ws/handlers/attackPlayer.ts` 275, `ws/handlers/offensiveAtPlayer.ts` 281, `client/commandLine/interpretCommandLine.ts` 100, `resolveVerb.ts` 20, `describeChatEvent.ts` 43, `transport/errorLifetime.ts` 214, `components/combatLogFilter.ts` 135, `docs/specs/freechat-permission-seam.md` 123.
- `PROTOCOL_VERSION`은 develop 47(`shared/src/protocol/version.ts`)이고 병행 토픽 class-self-buff-skills가 merge-base + 1(48)을 쓴다(§3.9).

#### 1.1.4 판정

| 대상 | 판정 | 근거 |
|---|---|---|
| 감정표현 40항목·35갈래, 3시점 문구, 대상 해석, 부사 규칙 | **이식** | 콘텐츠(a2 §소셜 "데이터 기반 이모트 디스패처"). 문구는 원문 그대로(D7) |
| `chat:emote` 허용 목록·`target` 사칭 방지 | **이식(와이어 교체)** | freechat-permission-seam §제약사항의 위임(D2·D3) |
| 입장·퇴장 공지 | **이식** | 원본 PNOBRD 필터 그대로(D11·D12) |
| 플레이어 사망 공지 | **이식** | 사망 seam 헤더·combat.md·items-equipment.md의 알려진 차이 해소(D14) |
| 레벨 상승·초인 공지 | **이식** | 수련은 포트에 연결돼 있고 같은 방송 원시연산이다(D15) |
| 일일한도(PBRSND)·`all_broad_time` | **판정하지 않음(재검토 결과)** | D16 |
| 자살 신청 공지 | **범위 밖** | 포트의 자살은 캐릭터 선택 화면 서브플로우(`fsm/sessionFsm.ts:259`)라 월드 접속자가 아니다. 게임 안 `목매달기`는 송신하지 않는다(`interpretAccountCommand.ts:9`) |
| 패거리·결혼·이혼 공지, 문주 사망 | **뒤 토픽** | 토픽 4(소속 모델) |
| 능력치 향상(`향상`) 공지 | **범위 밖** | 명령이 포트에 없다 |
| DM 공지·잿더미, 서버 종료 공지, 낮·밤·월드 이벤트 공지 | **범위 밖** | 운영 도구 없음 / 종료 시퀀스·월드 시각 공지는 별도 기능 |

### 1.2 Purpose

플레이어가 원본과 같은 40개 감정표현 동사로 방 사람·몬스터에게 감정을 표현하고, 행위자·대상·관찰자가 각자 원문 문장을 보게 한다. 와이어는 허용 목록 밖 별칭과 서버가 확인하지 않은 대상 이름을 실을 수 없게 한다. 누가 들어오고 나가고 죽고 레벨을 올렸는지 원본처럼 전 서버에 알린다.

### 1.3 결합 근거와 분할 (Mergeable Unit Check)

**E7 분할안 갱신** — 첫 토픽 §1.3의 2번을 이 스펙이 받는다. 3·4번은 그대로다.

| 순서 | 토픽 | 상태 |
|---|---|---|
| 1 | `chat-channels-and-tell` | 병합(PR #331, v47) |
| 2 | `social-actions-and-world-notices` (이 스펙) | 감정표현 + 전역 공지 + 일일한도 재검토 |
| 3 | `mail-and-boards` | 그대로 |
| 4 | `family-marriage-follow` | 그대로. 패거리·결혼·이혼·문주 사망 공지는 이 스펙의 `chat:notice`에 kind를 더하는 방식으로 얹는다(D10) |

**이 토픽 안의 두 묶음** — 목표는 감정표현 묶음(G1~G3)과 공지 묶음(G4·G5)으로 나뉜다. 두 묶음은 서로의 코드를 쓰지 않는다.

- 감정표현 G1~G3은 의존 사슬이다 — 와이어(G1)만 들어가면 서버가 `chat:action`을 받지 못하고, 서버(G2)만 들어가면 클라이언트가 보내지 않는다.
- 공지 G4는 단독으로 배포·되돌릴 수 있다.

**한 PR로 두는 이유**

- **와이어 버전이 한 번만 바뀐다.** 두 묶음 모두 와이어를 바꾼다(`chat:emote` → `chat:action`, `chat:said.channel`에서 `emote` 삭제, `chat:acted`·`chat:notice` 신설). 나누면 버전을 두 번 올리고 `protocol/index.ts`·클라이언트 분류표(`errorLifetime.ts`·`combatLogFilter.ts`)·`transport-protocol.md`·새 진입 문서를 두 번 고친다. 병행 토픽 class-self-buff-skills가 같은 지점을 고치고 있어 재번호 충돌이 한 번 더 늘어난다.
- **같은 진입 문서와 표시 파일을 쓴다.** 두 묶음의 문구가 모두 `describeChatEvent.ts`(또는 그 하위 파일)와 새 `docs/specs/social-chat.md`에 들어간다.
- **일일한도 재검토(G5)가 공지(G4)에 걸려 있다.** `all_broad_time`은 공지가 갱신하는 값이라 공지를 들이는 PR이 함께 판정해야 한다(첫 토픽 D4).

| 기준 | 판정 |
|---|---|
| Independently deployable | 예 — 감정표현은 방 채팅 경로를, 공지는 전역 fan-out을 쓰며 기존 기능은 그대로다 |
| Independently revertible | 예 — 되돌리면 `chat:emote`·`chat:said{emote}`가 돌아오고 공지가 사라진다. 다른 기능은 새 파일을 쓰지 않는다 |
| Independent of other PRs | 예(조건부) — class-self-buff-skills와 공유 등록 지점이 겹치지만 항목 추가라 나중에 병합하는 쪽이 develop을 병합하고 번호만 다시 매긴다(D17, §3.9) |
| Coupling Rationale | 위 세 항목 |

**자를 자리** — 리뷰에서 크다고 판정되면 다음처럼 나눈다. 계획은 이 순서로 Story를 둬 앞 묶음까지 먼저 병합할 수 있게 한다.

- 2a `social-actions`: G1~G3 + G6의 감정표현 부분. 와이어 develop+1.
- 2b `world-notices`: G4·G5 + G6의 공지 부분. 2a 병합 뒤 develop+1. `chat:notice`를 `chatEvents.ts`에 더하는 것만 겹친다.

## 2. Goals

1. **G1 감정표현 와이어.** `chat:emote`를 `chat:action{action, target?, ordinal?, text?}`로 바꾼다. `action`은 shared 동사 표(`protocol/socialActions.ts`)의 40개 정규 동사 enum이다. 새 이벤트 `chat:acted{action, perspective, actorCharacterId, actorName, target?, modifier?}`를 둔다. `chat:said.channel`과 서버 `ChannelDeliveryContext.channel`·`CHANNEL_METADATA`에서 `emote`를 뺀다.
2. **G2 감정표현 서버 판정.** 새 핸들러가 §1.1.1 흐름 1~8을 판정한다 — 은신 해제 → 침묵 거부 → 대상 해석(몬스터 → 플레이어, 서수, 지목 가시성) → 부사 결정 → 방 점유자마다 시점(`actor`·`target`·`observer`)과 이름 가림을 계산한 `chat:acted` 송신. 대상 이름은 서버가 해석한 표시 이름만 싣는다.
3. **G3 감정표현 클라이언트.** 명령 입력이 40개 동사를 `chat:action`으로 보낸다(SOV, 첫 단어가 대상 질의, 동사 앞 원문이 부사 원문). `chat:acted`를 §1.1.1 문구 표의 원문으로 그린다.
4. **G4 전역 공지.** 새 이벤트 `chat:notice{kind}`(`arrived`·`departed`·`died`·`levelUp`·`prestige`)를 §1.1.2 조건과 필터대로 라이브 접속자에게 보낸다. 입장은 레지스트리에 새로 배치될 때, 퇴장은 세션 종결 때(서버 종료 제외), 사망은 두 통지 지점에서 부활 알림 앞, 레벨·초인은 수련 성공 응답과 함께 보낸다. `ws/liveWorldWiring.ts`·`ws/fsm/sessionFsm.ts`·`ws/assembleDeathSeams.ts`는 바꾸지 않는다.
5. **G5 일일한도 재검토.** 공지를 들인 뒤에도 일일한도를 판정하지 않고 `all_broad_time`을 기록하지 않기로 확정하고 근거를 진입 문서에 남긴다(D16).
6. **G6 문서·테스트.** 새 진입 문서 `docs/specs/social-chat.md`에 감정표현·공지 판정과 와이어를 두고, `transport-protocol.md`에는 버전·이력·링크만 더한다(D18). `freechat-permission-seam.md`·`combat.md`·`items-equipment.md`·`progression.md`·`session-lifecycle.md`의 해당 줄을 고친다. 프로토콜 버전을 develop+1로 올린다(D17).

## 3. Architecture

### 3.1 구성 요소

| 파일 | 패키지 | 역할 |
|---|---|---|
| `protocol/socialActions.ts` (신규) | shared | `SOCIAL_ACTION_VERBS`(40개 정규 동사, 원본 순서), `socialActionSchema`(enum), 갈래 표 `SOCIAL_ACTION_GROUP`(별칭 → 갈래: `응`→`끄덕`, `감사`→`감`, `담배`→`흡연`, `잘가`→`바이`, `껴안아`→`안아`), `TARGETED_GROUPS`(대상 갈래가 있는 32갈래), `NO_MODIFIER_GROUPS`(`감정표현`), `NEVER_TARGET_GROUPS`(`생각`). 문구는 두지 않는다 |
| `protocol/chatCommands.ts` | shared | `chatEmoteCommandSchema`·`CHAT_EMOTE_MAX`를 `chatActionCommandSchema`로 교체 |
| `protocol/chatEvents.ts` | shared | `chat:said.channel`에서 `emote` 삭제, `chat:acted`·`chat:notice` 추가 |
| `protocol/commands.ts`·`events.ts`·`index.ts`·`version.ts` | shared | union 이름 교체·추가, export, 버전 develop+1 |
| `chat/socialAction.ts` (신규) | server | 순수 함수 — `resolveModifier(head, targetResolved, group)`(§1.1.1 5·6), `perspectiveOf(recipientId, actorId, target)`, 이벤트 빌더 `buildActedEvent(...)`(수신자 flags로 이름 가림) |
| `ws/handlers/socialAction.ts` (신규) | server | §3.3 흐름 |
| `ws/chatChannelDeps.ts` | server | `SocialChatDeps`에 시전 deps의 `resolveRoom`·`resolveRoomCreature`·`resolveRoomPlayer`·`sendToRoom`·`releaseStealth`를 더한다(참조 그대로) |
| `ws/handlers/chat.ts`·`ws/channelPort.ts`·`chat/chatMessages.ts` | server | `chat:emote` 갈래·`emote` 채널 메타 삭제. `emoteSilenced`는 새 핸들러가 쓴다 |
| `ws/router.ts` | server | `['chat:emote', chatHandler]` 삭제, `deps.social` 블록에 `chat:action` 등록 한 줄 |
| `ws/worldNotice.ts` (신규) | server | 공지 이벤트 빌더(`arrivedNotice`·`departedNotice`·`diedNotice`·`levelUpNotice`·`prestigeNotice`)와 `broadcastWorldNotice(deps, build, filter)` — `liveRegistry.list()` 순회, `noBroadcast` 필터 선택, 수신자별 빌더(처치자 가림), 수신자별 `isolateCall`. `globalChatBroadcast.ts`의 순회·격리 규칙을 같은 형태로 쓴다 |
| `ws/worldNoticeWiring.ts` (신규) | server | `withWorldNotices(wiring)` — `LiveWorldWiring`을 받아 `liveWorldBinding.entry.place`(새 배치면 입장 공지)와 `lifecyclePort.onSessionEnd`(종결 사유가 `shutdown`이 아니면 퇴장 공지)를 감싼 새 묶음을 돌려준다(§3.5) |
| `ws/plugin.ts` | server | `createLiveWorldWiring(...)` 결과를 `withWorldNotices`로 감싼다(import 1줄 + 호출부 1줄 안팎) |
| `ws/combatRoundNotifier.ts` | server | 5단계 사망자마다 부활 알림 앞에 사망 공지(처치자 = `report.creature`). deps `liveRegistry` 타입에 `list`를 더한다(타입만) |
| `ws/playerDeathNotice.ts` | server | `PlayerDeathTarget.killerId?` 추가, 부활 알림 앞에 사망 공지(처치자 없음 = 자기, 있으면 플레이어). deps `liveRegistry`에 `list`(타입만) |
| `ws/handlers/attackPlayer.ts`·`offensiveAtPlayer.ts` | server | `notifyPlayerDeath` 대상에 `killerId` 한 필드 |
| `ws/handlers/train.ts`·`ws/commandRegistryDeps.ts` | server | `TrainHandlerDeps.announce?`(선택) — 성공 결과의 `levelsGained`·`prestige`로 공지. 조립은 `commandRegistryDeps.ts`의 `train:` 줄이 `{ ...wiring.trainDeps, announce }`로 감싼다(D15) |
| `commandLine/resolveVerb.ts` | client | `resolveVerbEntry(verb): OracleVerbEntry \| null`를 내보내고 `resolveVerb`는 그 handler를 돌려준다 |
| `commandLine/interpretSocialAction.ts` (신규) | client | §3.4 입력 해석 |
| `commandLine/interpretCommandLine.ts` | client | `action` handler면 `interpretSocialAction(entry.verb, parsed, chatHeadOf(line))` 갈래 한 줄 |
| `components/socialActionPhrases.ts` (신규) | client | 35갈래 문구 표(대상 갈래 3시점 + 기본 부사 + 조사 코드, 무대상 갈래 2시점 + 기본 부사). 원문 전사 데이터 |
| `components/describeSocialEvent.ts` (신규) | client | `chat:acted`·`chat:notice` 문구. `describeChatEvent.ts`가 위임 한 줄 |
| `components/chatSaidParts.ts` | client | `emote` 머리말 삭제 |
| `transport/errorLifetime.ts`·`components/combatLogFilter.ts` | client | `chat:acted`·`chat:notice` 분류(둘 다 false) |

### 3.2 와이어 계약 (프로토콜 develop+1 예정)

**명령**

| type | 필드 | 메모 |
|---|---|---|
| `chat:emote` | 삭제 | 하위 비호환 |
| `chat:action` | `action: SocialActionVerb`(40개 enum), `target?`(1..`CHAT_TARGET_MAX`), `ordinal?`(int ≥ 1, `target` 없으면 금지), `text?`(1..`CHAT_TEXT_MAX`), `id?` | `target`은 **대상 질의**일 뿐 표시에 쓰지 않는다(D3). `text`는 동사 앞 원문 전체(부사 원문, §3.4) |

**이벤트** (상태 이벤트 — `correlationId` 없음. 거부는 `error{rule_rejected, message, correlationId}`)

| type | 필드 | 수신자 |
|---|---|---|
| `chat:said` | `channel`에서 `emote` 삭제. 나머지 그대로 | 그대로 |
| `chat:acted` | `action: SocialActionVerb`, `perspective: 'actor'\|'target'\|'observer'`, `actorCharacterId: string\|null`, `actorName: string\|null`(둘은 함께 null — 행위자가 수신자에게 투명), `target?: { kind: 'player'\|'creature', name: string\|null }`(대상 갈래일 때만. 플레이어 대상이 수신자에게 투명이면 name null. 몬스터는 null이 아니다), `modifier?: string`(사용자 부사, 없으면 클라이언트가 기본 부사) | 행위자 방 점유자 전원(행위자 포함, 몬스터 대상은 수신자 아님) |
| `chat:notice` | `kind`로 갈리는 판별 union: `{kind:'arrived', name, characterClass: int 0..12}` · `{kind:'departed', name}` · `{kind:'died', name, killer: null \| {kind:'creature', name} \| {kind:'player', name: string\|null}}` · `{kind:'levelUp', name, level: int ≥ 1, levelsGained: int ≥ 1}` · `{kind:'prestige', name}` | `arrived`·`departed`: `noBroadcast`가 아닌 라이브 접속자. 나머지: 라이브 접속자 전원 |

모든 이름 필드에는 `containsForbiddenNameChars`, `modifier`·몬스터 이름에는 `containsForbiddenChatChars` refine을 건다(`chatEvents.ts` 기존 헬퍼). `chat:acted`는 `perspective === 'actor'`면 `actorName`이 null일 수 없다(refine). `chat:notice`의 `kind`는 토픽 4가 `familyJoined` 등을 더할 수 있게 판별 union으로 둔다.

### 3.3 감정표현 흐름 (`ws/handlers/socialAction.ts`)

1. `releaseStealth(actor.characterId)` — 거부보다 먼저(§1.1.1 1).
2. `isSilenced(resolveActorFlags, id)`면 `error{rule_rejected, "한마디도 할수 없습니다!"}`.
3. 행위자 방(`resolveRoom`)과 행위자 이름(`resolveCharacterName`)을 해석한다. 둘 중 하나라도 없으면 아무것도 보내지 않는다(방 채팅의 "이름 미해석이면 미전달" 규칙).
4. 갈래 = `SOCIAL_ACTION_GROUP[command.action]`. `command.target`이 있으면 `resolveRoomCreature(room, target, 행위자 flags, ordinal)` → 없으면 `resolveRoomPlayer(room, target, 관찰자=행위자, ordinal)`. 결과가 행위자 자신이면 대상 없음으로 본다.
5. 부사: 대상을 찾았고 갈래가 `생각`이 아니면 `text`의 첫 공백 뒤(앞뒤 공백 제거), 아니면 `text` 전체. 정규화(`normalizeChatText`) 뒤 비면 부사 없음. 갈래가 `감정표현`이면 항상 부사 없음.
6. 대상 갈래 여부: 대상을 찾았고 갈래가 `TARGETED_GROUPS`에 있으면 대상 갈래, 아니면 무대상 갈래(대상을 찾았어도 `부끄러`는 무대상).
7. `sendToRoom(room, (recipientId) => buildActedEvent(...))`. 수신자별로: 행위자면 `actor`, 플레이어 대상이면 `target`, 그 밖 `observer`. 행위자 이름은 수신자가 행위자가 아니고 `isInvisibleTo(행위자 flags, 수신자 flags)`면 null 쌍. 플레이어 대상 이름은 수신자가 대상이 아니고 `isInvisibleTo(대상 flags, 수신자 flags)`면 null(행위자는 지목에 성공했으므로 보인다). 행위자 flags는 발화 1건당 1회 읽는다(`createSpeakerMask` 선례). 가림 판정이 던지면 그 수신자에게는 이름을 가린다(fail-closed, `maskOrFailClosed` 선례).
8. 반환 없음(fire-and-forget). 대상 해석 실패는 거부가 아니다.

`ChannelPort`를 거치지 않는다 — 수신자마다 시점이 다르고 대상 해석이 필요해 방 어댑터의 "같은 이벤트를 방 전원에게" 모델과 맞지 않는다(D6).

### 3.4 클라이언트 입력과 문구

**입력** (`interpretSocialAction(verb, parsed, head)`)

1. `interpretCommandLine`이 `resolveVerbEntry(parsed.verb)`로 항목을 얻고 handler가 `action`이면 이 함수로 보낸다. `verb`는 표의 정규 동사(`웃`을 치면 `웃어`)다. 말하기 줄 판정은 지금처럼 먼저 한다.
2. `head`(동사 앞 원문, `chatHeadOf`)가 비면 `{action}`만 보낸다.
3. `parsed.args[0]`이 있으면 `target = args[0].word`, `ordinal = args[0].ordinal`(1이면 생략). `target`이 `CHAT_TARGET_MAX`를 넘으면 `target`·`ordinal`을 빼고 보낸다 — 그런 이름은 어떤 대상과도 맞지 않아 서버 결과(무대상, 부사 = 줄 전체)가 같다.
4. `text = head`. `CHAT_TEXT_MAX`를 넘으면 송신하지 않고 "너무 깁니다."로 로컬 거부한다(첫 토픽 D20과 같은 문구·규칙).

**문구** (`describeSocialEvent.ts` + `socialActionPhrases.ts`)

- 시점·갈래로 문구를 고르고 `{s}` 자리에 `modifier + ' '`(없으면 기본 부사)를 넣는다.
- `{행}`: 이름이면 `<이름>님`, null이면 `누군가`. 문구의 고정 조사 "이"는 `<이름>님이` / `누군가가`로 쓴다(D7).
- `{대}`: 플레이어면 `<이름>님`(조사 `%j`는 "을"·"과"로 확정), null이면 `누군가`(조사 "를"·"와"로 확정), 몬스터면 이름 그대로에 `%j` 자리를 `을(를)`·`과(와)`로 병기한다. 고정 조사(`{대}을`·`{대}를`·`{대}에게`)는 원문 그대로 붙인다.
- `chat:notice`: §1.1.2 원문 — `### <직업> <이름>님이 들어오셨습니다.`(`classLabel`), `### <이름>님이 나가셨습니다.`, `### 애석하게도 <이름>님이 죽었습니다.` / `### 애석하게도 <이름>님이 <처치자>에게 죽었습니다.`(처치자: 몬스터 이름, 플레이어 이름(님 없음), null이면 `누군가`), `### <이름>님이 <레벨>레벨로 올랐습니다!` / `… <레벨>레벨로 <n>단계 올랐습니다!`, `### <이름>님께서 초인이 되셨습니다!!`.

### 3.5 전역 공지 흐름

| 공지 | 훅 지점 | 판정 | 수신 |
|---|---|---|---|
| 입장 | `withWorldNotices`가 감싼 `entry.place(live)`: 호출 **전** `liveRegistry.get(id) === undefined`이면 새 배치. 내부 `place` 뒤 공지 | `dmInvisible !== true`이고 class ≠ DM(12) | `noBroadcast`가 아닌 라이브 접속자(본인 포함 — 바인딩이 이미 있다) |
| 퇴장 | `withWorldNotices`가 감싼 `lifecyclePort.onSessionEnd(ctx)`: 내부 호출 **전** `liveRegistry.get(ctx.characterId)`로 이름·class·`dmInvisible`을 읽고, 내부 호출 뒤 공지 | `reason !== 'shutdown'`, `dmInvisible !== true`, class ≤ SUB_DM(11), 라이브 엔트리가 있음 | `noBroadcast`가 아닌 라이브 접속자(떠나는 사람은 바인딩이 이미 지워져 받지 않는다) |
| 사망(라운드) | `combatRoundNotifier` 5단계, 사망자마다 `revival` 앞에 격리 단계 `death-notice` | `report.room`이 RSUVIV가 아님 | 라이브 접속자 전원 |
| 사망(그 밖) | `notifyPlayerDeath`, `firePlayerDeath` 뒤 `revival` 앞에 격리 단계 `death-notice` | `target.room`이 RSUVIV가 아님. 처치자: `killerId`가 있으면 플레이어(수신자별 `isInvisibleTo`로 이름 가림), 없으면 null(자기) | 라이브 접속자 전원 |
| 레벨·초인 | `train` 핸들러가 성공 결과를 확정한 뒤 `deps.announce?.(…)` | `prestige === 'caretaker'`면 `prestige` 공지, 그 밖 `levelsGained ≥ 1`이면 `levelUp`(무적 전환은 OQ1) | 라이브 접속자 전원 |

공통 규칙: 공지 송신은 `broadcastWorldNotice`가 수신자 단위로 격리해 던지지 않는다. 사망자·입장자·퇴장자·레벨 상승자의 이름은 가리지 않는다(원본 `%s`, D19). 처치 몬스터의 이름은 `CreatureInstance.name`이다. `withWorldNotices`는 받은 묶음의 다른 필드를 같은 참조로 돌려준다(liveWorldWiring 불변식 #3을 깨지 않는다).

### 3.6 일일한도 재검토

공지 도입 뒤에도 `chat:global` 핸들러는 일일한도를 판정하지 않고 `all_broad_time`을 두지 않는다(D16). `docs/specs/social-chat.md`에 "공지는 서버 전역 시각을 기록하지 않는다 — PBRSND 생산자(운영자 플래그 명령)를 이식할 때 공지 송신 지점(§3.5 표의 다섯 곳)에서 시각을 기록하고 `globalChat.ts` 판정 2를 더한다"를 남긴다.

### 3.7 저장 영향

없다. 새 캐릭터 필드가 없고 공지·감정표현은 상태를 바꾸지 않는다(은신 해제는 기존 헬퍼의 기존 저장 경로).

### 3.8 바꾸지 않는 것

`ws/liveWorldWiring.ts`·`ws/fsm/sessionFsm.ts`·`ws/assembleDeathSeams.ts`(사망 공지는 통지 지점에서 보낸다 — 헤더 D10의 "seam은 전송하지 않는다"를 지킨다. 헤더 :199-202의 "알려진 차이" 문장은 이 파일을 바꾸지 않기 위해 그대로 두고 진입 문서·combat.md에서 해소를 적는다 — OQ6), `ws/roomChannelAdapter.ts`·`ws/roomChannelPortAssembly.ts`(가림 로직은 `emote` 채널이 빠질 뿐 그대로), `ws/resolveDisconnect.ts`·`ws/sessionLifecycle.ts`, `character/flags.ts`, `save/*`, `legacy/`, `data/world`, `packages/port`, `client/commandLine/oracleVerbTable.ts`.

### 3.9 파일 상한·병행 토픽

| 파일 | 현재 | 변화 | 처리 |
|---|---|---|---|
| `shared/protocol/events.ts` | 692 | +2 | union 이름 2개(`chat:acted`·`chat:notice`) |
| `shared/protocol/commands.ts` | 672 | 0 | union의 `chatEmoteCommandSchema` 줄을 `chatActionCommandSchema`로 교체 |
| `client/components/describeEvent.ts` | 688 | 0 | 기존 `describeChatEvent` 위임이 새 이벤트를 받는다 |
| `server/ws/plugin.ts` | 747 | +1~3 | import 1줄, `withWorldNotices(` 감싸기 |
| `server/ws/assembleDeathSeams.ts` | 737 | 0 | 무변경 |
| `server/ws/router.ts` | 431 | +1 | `chat:emote` 등록 삭제, `chat:action` 등록 추가, import 1줄 |
| `server/ws/commandRegistryDeps.ts` | 110 | +2 안팎 | `train:` 줄 감싸기 |
| `docs/specs/transport-protocol.md` | 885 | +6 안팎 | 버전 줄·직전 bump 문단·이력·bump 표·링크만(D18) |
| 새 파일 | — | — | 각 400줄 미만(`socialActionPhrases.ts`는 데이터라 300줄 안팎 예상) |

**class-self-buff-skills와의 겹침** (worktree `muhan.worktrees/class-self-buff-skills`, 계획 Story 7 완료·8~11 남음):

| 지점 | 그 토픽 | 이 토픽 | 충돌 |
|---|---|---|---|
| `PROTOCOL_VERSION`·`version.test.ts`·`index.test.ts` | merge-base + 1(48), Story 7 | develop + 1 | 숫자 충돌. 나중에 병합하는 쪽이 develop을 병합한 뒤 다시 매긴다(D17) |
| `protocol/commands.ts`·`events.ts` union | 계정 블록 바로 뒤에 `skill:` 이름 | 채팅 블록 안 교체·추가 | hunk 분리 |
| `protocol/index.ts` | `skillCommands`·`skillEvents` export 블록 | `socialActions` export | 인접 가능, 항목 추가 |
| `ws/router.ts` | `upDmg` 블록 뒤 `selfBuff` 등록 | 채팅·`social` 블록 | hunk 분리 |
| `ws/commandRegistryDeps.ts` | `upDmg:` 줄 뒤 `selfBuff:` | `train:` 줄 | hunk 분리 |
| `commandLine/interpretCommandLine.ts` | `HANDLERS`의 `special` 뒤 다섯 줄 | 함수 본문 갈래 한 줄 | hunk 분리 |
| `components/describeEvent.ts` | `describeAccountEvent` 위임 뒤 두 줄 | 무변경 | 없음 |
| `transport/errorLifetime.ts`·`components/combatLogFilter.ts` | `combat:upDmg*` 뒤 세 행 | `chat:*` 행 근처 두 행 | hunk 분리 |
| `handlers/move.ts` | `buildMoveActor`에 `now` | 무변경(낙상 공지는 `notifyPlayerDeath`) | 없음 |
| `docs/specs/transport-protocol.md` | 버전 줄·직전 bump·이력·표·`class-skills.md` 링크 | 같은 지점 | 텍스트 충돌. 나중 쪽이 "직전 bump" 문단을 자기 것으로 바꾸고 앞 토픽 문단을 "그 전 bump"로 내린다 |
| `plugin.ts`·`liveWorldWiring.ts`·`assembleDeathSeams.ts` | 동결 | `plugin.ts`만 +1~3 | 없음 |

### 3.10 테스트 전략

**shared**
- `socialActions.test.ts`: 40개 동사가 `oracleVerbTable`의 `handler: 'action'` 항목과 같은 집합·순서, 모든 동사가 갈래에 매핑, 갈래 35개, 대상 갈래 32개.
- `chatCommands.test.ts`: `chat:action` 40개 통과·허용 밖 거부(`emote` 자유 문자열 `"춤춰"` 거부), `ordinal`만 있고 `target` 없으면 거부, 상한 +1 거부, `chat:emote` type이 `clientCommandSchema`에서 거부.
- `chatEvents.test.ts`: `chat:said{channel:'emote'}` 거부, `chat:acted` 시점·null 쌍 refine·`actor` 시점 이름 null 거부·몬스터 이름 null 거부, `chat:notice` kind 5종 통과·`levelsGained: 0` 거부·`characterClass: 13` 거부. 버전 단언 develop+1.

**server 단위**
- `chat/socialAction.test.ts`: 부사 규칙 — 대상 찾음 `철수 크게` → `크게`, 대상 못 찾음 → `철수 크게`, 대상만 `철수` → 없음, `생각` + 대상 찾음 → 줄 전체, `감정표현` → 항상 없음, 공백만 → 없음. 시점 — 행위자/대상/관찰자, 몬스터 대상의 관찰자. 가림 — 투명 행위자가 PDINVI 없는 관찰자에게 null 쌍, PDINVI 관찰자에게 이름, 투명 플레이어 대상의 관찰자 null·행위자 이름.
- `handlers/socialAction.test.ts`: 은신 해제가 침묵 거부보다 먼저(침묵이어도 해제 1회), 침묵 원문, 몬스터 우선(같은 이름 몬스터·플레이어가 있으면 몬스터), 서수, 자기 자신 지목 → 무대상·부사에 자기 이름, `부끄러` + 대상 → 무대상·첫 단어 제거, 방 미해석·이름 미해석 → 송신 0, 가림 판정 예외 → 그 수신자만 가림, `chat:said`가 나가지 않음.
- `router.chat.test.ts`: `deps.social` 없으면 `chat:action` `unknown_type`, `chat:emote` 프레임은 스키마 단계에서 거부.
- `ws/worldNotice.test.ts`: `noBroadcast` 필터(입장·퇴장만), 사망 공지는 `noBroadcast`도 받음, 처치자 플레이어 가림(PDINVI 수신자는 이름), 수신자 하나의 송신 예외가 나머지를 막지 않음.
- `ws/worldNoticeWiring.test.ts`: 새 배치만 입장 공지(이미 등록된 캐릭터의 `place` → 공지 0), DM·`dmInvisible` 입장 무공지, CARETAKER 입장 공지, 퇴장 사유별(`shutdown` 무공지, 나머지 넷 공지), SUB_DM 퇴장 공지·DM 무공지, 라이브 엔트리 없는 종결 무공지, 내부 `onSessionEnd`가 던져도 공지 여부는 같고 예외가 전파됨(`resolveDisconnect`의 catch가 받는다), 감싼 묶음의 다른 필드가 같은 참조(`toBe`).
- `combatRoundNotifier.test.ts`: 사망자 공지가 `revival`보다 먼저, 처치 몬스터 이름, RSUVIV 방 무공지, 공지 실패가 부활 알림을 막지 않음.
- `playerDeathNotice.test.ts`: `killerId` 없음 → `killer: null`, 있음 → 플레이어 처치자, RSUVIV 무공지, 순서(공지 → 부활).
- `handlers/train.test.ts`: 1단계·여러 단계·초인 공지, 거부·해제만 있는 응답은 공지 0, `announce` 미주입이면 동작 그대로.

**server 통합** (`pluginLiveWorld` 하네스, 실소켓 2~3개): 감정표현 대상 갈래 — 행위자·대상·관찰자가 각자 다른 `perspective`를 받음, 다른 방 사람은 받지 않음; 두 번째 접속의 입장 공지가 첫 접속에 도착하고 `설정 잡담듣기` 뒤에는 도착하지 않음; `끝`(quit) 퇴장 공지; link-dead 뒤 재연결은 입장·퇴장 공지 0; 같은 캐릭터 새 로그인(evict)은 퇴장·입장 공지 각 1; 몬스터에게 죽은 플레이어의 사망 공지가 다른 방 접속자에게 도착.

**client**
- `resolveVerb.test.ts`: `resolveVerbEntry('웃')` → `웃어` 항목, `resolveVerb` 기존 단언 유지.
- `interpretSocialAction.test.ts`(SOV): `웃어` → `{action:'웃어'}`, `철수 웃어` → `{target:'철수', text:'철수'}`, `철수 크게 웃어` → `{target:'철수', text:'철수 크게'}`, `고블린 2 찔러` → `{target:'고블린', ordinal:2, text:'고블린 2'}`, `응` → `{action:'응'}`, `웃` → `{action:'웃어'}`(접두), 원문 보존 `Kim Big Smile 웃어` → `text:'Kim Big Smile'`, 대상 단어 상한 초과 → target 생략, 본문 상한 초과 → 로컬 거부, `웃어.` → passthrough(말하기).
- `describeSocialEvent.test.ts`: 35갈래 × 시점 원문 전사 대조(표 주도 테스트), 기본 부사·사용자 부사, 행위자 null → `누군가가`, 플레이어 대상 조사 확정(`철수님을`), 몬스터 대상 조사 병기, 공지 kind 5종 원문.

### 3.11 문서

- 새 `docs/specs/social-chat.md`: 개요(E7 분할과 이 문서가 받는 범위), 감정표현 판정 흐름·동사 표·부사 규칙·시점·가림, 전역 공지 표(종류·조건·필터·훅 지점), 일일한도 재검토 결론, 와이어(`chat:action`·`chat:acted`·`chat:notice`, `PROTOCOL_VERSION`과 D17), 결정 표(이 토픽의 유효한 결정 이전), 원본과의 알려진 차이(문구 결함 유지, "(*)" 미표기, 무적 전환 공지(OQ1), 퇴장 공지 시점이 link-dead 유예 뒤).
- `transport-protocol.md`: 버전 줄, 직전 bump 문단, 이력 목록·bump 표 한 줄씩, `chat:*` 절에 세 줄 요약과 `social-chat.md` 링크. 새 상세는 쓰지 않는다.
- `freechat-permission-seam.md`: `ChannelDeliveryContext.channel`·`CHANNEL_METADATA`에서 `emote` 삭제, 채팅 핸들러 절의 `chat:emote` 갈래 삭제, §제약사항의 "감정표현 허용 목록·`target` 검증은 뒤 토픽"과 "40개 별칭 allowlist 값 검증 보류"를 해소 문장으로 교체.
- `combat.md:555,620`·`items-equipment.md:594`: 사망 전체 방송 해소. `progression.md`: 레벨·초인 공지. `session-lifecycle.md`: 입장·퇴장 공지 시점(배치·종결)과 rebind 무공지.

## 4. Decisions

| Item | Decision | Rationale |
|---|---|---|
| D1 동사 표 이식 방식 | 동사 목록·갈래·대상 갈래 유무는 shared `protocol/socialActions.ts`에 데이터로, 문구는 client `socialActionPhrases.ts`에 원문 전사 데이터로 둔다. 서버는 문구를 갖지 않는다 | 서버는 허용 목록(zod enum)·대상 갈래 여부·부사 규칙만 필요하고, 문구는 시점별로 클라이언트가 그린다(첫 토픽 D8 "새 이벤트는 원문 문장으로 그린다"). shared에 문구를 두면 서버가 쓰지 않는 데이터가 생긴다(class-self-buff 계획의 "문구 위치" 결정과 같다) |
| D2 와이어 이름 | `chat:emote` → `chat:action`(명령), `chat:acted`(이벤트). `chat:said.channel`·`ChannelDeliveryContext.channel`·`CHANNEL_METADATA`에서 `emote`를 뺀다 | 원본 함수 이름 `action`과 맞추고, 오라클 handler `emote`(표현 = `pose`)와 와이어 `chat:emote`(감정표현)가 겹치는 문제(#332 LOW)를 없앤다. `emote` 필드 의미(자유 별칭 → 허용 목록)가 바뀌는 하위 비호환이라 이름을 바꿔도 비용이 같다 |
| D3 대상 사칭 방지 | `target`은 서버가 방에서 해석할 질의다. 이벤트의 대상 이름은 서버가 해석한 캐릭터·몬스터의 표시 이름만 싣는다. 해석 실패·자기 자신은 무대상 갈래이고 질의 문자열은 부사 원문의 일부로만 나간다 | 원본도 대상 단어는 `find_crt`로 실재 확인된 뒤에만 `%M`으로 그려지고, 실패하면 부사(`msg`)로 섞인다(:89-97). 자유 문자열 `target` fan-out(freechat-permission-seam §제약사항)이 사라진다 |
| D4 대상 해석 | 몬스터 → 플레이어 순, 같은 서수, 기존 `resolveRoomCreature`·`resolveRoomPlayer`(행위자 시야 기준)를 쓴다 | `find_crt`(creature.c:29-60)의 가시성(MINVIS/PINVIS 비트, CARETAKER+ PDMINV 제외)·서수 규칙은 지목 리졸버가 이미 이식했다. 세 번째 이름 규칙을 만들지 않는다(name-matching.md 비통합 원칙 — 지목은 기존 규칙) |
| D5 부사 규칙 | 클라이언트는 동사 앞 원문 전체를 `text`로 보낸다. 서버는 대상을 찾았고 갈래가 `생각`이 아니면 첫 공백 뒤를, 아니면 전체를 부사로 쓴다. 비면 기본 부사, `감정표현`은 부사 없음 | 원본 :89-103 그대로다. 부사 시작점이 대상 해석 결과에 달려 있어 서버만 정할 수 있다. 원문을 보내 대소문자·숫자를 보존한다(첫 토픽 D20) |
| D6 시점·가림 계산 위치 | 서버가 수신자마다 `perspective`와 이름 가림을 계산해 `sendToRoom` 빌더로 보낸다. `ChannelPort`를 거치지 않는다 | 원본 출력이 수신자별 `print`(`%M` 가림)다. 클라이언트에 자기 id 비교를 맡기면 가림 판정에 필요한 flags가 클라이언트에 없다. 방 어댑터는 "같은 컨텍스트를 방 전원에게" 모델이라 시점·대상 해석이 들어가면 어댑터가 핸들러가 된다 |
| D7 문구 | 원문 그대로 옮긴다(§1.1.1 메모의 결함 — `아니`·`하이파이브` 관찰자 부사 누락, `떨어`·`하품`의 `%M를`, `설레` 대상 문구, 띄어쓰기 차이 — 포함). 줄 앞뒤 줄바꿈만 버린다. 행위자 고정 조사 "이"는 `<이름>님이`/`누군가가`, `%j`는 플레이어 "을·과"(님으로 확정)·`누군가` "를·와"·몬스터 "을(를)·과(와)" 병기 | 1993년 문구가 콘텐츠다(첫 토픽 판정 기준). 결함 수정은 문구 취향 문제라 이 토픽이 정하지 않는다(OQ5). 조사는 클라이언트 관례(presence.ts·describeEvent.ts:31-32,601)를 따른다. 원본의 "누군가이"는 고정 조사가 투명 가림과 만나 생긴 결과라 관례대로 확정한다 |
| D8 순서 | 은신 해제 → 침묵 거부 → 해석 → 송신. 대상 해석 실패는 거부가 아니다 | :58-63. 첫 토픽 `chat.ts`의 감정표현 순서를 그대로 옮긴다 |
| D9 클라이언트 입력 | `resolveVerbEntry`로 정규 동사를, 토크나이저 `args[0]`로 대상 질의·서수를, `chatHeadOf`로 부사 원문을 얻는다. 대상 단어 상한 초과는 대상 생략, 본문 상한 초과는 로컬 거부 | `action`이 `process_cmd`와 같은 해석으로 항목을 다시 고른다(:65-79). 대상 질의는 원본도 parse 결과(`str[1]`, 소문자화)이고 부사는 원문(`fullstr`)이다. 상한 초과 이름은 어떤 대상과도 맞지 않으므로 생략해도 서버 결과가 같다 |
| D10 공지 와이어 | 이벤트 하나 `chat:notice`를 `kind` 판별 union으로 두고 문구는 클라이언트가 그린다 | 공지마다 이벤트를 두면 분류표·union·문서가 공지 수만큼 는다. 토픽 4가 패거리·결혼 공지를 kind로 더할 수 있다. 문구를 서버에서 만들면 처치자 가림·직업 표기를 문자열로 굳히게 된다 |
| D11 공지 필터 | 입장·퇴장은 `noBroadcast`(잡담듣기 거부) 수신자를 빼고, 사망·레벨·초인은 거르지 않는다 | 원본 `broadcast`(PNOBRD)·`broadcast_all`(필터 없음)의 구분이다(io.c:895-940) |
| D12 입장·퇴장 시점 | 입장 = 라이브 레지스트리에 없던 캐릭터가 `place`로 배치될 때. 퇴장 = 세션 종결(`onSessionEnd`) 때, 사유 `shutdown` 제외. link-dead 재연결(rebind)은 공지하지 않는다. 같은 캐릭터 새 로그인(evict)은 퇴장·입장 둘 다 낸다 | 원본은 접속 = 월드 진입, 끊김 = 퇴장이고 link-dead 유예가 없다. 포트에서 유예 안 재연결은 월드를 떠난 적이 없으므로 공지하지 않는 것이 "들어오고 나감"의 의미에 맞다. evict는 원본 이중 로그인 처리(`command1.c:160-165` disconnect → init_ply)와 같다. 서버 종료는 모든 소켓을 닫는 중이라 퇴장 공지가 잡음이다 |
| D13 입장·퇴장 훅 | 새 파일 `ws/worldNoticeWiring.ts`의 `withWorldNotices(wiring)`가 `LiveWorldWiring`의 `liveWorldBinding.entry.place`와 `lifecyclePort.onSessionEnd`를 감싼다. `plugin.ts`는 `createLiveWorldWiring` 결과를 감싸는 한 지점만 바뀐다 | `liveWorldWiring.ts`·`sessionFsm.ts`·`sessionLifecycle.ts`·`resolveDisconnect.ts`를 바꾸지 않는다. `place` 전 레지스트리 조회가 "새 배치"를 FSM의 `entered`/`resumed` 결과 없이 판정한다(rebind는 엔트리가 남아 있고, evict는 종결이 엔트리를 해제한 뒤 배치된다). 퇴장은 내부 해제 전에 이름·class를 읽어야 한다 |
| D14 사망 공지 위치 | `assembleDeathSeams.ts`를 바꾸지 않고 전송 지점 두 곳(`combatRoundNotifier` 5단계, `notifyPlayerDeath`)에서 부활 알림 앞에 보낸다. RSUVIV 방은 공지하지 않는다. 처치자: 라운드 = 그 몬스터, PvP = 플레이어(수신자별 가림), 그 밖(DoT·낙상) = 없음 | 사망 seam은 라운드 도중 실행되므로 전송하면 순서가 뒤집힌다(헤더 D10). 원본은 공지를 부활 이동(:519-525)보다 먼저 낸다. 처치자 `%1m`만 가림 경로를 탄다(creature.c:503). 수정 지점은 줄 수 여유가 있는 두 파일이고 `assembleDeathSeams.ts`(737)는 늘지 않는다 |
| D15 레벨·초인 공지 포함 | 수련 성공 결과로 `levelUp`·`prestige` 공지를 보낸다. 수련 deps에 선택 `announce`를 더하고 `commandRegistryDeps.ts`가 감싼다 | 수련은 포트에 연결돼 있고 원본은 같은 `broadcast_all`로 알린다(command7.c:631,653-656). "포트에 있는 기능의 전역 공지는 이 토픽이 모두 받는다"는 기준이 같아야 뒤 토픽이 공지 누락을 다시 찾지 않는다. `trainDeps`는 `liveWorldWiring.ts`가 만들므로 명령 deps 조립에서 감싼다 |
| D16 일일한도·`all_broad_time` | 공지를 들인 뒤에도 일일한도를 판정하지 않고 서버 전역 시각을 기록하지 않는다 | 한도는 PBRSND 보유자에게만 걸리고 PBRSND를 켜는 코드가 원본 전체에 없다(운영자 일반 플래그 명령뿐). `all_broad_time`의 유일한 소비자가 그 판정이라 기록해도 읽는 곳이 없다. 운영자 플래그 명령을 이식할 때 기록 지점(§3.5 다섯 곳)과 판정을 함께 넣는다(§3.6) |
| D17 프로토콜 번호 | develop+1을 예정한다. 규칙: 병합 직전 develop의 `PROTOCOL_VERSION` + 1. 와이어를 바꾸는 병행 토픽(class-self-buff-skills, 48 예정)과 겹치면 나중에 병합하는 쪽이 develop을 병합한 뒤 자기 값을 develop+1로 고친다(`version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`·`social-chat.md`·스키마 테스트 단언) | `chat:emote` 삭제·`chat:said.channel` 축소는 하위 비호환이다. #310·#324·#331·class-self-buff-skills D14와 같은 방식이다 |
| D18 문서 배치 | 와이어·판정 상세는 새 `docs/specs/social-chat.md`에 둔다. `transport-protocol.md`에는 버전·이력·링크만 더한다. 기존 v47 채팅 상세를 옮기는 일은 하지 않는다 | `transport-protocol.md`는 885줄로 상한(800)을 넘었고 분할은 #332·#325·#329의 별도 작업이다. 첫 토픽 상세(`freechat-permission-seam.md`·`transport-protocol.md`)를 이 PR에서 옮기면 범위가 섞인다. class-self-buff-skills의 `class-skills.md` 선례와 같다 |
| D19 공지 이름 가림 | 사망자·입장자·퇴장자·레벨 상승자 이름은 가리지 않는다. PvP 처치자만 수신자별로 가린다(`isInvisibleTo`) | 원본은 앞의 이름을 `%s`로, 처치자를 `%1m`으로 넘긴다. 투명 노출 정책 전반은 #332·#325가 DM 투명 명령과 함께 정한다 — 이 토픽은 원본 경로를 그대로 따른다 |
| D20 감정표현 수신자 | 행위자 방 점유자 전원(행위자 포함)에게 시점별 이벤트를 보낸다. 몬스터 대상은 수신자가 아니다. 시야·어둠·은신·듣기거부를 보지 않는다 | `broadcast_rom`·`broadcast_rom2`는 같은 방 접속자 전원이고(io.c:1002-1043), 몬스터 fd는 −1이다(io.c:608-609) |

## 5. Non-goals

- **패거리·결혼·이혼 공지, 문주 사망·전쟁 패배 공지** — 토픽 4. `chat:notice`에 kind를 더한다.
- **자살 신청 공지** — 포트의 자살은 월드 밖 캐릭터 선택 서브플로우다(§1.1.4).
- **능력치 향상(`향상`)·무적 승급 고유 공지** — `향상`은 명령이 없다. 무적 전환은 레벨 상승 공지 규칙으로 처리하되 레벨 값은 OQ1.
- **DM 공지·잿더미·도청, 서버 종료 카운트다운, 낮·밤·초인의 돌·몹 침공 공지** — 운영 도구·월드 이벤트 기능 몫.
- **일일한도(PBRSND) 판정과 `all_broad_time`** — D16.
- **감정표현 문구 결함 수정** — D7, OQ5.
- **"(*)" 표식·PDMINV(DMF) 가림** — #325·#332(DM 투명 명령과 함께).
- **채널별 스트림·감정표현 UI** — #62. 이 토픽의 클라이언트 변경은 명령 입력 해석과 로그 문구까지다.
- **`transport-protocol.md` 분할·기존 채팅 상세 이전** — #332 문서 항목.
- **`감정표현 도움` 목록** — 원본도 도움말 문구만 안내한다(:107). 도움말 시스템 몫.

## 6. Open Questions

1. **무적 전환 공지의 레벨 값** — 원본은 무적 전환 뒤 레벨 상승 루프로 떨어져 "2레벨로 올랐습니다!"를 낸다(command7.c:606-614 → 640-660). 포트는 level 1에서 끝나고(`progression.md:115`) `progress:trained.levelsGained`가 이때 몇인지 확인하지 않았다. 후보: (a) `prestige === 'invincible'`이면 포트 레벨 값으로 "1레벨로 올랐습니다!" (b) 공지하지 않음. 계획 단계에서 `progression/train` 결과를 확인하고 정한다.
2. **`resolveRoomPlayer`의 지목 규칙이 `find_crt`와 같은지** — 은신(PHIDDN) 플레이어를 이름으로 지목할 수 있는지(원본은 가능, glossary "은신 — 이름으로는 지목된다"), CARETAKER+ PDMINV를 DM에게서도 빼는지(원본은 누구에게나 뺀다, `roomTargetResolvers.ts:184`는 몬스터 경로에서 확인됨). 플레이어 경로(`resolveTargetableOccupantName`)는 읽지 않았다.
3. **`withWorldNotices`의 감싸기 안전성** — `liveEntryWiring.ts`가 돌려주는 `entry`가 `this`에 의존하지 않는 클로저 객체인지(스프레드로 `place`만 바꿀 수 있는지), `liveSessionLifecycleAdapter.onSessionEnd`가 라이브 엔트리를 해제하기 전 `liveRegistry.get`이 엔트리를 돌려주는지, `lifecyclePort`를 쓰는 다른 경로(`app.decorate('wsLifecyclePort')`·셧다운 converger)가 감싼 포트를 받아도 되는지 확인이 필요하다.
4. **통지기 deps 타입 확장** — `CombatRoundNotifierDeps.liveRegistry`(`'get' | 'register'`)와 `PlayerDeathNoticeDeps.liveRegistry`(`'get'`)에 `list`를 더해도 조립 지점(`liveWorldWiring.ts`의 `notifierDeps.liveRegistry: bundle.liveRegistry`, `pvpWiring.ts`·`moveWiring.ts`·`healthPulseWiring.ts`)이 이미 `list`를 가진 인스턴스를 넘기는지 확인했다고 보았으나(`bundle.liveRegistry`·`attack.liveRegistry`는 전체 레지스트리), 테스트 fake가 `list` 없는 객체를 넘기면 테스트 수정이 필요하다. `liveWorldWiring.ts` 무변경 전제가 깨지면 별도 dep 대신 공지 송신기를 `castDeps`에서 꺼내는 방안으로 바꾼다.
5. **감정표현 문구 결함을 유지할지** — D7은 원문 그대로(설레 대상 문구 "당황해합니다", 관찰자 부사 누락 두 곳, `%M를` 두 곳)다. 사용자가 고치기를 원하면 문구 표 데이터만 바뀐다.
6. **`assembleDeathSeams.ts` 헤더의 "알려진 차이" 문장** — 파일을 바꾸지 않으면 :199-202 주석이 사실과 달라진다. 주석 두 줄 교체(줄 수 불변)를 허용할지, 진입 문서에서만 해소를 적을지 정한다(기본: D14와 같이 `assembleDeathSeams.ts`는 무변경 — 해소는 진입 문서·`combat.md`에만 적는다).
7. **PvP 처치자 가림 시점** — PvP 공격은 투명을 푼다(glossary 투명 — "근접 공격을 하면 풀린다"). 공지 시점에 처치자가 이미 보이는 상태라 가림이 사실상 일어나지 않을 수 있다. 주문 PvP 경로의 해제 시점을 계획 단계에서 확인한다(가림 코드는 그대로 둔다).
8. **퇴장 공지 지연** — link-dead 뒤 유예(`WS_RECONNECT_GRACE_MS`)가 끝나야 퇴장 공지가 나간다. 원본은 끊기는 즉시다. 유예 길이가 길면 체감 차이가 크다 — 현재 설정값을 확인하지 않았다.

## 7. Related Documents

- 에픽: #37 (E7 소셜·채널, 2026-12-01 코멘트 — 사망 전체 방송), #62 (E13 웹 UI 소셜·채팅), #332 (채팅 채널 후속 — 투명 노출·`chat:emote` 이름 겹침), #325 (PDMINV 가림)
- 선행 토픽: `chat-channels-and-tell` 스펙(`git show 1275d318:docs/topics/chat-channels-and-tell/spec.md`, §1.3 분할안·D4·D8·D20), PR #331
- 분석: `docs/notes/game-analysis-20260625/a2-command-catalog.md` §소셜, `a10-social-world.md` §방송
- 기준 문서: `docs/specs/freechat-permission-seam.md`, `docs/specs/transport-protocol.md`, `docs/specs/combat.md`, `docs/specs/items-equipment.md`, `docs/specs/progression.md`, `docs/specs/session-lifecycle.md`, `docs/specs/name-matching.md`, `docs/specs/character-flags.md`, `docs/glossary.md`
- 병행 토픽: class-self-buff-skills — worktree `muhan.worktrees/class-self-buff-skills`, `docs/topics/class-self-buff-skills/implementation-plan.md`(Story 7 와이어·D14 재번호, 동결 파일 목록)
- 원본: `legacy/muhan/src/global.c:251,390-428`, `action.c:15-276`, `command1.c:158-181,460-462,505-635,670-685,838-850`, `creature.c:29-60,262,371,499-525`, `misc.c:128-152`, `io.c:604-705,825-866,895-940,1002-1043`, `player.c:27,61-90,271,326-329`, `command4.c:491,516-523,579-586`, `command5.c:345,700-708`, `command7.c:529,606-660`, `update.c:529`, `mtype.h:347,355,394,407,413,559-562`
