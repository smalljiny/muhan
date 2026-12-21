# 도움말·환영 — 원본 도움말 문서 열람 명령 Spec

**Status**: Draft
**Date**: 2026-12-21
**Author**: mario
**Issue**: #347 (partial)

> **Scope**: #347의 다섯 동사 가운데 데이터 원천이 같은 `도움말`·`?`(원본 `help`, `command4.c:118-203`)와 `환영`(원본 `welcome`, `command4.c:212-225`)만 옮긴다. 원본 도움말 디렉터리(`legacy/muhan/help/`)를 의존성 없는 변환기(`packages/port`)로 UTF-8 자원 `data/help/help.json`에 옮기고, 서버가 그 자원에서 문서 한 편을 골라 줄 배열로 돌려준다. 와이어는 기존 `info:query`에 `action:'help'`·`'welcome'`을, `info:result`에 같은 이름의 결과 둘을 더한다. 명령 주제는 클라이언트가 기존 동사 표로 고른 handler 이름을 함께 보내고, 서버가 handler→원본 명령 번호 표로 문서를 고른다. composer(여러 줄 입력 상태기계)는 쓰지 않는다. `PROTOCOL_VERSION`은 브랜치 merge-base의 develop 값 + 1이다. `사용자정보`(pfinger)·`투표`(vote)·`대화`(talk)는 데이터·저장 계층 성격이 달라 후속 토픽으로 뗀다(§1.3). 토픽 이름은 `help-welcome-commands`를 제안한다.

## 1. Overview

### 1.1 Background

**동사는 클라이언트 동사 표에만 있다.** `packages/client/src/commandLine/oracleVerbTable.ts`에 `도움말`·`?`→`help`(:99-100), `대화`→`talk`(:154), `환영`→`welcome`(:164), `투표`→`vote`(:185), `사용자정보`→`pfinger`(:186)가 있고 `packages/client/src/commandLine/interpretCommandLine.ts` `HANDLERS`에는 다섯 handler가 없어 passthrough(`debug:echo`)로 간다. `docs/specs/command-line-verbs.md` §남는 passthrough 동사가 다섯을 #347에 배정했다.

원본은 `legacy/muhan/src/`(EUC-KR, `iconv -f euc-kr -t utf-8 -c <file>`로 읽는다)이고, 경로 상수는 `mtype.h:45-47`의 `PLAYERPATH "../player"`·`DOCPATH "../help"`·`POSTPATH "../post"`다.

#### 1.1.1 다섯 동사의 원본과 데이터 원천

| 동사 (cmdlist, `global.c`) | 원본 | 데이터 원천 | 저장소에 있는가 | 포트 변환 |
|---|---|---|---|---|
| `도움말`·`?` (:272-273, cmdno 14) | `help`, `command4.c:118-203` | `DOCPATH/helpfile`·`spellfile`·`policy`·`help.<cmdno>`·`spell.<splno>` | 있다 — `legacy/muhan/help/`에 `help.N` 145개, `spell.N` 53개, `helpfile`·`spellfile`·`policy` | 없음 |
| `환영` (:337, cmdno 61) | `welcome`, `command4.c:212-225` | `DOCPATH/welcome` | 있다(121줄) | 없음 |
| `사용자정보` (:364, cmdno 80) | `pfinger`, `command11.c:394-468` | 접속자 목록(`find_who`), 비접속 플레이어 파일(`load_ply`, `PLAYERPATH/<첫글자>/<이름>`의 `stat` ctime), 우편 파일(`POSTPATH/<이름>`의 atime·ctime) | 플레이어·우편 파일은 없다(`player/`·`post/`에는 README·`DM_pad`뿐) | 캐릭터는 MongoDB `characters`, 우편은 `mails`(sentAt만, 읽음 시각 없음). 벽시계 마지막 접속 시각 필드 없음(`lastSeenTick`은 월드 틱) |
| `투표` (:363, cmdno 79) | `vote`·`vote_cmnd`, `command11.c:184-389` | 안건 `POSTPATH/ISSUE`(첫 줄 `<항목 수> <직업>`, 이후 항목 줄), 표 `PLAYERPATH/vote/<이름>_v` | 안건 파일 없음. 투표소(RELECT 34) 방은 1999 `투표소` 하나 | 없음. 나이 판정이 누적 접속 시간(`lasttime[LT_HOURS]`)을 쓰는데 포트에 필드 없음 |
| `대화` (:327, cmdno 56) | `talk`·`talk_action`, `command8.c:798-990` | 몬스터 `talk` 한 줄(구조체 필드), 키워드 대화 파일(`load_crt_tlk`, `objmon/talk/<이름>-<레벨>`) | 한 줄 `talk`는 `data/world/creatures.json`에 이미 변환됨. 키워드 파일 91개는 미변환(30개는 한글 없는 Mordor 영문 잔재) | 키워드 파일 미변환. `talk_action`이 cmdlist 명령(감정표현·공격·주문)을 몬스터 이름으로 실행 |

#### 1.1.2 원본 `help` (`command4.c:118-203`)

