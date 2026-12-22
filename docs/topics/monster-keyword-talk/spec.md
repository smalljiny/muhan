# 대화 — 몬스터 키워드 대화와 대화 행동 Spec

**Status**: Draft
**Date**: 2026-12-22
**Author**: @mario
**Issue**: #347 (partial)

> **Scope**: 원본 `대화`(`talk`, `legacy/muhan/src/command8.c:798-869`)와 대화 행동(`talk_action`, `command8.c:883-1010`) 가운데 공격(ATTACK)·행동(ACTION)·주기(GIVE)를 다룬다. 키워드 대화 파일(`legacy/muhan/objmon/talk/`) 한글 61개를 새 변환기 `packages/port/convertTalk.js`로 `data/talk/talk.json`에 옮기고(주문 갈래 데이터 포함), 서버가 시동 때 읽어 몬스터 이름·레벨로 찾는다. 와이어 명령 1·이벤트 2, 순수 판정, 핸들러·deps, 몬스터 인스턴스의 기본 대화 문구(`talk`) 필드, 입력란·표시, 기준 문서 `docs/specs/monster-talk.md`를 다룬다. 주문(CAST) 행동은 몬스터 시전자의 비공격 주문 경로와 몬스터 행위자 마법 이벤트가 새로 필요해 후속 토픽 `monster-talk-cast`로 나눈다(§1.3, D3). 주기의 임무 아이템은 교환처럼 거부하고 #396에 기록한다(D11).

## 1. Overview

### 1.1 Background

**동사는 클라이언트 동사 표에만 있다.** `packages/client/src/commandLine/oracleVerbTable.ts:154`에 `대화`→`talk`가 있고 `interpretCommandLine.ts`에 핸들러가 없어 passthrough(`debug:echo`)로 간다. `docs/specs/command-line-verbs.md:149` 남는 passthrough 표의 #347 행에 `talk`·`vote`가 남아 있다(:155 문장도 같다). 동사 해석은 접두 일치라 `대`는 `대화`로 풀린다(뒤 항목 `대답`(:269)보다 앞).

**기본 대화 문구는 변환돼 있으나 인스턴스에 실리지 않는다.** `data/world/creatures.json`·`rooms.json` `monsters[]`에 `talk`(원본 `char talk[80]`)가 있지만 `CreatureInstance`(`packages/shared/src/worldGraph.ts:109-`)에 필드가 없고 `creatureFactory.ts:28-62` `CreatureSource`·`spawn.ts:~75`가 옮기지 않는다. 묘사(`description`, info-look-target D5)와 같은 선택 필드 선례가 있다.

**rndtalk는 범위 밖이다.** `legacy/muhan/objmon/rndtalk/`(건달·계석치무·아미타불, 1~8줄짜리 혼잣말)를 읽는 코드는 원본 `.c` 어디에도 없다. `bin/MANIFEST`만 디렉터리를 언급하고, 이를 쓰려던 흔적은 `update.c:242-245`의 안 쓰는 `talkbuf[32][256]`·`namebuf`·`maxtalk`와 DM 표시 전용 `MSAYTLK`(`mtype.h:471`, `dm2.c:449`)뿐이다. `docs/specs/creature-spawn.md:168`이 이미 "주기 발화(MSAYTLK)는 데드 스캐폴드라 구현하지 않음"으로 정했고(`a9-monster-ai.md` §7.2), rndtalk 세 파일은 그 기능의 데이터다. 이 토픽은 옮기지 않는다(D2, §5).

#### 1.1.1 원본 판정 표 — `talk`(command8.c:798-869, EUC-KR)

원본 SOV라 `str[1]` = 몬스터, `str[2]` = 키워드다(`cmnd->num`은 동사 포함 단어 수, 숫자 단어는 앞 단어의 서수 `val`이 되고 `num`에 세지 않는다 — `command1.c:505-575` `parse`). 위에서 아래 순서다.

| # | 원본 | 판정·동작 | 원문 (본인 / 방) |
|---|---|---|---|
| K1 | :811-814 | `num < 2` | 본인 "누구에게 이야기하시려구요?" |
| K2 | :816-822 | `find_crt(first_mon, str[1], val[1])` 실패 — 몬스터만 | 본인 "그런 것은 여기 없습니다." |
| K3 | :824 | 플레이어 `PHIDDN` 해제(조용히, 문구 없음) | — |
| K4 | :826-842 | `num == 2` **또는** `!MTALKS`(23) → 기본 대화 | 방(본인 제외) "%M이 %M%j 이야기를 합니다."(`"2"` 과/와) |
| K4a | :830-835 | `talk[0]`이 있으면 | 방 "%M%j %M에게 \"%s\"라고 이야기합니다." / 본인 "%M%j 당신에게 \"%s\"라고 이야기합니다."(둘 다 `"1"` 이/가) |
| K4b | :837-839 | `talk`가 비면 | **방 전체(본인 포함, fd -1)** "%M%j 단지 당신을 멍하니 바라봅니다."(`"0"` 은/는) |
| K4c | :840-841 | `MTLKAG`(26)면 | `add_enm_crt` — 문구 없음 |
| K5 | :844-847 | 키워드 대화, 대화 목록이 없으면 `load_crt_tlk` 실패 → `return(PROMPT)` | **아무 출력 없음**(물어봄 줄도 없다), MTLKAG도 없음 |
| K6 | :849-850 | 대화 목록 있음 | 방(본인 제외) "%M이 %M에게 \"%s\"에 관해 물어봅니다." |
| K7 | :852-862 | 목록을 앞에서부터 `strcmp(str[2], key)` 첫 일치 | 방 "%M%j %M에게 \"%s\"라고 이야기합니다." / 본인 "%M%j 당신에게 \"%s\"라고 이야기합니다." → `talk_action` |
| K8 | :865-867 | 일치 없음 | 방 전체(본인 포함) "%M%j 어깨를 으쓱 거립니다."(`"1"`), `MTLKAG`면 `add_enm_crt` |

- 일치한 키워드 갈래(K7)에서는 MTLKAG를 보지 않는다. 적대는 ATTACK 행동만 만든다.
- 은신 해제 말고는 실명·침묵·전투·무게 판정이 없다. 침묵(PSILNC)이어도 몬스터와 대화할 수 있다.
- `%M`은 사람이면 `이름님`, 몬스터면 이름이다(`misc.c:128-146`). "%M이"는 사람 행위자에 붙은 고정 조사라 `<이름>님이`다.
- K4b·K8은 방 전체 방송이라 관찰자도 "단지 당신을 멍하니 바라봅니다"를 본다(원문 결함 — 그대로 둔다, D7).

#### 1.1.2 원본 판정 표 — `talk_action`(command8.c:883-1010)

| # | 원본 | 판정·동작 | 원문 |
|---|---|---|---|
| A1 ATTACK | :903-908 | `add_enm_crt(플레이어, 몬스터)` | 방(본인 제외) "%M%j %M%j 공격합니다."(`"1"`, 사람 `"3"` 을/를) / 본인 "%M%j 당신을 공격합니다." |
| A2 ACTION | :910-927 | `cm = {str[0]: 행동, num 1}`, 대상 `PLAYER`면 `str[1]` = 플레이어 이름·`num 2`, `fullstr` = "행동 이름". `action(몬스터, &cm)` | 사회 행동 문구(§1.1.4) |
| A3 CAST | :928-968 | 주문 이름 `strcmp` 완전 일치 → 공격 주문은 `offensive_spell(몬스터, …, CAST)`, 그 밖은 적 목록에 있으면 거부 문구, 아니면 주문 함수. `mpcur`가 그대로면(SRESTO 제외) 사과 문구 | → 후속 토픽(D3) |
| A4 GIVE | :970-1007 | 아래 G1~G7 | — |
| A0 그 밖 | :1008- | `type 0` — 아무것도 하지 않는다 | — |

GIVE(A4) 세부 — 순서대로:

| # | 원본 | 판정·동작 | 원문 |
|---|---|---|---|
| G1 | :971-973 | `cnt` = 착용 수 + `count_inv(-1)`(소지품·내용물) | — |
| G2 | :975-976 | `i = atoi(action)`, `i <= 0`이면 아무것도 하지 않는다 | — |
| G3 | :977, :1007-1008 | `load_obj(i)` 실패 | 본인 "%M는 당신에게 줄 물건을 아무것도 가지고 있지 않습니다."(고정 조사 `는`) |
| G4 | :979-980 | `ORENCH`(21)면 `rand_enchant` | — |
| G5 | :982-985 | `weight_ply + weight_obj > max_weight` **또는** `cnt > 150` | 본인 "당신은 더이상 가질 수 없습니다." |
| G6 | :988-1000 | `questnum`이 있으면 완수면 거부, 아니면 Q_SET·경험치·`add_prof` | "당신은 그것을 가질 수 없습니다. 당신은 이미 이 임무를 달성했습니다." / "임무 달성!  그것을 버리지 마십시요." … → 포트는 거부(D11) |
| G7 | :1001-1005 | `add_obj_crt` | 본인 "%M%j 당신에게 %i%j 줍니다"(**마침표 없음**) / 방(본인 제외) "%M%j %M에게 %i%j 줍니다."(아이템 `"3"`) |

- 몬스터는 아무것도 잃지 않는다(`load_obj`가 템플릿에서 새로 만든다). 같은 키워드로 반복해 받을 수 있다.
- 무게 판정은 `rand_enchant` 뒤라 인챈트가 무게를 바꾸지 않는 한 결과가 같다.

#### 1.1.3 대화 파일 적재 — `load_crt_tlk`·`talk_crt_act`(files3.c:255-374)

- 경로 `MONPATH/talk/<이름의 공백→_>-<레벨>`. 몬스터 인스턴스마다 처음 키워드 대화 때 한 번 읽어 `first_tlk`에 둔다(지연 적재).
- `while(!feof) { fgets(key, 80); fgets(resp, 1024); 각 마지막 바이트(줄바꿈) 절단 }` — 두 줄씩 키 줄·응답 줄이다.
- 키 줄은 `talk_crt_act`가 최대 4단어로 나눈다. 단어 문자 = 바이트 > 127(한글) 또는 영숫자 또는 `-`. 단어 뒤 공백을 건너뛰고, 다른 문자(`?`·`[`·`.`)를 만나면 그 자리에서 빈 단어가 되고 더 나아가지 않는다. `key = word[0]`.
- `word[1]`이 `ATTACK`→1, `ACTION`이고 단어 3개 이상→2(`action = word[2]`, `target = word[3]`), `CAST`이고 3개 이상→3, `GIVE`→4(`action = word[2]`), 그 밖→0. 대소문자를 구분한다.

