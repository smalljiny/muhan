# 도움말·환영 — 원본 도움말 문서 열람 (help-welcome)

입력란 `도움말`·`<주제> 도움말`과 `환영`을 원본 `help`(`legacy/muhan/src/command4.c:118-203`)·`welcome`(`command4.c:212-225`)의 판정 순서·문구대로 처리하는 기준 문서(#347 일부). 원본 도움말 디렉터리 `legacy/muhan/help/`를 UTF-8 자원 `data/help/help.json`으로 옮겨 두고, 서버가 그 자원에서 문서 한 편을 골라 줄 배열로 돌려준다. `사용자정보`(pfinger)는 저장 계층이 달라 [`user-finger.md`](user-finger.md)가 다루고, `투표`(vote)는 [`vote-ballot.md`](vote-ballot.md)가, `대화`(talk)는 [`monster-talk.md`](monster-talk.md)가 다룬다(§범위 밖).

## 개요

두 명령 모두 부수효과가 없는 조회다. 성공하면 본인에게 `info:result` 1건을 보내고, 거부하면 `error{rule_rejected, 원문}`으로 답한다. 관찰 통지는 없다(원본도 다른 사람에게 알리지 않는다). 실명·은신·방 검사가 없다.

- 와이어는 기존 `info:query`의 action `help`·`welcome`과 `info:result`의 같은 이름 결과 둘이다(정보 명령 action 확장 규칙, [`info-commands.md`](info-commands.md)).
- 문서 본문은 문구 틀이 아니라 데이터라 서버가 줄 배열로 싣는다. 클라이언트 번들에 넣지 않는다. 문구를 클라이언트가 만드는 정보 명령의 원칙([`info-commands.md`](info-commands.md) W7)에 대한 예외다.
- 명령 주제는 클라이언트가 기존 동사 해석(`resolveVerbEntry`)으로 고른 handler 이름을 함께 보내고, 서버가 handler → 원본 명령 번호 표 `HELP_COMMAND_NO`로 문서를 고른다.

### 모듈

| 파일 | 패키지 | 역할 |
|---|---|---|
| `convertHelp.js`·`convertHelp.test.js` | port | 원본 도움말 디렉터리 → `data/help/help.json` 변환기(CommonJS, 의존성 없음)와 테스트 |
| `data/help/help.json` | (자원) | 변환 생성물. 커밋하며 다시 만든 결과가 커밋본과 같은지 테스트가 지킨다 |
| `protocol/helpDocs.ts` | shared | `HELP_COMMAND_NO`(handler 175개 → cmdno), `HELP_LINES_MAX`·`HELP_LINE_LENGTH_MAX`, `helpResultSchema`·`welcomeResultSchema`. 배럴 노출 |
| `protocol/commands.ts` | shared | `info:query` 유니온의 `info` variant 바로 뒤 help·welcome strict variant |
| `protocol/infoEvents.ts` | shared | `infoResultEventSchema`에 두 결과 등록 |
| `help/helpCorpus.ts` | server | `loadHelpCorpus(path?)`(zod 경계 스키마), 지연 1회 로드 `defaultHelpCorpus()` |
| `help/helpLookup.ts` | server | `HELP_MESSAGES`, `matchHelpSpell(topic)`, `resolveHelpDoc(corpus, topic, handler)` 순수 판정 |
| `ws/handlers/infoHelp.ts` | server | `runHelp`·`runWelcome` — 결과·거부 조립, 자원 로드 실패는 `error{internal}` |
| `ws/handlers/infoCommand.ts` | server | `createInfoHandler` switch의 `case 'info'` 뒤 `case 'help'`·`'welcome'` 위임 |
| `commandLine/interpretHelpCommand.ts` | client | `interpretHelpCommand(handler, parsed)` 입력란 해석. `HANDLERS`의 `['info', …]` 행 뒤 두 행 |
| `components/describeInfoEvent.ts` | client | `help`·`welcome` 결과를 `lines.join('\n')` 한 행으로 그린다 |

새 서버 deps는 없다. `InfoHandlerDeps`·`assembleInfoDeps`·시작 경로와 조립 모듈은 그대로다(D13).

## 자원

### 형식 (`data/help/help.json`)

```jsonc
{
  "generatedFrom": "legacy/muhan/help",
  "encoding": "EUC-KR→UTF-8",
  "welcome":   [...],              // welcome (121줄)
  "index":     [...],              // helpfile — 도움말 목차
  "spells":    [...],              // spellfile — 주술 목차
  "policy":    [...],              // policy
  "commands":  { "1": [...], ... },// help.<cmdno> 145개, 키는 10진 문자열
  "spellDocs": { "0": [...], ... } // spell.<splno> 53개
}
```

### 변환

- 명령: `node packages/port/convertHelp.js [helpDir] [outFile]`. 기본값은 저장소 루트 기준 `legacy/muhan/help` → `data/help/help.json`이다.
- 대상: `welcome`·`helpfile`·`spellfile`·`policy`와 `^help\.[0-9]+$`·`^spell\.[0-9]+$`에 맞는 파일만 읽는다. `dmhelp`·`dm_helpfile`·`welcome.sav`·`help109.bak` 같은 다른 파일은 읽지 않는다. 같은 번호가 둘이면(`help.07`·`help.7`) 변환을 멈춘다.
- 디코드: 파일 바이트를 `new TextDecoder('euc-kr', { fatal: true })`로 디코드한다. 잘못된 바이트가 있으면 변환을 멈춘다.
- 줄: `\r`을 모두 지우고 `\n`으로 나눈 뒤 마지막 빈 조각 하나를 버린다. 탭·줄 끝 공백·빈 줄과 내용(오래된 안내, 포트에 없는 명령 설명, DM 문서 `help.143` 포함)은 고치지 않는다.
- 출력: 키 순서를 고정한 `JSON.stringify(value, null, 2)` + 줄바꿈이고 문서 키는 숫자 오름차순이다. 같은 입력이면 같은 바이트다.

### 로드

- 서버는 런타임에 EUC-KR 원본을 읽지 않는다. `defaultHelpCorpus()`가 첫 도움말·환영 요청 때 `data/help/help.json`을 읽어 경계 스키마로 검증하고, 성공한 결과만 모듈에 보관한다.
- 경계 스키마는 최상위 키 여덟 개만 받고(strict), 문서 키는 10진 숫자 문자열, 줄 배열은 `HELP_LINES_MAX`(200줄)·`HELP_LINE_LENGTH_MAX`(200자) 이하다.
- 기본 경로는 모듈 위치 기준 `../../../../data/help/help.json`이다. `src`·`tsx`·`dist` 실행 모두 같은 깊이라 저장소 루트를 가리킨다.
- 읽기·검증이 실패하면 보관하지 않고 throw하며, 핸들러가 로그 1건을 남기고 `error{internal}`로 답한다. 다음 요청이 다시 읽는다.

## 와이어

프로토콜 버전은 [`transport-protocol.md`](transport-protocol.md)가 기준이다.

```
info:query  { action: 'help', topic: string(max 32), handler: string(1..32) | null, id?: string }   // strict
info:query  { action: 'welcome', id?: string }                                                     // strict
info:result { action: 'help',    lines: string[≤200] (각 ≤200자) }
info:result { action: 'welcome', lines: string[≤200] (각 ≤200자) }
```

- `topic`이 빈 문자열이면 인자 없는 도움말이고, 서버는 `handler`를 읽지 않는다.
- `handler`는 클라이언트 동사 표가 `topic`으로 고른 원본 함수 이름(없으면 `null`)이다. 서버는 문서 선택에만 쓴다.
- 결과는 핸들러 반환 1건이고 상관 키가 없다. 거부는 `error{rule_rejected, 원문}`이고 `id`를 `correlationId`로 반향한다. 라이브·방 해석 실패와 자원 로드 실패는 `error{internal}`이다.
- `HELP_COMMAND_NO`는 원본 cmdlist(`global.c:203-557`)의 handler → cmdno 표다. 키 집합은 클라이언트 `ORACLE_VERB_TABLE`의 handler 집합과 같고 `helpCommandNo.crosscheck.test.ts`가 지킨다. 한 handler가 여러 cmdno를 갖는 경우는 없다. 대표 값은 `help` 14·`welcome` 61·`talk` 56·`vote` 79·`pfinger` 80·`family_talk` 148·`special` −2다.

## 판정

`createInfoHandler`의 기존 단계(시각 1회 → `resolveLiveScope`)를 지난 뒤 `case 'help'`·`'welcome'`이 `infoHelp.ts`에 위임한다. 상태를 바꾸지 않는다(마킹·rng·송신 없음).

### 도움말 판정 순서 (`resolveHelpDoc`)

| 순서 | 조건 | 결과 | 원본 위치 |
|---|---|---|---|
| 1 | `topic === ''` | 목차 `index` | c4:129-133 |
| 2 | `topic === '주술'` | 주술 목차 `spells` | c4:134-138 |
| 3 | `topic === '정책'` | `policy` | c4:140-144 |
| 4 | `handler !== null` | `Object.hasOwn(HELP_COMMAND_NO, handler)`이면 `commands[cmdno]`, 키나 문서가 없으면 거부 "화일을 읽을 수 없습니다." | c4:146-165, misc.c:345-348 |
| 5 | `matchHelpSpell(topic)`이 주술을 고름 | `spellDocs[spellNo]`, 문서가 없으면 거부 "화일을 읽을 수 없습니다." | c4:172-187·200-202 |
| 6 | 그 밖 | 거부 "그 명령어에 대한 도움말은 없습니다." | c4:189-192 |

- 명령 일치가 주술보다 먼저다. `추적`은 명령(`track`, cmdno 21)이라 주술 `추적`(spellNo 20)에 닿지 않는다.
- 순서 2·3은 `handler` 값과 상관없다. 순서 1은 `handler`를 읽지 않는다.
- 문서가 없는 cmdno는 13(`무장`)·31(`열어`)·78(`암호`)·93(`글삭제`)·129(`*방송`)·147(`*사용자저장`)·152(`초대`)·153(`기억`)·154(`상태`)·−2(`눌러`·`밀어`)이고, 문서가 없는 주술은 20(`추적`, 명령이 먼저라 도달 불가)·47(`백치술`)·54(`봉합구`)다. 모두 "화일을 읽을 수 없습니다."로 거부한다.
- `HELP_COMMAND_NO`·`corpus.commands`·`corpus.spellDocs`는 일반 객체라 모든 조회를 `Object.hasOwn` 가드 뒤에 한다. 알 수 없는 handler와 `__proto__`·`constructor`·`toString`은 "화일을 읽을 수 없습니다."다.
- 거부 원문은 `helpLookup.ts`의 `HELP_MESSAGES`(`noFile`·`noTopic`)에 둔다. `info/messages.ts`는 병행 토픽 충돌 지점이라 쓰지 않는다.

### 주술 주제 (`matchHelpSpell`)

`SPELL_CATALOG`(spellNo 순 = 원본 spllist 순)을 차례로 돌며 `koreanName === topic`이면 그 주술을, 없으면 `koreanName.startsWith(topic)`인 첫 주술을 고른다. 원본 `str_compare`는 접두 일치마다 입력 길이를 돌려줘 더 깊은 일치가 생기지 않으므로, 원본도 완전 일치 우선·첫 접두다. 모호 거부(c4:193-198)는 원본에서 주석 처리되어 있어 거부하지 않는다. 시전용 `matchSpellName`은 접두가 둘 이상이면 거부해 재사용하지 않는다. 빈 주제는 모든 이름의 접두라 함수가 바로 `null`을 돌려준다. `resolveHelpDoc`은 순서 1에서 먼저 목차로 보내므로 여기까지 오지 않는다.

### 환영

늘 `info:result{action:'welcome', lines: welcome}`이다. 인자를 읽지 않는다(c4:221-224).

## 입력란

입력은 SOV다(주제가 앞, 동사가 끝).

| 입력 | 프레임 | 근거 |
|---|---|---|
| `도움말`·`3 도움말`(인자 없음) | `{type:'info:query', action:'help', topic:'', handler:null}` | c4:129. 동사 값은 읽지 않는다 |
| `<단어>[ 서수] … 도움말` | `topic` = 첫 인자 단어를 `truncateTarget`으로 자른 값(32자), `handler` = `resolveVerbEntry(topic)?.handler ?? null` | c4:146. 서수·둘째 이후 인자는 버린다 |
| `말 도움말`·`수련 도움말`·`수 도움말` | handler `say`·`train`(완전 일치 우선)·`move`(첫 접두) | 동사 해석과 같은 규칙 |
| `? 도움말` | `{topic:'?', handler:'help'}` → 서버가 `help.14` | cmdlist `?` 완전 일치 |
| `*도움말 도움말` | `handler:'dm_help'` → DM 명령 목록 문서 `help.143` | 원본도 플레이어가 열람한다 |
| `회복 도움말` | `handler:null` → 서버가 주술로 고른다 | 동사 표에 없다 |
| `환영`·`<인자> 환영` | `{type:'info:query', action:'welcome'}` | c4:212. 인자를 읽지 않는다 |

- 로컬 거부가 없다. `topic`은 32자로 자르고 `handler`는 동사 표 값이라 와이어가 받지 못하는 형태가 없다.
- `?`로 끝나는 줄은 토크나이저가 말하기로 본다(`command1.c:517`). 그래서 `?`만 친 줄과 `사과 ?`는 도움말이 아니라 말이다. 원본에서도 동사 `?`는 입력으로 닿지 않고 도움말 주제로만 쓰인다.

## 표시

- `describeInfoEvent`가 두 결과를 `event.lines.join('\n')` 한 행으로 그린다. `info:result`는 이미 pre-wrap 행이라 탭·줄 끝 공백·빈 줄이 보존된다. 탭 폭은 브라우저 기본 `tab-size` 8로, 원본 터미널 탭 정지와 같다.
- 페이지 넘김 프롬프트와 `.` 중단 경로가 없다. 결과 1건 = 로그 한 행이다.
- 새 이벤트 type이 없어 `GameLogRow`·오류 해제·전투 탭 분류표는 바뀌지 않는다.

## 원본과의 알려진 차이

| 차이 | 원본 | 포트 | 근거 |
|---|---|---|---|
| 페이지 넘김 | 19줄마다 엔터 대기, `.` 중단(misc.c:362-395) | 한 행에 전부 | D9 |
| 거부 표시 | 일반 출력 | `error{rule_rejected}`. 로그의 `알림` 줄 | 기존 정보 명령 관례 |
| 접두 비교 단위 | EUC-KR 2바이트 쌍(`str_compare`) | 코드 포인트(`resolveVerbEntry`). ASCII 뒤 한글이 오는 DM 항목에서만 갈린다 | 동사 해석의 기존 차이를 물려받는다 |
| 인자 절단 | 조각 24바이트(`command1.c:539`) | `truncateTarget` 32자 | 가장 긴 동사·주술이 5글자라 결과가 같다 |
| CR | `help.137`·`138`·`139`·`143`의 CR을 그대로 보냄 | 변환 때 제거 | 웹 표시에서 의미가 없다 |
| 자원 로드 실패 | "화일을 읽을 수 없습니다." | `error{internal}` + 서버 로그 | 커밋된 자원의 유효성은 테스트가 보장한다 |

## 테스트

| 파일 | 내용 |
|---|---|
| `packages/port/convertHelp.test.js` | 문서 수 145·53·4, 줄 수(`welcome` 121·`help.120` 147), CR 제거, 탭 보존, U+FFFD 없음, 상한, 키 순서, 결정성, 커밋본 일치, 잘못된 바이트·중복 번호 throw |
| `shared/src/protocol/helpDocs.test.ts` | 명령 수락·거부, 결과 상한 거부, 대표 cmdno(원본 줄 주석), 키 수 175 |
| `client/src/commandLine/helpCommandNo.crosscheck.test.ts` | 동사 표 handler 집합 = `HELP_COMMAND_NO` 키 집합 |
| `server/src/help/helpCorpus.test.ts` | 커밋본이 경계 스키마 통과, 잘못된 파일 throw, 보관 객체 동일, 첫 읽기 실패는 보관하지 않고 다음 호출이 다시 읽음 |
| `server/src/help/helpLookup.test.ts` | 원본 줄 주석을 단 판정 대조 표 — 순서 1-6, 문서 없는 cmdno·주술 전부, 프로토타입 키, 완전 일치·첫 접두 경계 |
| `server/src/help/helpLookup.property.test.ts` | 임의 topic·handler의 `runHelp` 응답이 `serverEventSchema`를 통과하는 결과이거나 `HELP_MESSAGES` 문구의 거부 |
| `server/src/ws/handlers/infoCommand.help.test.ts` | 결과에 상관 키 없음, 거부의 id 반향, 라이브 없음·로더 실패 → `error{internal}`, 상태 불변 |
| `server/src/ws/infoHelpLiveWorld.integration.test.ts` | 실소켓으로 목차·`말` 문서·`회복` 문서·없는 주제 거부·환영 프레임 |
| `client/src/commandLine/interpretHelpCommand.test.ts`·`interpretCommandLine.help.property.test.ts` | 입력란 표, `?` 단독 줄은 말하기, 임의 단어·서수 줄이 `clientCommandSchema` 통과 |
| `client/src/components/describeInfoEvent.help.test.ts` | 탭·줄 끝 공백·빈 줄을 보존한 `\n` 연결 |

## 결정

| 결정 | 근거 |
|---|---|
| D1 범위: #347 가운데 `도움말`·`?`·`환영`만 | 다섯 동사의 데이터 원천이 정적 문서·비동기 캐릭터 조회·안건 문서·대화 파일로 다르고 각각 따로 배포된다. 도움말·환영은 선행 결정이 없고 composer를 쓰지 않는다 |
| D2 와이어: `info:query` action `help`·`welcome`과 `info:result` 결과 둘 | 정보 명령 action 확장 규칙. `info:result`가 이미 pre-wrap·오류 해제·전투 로그 표에 있어 새 이벤트 type이 필요 없다 |
| D3 문서 본문은 서버가 줄 배열로 싣는다 | 문서는 문구 틀이 아니라 데이터다(봐 결과의 `description` 선례). 약 60KB를 클라이언트 번들에 넣지 않는다. [`info-commands.md`](info-commands.md) W7(문구는 클라이언트)의 예외다 |
| D4 자원 변환: `convertHelp.js` → `data/help/help.json`, 생성물 커밋, 재생성 일치 테스트 | 월드 데이터(`convertWorld.js` → `data/world`)와 같은 경로. 런타임에 EUC-KR 원본을 읽지 않는다 |
| D5 명령 주제: 클라이언트가 `resolveVerbEntry`로 고른 handler를 싣고 서버가 번호 표로 문서를 고른다 | 동사 표와 해석의 단일 담당은 클라이언트이고 help의 명령 일치 규칙이 `resolveVerbEntry`와 같다. 서버 사본이나 표 이전은 범위에 비해 크다 |
| D6 번호 표 위치: `protocol/helpDocs.ts`, 배럴 노출 | 서버 판정과 클라이언트 교차 검사가 함께 쓸 수 있는 유일한 공통 위치다 |
| D7 handler 신뢰: 문서 선택에만 쓰고 표에 없거나 프로토타입 키면 "화일을 읽을 수 없습니다." | 공개 문서 열람이라 잘못된 값의 영향이 문서 선택뿐이다. 읽기는 `Object.hasOwn` 가드 |
| D8 주술 주제: 완전 일치 우선·첫 접두, `matchSpellName` 재사용 안 함 | 원본 주술 갈래의 모호 거부는 주석 처리되어 있다 |
| D9 페이지 넘김 없음: 결과 1건 = 로그 한 행 | 정보 명령 선례. 웹 로그는 스크롤되고 엔터 대기 상태를 만들지 않는다 |
| D10 원문 보존: CR만 지우고 내용·탭·빈 줄은 그대로, DM 문서도 원본처럼 열람 | 원문 이식 원칙. 문서에 비밀 값이 없고 DM 명령은 포트에 없다 |
| D11 프로토콜 번호: 병합 직전 develop 값 + 1, 앞서면 다시 매김 | 병행 토픽과의 재번호 규칙 |
| D12 기준 문서: 이 문서가 판정·자원·와이어 상세를 담당하고 `info-commands.md`에는 요약 줄과 링크만 둔다 | `info-commands.md`의 길이와 감정(`item-burn-appraise.md`) 선례 |
| D13 자원 로드: 첫 요청 때 한 번 읽어 검증·보관, 실패는 `error{internal}`·로그, deps·시작 경로 불변 | 조립 모듈은 병행 토픽 충돌 지점이다. 커밋된 자원의 유효성은 테스트가 보장한다 |

## 범위 밖

- `사용자정보`(pfinger) — 비접속 캐릭터 조회와 우편 최근 도착 시각. [`user-finger.md`](user-finger.md)가 다룬다.
- `투표`(vote) — 안건·투표 문서와 여러 단계 입력. [`vote-ballot.md`](vote-ballot.md)가 다룬다.
- `대화`(talk) — 몬스터 키워드 대화 파일 변환과 `talk_action`의 서버 쪽 명령 실행. [`monster-talk.md`](monster-talk.md)가 다룬다.
- DM 도움말 `*도움말`·`*dmhelp` 명령 자체, 접속 때 `news`·`DM_news`·`dialin` 표시.
- 도움말 본문 편집·현행화, 도움말 버튼·전용 패널·검색 UI, `?` 단독 줄을 도움말로 바꾸는 것, ANSI 색.

## 관련 문서

- [`info-commands.md`](info-commands.md) — `info:query` action 확장 규칙, 정보 명령 표시·거부 관례
- [`command-line-verbs.md`](command-line-verbs.md) — 동사 해석 `resolveVerbEntry`, 남는 passthrough 동사
- [`transport-protocol.md`](transport-protocol.md) — `PROTOCOL_VERSION`
- [`protocol-commands.md`](protocol-commands.md)·[`protocol-events.md`](protocol-events.md) — `info:query`·`info:result` 계약
- [`item-burn-appraise.md`](item-burn-appraise.md) — 정보 action을 별도 기준 문서가 담당하는 선례
- [`magic.md`](magic.md) — `SPELL_CATALOG`
- [`user-finger.md`](user-finger.md) — #347 `사용자정보`
- 원본: `legacy/muhan/src/command4.c:118-225`, `misc.c:332-446`, `command1.c:505-545·838-850`, `global.c:203-631`, `mtype.h:45-47`