| # | 원본 줄 | 조건 | 출력 |
|---|---|---|---|
| H1 | :129-133 | 인자 없음(`cmnd->num < 2`) | `view_file(DOCPATH/helpfile)` |
| H2 | :134-138 | 인자 `strcmp` `"주술"` | `view_file(DOCPATH/spellfile)` |
| H3 | :140-144 | 인자 `strcmp` `"정책"` | `view_file(DOCPATH/policy)` |
| H4 | :146-160 | cmdlist를 순서대로 돌며 완전 일치(`strcmp`)면 그 항목에서 멈추고, 아니면 `str_compare`(접두) 일치 항목 가운데 `match_deep`이 더 작은 것을 고른다 | `num` = 고른 항목 |
| H5 | :162-165 | cmdlist 일치가 있음 | `view_file(DOCPATH/help.<cmdlist[num].cmdno>)` |
| H6 | :167-170 | `match > 1` | `"명령을 잘 모르겠네요."` — **도달 불가**(`match`는 1로만 대입된다) |
| H7 | :172-187 | spllist를 같은 규칙으로 돈다 | `num` = 고른 주술 |
| H8 | :189-192 | 주술 일치도 없음 | `"그 명령어에 대한 도움말은 없습니다."`(줄바꿈 없음) |
| H9 | :193-198 | 주술 모호 거부 | 주석 처리됨 |
| H10 | :200-202 | 그 밖 | `view_file(DOCPATH/spell.<spllist[num].splno>)` |

- `str_compare(str1, str2)`(`command1.c:838-850`)는 `str1`이 `str2`의 접두면 `str1`의 길이를, 아니면 0을 돌려준다. 접두 일치마다 값이 늘 입력 길이와 같아 `match_deep > current_deep`는 참이 되지 않는다. 그래서 H4는 **완전 일치가 있으면 그 항목, 없으면 표 순서의 첫 접두 일치**다. 이것은 동사 해석 `resolveVerbEntry`(`packages/client/src/commandLine/resolveVerb.ts`)와 같은 규칙이다.
- 주술 쪽(H7)도 같은 규칙이고, spllist 순서(`global.c:576-631`)는 주술 번호 순서(`mtype.h:233-289`)와 같다. 시전용 `matchSpellName`(`packages/shared/src/naming/matchSpellName.ts`)은 접두가 둘 이상이면 모호로 거부해 규칙이 다르다.
- 실명·은신·방 검사가 없다. 인자의 서수(`val[1]`)는 읽지 않는다.
- 명령 일치가 주술보다 먼저다 — `추적`은 명령(cmdno 21)이라 주술 `spell.20`에 닿지 않는다.

#### 1.1.3 원본 `welcome` (`command4.c:212-225`)과 `view_file` (`misc.c:332-446`)

- `welcome`은 인자를 읽지 않고 `view_file(DOCPATH/welcome)`만 부른다.
- `view_file`은 파일을 줄 단위로 `print("%s\n")`하고(:351-374), 19줄을 넘기면 `"\n[엔터]를 누르세요. 그만보시려면 [.]을 치세요: "`(:377)로 멈춘 뒤 엔터마다 다음 19줄을, `.`이면 `"중단합니다."`(:393)를 낸다. 파일을 열지 못하면 `"화일을 읽을 수 없습니다."`(:347)다.

#### 1.1.4 도움말 자원 현황 (`legacy/muhan/help/`)

| 항목 | 값 |
|---|---|
| 도달 가능 문서 | `welcome`(121줄)·`helpfile`(34)·`spellfile`(34)·`policy`(67)·`help.N` 145개·`spell.N` 53개, 합계 2,117줄, EUC-KR 43,659바이트(UTF-8 약 60KB). 가장 긴 문서 `help.120` 147줄, 가장 긴 줄 78바이트 |
| 문서가 없는 cmdno | 13(`무장`)·31(`열어`)·78(`암호`)·93(`글삭제`)·129(`*broad`·`*방송`)·147(`*사용자저장`)·152(`초대`)·153(`기억`·`대답`·`/`)·154(`상태`)·−2(`눌러`·`밀어`) → 원본은 `"화일을 읽을 수 없습니다."` |
| 문서가 없는 주술 | 20(`추적`, 명령이 먼저라 도달 불가)·47(`백치술`)·54(`봉합구`) |
| 고아 문서 | 없음 — `help.N` 145개 모두 cmdlist 번호에 대응한다 |
| 형식 | 107개 파일에 탭, `help.137`·`138`·`139`·`143`에 CR, ANSI 제어 문자·사용자 정의 영역(0xC9xx) 글자 없음, 모든 파일이 줄바꿈으로 끝남 |
| DM 문서 | `help.143`은 DM 명령 `*도움말`·`*dmhelp`(cmdno 143)의 문서다. 원본은 플레이어도 `*도움말 도움말`로 열람한다 |
| 범위 밖 파일 | `dmhelp`·`dm_helpfile`·`dm_helpf`(DM 도움말 `dm_help`), `*flags`·`otypes` 등 개발 참고 문서, `welcome.sav`·`welcome.save`·`helpfile.old`·`help109.bak` |

#### 1.1.5 포트 현황 (develop 2812e34a, `PROTOCOL_VERSION` 58)