**적재 결함(실데이터에서 드러남)**:
- **유령 항목**: 마지막 응답 줄이 줄바꿈으로 끝나면 `feof`가 아직 거짓이라 한 번 더 돈다. `fgets`가 실패해 버퍼가 그대로 남고, 이미 줄바꿈을 자른 직전 키·응답에서 **한 바이트를 더 잘라** 항목 하나를 덧붙인다. 61개 중 49개 파일에 생긴다. 유령 키는 직전 키와 같거나(먼저 일치한 진짜 항목이 이긴다) 한글 반쪽 바이트로 끝나 입력과 같아질 수 없다 — 전수 조사로 도달 가능한 유령 0건(D5).
- **빈 키**: 파일 끝 빈 줄(주모-40의 18줄 등)이나 `[아니]`·`  `처럼 첫 글자가 단어 문자가 아닌 키 줄은 `key = ""`다. 입력 `str[2]`는 비지 않으므로 도달 불가(22건).
- `?`로 끝나는 키(`누가?`·`왜?`·`어떤무기?` 등)는 `key`가 `?` 앞까지다. 플레이어는 `누가`로 쳐야 맞는다(원본 그대로, D5).

#### 1.1.4 몬스터가 행위자인 `action()`(action.c:43-103)

`talk_action` A2는 사회 행동 함수를 몬스터를 행위자로 부른다. 플레이어용 함수라 몬스터에서는 다음처럼 동작한다.

- `fd = 몬스터->fd = -1`(`files2.c:433`) → 행위자 문구(`print(fd, …)`)는 아무에게도 가지 않는다(`io.c:609` `fd == -1`이면 반환).
- `F_CLR(몬스터, PHIDDN)` — 비트 1은 몬스터의 MHIDDN이다. 플레이어가 찾은 몬스터라 이미 숨지 않은 상태다(포트 해석기도 MHIDDN 몬스터를 찾지 않는다) — 관찰되는 효과 없음.
- `F_ISSET(몬스터, PSILNC)` — 비트 44는 몬스터의 **MNOCIR**이다. MNOCIR 몬스터는 "한마디도 할수 없습니다!"를 fd -1로 내고 끝난다 → **행동이 아무 출력 없이 일어나지 않는다**. 실데이터: `해적_선장-99`(MNOCIR)의 `용 ACTION 찔러 PLAYER` 1건.
- 대상 `PLAYER`(`num 2`): `find_crt(몬스터, first_mon, 이름)` → 없으면 `find_crt(몬스터, first_ply, 이름)`. 관찰자가 몬스터라 MINVIS(=PINVIS, 비트 2) 플레이어는 몬스터가 `MDINVI`(21)일 때만 찾고, `class >= CARETAKER && PDMINV` 플레이어는 찾지 않는다(`creature.c:29-59`).
  - 찾으면: 부사 `msg` = `fullstr`의 첫 공백 뒤("이름") → `cut_command`가 마지막 공백에서 자르는데 공백이 없어 `msg_ok = 0` → **기본 부사**. 대상(플레이어)에게 target 줄, 그 밖(fd -1·대상 fd 제외)에게 observer 줄.
  - 못 찾으면(`crt_ptr = 0`): `i = -1`이라 `msg` = `fullstr` 전체 "행동 이름" → 마지막 공백에서 잘려 `msg = "행동 "`, `msg_ok = 1` → **부사가 행동 이름**인 대상 없는 문구(예: "포졸이 뽀뽀 뽀뽀를 합니다."). 대상 없는 문구는 `broadcast_rom(-1)`이라 본인도 본다.
- 대상 없음(`num 1`): 기본 부사의 대상 없는 문구를 방 전체(본인 포함)가 본다.
- 동사 해석은 `cmdlist` 완전 일치 뒤 `str_compare` 접두 일치다. 실데이터 행동 14종(울어·보아·바이·당황·부끄러·감사·노려봐·생각·미소·끄덕·뽀뽀·놀려·찔러·아니)은 모두 완전 일치하고 포트 `SOCIAL_ACTION_VERBS`(`packages/shared/src/protocol/socialActions.ts:13`)에 있다.

#### 1.1.5 데이터 실측 (develop 0b717d9f, scratchpad 분석 스크립트)

대화 파일 91개 = 이름이 한글인 60개 + 영문 이름 31개. 영문 이름 31개 중 `1`은 내용이 한글(여의주 대화 7항목)이고 나머지 30개는 영문 잔재다. **한글 내용 파일 61개**가 이 토픽의 대상이다.

| 집계 | 값 |
|---|---|
| 이름-레벨이 몬스터(템플릿 674 + 방 내장 667)와 맞는 파일 | 58개 = 한글 57 + 영문 1(`Jahred_the_Chairman-15` → 템플릿 494, 배치·random·perm·침공 어디에도 없음) |
| 한글 61개 중 맞지 않는 파일 | 4개 — `1`(레벨 접미사 없음), `마도승-80`(템플릿 470은 레벨 100), `화무결-80`(템플릿 472는 레벨 88), `파수병-68`(그런 몬스터 없음) |
| 맞지만 MTALKS가 없는 파일 | 1개 — `아파트_수위_아저씨-127`(템플릿 793·방 3400, 기본 대화만 됨). 이 파일 6줄에 잘못된 EUC-KR 바이트 1개 |
| **도달 가능 파일**(맞는 몬스터 중 MTALKS 있음) | **56개** |
| 그 가운데 템플릿이 배치 경로(방 내장·random·perm·침공)에 없는 것 | 3개 — `마족_대장장이-48`(529)·`마홍-10`(301)·`문주-99`(611) |
| MTALKS 몬스터 중 대화 파일 없음 | 71(템플릿 44·방 내장 27) — 키워드 대화는 K5(무응답), 기본 대화만 동작 |
| MTLKAG 몬스터 | 64(MTALKS와 겹치는 것은 죄수-127·야차귀-56·수도승-52·53, 넷 다 대화 파일 없음) → 실데이터에서 MTLKAG는 K4c·K5 경로에서만 의미 |
| 기본 대화 문구가 빈 몬스터 | 118/1341(K4b) |

항목 수(61개 파일, 원본 적재 결과 기준):

| 구분 | 61개 전체 | 도달 가능 56개 |
|---|---|---|
| 적재 항목(유령 포함) | 464 | — |
| 유령 항목 | 49 | — |
| 빈 키 | 22 | — |
| **변환 대상 항목** | **393** | **356** |
| 키워드 응답만(type 0, 소문자 `attack`·`give` 3건과 `?` 키 포함) | 294 | 258 |
| ATTACK | 8 | 7(`마도승-80` 1건 제외) |
| ACTION | 23 | 23(대상 `PLAYER` 6, 없음 17) |
| CAST | 54 | 54(6마리: 문주 23·타이 22·아미타불 4·떠돌이 검객 2·묘봉 2·포도대장 1) |
| GIVE | 14 | 14 |

- 키 길이 최대 12바이트(한글 6자). 원본 입력 절단(20바이트, `parse`의 `strncpy(…, 20)`)보다 짧아 절단이 일치 결과를 바꾸지 않는다. 숫자·영문 키 0건.
- 응답 최대 324자(557바이트) < `fgets` 1024. 키 줄 최대 길이 < 79바이트(분할 0건). CR 0건, 모든 파일이 LF로 끝난다.
- GIVE 아이템 13종(템플릿 번호 867·312·808·107·581·865·36·105·106·337·104·511·346)은 모두 `objects.json`에 있다. **임무 아이템 2건**: `백학도인-1` `두루마기` → 337 권풍술전서(임무 6), `흑검성주-10` `흑검` → 346 흑검(임무 8). ORENCH 0건.
- ACTION 대상 단어는 `PLAYER`뿐이다. MNOCIR 몬스터의 ACTION 1건(§1.1.4).
- 같은 키가 두 번 나오는 진짜 항목은 빈 키뿐이다(첫 일치가 이기는 규칙이 결과에 영향 없음).

#### 1.1.6 주문 갈래가 큰 이유 (D3 근거)

CAST 54건은 주문 31종(공격 7종: 권풍술·뇌전·파천풍·화풍술·태양안·지동술·동설주 / 비공격 24종)이다. 원본은 플레이어 주문 함수를 몬스터를 시전자로 부르므로 함수마다 도력·직업·주문 비트 게이트가 몬스터에 걸린다. 예: `아미타불-25`(class 0)의 `치료 CAST 회복`·`질병치료 CAST 치료`·`실명치료 CAST 개안술`은 직업 게이트(`vigor` CLERIC·PALADIN·≥INVINCIBLE, `rm_disease` CLERIC·≥INVINCIBLE, `rm_blind` 동일)에 걸려 늘 사과 문구가 나고 `독치료 CAST 해독`만 동작한다. 포트에는 몬스터 → 플레이어 비공격 주문 경로가 없고(`magic/crtSpell.ts`는 자기 회복만), 마법 이벤트(`magicEvents.ts:232-300`)의 행위자가 플레이어 전용 `occupantRef`라 몬스터 행위자 이벤트가 새로 필요하다. 축지법·저주해소는 플레이어 시전도 미이식이다(`items-equipment.md:128`).

### 1.2 Purpose

입력란 `<몬스터> 대화`·`<몬스터> <키워드> 대화`가 원본 판정 순서·문구대로 동작한다. 키워드 응답과 공격·사회 행동·아이템 주기가 원본대로 일어나고, 받은 아이템이 소실·복제 없이 저장된다. 주문 행동은 데이터까지 옮겨 두고 후속 토픽이 붙인다.

### 1.3 Mergeable Unit Check

#### #347 갈래 상태