| 항목 | 현재 |
|---|---|
| 정보 명령 와이어 | `info:query` action 판별 유니온(`packages/shared/src/protocol/commands.ts:406-443`) — compare·appraise·status·look·time·who·whois·health·info. 마지막 variant는 `info`(:438-442) |
| 정보 결과 | `infoResultEventSchema`(`packages/shared/src/protocol/infoEvents.ts:189-199`) — 마지막 항목 `infoSheetResultSchema`. `info:result`는 이미 `MULTILINE_EVENT_TYPES`(`packages/client/src/components/EventLog.tsx:40`, pre-wrap)·`CLEARS_TRANSIENT_ERROR`·`COMBAT_LOG_TYPES`에 등록되어 있다 |
| 서버 분기 | `packages/server/src/ws/handlers/infoCommand.ts` `createInfoHandler`의 `switch (command.action)` — 마지막 `case 'info'`. 라이브·방 해석(`resolveLiveScope`) 뒤 분기 |
| 정적 자원 | 월드 데이터만 있다 — `data/world/*.json`(변환기 `packages/port/convertWorld.js`, 로더 `packages/shared/src/worldLoader.ts`가 저장소 루트 기준으로 해석). 도움말 자원·로더는 없다 |
| 주술 카탈로그 | `packages/shared/src/magic/catalog.ts` `SPELL_CATALOG`(56개, spellNo 순 = spllist 순, `koreanName`) |
| 동사 해석 | 클라이언트 `ORACLE_VERB_TABLE`(345항목, 서로 다른 handler 175개 — `special` 포함)과 `resolveVerbEntry`. 서버에는 동사 표가 없다 |
| 표시 위임 | `packages/client/src/components/describeInfoEvent.ts` — action별 분기, 마지막은 `describeWhois` |
| 누구·사용자검색 응답 | `info:result{action:'who', layout, players[]}`·`{action:'whois', name, gender, level, class, race}` — 값만 싣고 클라이언트가 원본 열 배치로 그린다(info-commands W7) |

### 1.2 Purpose

입력란 `도움말`·`<주제> 도움말`·`환영`이 원본 도움말 문서를 원문 그대로(탭·줄 배치 포함) 이벤트 로그 한 행에 보여 주게 한다. 원본의 주제 해석(명령 → 주술 → 없음)과 거부 문구를 지킨다.

### 1.3 결합 근거와 분할 (Mergeable Unit Check)

#347의 다섯 동사는 데이터 원천과 저장 계층이 서로 다르다. 각각 따로 배포·되돌림이 가능한 목표 넷이므로(3개 이상) 나눈다.

| 토픽 | 동사 | 성격 | 선행 결정 |
|---|---|---|---|
| **1. help-welcome-commands (이 스펙)** | `도움말`·`?`·`환영` | 정적 문서 자원 변환 + 조회. 상태 변경·영속·composer 없음 | 없음 |
| 2. 사용자정보 (후속) | `사용자정보` | 비접속 캐릭터 조회(비동기 저장소)와 우편 최근 도착 시각 조회(`docs/specs/mail.md`가 이 토픽에 예약) | 벽시계 마지막 접속 시각 필드 신설 여부, 읽음 시각이 없는 우편의 "읽지 않은/새 편지" 갈래, 자살신청(SUICD) 대응 |
| 3. 투표 (후속) | `투표` | MongoDB 안건·표 문서, 여러 단계 입력(PREADI) 상태기계 | 안건 작성 경로(원본 데이터에 안건이 없다), 나이 판정의 누적 접속 시간 출처, 입력 상태기계를 composer 갈래로 둘지 |
| 4. 대화 (후속) | `대화` | 몬스터 키워드 대화 파일 변환 + `talk_action`의 명령 실행 | 영문 잔재 30개 처리, 서버 쪽 명령 실행 경로, MTALKS·MTLKAG |