| 갈래 | 동사 | 상태 |
|---|---|---|
| help-welcome-commands | 도움말·?·환영 | 완료(PR #372, PROTOCOL 60) |
| user-finger-lookup | 사용자정보 | 완료(PR #393, PROTOCOL 69) |
| vote-booth-ballot | 투표 | 병행 진행(PROTOCOL 71 예정) |
| **monster-keyword-talk(이 토픽)** | 대화 — 키워드 응답·공격·행동·주기 | 이 스펙 |
| monster-talk-cast(후속) | 대화 — 주문 행동 | 이 토픽 병합 뒤 |

#### 목표와 결합 근거

목표는 G1(변환기·자원), G2(기본·키워드 대화), G3(공격·행동), G4(주기·영속), G5(입력란·표시)다.

- **변환기와 서버 명령을 한 토픽에 둔다.** 자원만 병합하면 아무도 읽지 않는 파일이 생기고(독립 배포는 되나 검증 대상이 없다), 서버만 병합하면 읽을 자원이 없다. 자원의 형식(스키마)은 서버 판정이 무엇을 읽는지로 정해지므로 따로 리뷰하면 두 번 검증한다. 도움말(#372)도 `convertHelp.js`와 명령을 한 PR에 두었다.
- G2~G5는 의존 사슬이다 — G3·G4는 G2의 키워드 일치에서만 일어나고, G5 없이는 입력란에서 닿을 수 없다.
- **주문 행동(CAST)은 떼어 낸다.** §1.1.6대로 몬스터 시전자 비공격 주문 24종 어댑터(회복·해독·버프·감지·디버프 집행기 4계열)와 몬스터 행위자 마법 이벤트를 새로 설계해야 해 이 토픽만큼 크다. 떼어 내도 워크플로가 깨지지 않는다 — CAST 키워드는 원본처럼 응답 줄까지 나오고 행동만 빠진다(원본에서도 응답은 행동보다 먼저 나간다). 데이터는 이 토픽이 `talk.json`에 함께 옮기므로 후속 토픽은 변환기·자원을 고치지 않는다. 사용자 결정("네 행동 모두 이식")은 두 토픽으로 채운다.

| 기준 | 판정 |
|---|---|
| 독립 배포 | 된다. 새 명령 하나·이벤트 둘, 새 자원 `data/talk/talk.json`, 몬스터 인스턴스 선택 필드 `talk`. 캐릭터 스키마·`data/world/**`는 그대로다. 구버전 클라이언트는 `PROTOCOL_VERSION` 불일치로 핸드셰이크에서 막힌다 |
| 독립 되돌림 | 된다. 저장 형태가 새로 생기지 않는다(받은 아이템은 기존 objects 문서, 적대는 라이브 상태). 되돌려도 DB 정리 절차가 없다 |
| 다른 PR과 독립 | 된다. 병행 `vote-booth-ballot`(#347 투표)·`follow-group-commands`(#37)와 겹치는 것은 프로토콜 번호, 공유 등록 파일의 삽입 줄, `command-line-verbs.md`의 같은 행뿐이다(§3.9). 투표 토픽의 캐릭터 스키마 변경(누적 접속 시간)과 겹치지 않는다 |
| 결합 근거 | 위 — 변환기·서버는 한 자원 계약을 공유하고, 주문 갈래는 독립 배포·되돌림이 되는 별개 단위다 |

## 2. Goals

- G1 `convertTalk.js`가 한글 내용 대화 파일 61개를 원본 적재 결과(§1.1.3)와 같은 항목·순서로 `data/talk/talk.json`에 옮긴다(유령·빈 키 항목은 도달 불가라 버린다). 다시 만든 결과가 커밋본과 바이트 단위로 같다. 항목 수 393(종류별 294·8·23·54·14)을 테스트가 고정한다.
- G2 `대화`: K1~K8 판정 순서·문구를 원문대로 재현한다. 서버는 시동 때 자원을 읽어 검증하고(실패하면 기동 실패), 몬스터를 `이름 공백→_ + '-' + 레벨`로 찾는다.
- G3 ATTACK(A1)이 몬스터 적 목록에 플레이어를 넣어 다음 틱에 공격하게 하고, ACTION(A2)이 §1.1.4의 몬스터 행위자 사회 행동 문구를 원문대로 보인다(MNOCIR 무출력, 안 보이는 플레이어 갈래 포함).
- G4 GIVE(A4): G2~G7 순서로 판정하고, 새 아이템을 한 동기 블록에서 소지품에 넣고 `markObjectDirty` 1회로 저장한다. 임무 아이템은 포트 전용 문구로 거부한다(D11).
- G5 입력란 `<몬스터> [키워드] 대화`가 와이어 명령을 보내고 결과가 본인·방 관찰자에게 원문 문구로 보인다. 정상 입력란 줄은 `bad_payload`를 만들지 않는다.

## 3. Architecture

### 3.1 구성 요소

| 구성 요소 | 위치 | 새/수정 |
|---|---|---|
| 변환기 `convertTalk`·테스트 | `packages/port/convertTalk.js`(< 200줄)·`convertTalk.test.js`(< 400줄) | 새 |
| 자원 | `data/talk/talk.json` | 새(생성물, 커밋) |
| 자원 경계 스키마 `talkCorpusSchema`·`talkEntrySchema`, 상한 상수 | `packages/shared/src/talk/talkCorpus.ts` | 새(< 120줄) |
| 명령 스키마 `talkAskCommandSchema`, 원문 표 `TALK_TEXT` | `packages/shared/src/protocol/talkCommands.ts` | 새(< 110줄) |
| 이벤트 스키마 `talkRepliedEventSchema`·`talkObservedEventSchema` | `packages/shared/src/protocol/talkEvents.ts` | 새(< 120줄) |
| 몬스터 선택 필드 `talk?: string` | `packages/shared/src/worldGraph.ts`(`description` 뒤), `packages/server/src/world/creatureFactory.ts`(Pick·materialize), `spawn.ts`(raw → 소스) | 수정 |
| 비트 `MTALKS = 23`·`MTLKAG = 26` | `packages/server/src/world/hexFlags.ts`(`MTRADE` 묶음 뒤) | 수정 |
| 자원 로더 `loadTalkCorpus(path?)`·`talkFileKey(creature)`·`findTalkEntries` | `packages/server/src/talk/talkCorpus.ts` | 새(< 120줄) |
| 순수 판정 `judgeTalk`·`matchKeyword` | `packages/server/src/talk/judgeTalk.ts` | 새(< 150줄) |
| 순수 행동 계획 `planSocial`·`judgeGive` | `packages/server/src/talk/talkActions.ts` | 새(< 180줄) |
| 핸들러 `createTalkHandler` | `packages/server/src/ws/handlers/talk.ts` | 새(< 260줄) |
| deps 조립 `assembleTalkDeps(castDeps, itemDeps, objectTemplates, corpus?)` | `packages/server/src/ws/talkDeps.ts` | 새(< 80줄) |
| 등록 | `router.ts` 선택 묶음 `talk?`, `commandRegistryDeps.ts` 조립 1줄 | 수정 |
| 입력란 `interpretTalkCommand`·`TALK_LOCAL_REJECT` | `packages/client/src/commandLine/interpretTalkCommand.ts` | 새(< 60줄) |
| 표시 `describeTalkEvent` | `packages/client/src/components/describeTalkEvent.ts` | 새(< 160줄) |
| 분류 | `combatLogFilter.ts`·`errorLifetime.ts` 각 2행 | 수정 |
| 기준 문서 | `docs/specs/monster-talk.md` | 새(< 260줄) |

### 3.2 변환기 — `convertTalk.js`

`convertHelp.js` 선례(CommonJS, 의존성 없음, 결정적 출력). 사용: `node packages/port/convertTalk.js [talkDir] [outFile]`, 기본값 `legacy/muhan/objmon/talk` → `data/talk/talk.json`(저장소 루트 기준).

| 단계 | 규칙 |
|---|---|
| 대상 선택 | 파일 바이트를 관대 디코더로 읽어 한글 음절(U+AC00–U+D7A3)이 하나라도 있으면 대상. 61개. 파일 이름은 그대로 키로 쓴다(NFC 정규화, 저장소 파일 이름은 UTF-8) |
| 바이트 적재 | 원본 `while(!feof)` + `fgets(80)`·`fgets(1024)`를 바이트 단위로 흉내 내 항목 열을 만든다(§1.1.3). 유령 항목은 표시만 하고 버린다 |
| 가드(throw) | 키 줄 79바이트 이상(분할), 응답 줄 1023바이트 이상, 파일이 LF로 끝나지 않음(마지막 바이트 절단), CR 포함. 실데이터 0건이라 원본 결함 재현 대신 변환 실패로 둔다 |
| 키 분해 | `talk_crt_act`를 바이트 단위로 옮긴다(최대 4단어, 단어 문자 규칙 그대로). `key = word[0]`. 빈 키 항목은 버린다 |
| 행동 | `ATTACK` → `{kind:'attack'}`, `ACTION`이고 단어 ≥ 3 → `{kind:'social', verb: word[2], targetPlayer: word[3] === 'PLAYER'}`, `CAST`이고 단어 ≥ 3 → `{kind:'cast', spell: word[2]}`, `GIVE` → `atoi(word[2])`가 양수면 `{kind:'give', objectId}` 아니면 `null`, 그 밖 → `null` |
| 디코드 | 키·응답 바이트를 EUC-KR fatal 디코더로 푼다. 잘못된 바이트는 **명시 예외 목록** `KNOWN_BAD_BYTES = [{file:'아파트_수위_아저씨-127', line:6}]`의 그 줄에서만 해당 바이트를 지우고, 그 밖에서 나오면 throw한다 |
| 출력 | `{ generatedFrom: 'legacy/muhan/objmon/talk', encoding: 'EUC-KR→UTF-8', files: { "<파일 이름>": [{ key, response, action }] } }`, 파일 키는 코드 포인트 오름차순, 항목은 파일 안 순서, `JSON.stringify(value, null, 2) + '\n'` |

- `ACTION`의 `targetPlayer`는 `word[3]`이 정확히 `PLAYER`일 때만 참이다(원본 `strcmp(target, "PLAYER")`). 다른 대상 단어는 실데이터에 없고, 원본처럼 대상 없음으로 둔다.
- 영문 잔재 30개는 내용에 한글이 없어 선택되지 않는다(`Jahred_the_Chairman-15` 포함, D2).
- 변환기는 `creatures.json`을 읽지 않는다 — 매칭은 서버가 한다. 맞는 몬스터가 없는 파일 4개도 원본 디렉터리에 있는 그대로 옮긴다(도달 불가, 해롭지 않다, D4).

### 3.3 자원 스키마 — `packages/shared/src/talk/talkCorpus.ts`

```text
talkActionSchema =
    { kind: 'attack' }
  | { kind: 'social', verb: socialActionSchema, targetPlayer: boolean }   // 행동 이름이 SOCIAL_ACTION_VERBS 밖이면 적재 실패
  | { kind: 'cast', spell: string(1..20) }                                 // 후속 토픽이 소비
  | { kind: 'give', objectId: int > 0 }
talkEntrySchema  = { key: string(1..20), response: string(0..TALK_RESPONSE_MAX=1024), action: talkActionSchema | null }.strict()
talkCorpusSchema = { generatedFrom, encoding, files: record(string(1..80), array(talkEntrySchema).max(64)) }.strict()
```

- 변환기는 CommonJS라 이 스키마를 import하지 않는다. 경계 검증은 서버 로더가 한다(도움말 `helpCorpus.ts` 선례). 스키마를 shared에 두는 이유는 후속 토픽(주문)·테스트가 같은 타입을 쓰기 때문이다.
- `objectId`의 템플릿 존재는 스키마가 아니라 실데이터 테스트가 지킨다(G3 단계는 실행 때 판정 — 원본도 실행 때 `load_obj`).

### 3.4 서버 적재·매칭 — `packages/server/src/talk/talkCorpus.ts`

- `loadTalkCorpus(path = DEFAULT_TALK_PATH)` — `readFileSync` → `JSON.parse` → `talkCorpusSchema.parse` → `ReadonlyMap<string, readonly TalkEntry[]>`. 실패는 throw(기동 실패). 경로는 모듈 위치 기준 `../../../../data/talk/talk.json`(`helpCorpus.ts:16` 선례).
- **시동 적재**(D6): `commandRegistryDeps.ts`가 `assembleTalkDeps(…, loadTalkCorpus())`로 서버 조립 때 한 번 읽는다. 원본의 인스턴스별 지연 적재·캐시(`first_tlk`)는 파일이 실행 중 바뀌지 않으므로 결과가 같다.
- `talkFileKey(creature) = creature.name.replaceAll(' ', '_') + '-' + String(creature.level)` — 원본 `sprintf("%s-%d")`. 템플릿 스폰·방 내장 몬스터 모두 이름·레벨이 인스턴스에 있어 템플릿 번호 없이 같은 규칙으로 찾는다(방 내장은 `templateId = null`).
- 매칭 실패(자원에 키 없음)는 원본 `fopen` 실패와 같다 → K5 무응답.

### 3.5 순수 판정 — `talk/judgeTalk.ts`·`talk/talkActions.ts`

```text
judgeTalk({ creature, keyword: string | null, entries: readonly TalkEntry[] | undefined })
  → { kind: 'base', text: string | null, hostile: boolean }        // K4: keyword null 또는 !MTALKS. text = talk || null(K4b). hostile = MTLKAG
  | { kind: 'silent' }                                              // K5: entries 없음 또는 빈 배열
  | { kind: 'reply', entry: TalkEntry }                             // K7: 첫 key === keyword
  | { kind: 'shrug', hostile: boolean }                             // K8

planSocial({ creatureFlags, verb, targetPlayer, playerFlags, playerClass })
  → { kind: 'none' }                                                // MNOCIR(44)
  | { kind: 'targeted', verb }                                      // 대상 PLAYER이고 몬스터가 플레이어를 찾음
  | { kind: 'untargeted', verb, modifier: string | undefined }      // 대상 없음(modifier 없음) 또는 못 찾음(modifier = verb)

judgeGive({ objectId, template, carrier, rng })
  → { kind: 'no-template' }                                         // G3
  | { kind: 'full' }                                                // G5 canCarry(…, 'give') 실패
  | { kind: 'quest-item' }                                          // G6 자리, questnum > 0 (D11)
  | { kind: 'give', item }                                          // G4 적용된 인스턴스
```

- `matchKeyword(entries, keyword)` = 앞에서부터 `entry.key === keyword`인 첫 항목(원본 `strcmp` 완전 일치, 대소문자·공백 그대로).
- "몬스터가 플레이어를 찾음" = `!(F_ISSET(playerFlags, PINVIS) && !F_ISSET(creatureFlags, MDINVI)) && !(playerClass >= CARETAKER && F_ISSET(playerFlags, PDMINV))`(§1.1.4, `creature.c:41-47`). 플레이어 flags는 행위자 flags 합성(`resolveActorFlags`)을 그대로 쓴다.
- `judgeGive` 순서: 템플릿 조회(G3) → `instantiateObjectTemplate` → `needsRandEnchant`면 `applyRandEnchant(props, rng)`(G4, `items/enchant.ts:70`) → `canCarry(carryState(live, flags), toWeightNode(item), 'give')`(G5 — `invCount > 150` strict, 무게 strict, `packages/shared/src/economy/carry.ts:75`) → `questnum > 0`(G6) → 성공. `carryState`의 `invCount`(착용 + 미착용 + OCONTN 내용물)는 원본 G1과 같다.
- `judgeTalk`·`planSocial`은 rng·시계를 쓰지 않고 입력을 바꾸지 않는다. `judgeGive`는 rng seam만 쓴다(ORENCH 아이템이 없으면 굴리지 않는다).

### 3.6 와이어

```text
talk:ask       { target, ordinal?, keyword?, id? }                 // target 1..32자, ordinal 1..99, keyword 1..32자. keyword 없음 = 기본 대화(num 2)
talk:replied   { creatureName, reply: TalkReply, action?: TalkActorAction }                       // 본인
talk:observed  { actor: occupantRef, creatureName, keyword: string | null, reply: TalkSeenReply, action?: TalkSeenAction }  // 방 관찰자(본인 제외)

TalkReply      = { kind: 'said', text } | { kind: 'stare' } | { kind: 'shrug' } | { kind: 'silent' }
TalkSeenReply  = { kind: 'said', text } | { kind: 'stare' } | { kind: 'shrug' }
TalkActorAction= { kind: 'attack' }
               | { kind: 'social', verb, perspective: 'target' | 'observer', modifier? }
               | { kind: 'given', itemName }
               | { kind: 'giveRefused', reason: 'noTemplate' | 'full' | 'questItem' }
TalkSeenAction = { kind: 'attack' } | { kind: 'social', verb, targeted: boolean, modifier? } | { kind: 'given', itemName }
```

- 거부(K1 서버 몫 없음, K2)는 `error{rule_rejected, 원문, correlationId: id}` 1건이고 상태 변화가 없다(K3 은신 해제도 K2 뒤라 일어나지 않는다). 라이브 미등록은 `error{internal}`.
- 응답 순서: 본인 `[inventory:added{item, index}(주기 성공일 때만), talk:replied]`. 관찰자 `talk:observed`는 확정 뒤 격리 전송, 투명 행위자를 못 보는 관찰자는 건너뛴다(`actorObservedFor`, #259 D1 — 그 관찰자는 몬스터 행동 줄도 받지 않는다, §3.10 차이).
- `silent`(K5)은 관찰자 이벤트가 없다(원본은 물어봄 줄도 내지 않는다). 본인에게는 줄을 그리지 않는 이벤트 1건을 보내 요청이 응답 없이 남지 않게 한다(D8).
- `talk:observed.keyword`는 K6 물어봄 줄에 쓰고, 기본 대화면 `null`(K4 "이야기를 합니다" 줄).
- `world:room`은 보내지 않는다 — 방 목록이 바뀌지 않는다.
- 클라이언트 분류: `CLEARS_TRANSIENT_ERROR` `talk:replied` true·`talk:observed` false, `COMBAT_LOG_TYPES` 둘 다 false, 스트림 채널 `game`(희소 표 기본값, `streamChannel.ts` 불변).
- 이름 필드는 `z.string().min(1)`(몬스터 상점·교환 이벤트 선례), `text`는 `max(TALK_RESPONSE_MAX)`, `verb`는 `socialActionSchema`, `modifier`는 `string(1..20)`.
- 판별 union variant 셋을 더해 `PROTOCOL_VERSION`을 70 → 71로 올린다(D13).

`TALK_TEXT`(원문, 앞뒤 `\n`만 뺀다, 조사 병기는 `이(가)`·`은(는)`·`과(와)`·`을(를)` — `merchantGates.ts`·`TRADE_TEXT` 선례. 사람 이름은 `<이름>님` + 원문 고정 조사):

| 키 | 문구 | 원본 |
|---|---|---|
| `noArgs` | 누구에게 이야기하시려구요? | :812 |
| `notHere` | 그런 것은 여기 없습니다. | :820 |
| `talksWith(a, m)` | ${a}님이 ${m}과(와) 이야기를 합니다. | :827 |
| `saysTo(m, a)` / `saysToYou(m, t)` | ${m}이(가) ${a}님에게 "${t}"라고 이야기합니다. / ${m}이(가) 당신에게 "${t}"라고 이야기합니다. | :832·:834·:856·:858 |
| `stares(m)` | ${m}은(는) 단지 당신을 멍하니 바라봅니다. | :839 |
| `asks(a, m, k)` | ${a}님이 ${m}에게 "${k}"에 관해 물어봅니다. | :849 |
| `shrugs(m)` | ${m}이(가) 어깨를 으쓱 거립니다. | :865 |
| `attacks(m, a)` / `attacksYou(m)` | ${m}이(가) ${a}님을 공격합니다. / ${m}이(가) 당신을 공격합니다. | :906·:907 |
| `givesYou(m, i)` / `gives(m, a, i)` | ${m}이(가) 당신에게 ${i}을(를) 줍니다 / ${m}이(가) ${a}님에게 ${i}을(를) 줍니다. | :1003·:1005 |
| `cannotCarry` | 당신은 더이상 가질 수 없습니다. | :984 |
| `nothingToGive(m)` | ${m}는 당신에게 줄 물건을 아무것도 가지고 있지 않습니다. | :1008 |
| `questItem` | 아직 받을 수 없는 물건입니다. | 포트 전용(D11, #222 D5·교환 D3 문구 계열) |

사회 행동 줄은 `TALK_TEXT`에 두지 않고 기존 `SOCIAL_ACTION_PHRASES`(`packages/client/src/components/socialActionPhrases.ts`, 불변)를 쓴다(§3.8).

### 3.7 서버 흐름 — `createTalkHandler`

| 단계 | 동작 | 원본 |
|---|---|---|
| 0 | narrow → `resolveLiveScope`(없으면 `error{internal}`) → 행위자 flags 1회 합성 | — |
| 1 | `resolveRoomCreature(room, target, flags, ordinal)` 없음 → `notHere` | K2 |
| 2 | `releaseStealth(actorId) ?? live`(은신 중일 때만 해제·`revealed` 방송·캐릭터 dirty — 기존 seam) | K3 |
| 3 | `judgeTalk({creature, keyword ?? null, entries: corpus.get(talkFileKey(creature))})` | K4~K8 |
| 4 | `base`·`shrug`의 `hostile`이면 `registerEnemy(creature, actorId)` | K4c·K8 |
| 5 | `reply`면 행동 갈래: `attack` → `registerEnemy`; `social` → `planSocial`; `give` → `judgeGive`; `cast`·`null` → 행동 없음(D3) | A1~A4 |
| 6 | `give` 성공이면 `toOwnedObject({...item, contains: []}, actorId, newObjectId(), purchaseTransition)` → 한 동기 블록: `register({...live, inventory: insertByInventoryOrder(inv, 문서)})` → `markObjectDirty(문서)`. 검증 실패 → 로그 + `error{internal}`, 상태 불변 | G7 |
| 7 | 관찰자 `talk:observed`(격리, `silent` 제외) | K4·K6~K8·A1·A2·G7 |
| 8 | 본인 `[inventory:added?, talk:replied]` | 같음 |

- `registerEnemy`는 중복을 넣지 않는다(`combat/enmity.ts:26`). 다음 전투 틱이 방 안 적 목록에서 대상을 고른다(`combatTick.ts:346-361`) — 원본 `add_enm_crt`와 같이 이 명령은 공격 판정을 하지 않는다.
- 사회 행동 원근(본인): `targeted` → `perspective 'target'`, `untargeted` → `perspective 'observer'`(원본 `broadcast_rom(-1)`이 본인도 포함). 관찰자: `targeted`면 대상이 행위자(플레이어)인 observer 줄, `untargeted`면 대상 없는 observer 줄. `none`(MNOCIR)이면 `action` 필드를 싣지 않는다.
- GIVE 거부(`no-template`·`full`·`quest-item`)는 본인 `talk:replied.action.giveRefused`에만 싣고 관찰자에게 행동을 싣지 않는다(원본 `print`만).
- 1단계 몬스터 해석은 몬스터만 본다(사람을 찾지 않는다). 침묵·실명·전투·대기 판정이 없다.

### 3.8 입력란·표시

**입력란 — `interpretTalkCommand.ts`**(`TALK_LOCAL_REJECT`는 `TALK_TEXT`를 참조, 단일 출처):

| 입력 | 결과 |
|---|---|
| 인자 0개 | 로컬 거부 `noArgs`(K1) |
| 몬스터 서수 범위 밖(0·100 이상) | 로컬 거부 `notHere`(K2) |
| 인자 1개 | `talk:ask{target, ordinal?}` |
| 인자 2개 이상 | `talk:ask{target, ordinal?, keyword}` — keyword는 둘째 인자의 이름 부분(서수는 버린다, 원본 `val[2]` 미사용), 32자 절단. 셋째 이후 인자는 버린다 |

- `HANDLERS`에 `['talk', interpretTalkCommand]`를 `['trade', interpretTradeCommand]` 뒤에 둔다. 토크나이저가 숫자 단어를 앞 인자의 서수로 접으므로 `포졸 2 대화`는 기본 대화(서수 2)다 — 원본 `parse`와 같다.
- 토크나이저·동사 표·`argForms.ts`는 바꾸지 않는다.

**표시 — `describeTalkEvent.ts`**(줄 단위, 위 순서대로):

| 이벤트 | 줄 |
|---|---|
| `talk:replied` reply `said` / `stare` / `shrug` / `silent` | `saysToYou` / `stares` / `shrugs` / (줄 없음) |
| 〃 action `attack` / `given` / `giveRefused` | `attacksYou` / `givesYou` / `nothingToGive`·`cannotCarry`·`questItem` |
| 〃 action `social` | `SOCIAL_ACTION_PHRASES`의 해당 갈래 target 또는 observer 줄, `{행이}` = `${몬스터}이`(원문 고정 조사, 몬스터라 `님` 없음), `{대}` = `당신`이 아닌 원문 target 줄 그대로, 부사 = `{s}` 규칙을 `describeSocialEvent.ts`와 같게 — `modifier`가 있으면 `${modifier} `(뒤 공백 포함), 없으면 `defaultModifier` |
| `talk:observed` | keyword null이면 `talksWith`, 있으면 `asks` → reply `said`면 `saysTo`, `stare`·`shrug`는 `stares`·`shrugs` → action `attacks`·`gives`·사회 행동 observer 줄(`{대}` = `${행위자}님`) |

`describeEvent.ts`는 import 1줄 + 분기 2줄만 더한다(본문 745줄, 분리 파일 패턴). 사회 행동 문구 치환 함수가 `describeSocialEvent.ts` 안에 비공개면 그 파일을 고치지 않고 `describeTalkEvent.ts`가 같은 토큰 규칙(`{행이}`·`{대}`·`{j}`·`{s}`)을 자기 안에서 치환한다(문구 표만 공유).

### 3.9 공유 파일 자리·동결·줄 수

공유 파일 삽입 자리는 **교환(trade) 항목 바로 뒤**다. 병행 `vote-booth-ballot`은 #347 사용자정보(finger) 항목 뒤(각 union·export의 끝), `follow-group-commands`는 그와 다른 자리를 쓸 것으로 보고, 교환 뒤와 finger 끝은 각 파일에서 변경되지 않는 줄이 둘 이상 떨어져 있다. 행 번호는 develop 0b717d9f 실측이고 착수 때 다시 잰다.

| 파일 | 이 토픽 자리 |
|---|---|
| `packages/shared/src/protocol/commands.ts` | import `itemTradeCommandSchema`(:24) 뒤 1줄, union `itemTradeCommandSchema,`(:571) 뒤 주석 1 + 1줄 |
| `packages/shared/src/protocol/events.ts` | import `tradeEvents`(:41) 뒤 1줄, union `tradeEvents.itemTradeObservedEventSchema,`(:639) 뒤 주석 1 + 2줄 |
| `packages/shared/src/protocol/index.ts` | `} from './tradeEvents.js'`(:229) 뒤 export 블록 둘(명령·`TALK_TEXT`, 이벤트·타입) |
| `packages/shared/src/index.ts`(또는 talk 배럴) | 자원 스키마 export 1블록 — `worldGraph` export 근처, 착수 때 자리 확인 |
| `packages/shared/src/protocol/version.ts` | 이력 주석 71 문단 + `PROTOCOL_VERSION = 71` |
| `packages/server/src/ws/router.ts` | import `TradeHandlerDeps`(:53) 뒤 2줄, 필드 `trade?`(:187-188) 뒤 주석 1 + 1줄, 등록 `trade` 블록(:362-364) 뒤 3줄 |
| `packages/server/src/ws/commandRegistryDeps.ts` | import `assembleTradeDeps`(:10) 뒤 2줄(조립·로더), `trade:`(:117) 뒤 1줄 |
| `packages/server/src/world/hexFlags.ts` | `MPURIT`(:55-56) 뒤 주석 2 + 2줄 |
| `packages/shared/src/worldGraph.ts` | `description?: string`(:204) 뒤 주석 + 1줄 |
| `packages/server/src/world/creatureFactory.ts` | Pick `'description'`(:60) 뒤 주석 + 1줄, materialize `description:`(:184) 뒤 주석 + 1줄 |
| `packages/server/src/world/spawn.ts` | raw 타입 `description` 뒤 1줄, 매핑 `description: c.description,`(:75) 뒤 주석 + 1줄 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | import `interpretTradeCommand`(:26) 뒤 1줄, `HANDLERS` `['trade', …]`(:62) 뒤 1행 |
| `packages/client/src/components/describeEvent.ts` | import `describeTradeEvent`(:163) 뒤 1줄, `tradeText` 분기(:268-269) 뒤 2줄 |
| `packages/client/src/components/combatLogFilter.ts` | `'item:tradeObserved': false,`(:155) 뒤 주석 1 + 2행 |
| `packages/client/src/transport/errorLifetime.ts` | `'item:tradeObserved': false,`(:83) 뒤 주석 1 + 2행 |

**기존 테스트 파일 수정 예외** — 아래만 허용하고, 수정한 파일과 사유를 PR 본문에 적는다.
- 버전 숫자: `version.test.ts`(이름·단언 2줄), `index.test.ts`(숫자 1줄).
- 이벤트 타입 전수 표: `combatLogFilter.test.ts` `EXPECTED`(:121 뒤 2행)·`FIXTURES`(`'item:tradeObserved'` 객체 끝 뒤 두 객체), `streamChannel.test.ts` `EXPECTED`(:84 뒤 2행 `'game'`), `errorLifetime.test.ts` 갱신 목록(`'item:traded',` :58 뒤 `'talk:replied'`)·비갱신 목록(`'item:tradeObserved',` :169 뒤 `'talk:observed'`).
- 그 밖의 기존 테스트는 고치지 않는다(몬스터 픽스처는 `talk`가 선택 필드라 그대로 컴파일된다).

**동결 파일(merge-base 대비 diff 0)**: `packages/shared/src/schema/**`(캐릭터·objects 스키마), `packages/shared/src/economy/**`, `packages/shared/src/protocol/socialActions.ts`·`chatEvents.ts`·`magicEvents.ts`·`tradeCommands.ts`·`tradeEvents.ts`, `packages/shared/src/magic/**`, `packages/server/src/world/markCharacterDirty.ts`·`markCharacterDirty.test.ts`·`roomTargetResolvers.ts`·`worldGraph.ts`·`randomSpawn.ts`, `packages/server/src/repo/**`, `packages/server/src/save/**`, `packages/server/src/combat/**`, `packages/server/src/magic/**`, `packages/server/src/chat/**`, `packages/server/src/items/**`, `packages/server/src/ws/liveWorldWiring.ts`·`liveWorldWiringBundle.ts`·`itemCommandDeps.ts`·`stealthRelease.ts`·`observerBroadcast.ts`·`tradeDeps.ts`·`merchantGates.ts`·`mongoSocketHarness.testutil.ts`·`wsTestClient.testutil.ts`, `packages/server/src/ws/handlers/trade.ts`·`socialAction.ts`·`cast*.ts`·`itemHandlerCommon.ts`, `packages/server/src/help/**`, `packages/port/` 기존 파일 전부(`convertWorld.js`·`templates.js`·`parseRoom.js`·`roomFilesSync.js`·`convertHelp.js`와 그 테스트), `data/world/**`, `data/help/**`, `packages/client/src/commandLine/oracleVerbTable.ts`·`tokenizeCommandLine.ts`·`resolveVerb.ts`·`argForms.ts`·`interpretTradeCommand.ts`·`interpretSocialAction.ts`, `packages/client/src/components/socialActionPhrases.ts`·`describeSocialEvent.ts`·`streamChannel.ts`·`EventLog.tsx`, `packages/client/src/transport/wsClient.ts`, `docs/specs/persistence.md`, `legacy/**`.

**기존 파일 줄 수 상한**(B = merge-base 줄 수, 아래는 develop 0b717d9f 실측, 코드 상한 800):

| 파일 | B | 상한 |
|---|---|---|
| `packages/shared/src/protocol/commands.ts` | 773 | B + 3 |
| `packages/shared/src/protocol/events.ts` | 783 | B + 4 |
| `packages/shared/src/protocol/index.ts` | 442 | B + 18 |
| `packages/shared/src/protocol/version.ts` | 102 | B + 4 |
| `packages/shared/src/protocol/version.test.ts`·`index.test.ts` | 13·129 | B + 0 |
| `packages/shared/src/worldGraph.ts` | 329 | B + 8 |
| `packages/server/src/world/creatureFactory.ts` | 239 | B + 6 |
| `packages/server/src/world/spawn.ts` | 194 | B + 4 |
| `packages/server/src/world/hexFlags.ts` | 304 | B + 4 |
| `packages/server/src/ws/router.ts` | 573 | B + 7 |
| `packages/server/src/ws/commandRegistryDeps.ts` | 148 | B + 3 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 178 | B + 2 |
| `packages/client/src/components/describeEvent.ts` | 745 | B + 3 |
| `packages/client/src/components/combatLogFilter.ts` | 206 | B + 3 |
| `packages/client/src/components/combatLogFilter.test.ts` | 685 | B + 24 |
| `packages/client/src/components/streamChannel.test.ts` | 335 | B + 2 |
| `packages/client/src/transport/errorLifetime.ts` | 289 | B + 3 |
| `packages/client/src/transport/errorLifetime.test.ts` | 251 | B + 2 |
| `docs/specs/transport-protocol.md` | 965 | B + 2 |
| `docs/specs/command-line-verbs.md` | 195 | B + 0(행·문장 수정) |
| `docs/specs/save-policy.md` | 330 | B + 1 |
| `docs/specs/creature-spawn.md` | 182 | B + 1(rndtalk 한 문장) |
| `docs/specs/social-chat.md` | 193 | B + 1(몬스터 행위자 링크) |
| `docs/glossary.md` | 174 | B + 1 |

800줄에 가까운 `commands.ts`(773)·`events.ts`(783)·`describeEvent.ts`(745)는 본문을 새 파일에 두고 등록 몇 줄만 더한다. 끝나도 776·787·748이다. **`events.ts`는 병행 두 토픽까지 더하면 800에 닿을 수 있다** — 병합 뒤 800을 넘기게 되는 쪽(나중 병합 쪽)이 자기 union 항목을 자기 이벤트 파일의 묶음 배열(`...talkEvents.TALK_EVENT_SCHEMAS` 형태)로 옮겨 줄을 줄인다. 새 파일은 테스트 파일 포함 모두 400줄 미만이다.

**병행 토픽과 겹치는 지점**

| 파일 | 그 토픽(예상) | 이 토픽 | 처리 |
|---|---|---|---|
| `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md` | 투표·추종 모두 70 → 71 | 70 → 71 | **나중에 병합하는 쪽**이 develop을 병합한 뒤 다음 번호로 재번호한다 — `transport-protocol.md` 상단 "직전 bump" 행은 맨 앞 단어만 "그 전 bump"로 바꾸고 새 "직전 bump" 행을 그 위에 더하며 아래 이력은 보존, `version.ts` 이력은 문단을 모두 남기고 숫자를 고치며, `version.test.ts`는 이름·단언 2줄, `index.test.ts` 1줄 |
| `commands.ts`·`events.ts`·`index.ts`·`router.ts`·`commandRegistryDeps.ts`·`describeEvent.ts`·`combatLogFilter.ts`(.test)·`errorLifetime.ts`(.test)·`streamChannel.test.ts`·`interpretCommandLine.ts` | 새 명령·이벤트 등록(투표는 finger 뒤 예상) | 교환 항목 뒤 | 자리가 떨어져 줄 충돌이 나지 않는다. 충돌하면 두 쪽을 모두 남긴다 |
| `packages/shared/src/schema/character.ts`·`persistence.md` | 투표: 누적 접속 시간 선택 필드 | 건드리지 않음(동결) | 겹침 없음 |
| `docs/specs/command-line-verbs.md` :149 #347 행·:155 문장 | 투표: `vote` 삭제 | `talk` 삭제 | **같은 줄** — 나중 병합 쪽이 두 삭제를 모두 반영한다. 둘 다 빠지면 #347 행 전체와 :155 "남는다" 문장을 지우고 "#347의 다섯 동사가 모두 더해졌다"로 바꾼다 |
| `docs/specs/command-line-verbs.md` :151 #37 행 | 추종: `follow`·`group` 등 삭제 | 건드리지 않음 | 인접 줄 — 충돌하면 두 쪽 반영 |
| `docs/glossary.md` | 용어 행 가능 | `대화` 행 1줄 | 충돌하면 두 행 모두 남긴다 |

### 3.10 원본과의 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 주문 행동(A3) | 몬스터가 주문 시전 | 이 토픽에서는 응답 줄까지만, 행동 없음 → 후속 `monster-talk-cast`(D3) |
| 임무 아이템 주기(G6) | 완수면 거부, 아니면 Q_SET·경험치·`add_prof` | `questnum > 0`이면 "아직 받을 수 없는 물건입니다."로 거부, 상태 불변(D11) |
| 적재 시점 | 인스턴스별 지연 적재·캐시 | 서버 시동 때 1회(D6). 실행 중 파일이 바뀌지 않아 결과가 같다 |
| 유령·빈 키 항목 | 목록에 들어 있음 | 변환하지 않음 — 도달 불가(§1.1.3, D5) |
| K5 무응답 | 출력 없음 | 줄을 그리지 않는 `talk:replied{reply: silent}` 1건(D8) |
| 사회 행동 대상 탐색 | 같은 방 몬스터를 먼저, 그다음 사람을 플레이어 이름으로 접두 일치 탐색 | 대상은 늘 말을 건 플레이어(보이지 않으면 §1.1.4의 대상 없음 갈래). 플레이어 이름이 같은 방 몬스터 이름의 접두인 경우만 다르다 |
| 사회 행동의 몬스터 MHIDDN 해제 | `F_CLR(몬스터, PHIDDN)` | 하지 않는다 — 해석기가 찾은 몬스터는 숨지 않은 상태라 효과가 없다 |
| 투명 행위자 관찰 | `%M`을 관찰자별로 그림 | 못 보는 관찰자는 `talk:observed` 전체를 받지 않는다(#259 D1, 교환 선례) |
| 잘못된 EUC-KR 바이트 | 원문 바이트 출력 | 명시 예외 1건만 바이트 삭제(도달 불가 파일) |
| 인자 절단 | 20바이트 | 32자(UTF-16). 키 최대 6자라 결과가 같다 |
| 줄바꿈·색 | 각 줄 `\n` | 줄 단위 이벤트 문구, 색 없음 |

### 3.11 테스트 계획

**원본 줄 번호 대조 표**(`talk/judgeTalk.test.ts`·`talk/talkActions.test.ts`, `it.each`, 행 이름에 `// command8.c:<줄>`·`// action.c:<줄>`. 핸들러 테스트 `ws/handlers/talk.test.ts`는 같은 표에서 응답·관찰·마킹을 단언한다):

| 행 | 원본 | 입력·상태 | 기대 |
|---|---|---|---|
| K2 | :816-822 | 몬스터 없음 / 같은 이름 사람만 / MINVIS + PDINVI 없음 | `notHere`, 은신 유지 |
| K3 | :824 | 은신 중 + 정상 대화 | `revealed` 1건, 캐릭터 dirty |
| K4a | :826-835 | 키워드 없음 / MTALKS 없음 + 키워드 | 본인 `said(talk)`, 관찰 `talksWith`+`saysTo` |
| K4b | :837-839 | `talk` 빈 문자열 | 본인·관찰 `stare` |
| K4c | :840-841 | MTLKAG + 기본 대화 | `enemies`에 행위자 1회(두 번 대화해도 1회) |
| K5 | :844-847 | MTALKS + 자원에 키 없음 / 빈 배열 | `silent`, 관찰 0건, 적대 없음(MTLKAG여도) |
| K7 | :852-862 | 첫 일치 / 같은 키 두 항목 중 첫째 / `누가?` 키 파일에 `누가` 입력 | `reply` 첫 항목 |
| K8 | :865-867 | 불일치 / `누가?` 입력 / MTLKAG | `shrug`, MTLKAG면 적대 |
| A1 | :903-908 | ATTACK | `enemies` 추가, 본인 `attacksYou`, 관찰 `attacks` |
| A2 대상 | :910-927 + action.c:79-103 | `뽀뽀 PLAYER`, 보이는 플레이어 | 본인 target 줄 기본 부사, 관찰 observer 줄(대상 = 행위자) |
| A2 못 봄 | 〃 | `뽀뽀 PLAYER`, PINVIS 플레이어 + MDINVI 없는 몬스터 / DM PDMINV | 대상 없는 줄 + 부사 `뽀뽀` |
| A2 없음 | 〃 | `보아`(대상 없음) | 본인·관찰 모두 대상 없는 observer 줄 |
| A2 MNOCIR | action.c:58-61 | MNOCIR 몬스터 | 응답 줄만, action 없음 |
| A3 | :928-968 | CAST 항목 | 응답 줄만, action 없음, 몬스터 mp 불변 |
| G3 | :1007-1008 | 템플릿 없는 번호 | `giveRefused noTemplate`, 상태·마킹 0 |
| G4 | :979-980 | ORENCH 템플릿 + 고정 rng | `applyRandEnchant` 결과 아이템 |
| G5 | :982-985 | 개수 150 / 151, 무게 경계 | 150 통과·151 `full`, 무게 `=` 통과·`+1` `full` |
| G6 | :988-1000 | `questnum` 6 | `questItem`, 상태·마킹 0 |
| G7 | :1001-1005 | 정상 | `[inventory:added, talk:replied{given}]`, 관찰 `gives`, `markObjectDirty` 1회 |
| G2 | :975-976 | 변환기 `atoi` 0 → action null | 응답 줄만 |

**변환기**(`convertTalk.test.js`, `node --test`): 파일 61개, 항목 393, 종류별 294·8·23·54·14, 유령 49·빈 키 22 버림, 파일 키 정렬, 항목 순서, U+FFFD 없음, 예외 바이트 1건만 삭제, 키 분해 표(`누가?`→`누가`, `[아니]`→빈 키, `예 attack`→`null`, `사랑 ACTION 뽀뽀 PLAYER `→`targetPlayer true`, `안녕 ACTION 울어 `→`false`, 끝 공백), 가드 4종 throw(합성 파일), 결정성(두 번 실행 동일), 커밋본 일치.

**실데이터 전수**(`talk/talk.realData.test.ts`): `loadTalkCorpus()` 성공, `creatures.json`·`rooms.json` 몬스터와 `talkFileKey` 매칭 → 맞는 파일 57·도달 가능(MTALKS) 56, 맞지 않는 4개 이름 고정, 모든 `social.verb`가 스키마 통과, 모든 `give.objectId`가 `objects.json`에 있고 임무 아이템은 {337, 346}, ORENCH 0, 도달 가능 항목 356·종류별 258·7·23·54·14, 인스턴스 `talk`가 소스 값과 같음(템플릿 스폰·방 내장 모두, `spawn.talk.test.ts`·`creatureFactory` 테스트).

**fast-check property**:
- `matchKeyword`: 임의 항목 열·키워드에 대해 결과는 `key === keyword`인 첫 항목과 같고(참조 구현), 키워드에 없는 문자열이면 `undefined`.
- 주기 보존(`talk/talkActions.property.test.ts`·`ws/handlers/talk.property.test.ts`): 임의 소지품·템플릿·무게에 대해 거부면 소지품 참조 동일·register 0·마킹 0, 성공이면 새 소지품 = 이전 + 1건, 다른 항목 참조 동일, `_id` 중복 없음, `markObjectDirty` 1회·캐릭터 마킹 0(은신 해제 제외).
- 적대: 임의 횟수 대화 뒤 `enemies`에 행위자는 최대 1회.
- 입력란: 동사가 `대화`인 임의 줄(임의 유니코드·공백·서수 섞음)은 로컬 거부이거나 `clientCommandSchema`를 통과하는 `talk:ask`다.

**스키마**: `talkCorpus.test.ts`(strict, 여분 키 거부, 알 수 없는 행동 이름 거부, 상한), `talkCommands.test.ts`·`talkEvents.test.ts`(strict, 판별 union, `TALK_TEXT` 원문 대조).

**deps·라우터**: `talkDeps.test.ts`(참조 그대로 싣기, 말뭉치 주입), `router.talk.test.ts`(묶음이 있을 때만 `talk:ask` 등록).

**실소켓 통합**(`ws/talkLiveWorld.integration.test.ts`, `buildMongoSocketApp`의 `rooms`·`objectTemplates` 인자, 말뭉치는 `assembleTalkDeps` 주입 — 하네스 동결, `tradeLiveWorld.integration.test.ts` 선례): 방에 MTALKS 몬스터 '포졸'(레벨 57, 합성 말뭉치 `포졸-57`: `안녕` 응답만, `덤벼 ATTACK`, `사랑 ACTION 뽀뽀 PLAYER`, `열쇠 GIVE R`, `비급 GIVE Q(questnum 5)`, `치료 CAST 회복`), MTALKS 없는 '행인'(talk 문구 있음), MTLKAG '도깨비'(talk 빈 문자열)를 둔다. ① A·B 접속, A가 `포졸 대화` → A `said`, B `talksWith`+`saysTo`. ② `포졸 안녕 대화`·`포졸 모름 대화` → reply·shrug. ③ `덤벼` → `포졸.enemies` = [A]. ④ `사랑` → A target 줄, B observer 줄. ⑤ `열쇠` → A `inventory:added`+`given`, B `gives`. ⑥ `비급` → `questItem`, 소지품 불변. ⑦ `치료` → 응답 줄만. ⑧ `도깨비 대화` → `stare`, 적대. ⑨ A 연결을 닫고 objects 컬렉션: R 문서 owner = A → 재접속 소지품에 R.

**입력란·표시**: `interpretTalkCommand.test.ts`(인자 0·1·2·3개, 서수 범위 밖, 둘째 인자 서수 버림), `describeTalkEvent.test.ts`(모든 reply·action 갈래가 `TALK_TEXT`·`SOCIAL_ACTION_PHRASES`와 같음, `silent` 무출력, `givesYou` 마침표 없음).

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 범위 | 원본 `대화` 한 명령과 `talk_action`의 ATTACK·ACTION·GIVE. 변환기·자원·기본 대화 필드 포함 | #347 대화 갈래. 사용자 결정(한글 61개 + 네 행동) 중 주문 갈래만 D3으로 분리 |
| D2 변환 대상 | 내용에 한글 음절이 있는 파일 61개. 영문 잔재 30개와 rndtalk 3개는 옮기지 않는다 | 사용자 결정. 영문 30개 중 이름-레벨이 맞는 것은 `Jahred_the_Chairman-15`(템플릿 494) 하나인데 494는 배치·random·perm·침공 어디에도 없다(§1.1.5). rndtalk는 원본 코드가 읽지 않는 데드 데이터이고 creature-spawn.md가 MSAYTLK를 구현하지 않기로 했다 |
| D3 주문(CAST) 분리 | CAST 54건은 자원에 `{kind:'cast', spell}`로 옮기고, 이 토픽은 응답 줄까지만 낸다. 행동은 후속 토픽 `monster-talk-cast`(PR 때 이슈 등록, #347 하위)가 붙인다 | §1.1.6 — 비공격 24종의 몬스터 시전자 어댑터와 몬스터 행위자 마법 이벤트가 새로 필요해 이 토픽만큼 크다. 원본도 응답이 행동보다 먼저라 분리해도 줄 순서가 깨지지 않고, 데이터가 이미 옮겨져 후속 토픽은 서버만 고친다. 사용자 결정(네 행동 모두 이식)은 두 토픽이 함께 채운다 |
| D4 자원 형식·위치 | `data/talk/talk.json` — `{generatedFrom, encoding, files: {"<원본 파일 이름>": [{key, response, action}]}}`, 키 정렬, `JSON.stringify(…, 2) + '\n'`, 생성물 커밋·재생성 일치 테스트. 경계 스키마는 `packages/shared/src/talk/talkCorpus.ts` | `data/world/**`(`convertWorld.js` 산출, `meta.json` 파일 목록 포함)를 건드리지 않아 기존 변환기·결정성 테스트가 그대로다. 도움말(`data/help/help.json`, D4) 선례. 파일 이름을 키로 두면 원본 경로 규칙을 그대로 쓴다 |
| D5 적재 충실도 | 원본 `fgets` 루프·`talk_crt_act` 분해를 바이트 단위로 옮기되, 유령 항목·빈 키 항목은 버린다. `?` 키 절단·대소문자 구분·`targetPlayer`는 원본 그대로 | 전수 조사로 유령·빈 키는 도달 불가다(§1.1.3). 버려도 동작이 같고, 깨진 반쪽 바이트를 자원에 남기지 않는다 |
| D6 시동 적재 | 서버 조립(`commandRegistryDeps.ts`) 때 `loadTalkCorpus()` 1회, 스키마 실패면 기동 실패 | 원본 지연 적재는 디스크 I/O를 미루는 구현 방식이다. 파일이 실행 중 바뀌지 않으니 결과가 같고, 잘못된 자원을 첫 요청이 아니라 기동 때 잡는다. `liveWorldWiring.ts`를 고치지 않으려 조립 지점에서 읽는다 |
| D7 판정 순서·문구 | K1~K8·A1·A2·G3·G5·G7 원문 그대로. 조사 코드는 병기, 원문 고정 조사(`%M는`·`%M이`)·마침표 없음("줍니다")·"멍하니 바라봅니다" 관찰자 문구는 그대로, 사람 `%M`은 `이름님` | 완료 기준이 원본 판정·문구다. 교환 D4·`merchantGates.ts` 선례 |
| D8 K5 무응답 | 줄을 그리지 않는 `talk:replied{reply:'silent'}` 1건, 관찰 없음, MTLKAG 없음 | 원본은 출력이 없다. 와이어 요청이 응답 없이 남지 않게 하되 화면은 원본처럼 아무것도 그리지 않는다(교환 D7은 데이터 오류라 `internal`이었지만 이것은 MTALKS 71마리의 정상 경로다) |
| D9 몬스터 매칭 | `name.replaceAll(' ', '_') + '-' + level` 완전 일치, 실패는 K5 | 원본 경로 규칙. 방 내장 몬스터는 템플릿 번호가 없어 이름·레벨만 쓸 수 있다 |
| D10 사회 행동 | 기존 `SOCIAL_ACTION_PHRASES`로 그린다. MNOCIR면 무출력, 대상 `PLAYER`는 몬스터가 플레이어를 보면 target/observer 줄(기본 부사), 못 보면 부사가 행동 이름인 대상 없는 줄, 대상 없음은 방 전체 observer 줄 | §1.1.4 원본 동작. 문구 표를 다시 쓰지 않아 단일 출처를 지킨다. `chat:acted`는 행위자가 플레이어 전용이라(refine) 바꾸지 않고 talk 이벤트에 싣는다 |
| D11 임무 아이템 | 주기 대상 템플릿 `questnum > 0`이면 G6 자리에서 "아직 받을 수 없는 물건입니다."로 거부, 상태 불변. #396에 대상 2건(백학도인 337·흑검성주 346)을 PR 때 코멘트로 기록 | 사용자 결정(교환처럼 거부). 임무 비트·경험치·`add_prof` 저장 필드가 없다(#395 D3) |
| D12 영속·원자성 | 주기 성공: 한 동기 블록에서 register 1회 → `markObjectDirty(새 문서)`. 적대·몬스터 상태는 영속하지 않는다. 은신 해제는 기존 `releaseStealth`가 캐릭터를 dirty로 둔다 | 아이템이 하나 생길 뿐 지울 것이 없어 소실·복제 창이 없다(save-policy #224 D8). 문서는 register 전에 `toOwnedObject`로 검증한다(교환 선례). 몬스터 적 목록은 원래 라이브 상태다 |
| D13 와이어·번호 | 명령 `talk:ask{target, ordinal?, keyword?, id?}`, 이벤트 `talk:replied`·`talk:observed`(§3.6). `PROTOCOL_VERSION` 70 → 71(병합 직전 develop + 1, 앞서면 재번호) | 새 `talk` 네임스페이스 — 몬스터 대상 명령이지만 아이템·채팅 어느 묶음에도 맞지 않는다. 판별 union variant 셋이 구버전 거부를 만든다. 병행 투표·추종도 71이라 나중 병합 쪽이 재번호(§3.9) |
| D14 deps | 새 `talkDeps.ts`의 `assembleTalkDeps(castDeps, itemDeps, objectTemplates, corpus = loadTalkCorpus())`, 라우터 `talk?` 묶음, `commandRegistryDeps.ts` 1줄 | 교환 조립 선례. 필요한 seam(`resolveRoomCreature`·`releaseStealth`·`sendToRoom`·`markObjectDirty`·`newObjectId`·rng)이 모두 있다 |
| D15 기본 대화 필드 | `CreatureInstance.talk?: string`(선택), 팩토리가 `src.talk ?? ''`로 늘 채우고 소비자는 `creature.talk ?? ''`로 읽는다 | 묘사(info-look-target D5) 선례. required면 픽스처 리터럴 컴파일이 깨진다 |
| D16 입력란 | `HANDLERS` `talk` 행, 인자 0개·몬스터 서수 범위 밖만 로컬 거부, 둘째 인자는 이름 부분만 키워드로 | 원본 `parse`의 `val[2]` 미사용. 줘·교환 입력란 선례 |
| D17 관찰 | 본인 제외 `talk:observed`, 투명 행위자를 못 보는 관찰자는 건너뛴다. `world:room`을 보내지 않는다 | 원본 `broadcast_rom(fd, …)`. #259 D1·교환 선례 |
| D18 공유 파일 자리 | 교환 항목 바로 뒤 | 같은 몬스터 대상 명령 묶음이고, 병행 투표의 예상 자리(finger 뒤 = 끝)와 둘 이상 떨어진다 |
| D19 기준 문서 | 새 `docs/specs/monster-talk.md`(개요·원본 판정 표·적재 규칙·자원 형식·서버 흐름·사회 행동·마킹·와이어·입력란·표시·알려진 차이·범위 밖·유효한 결정). `command-line-verbs.md` #347 행에서 `talk` 삭제·:155 문장, `save-policy.md` 마킹 표 1행, `creature-spawn.md` MSAYTLK 문장에 rndtalk 한 문장, `social-chat.md` 몬스터 행위자 링크, `transport-protocol.md` 번호 행, glossary `대화` 1행 | 갈래별 기준 문서 선례(user-finger·item-trade) |
| D20 골든 fixture | 두지 않는다 | 새 수식이 없다 — 원본 줄 번호 표·실데이터 전수·보존 property·실소켓 통합으로 고정한다(교환 D16) |
| D21 이슈 연결 | PR 본문 `Refs #347`·`Refs #206`(Closes 아님 — 투표·주문 갈래가 남는다), `Refs #396`. #347 진행 표의 대화 행을 "부분 완료(주문 행동 후속)"로 고친다 | #347은 투표·대화 주문이 남아 열려 있어야 한다 |

## 5. Non-goals

- 주문 행동(CAST) 실행 — 후속 `monster-talk-cast`(D3). 그 토픽이 몬스터 시전자 비공격 주문 어댑터, 몬스터 행위자 마법 이벤트, 사과·거부 문구(:957·:966)를 다룬다.
- 임무 체계(비트·경험치·`add_prof`·주기 임무 갈래) — #396.
- rndtalk·MSAYTLK 주기 발화(데드 스캐폴드, creature-spawn.md), 영문 대화 파일 30개.
- 원본 데이터 정정(맞지 않는 4개 파일 이름·레벨, `?` 키, 소문자 `attack`·`give`, MNOCIR 해적 선장) — 원본 그대로 옮긴다.
- 대화 키워드 목록 보기·힌트 UI, 행동 막대 버튼, 색.
- 캐릭터 스키마·`persistence.md`·`data/world/**` 변경.

## 6. Open Questions

모두 결정으로 닫았다.

| # | 질문 | 결정 | 근거 |
|---|---|---|---|
| Q1 | rndtalk는 무엇이고 범위에 넣는가 | 넣지 않는다(D2) | 원본 어느 코드도 읽지 않는 혼잣말 데이터다. MSAYTLK는 creature-spawn.md에서 데드로 정리됐다 |
| Q2 | 변환기와 서버 명령을 한 토픽에 둘지 | 한 토픽(§1.3) | 자원 계약을 공유하고, 한쪽만으로는 검증할 것이 없다. 도움말 선례 |
| Q3 | 주문 행동까지 한 PR에 넣을지 | 분리(D3) | 몬스터 시전자 비공격 주문·마법 이벤트 설계가 따로 필요하고 분리해도 배포·되돌림이 독립이다 |
| Q4 | 자원을 `data/world/`에 둘지 | `data/talk/`(D4) | `convertWorld.js`·`meta.json`·결정성 테스트를 건드리지 않는다 |
| Q5 | 유령 항목을 재현할지 | 버린다(D5) | 전수 조사로 도달 가능 0건 |
| Q6 | 지연 적재를 재현할지 | 시동 적재(D6) | 관찰 가능한 차이 없음, 오류를 기동 때 잡는다 |
| Q7 | K5 무응답 처리 | `silent` 이벤트(D8) | 화면은 원본과 같고 요청은 응답을 받는다 |
| Q8 | MNOCIR 몬스터의 사회 행동 무출력을 재현할지 | 재현한다(D10) | as-shipped 동작이고 실데이터 1건이다. 원본 결함이지만 판정 순서 재현 원칙을 따른다 |
| Q9 | 임무 아이템 주기 | 거부, #396 기록(D11) | 사용자 결정 |
| Q10 | `events.ts` 800줄 위험 | 나중 병합 쪽이 묶음 배열로 줄인다(§3.9) | 이 토픽 단독으로는 787줄 |
| Q11 | 병행 토픽과 번호·파일 충돌 | 나중 병합 쪽 재번호, 삽입 자리 분리, `command-line-verbs.md` 같은 줄은 두 삭제 모두 반영(§3.9) | 지난 토픽들의 재번호 규칙 |

## 7. Related Documents

- `docs/specs/item-trade.md` — 템플릿으로 새 아이템 만들기·마킹 순서·임무 보상 거부(D3)·와이어 형식
- `docs/specs/help-welcome.md` — 변환기(`convertHelp.js`)·자원(`data/help/help.json`)·경계 스키마 로더 선례
- `docs/specs/social-chat.md`·`docs/specs/social-chat-ui.md` — 사회 행동 동사·문구 표(원래 토픽 이름 social-actions-and-world-notices)
- `docs/specs/creature-spawn.md` — 몬스터 인스턴스 생성 경로, MSAYTLK 데드 결정(:168)
- `docs/specs/items-equipment.md` — 줍기 임무 `not-yet`(#222 D5), 미이식 주문 목록(:128)
- `docs/specs/save-policy.md` — #224 D8 마킹 순서 표
- `docs/specs/transport-protocol.md` — `PROTOCOL_VERSION` 이력
- `docs/specs/command-line-verbs.md` — 남는 passthrough 표
- `docs/notes/game-analysis-20260625/a9-monster-ai.md` — 대화·주기 발화 분석(§15·§7.2)
- 이전 토픽 스펙: `git show a05cac18:docs/topics/item-trade-command/spec.md`
- 원본: `legacy/muhan/src/command8.c:798-1010`(`talk`·`talk_action`), `files3.c:250-374`(`load_crt_tlk`·`talk_crt_act`), `action.c:20-103`(`action`·OUT 매크로), `creature.c:29-59`(`find_crt`), `command1.c:505-575·670-685`(`parse`·`cut_command`), `io.c:592-612`(`print`), `files2.c:433`(몬스터 fd), `magic1.c:820-`·`magic2.c:22-`(주문 게이트, 후속), `mtype.h:434·437·471`, `update.c:242-245`, `objmon/talk/`·`objmon/rndtalk/`, `bin/MANIFEST`
- 이슈: #347, #206, #396, #395(교환), 병행 `vote-booth-ballot`(#347)·`follow-group-commands`(#37)