투표가 composer 갈래를 쓰게 되면 `packages/client/src/commandLine/composer.ts`에서 smithy-forge-commands(#345)가 쓰는 자리(갈래 표의 `board` 행 바로 뒤)를 피해 다른 자리에 행을 두고, 한 줄 유니온 `ComposerState`·`ComposerStartType`의 충돌은 나중에 병합하는 쪽이 양쪽 항목을 모두 보존해 해소한다. 이 토픽은 composer를 건드리지 않는다.

이 토픽 안의 목표 넷(자원 변환 G1·와이어 G2·서버 G3·클라이언트 G4)은 한 의존 사슬이다. 자원 없이 서버가 돌려줄 문서가 없고, 서버 없이 클라이언트가 보낼 곳이 없으며, 클라이언트 없이 입력란이 passthrough로 남는다. `환영`은 `도움말`과 자원·결과 형태·변환기를 모두 공유해, 떼면 같은 파일을 두 번 바꾸고 번호를 두 번 올린다.

| 기준 | 판정 |
|---|---|
| 독립 배포 | 이 토픽만 병합해도 동작한다(새 action·새 동사 행·새 자원, 기존 정보 명령 동작 불변) |
| 독립 되돌림 | 되돌리면 `도움말`·`환영`이 다시 passthrough가 되고 다른 기능은 영향이 없다 |
| 다른 PR과 독립 | search-track-skills(#344 일부, 리뷰 중)·smithy-forge-commands(#345, 스펙 작성 중)와 공유 파일 자리가 겹치지 않는다(§3.7). 번호만 병합 순서로 갈린다(D11) |

## 2. Goals

- **G1 자원 변환**: 새 변환기 `packages/port/convertHelp.js`가 `legacy/muhan/help/`의 도달 가능 문서(§1.1.4)를 EUC-KR→UTF-8로 옮겨 `data/help/help.json`을 쓴다. 생성물을 커밋하고, 다시 만든 결과가 커밋된 파일과 같은지 테스트로 지킨다.
- **G2 와이어**: `info:query`에 `{action:'help', topic, handler, id?}`·`{action:'welcome', id?}`(strict)를, `info:result`에 `action:'help'`·`'welcome'` 결과(`lines: string[]`)를 새 파일 `packages/shared/src/protocol/helpDocs.ts`에 둔다. 같은 파일에 handler→원본 cmdno 표 `HELP_COMMAND_NO`를 둔다. `PROTOCOL_VERSION`을 merge-base + 1로 올린다.
- **G3 서버**: §3.4 순서로 문서를 골라 결과 1건을 돌려주고, 문서가 없거나 주제가 맞지 않으면 원문으로 거부한다.
- **G4 클라이언트**: `HANDLERS`에 `help`·`welcome`을 더한다. 도움말은 첫 인자를 주제로 보내며 기존 동사 해석으로 고른 handler를 함께 싣는다. 결과는 줄을 `\n`으로 이은 한 로그 행이다.
- **검증 가능 완료 기준**: 원본 줄 번호를 단 판정 대조 표 테스트가 §1.1.2 H1-H5·H7·H8·H10과 `misc.c:347`을 모두 덮고, 문서 없는 cmdno·주술 전부와 완전 일치·첫 접두 일치 경계 테스트가 통과하며, 클라이언트 교차 검사 테스트에서 `ORACLE_VERB_TABLE`의 handler 집합과 `HELP_COMMAND_NO`의 키 집합이 같고, 입력란 property 테스트에서 `도움말`·`환영` 줄이 `clientCommandSchema`를 통과하는 프레임만 만들며(`bad_payload` 없음), 서버 property 테스트에서 임의 topic·handler의 응답이 `serverEventSchema`를 통과하는 결과이거나 원문 거부이고, 실소켓 통합 테스트 1개가 목차·명령 문서·주술 문서·거부·환영을 확인하며, 동결 파일 diff가 0이다.

## 3. Architecture

### 3.1 구성 요소

| 구성 요소 | 위치 | 변경 |
|---|---|---|
| 자원 변환기 | 새 `packages/port/convertHelp.js`(< 150, CommonJS·의존성 없음) | `node packages/port/convertHelp.js [helpDir] [outFile]`, 기본 `legacy/muhan/help` → `data/help/help.json` |
| 변환기 테스트 | 새 `packages/port/convertHelp.test.js`(< 250, `node:test`) | 개수·CR 제거·탭 보존·U+FFFD 없음·결정성·커밋본 일치 |
| 도움말 자원 | 새 `data/help/help.json`(생성물, 줄 상한 제외 — `data/world` 선례) | §3.2 형식 |
| 와이어 스키마·번호 표 | 새 `packages/shared/src/protocol/helpDocs.ts`(< 250 — `HELP_COMMAND_NO` 175항목이 키당 1줄) | `HELP_COMMAND_NO`(175항목), `HELP_LINES_MAX`·`HELP_LINE_LENGTH_MAX`, `helpResultSchema`·`welcomeResultSchema` |
| 명령 variant 둘 | `packages/shared/src/protocol/commands.ts` | `info:query` 유니온의 `info` variant 바로 뒤에 주석 2줄 + strict variant 둘. 새 import 없음(상한은 기존 `COMMAND_TARGET_MAX`) |
| 결과 유니온 등록 | `packages/shared/src/protocol/infoEvents.ts` | import 1줄(`appraiseEvents.js` import 바로 뒤), 머리말 1줄, `infoSheetResultSchema,` 바로 뒤 두 줄 |
| 배럴 노출 | `packages/shared/src/protocol/index.ts` | `} from '../naming/characterLabels.js'` 바로 뒤에 export 2줄 |
| `PROTOCOL_VERSION` | `packages/shared/src/protocol/version.ts` | merge-base + 1, 이력 주석 |
| 자원 로더 | 새 `packages/server/src/help/helpCorpus.ts`(< 100) | zod 경계 스키마, `loadHelpCorpus(path?)`, 지연 1회 로드 `defaultHelpCorpus()` |
| 판정 순수 함수 | 새 `packages/server/src/help/helpLookup.ts`(< 150) | `HELP_MESSAGES`, `matchHelpSpell(topic)`, `resolveHelpDoc(corpus, topic, handler)` |
| 핸들러 | 새 `packages/server/src/ws/handlers/infoHelp.ts`(< 80) | `runHelp`·`runWelcome` — 결과·거부 조립, 로더 실패는 `error{internal}` |
| 분기 연결 | `packages/server/src/ws/handlers/infoCommand.ts` | import 1줄(`runWho` import 바로 뒤), `case 'info':` 바로 뒤 `case` 둘, 머리말 단계 2줄 |
| 입력란 | 새 `packages/client/src/commandLine/interpretHelpCommand.ts`(< 60) | `interpretHelpCommand(handler, parsed)` |
| 핸들러 표 | `packages/client/src/commandLine/interpretCommandLine.ts` | import 1줄(`interpretInfoCommand` import 바로 뒤), `['info', …]` 행 바로 뒤 2행 |
| 표시 | `packages/client/src/components/describeInfoEvent.ts` | 머리말 1줄, `health` 분기 앞에 `help`·`welcome` 분기 1줄(`event.lines.join('\n')`) |

새 서버 deps는 없다 — `InfoHandlerDeps`·`assembleInfoDeps`·조립 모듈은 그대로다(D13).

### 3.2 자원 형식 (`data/help/help.json`)

```jsonc
{
  "generatedFrom": "legacy/muhan/help",
  "encoding": "EUC-KR→UTF-8",
  "welcome":  ["무한대전", "", ...],          // welcome
  "index":    [" 명령어 도움말:", ...],         // helpfile
  "spells":   [...],                            // spellfile
  "policy":   [...],                            // policy
  "commands": { "1": [...], "2": [...], ... },  // help.<cmdno> 145개, 키는 10진 문자열
  "spellDocs": { "0": [...], ... }              // spell.<splno> 53개
}
```

- 변환: 파일 바이트를 `new TextDecoder('euc-kr', { fatal: true })`로 디코드한다(`templates.js`·`parseRoom.js`와 같은 디코더, 실패 시 변환을 멈춘다). `\r`을 모두 지우고 `\n`으로 나눈 뒤 마지막 빈 조각 하나를 버린다. 탭·줄 끝 공백·빈 줄은 그대로 둔다. 내용은 고치지 않는다.
- 대상: `welcome`·`helpfile`·`spellfile`·`policy`와 `^help\.[0-9]+$`·`^spell\.[0-9]+$`에 맞는 파일만. 다른 파일(§1.1.4 범위 밖)은 읽지 않는다.
- 출력은 키 순서를 고정한 `JSON.stringify(value, null, 2)` + 줄바꿈이다(문서 키는 숫자 오름차순). 같은 입력이면 같은 바이트다.

### 3.3 와이어 계약 (프로토콜 merge-base + 1)

```ts
// protocol/commands.ts — info:query 유니온, info variant 바로 뒤
// 도움말(원본 help, command4.c:118)·환영(welcome, command4.c:212) — help는 첫 인자(topic, 빈 문자열 = 인자 없음)와
// 클라이언트 동사 표가 topic으로 고른 handler 이름(없으면 null)을 싣는다. 문서 선택은 서버가 한다(helpDocs.ts).
z.strictObject({
  type: z.literal('info:query'),
  action: z.literal('help'),
  topic: z.string().max(COMMAND_TARGET_MAX),
  handler: z.string().min(1).max(COMMAND_TARGET_MAX).nullable(),
  id: z.string().optional(),
}),
z.strictObject({ type: z.literal('info:query'), action: z.literal('welcome'), id: z.string().optional() }),

// protocol/helpDocs.ts
export const HELP_LINES_MAX = 200        // 가장 긴 문서 147줄
export const HELP_LINE_LENGTH_MAX = 200  // 가장 긴 줄 78자
const helpLinesSchema = z.array(z.string().max(HELP_LINE_LENGTH_MAX)).max(HELP_LINES_MAX)
export const helpResultSchema = z.strictObject({
  type: z.literal('info:result'), action: z.literal('help'), lines: helpLinesSchema,
})
export const welcomeResultSchema = z.strictObject({
  type: z.literal('info:result'), action: z.literal('welcome'), lines: helpLinesSchema,
})
/** 원본 cmdlist(global.c:203-557)의 handler → cmdno. 클라이언트 ORACLE_VERB_TABLE의 handler 175개와 같은 키 집합. */
export const HELP_COMMAND_NO: Readonly<Record<string, number>> = { move: 1, say: 4, /* … */ help: 14, welcome: 61, special: -2 }
```

- 결과는 본인에게 핸들러 반환으로 1건이고 상관 키·관찰 통지가 없다(원본도 다른 사람에게 알리지 않는다).
- 거부는 `error{rule_rejected, 원문, correlationId: id}`, 라이브·방 해석 실패와 자원 로드 실패는 `error{internal}`이다.
- `topic`이 빈 문자열이면 서버는 `handler`를 읽지 않는다.
- 하위 비호환: 판별 유니온 action 추가로 구버전이 거부한다. 버전을 올려 핸드셰이크에서 막는다.

### 3.4 서버 판정 (`resolveHelpDoc`)

`createInfoHandler`의 기존 단계(시각 1회 → `resolveLiveScope`)를 지난 뒤 `case 'help'`·`'welcome'`이 `infoHelp.ts`로 위임한다. 상태를 바꾸지 않는다(마킹·rng·송신 없음). 실명 검사가 없다(원본과 같음).

| 순서 | 조건 | 결과 | 원본 위치 |
|---|---|---|---|
| 1 | `topic === ''` | `lines` = `index` | c4:129-133 |
| 2 | `topic === '주술'` | `spells` | c4:134-138 |
| 3 | `topic === '정책'` | `policy` | c4:140-144 |
| 4 | `handler !== null` | `Object.hasOwn(HELP_COMMAND_NO, handler)`이면 `commands[cmdno]`, 키나 문서가 없으면 거부 "화일을 읽을 수 없습니다." | c4:146-165, misc.c:345-348 |
| 5 | `matchHelpSpell(topic)`이 주술을 고름 | `spellDocs[spellNo]`, 없으면 거부 "화일을 읽을 수 없습니다." | c4:172-187·200-202 |
| 6 | 그 밖 | 거부 "그 명령어에 대한 도움말은 없습니다." | c4:189-192 |

- `matchHelpSpell`: `SPELL_CATALOG`을 순서대로 돌며 `koreanName === topic`이면 그 주술, 아니면 `koreanName.startsWith(topic)`인 첫 주술(`topic` 빈 문자열은 순서 1에서 끝난다). 모호 거부가 없다(H9 주석 처리).
- 환영: 늘 `{action:'welcome', lines: welcome}`이다(c4:221-224).
- 거부 원문은 `helpLookup.ts`의 `HELP_MESSAGES`에 둔다(`info/messages.ts`는 병행 토픽 충돌 지점이라 쓰지 않는다, info-commands L-P6·H-D9 선례).

### 3.5 입력란 해석 (`interpretHelpCommand`)

| 입력 | 프레임 | 근거 |
|---|---|---|
| `도움말`·`3 도움말`(인자 없음) | `{type:'info:query', action:'help', topic:'', handler:null}` | c4:129. 동사 값은 읽지 않는다 |
| `<단어>[ 서수] … 도움말` | `topic` = 첫 인자 단어를 `truncateTarget`으로 자른 값, `handler` = `resolveVerbEntry(topic)?.handler ?? null` | c4:146. 서수·둘째 이후 인자는 버린다 |
| `? 도움말` | `{topic:'?', handler:'help'}` → 서버가 `help.14` | cmdlist `?` 완전 일치 |
| `환영`·`<인자> 환영` | `{type:'info:query', action:'welcome'}` | c4:212. 인자를 읽지 않는다 |

- 로컬 거부가 없다 — 와이어가 받지 못하는 형태가 없다(`topic`은 32자로 자르고, `handler`는 동사 표 값이다).
- `?`로 끝나는 줄은 토크나이저가 말하기로 본다(`command1.c:517`과 같다). 그래서 `?`만 친 줄은 도움말이 아니라 말이다. 원본에서도 동사 `?`는 입력으로 닿지 않고 도움말 주제로만 쓰인다.

### 3.6 표시

- `describeInfoEvent`가 `help`·`welcome` 결과를 `event.lines.join('\n')` 한 행으로 그린다. `info:result`는 이미 pre-wrap 행이라 탭·줄 끝 공백·빈 줄이 보존된다. 탭 폭은 브라우저 기본 `tab-size` 8로, 원본 터미널 탭 정지와 같다.
- 페이지 넘김 프롬프트와 `.` 중단 경로가 없다(D9). 결과 1건 = 로그 한 행이다.

### 3.7 파일 상한·병행 토픽

**새 파일**(테스트 포함 모두 400줄 미만, 생성물 `data/help/help.json` 제외): §3.1의 새 파일과 다음 테스트 — `packages/shared/src/protocol/helpDocs.test.ts`(< 200), `packages/server/src/help/helpCorpus.test.ts`(< 150), `packages/server/src/help/helpLookup.test.ts`(< 350), `packages/server/src/help/helpLookup.property.test.ts`(< 150), `packages/server/src/ws/handlers/infoCommand.help.test.ts`(< 200), `packages/server/src/ws/infoHelpLiveWorld.integration.test.ts`(< 250), `packages/client/src/commandLine/interpretHelpCommand.test.ts`(< 200), `packages/client/src/commandLine/interpretCommandLine.help.property.test.ts`(< 150), `packages/client/src/commandLine/helpCommandNo.crosscheck.test.ts`(< 80), `packages/client/src/components/describeInfoEvent.help.test.ts`(< 100), `docs/specs/help-welcome.md`(< 250).

**기존 파일 상한**(B = merge-base 줄 수, 착수 때 다시 잰다. 아래 B는 develop 2812e34a 값):

| 파일 | B | 상한 |
|---|---|---|
| `packages/shared/src/protocol/commands.ts` | 721 | B + 16 |
| `packages/shared/src/protocol/infoEvents.ts` | 222 | B + 4 |
| `packages/shared/src/protocol/index.ts` | 293 | B + 8 (여러 줄 `export { … } from './helpDocs.js'` 블록) |
| `packages/shared/src/protocol/version.ts` | 59 | B + 4 |
| `packages/shared/src/protocol/version.test.ts` | 13 | B + 0 (값만) |
| `packages/shared/src/protocol/index.test.ts` | 129 | B + 0 (값만) |
| `packages/server/src/ws/handlers/infoCommand.ts` | 148 | B + 8 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 151 | B + 3 |
| `packages/client/src/components/describeInfoEvent.ts` | 100 | B + 3 |
| `docs/specs/info-commands.md` | 396 | B + 5 |
| `docs/specs/transport-protocol.md` | 921 | B + 4 |
| `docs/specs/command-line-verbs.md` | 182 | B + 1 |

**동결 파일**(merge-base 대비 diff 0): `packages/client/src/commandLine/oracleVerbTable.ts`, `resolveVerb.ts`, `tokenizeCommandLine.ts`, `interpretInfoCommand.ts`, `argForms.ts`, `composer.ts`, `packages/client/src/components/EventLog.tsx`, `describeWhoEvent.ts`, `describeStatusSheet.ts`, `packages/client/src/transport/errorLifetime.ts`, `packages/client/src/components/combatLogFilter.ts`, `packages/shared/src/protocol/events.ts`, `packages/shared/src/magic/catalog.ts`, `packages/shared/src/naming/matchSpellName.ts`, `packages/server/src/ws/infoDeps.ts`, `liveWorldWiring.ts`, `commandRegistryDeps.ts`, `router.ts`, `packages/server/src/index.ts`, `packages/server/src/info/messages.ts`, `packages/port/convertWorld.js`, `data/world/**`.

**병행 토픽 자리**:

| 공유 파일 | 이 토픽 | search-track-skills(#344 일부) | smithy-forge-commands(#345) |
|---|---|---|---|
| `commands.ts` | `info:query` 유니온 끝(`info` variant 뒤). import 줄은 건드리지 않음 | import `goCommandSchema` 줄 뒤, variant `world:hide` 뒤 | import `goCommandSchema` 줄 뒤, 항목은 incinerate 항목 바로 뒤 |
| `infoEvents.ts` | import `appraiseEvents.js` 뒤, 유니온 `infoSheetResultSchema` 뒤 | 건드리지 않음 | 건드리지 않음(예상) |
| `events.ts`·`errorLifetime.ts`·`combatLogFilter.ts` | 건드리지 않음(새 이벤트 type 없음) | `world:hide*` 뒤 | incinerate 항목 바로 뒤 |
| `index.ts` | `../naming/characterLabels.js` export 뒤(incinerate·appraise export 블록과 떨어진 자리) | `fallEvents.js` export 뒤 | incinerate export 바로 뒤 |
| `interpretCommandLine.ts` | import `interpretInfoCommand` 뒤, `['info', …]` 행 뒤 | import `interpretTurnCooldownSkillCommand` 뒤, `['hide', …]` 행 뒤 | incinerate(`['burn', …]`) 근처 |
| `composer.ts` | 건드리지 않음 | 건드리지 않음 | `ComposerState`·`ComposerStartType` 한 줄 유니온, 갈래 표 `board` 행 바로 뒤 |
| `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md` | 번호 | 번호 | 번호 — 나중에 병합하는 쪽이 develop + 1로 다시 매긴다(D11) |

버전 숫자는 `version.ts`·버전 테스트·`transport-protocol.md`에만 쓴다. 다른 문서·코드 주석에 버전 숫자를 적지 않는다.

### 3.8 원본과의 알려진 차이

| 차이 | 원본 | 포트 | 근거 |
|---|---|---|---|
| 페이지 넘김 | 19줄마다 엔터 대기, `.` 중단(misc.c:362-395) | 한 행에 전부 | D9 |
| 거부 표시 | 일반 출력 | `error{rule_rejected}` 배너 | 기존 정보 명령 관례(info-commands P7) |
| 접두 비교 단위 | EUC-KR 2바이트 쌍(`str_compare`) | 코드 포인트(`resolveVerbEntry`) — ASCII 뒤 한글이 오는 DM 항목(`*순간이동` 등)에서만 갈린다 | command-line-verbs의 기존 차이를 그대로 물려받는다 |
| 인자 절단 | 조각 24바이트(`command1.c:539`) | `truncateTarget` 32자 | 표의 가장 긴 동사·주술이 5글자라 결과가 같다 |
| CR | `help.137`·`138`·`139`·`143`의 CR을 그대로 보냄 | 변환 때 제거 | 웹 표시에서 의미가 없다 |

### 3.9 테스트 전략

- **원본 대조 표**(`helpLookup.test.ts`): 행마다 `// command4.c:<줄>`·`// misc.c:347` 주석. H1 목차, H2 `주술`, H3 `정책`, H4 완전 일치가 앞선 접두를 이김(`수련` → `train` 46, 표에서 앞선 `수련장`(move 1)보다 우선), 첫 접두(`수` → `수련장` → `help.1`), H5 문서 있음(`말` → `say` 4), 문서 없는 cmdno 전부(13·31·78·93·129·147·152·153·154·−2) → "화일을 읽을 수 없습니다.", 알 수 없는 handler·`__proto__`·`constructor` → 같은 문구(`hasOwn` 가드), H7 주술 완전 일치(`회복` → `spell.0`)·첫 접두, 문서 없는 주술 47·54, 명령 우선(`추적` → `help.21`), H8 일치 없음. `주술`·`정책`이 handler보다 먼저인지(`handler`를 임의 값으로 주어도 결과 불변).
- **자원**(`convertHelp.test.js`): 문서 수 145·53·4, 줄 수(`welcome` 121·`help.120` 147), CR 제거, 탭 보존, U+FFFD 없음, 모든 줄 ≤ `HELP_LINE_LENGTH_MAX`·문서 ≤ `HELP_LINES_MAX`, 두 번 변환한 바이트 동일, 다시 만든 결과 = 커밋된 `data/help/help.json`. `helpCorpus.test.ts`는 커밋본이 서버 경계 스키마를 통과하는지 본다.
- **교차 검사**(`helpCommandNo.crosscheck.test.ts`): `new Set(ORACLE_VERB_TABLE.map(e => e.handler))`와 `HELP_COMMAND_NO`의 키 집합이 같다. 대표 값(help 14·welcome 61·talk 56·vote 79·pfinger 80·family_talk 148·special −2)은 `helpDocs.test.ts`가 원본 줄 주석과 함께 고정한다.
- **property**: 클라이언트 — 임의 단어·서수 조합의 `… 도움말`·`… 환영` 줄이 `clientCommandSchema`를 통과하는 프레임만 만든다(`bad_payload` 없음). 서버 — 임의 `topic`(≤ 32자)·`handler`(null 또는 ≤ 32자)의 응답이 `serverEventSchema`를 통과하는 결과이거나 `HELP_MESSAGES` 두 문구 가운데 하나인 `rule_rejected`다.
- **핸들러**(`infoCommand.help.test.ts`): 결과에 상관 키가 없고 거부가 `id`를 반향하며, 라이브 없음 → `error{internal}`, 로더 실패 seam → `error{internal}`.
- **실소켓 통합**(`infoHelpLiveWorld.integration.test.ts`): 실제 소켓으로 진입한 뒤 목차·`말` 문서·`회복` 문서·없는 주제(거부)·환영 프레임을 보내 결과·거부를 확인한다.
- **표시**(`describeInfoEvent.help.test.ts`): 탭·줄 끝 공백·빈 줄을 보존한 `\n` 연결.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 범위 분할 | #347을 넷으로 나누고 이 토픽은 `도움말`·`?`·`환영`만 | 다섯 동사의 데이터 원천이 정적 문서·비동기 캐릭터 조회·안건 문서·대화 파일로 다르고 각각 따로 배포된다(§1.3). 도움말·환영은 선행 결정이 없고 composer를 쓰지 않는다 |
| D2 와이어 | `info:query` action `help`·`welcome`과 `info:result` 결과 둘 | info-commands D3 확장 규칙. `info:result`가 이미 pre-wrap·오류 해제·전투 로그 표에 있어 새 이벤트 type과 클라이언트 표 갱신이 필요 없다 |
| D3 문서 본문 위치 | 서버가 고른 문서의 줄 배열을 싣는다. 클라이언트 번들에 넣지 않는다 | 문서 본문은 문구 틀이 아니라 데이터다(봐 결과의 `description` 선례). 약 60KB를 클라이언트 번들에 넣지 않고 서버가 한 번 읽어 쓴다. 값만 싣는 W7은 문구 틀을 클라이언트가 가진다는 원칙이고 원문 문서에는 해당하지 않는다 |
| D4 자원 변환 | `packages/port/convertHelp.js` → `data/help/help.json`, 생성물 커밋, 다시 만든 결과와 커밋본 일치 테스트 | 월드 데이터 변환(`convertWorld.js` → `data/world`)과 같은 경로. 런타임에 EUC-KR 원본을 읽지 않는다 |
| D5 명령 주제 해석 | 클라이언트가 `resolveVerbEntry(topic)`로 고른 handler 이름을 싣고, 서버가 `HELP_COMMAND_NO`로 번호와 문서를 고른다 | 동사 표와 해석은 클라이언트가 단일 소유자이고 help의 명령 일치 규칙(§1.1.2)이 `resolveVerbEntry`와 같다. 서버 사본(345항목 중복)이나 표의 shared 이전(376줄 파일 이동)은 이 토픽 범위에 비해 크다 — 서버 쪽 명령 실행이 필요한 대화 토픽에서 다시 본다 |
| D6 번호 표 위치 | `HELP_COMMAND_NO`를 `packages/shared/src/protocol/helpDocs.ts`에 두고 배럴로 노출 | 서버가 판정에 쓰고, 클라이언트 테스트가 동사 표의 handler 집합과 교차 검사할 수 있는 유일한 공통 위치다(패키지 간 상대 import 선례가 없다) |
| D7 handler 신뢰 | `handler`는 문서 선택에만 쓰고, 표에 없거나 프로토타입 키면 "화일을 읽을 수 없습니다."로 거부 | 공개 문서 열람이라 잘못된 값의 영향이 문서 선택뿐이다. 읽기는 `Object.hasOwn` 가드(security.md) |
| D8 주술 주제 해석 | `SPELL_CATALOG` 순서의 완전 일치 우선·첫 접두, `matchSpellName` 재사용 안 함 | help의 주술 갈래는 모호 거부가 주석 처리되어 있다(c4:193-198). 시전 매처는 접두가 둘 이상이면 거부한다 |
| D9 페이지 넘김 | 결과 1건을 로그 한 행으로, 프롬프트와 `.` 중단 없음 | 정보(info-commands H-D4) 선례. 웹 로그는 스크롤되고 엔터 대기 상태를 만들지 않는다 |
| D10 원문 보존 | 탭·줄 끝 공백·빈 줄을 보존하고 CR만 지운다. 내용(오래된 안내, 포트에 없는 명령 설명 포함)을 고치지 않고, DM 문서 `help.143`도 원본처럼 열람된다 | 원문 이식 원칙. 문서에 비밀 값이 없고 DM 명령은 포트에 없다 |
| D11 프로토콜 번호 | `PROTOCOL_VERSION` = merge-base의 develop 값 + 1. develop이 앞서면 develop + 1로 다시 매긴다 | 병행 토픽(search-track-skills·smithy-forge-commands)과의 기존 재번호 규칙 |
| D12 기준 문서 | 새 `docs/specs/help-welcome.md`가 판정·자원·와이어 상세를 소유하고 `info-commands.md`에는 개요·와이어 요약 줄과 링크만 더한다 | `info-commands.md`가 396줄이고, 감정이 `item-burn-appraise.md`로 소유를 나눈 선례 |
| D13 자원 로드 | `defaultHelpCorpus()`가 첫 요청 때 한 번 읽어 경계 스키마로 검증하고 결과를 보관한다. 실패하면 `error{internal}`로 답하고 로그를 남긴다. `InfoHandlerDeps`·기동 경로는 바꾸지 않는다 | 조립 모듈(`infoDeps.ts`·`commandRegistryDeps.ts`·`index.ts`)은 병행 토픽 충돌 지점이다. 커밋된 자원의 유효성은 테스트가 보장한다 |

## 5. Non-goals

- `사용자정보`(pfinger)·`투표`(vote)·`대화`(talk) — 후속 토픽(§1.3).
- composer 갈래 추가 — 이 토픽은 여러 단계 입력이 없다.
- DM 도움말 `*도움말`·`*dmhelp`(`dm_help`, `dmhelp`·`dm_helpfile`), 접속 때 `news`·`DM_news`·`dialin` 표시(`player.c:221-232`).
- 도움말 본문 편집·현행화(포트 명령과 어긋나는 설명 포함), 목차에 없는 새 문서 작성.
- 도움말 버튼·전용 패널·검색 UI. 입력란만 다룬다.
- `?` 단독 줄을 도움말로 바꾸는 것 — 원본처럼 말하기다.
- 원본 ANSI 색·페이지 넘김.

## 6. Open Questions

없음. 후속 토픽의 선행 결정은 §1.3 표에 적었다.

## 7. Related Documents

- `docs/specs/info-commands.md` — `info:query` action 확장 규칙(D3), 값만 싣는 표시(W7), 페이지 넘김 없음(H-D4)
- `docs/specs/command-line-verbs.md` — 동사 해석 `resolveVerbEntry`, §남는 passthrough 동사의 #347 행
- `docs/specs/transport-protocol.md` — `PROTOCOL_VERSION`과 와이어 계약 목록
- `docs/specs/item-burn-appraise.md` — 정보 action을 별도 기준 문서가 소유하는 선례
- `docs/specs/mail.md` — 사용자정보 편지 줄을 후속으로 예약
- `docs/specs/magic.md` — `SPELL_CATALOG`
- `legacy/muhan/src/command4.c:118-225`, `misc.c:332-446`, `command1.c:505-545·838-850`, `global.c:203-631`
