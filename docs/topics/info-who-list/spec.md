# 정보 명령 — 누구·사용자검색 Spec

**Status**: Draft
**Date**: 2026-12-20
**Author**: mario
**Issue**: #202 (partial)

> **Scope**: 원본 정보 명령 가운데 접속자 목록 `누구`(who)와 접속자 한 명 상세 `사용자검색`(whois)을 원본 가시성 규칙·열 배치·문구대로 웹 명령으로 연결한다. 기존 `info:query`·`info:result` 계약에 action 둘을 더한다. 비교·상태·시간은 병합됐고, 봐(대상)는 별도 하위 토픽이다.

## 1. Overview

### 1.1 Background

상위 스펙 `info-commands`(#202)의 세 번째 하위 토픽이다. 첫 하위 토픽이 `info:query`/`info:result` action 판별 계약과 조립 모듈(`ws/infoDeps.ts`·`ws/handlers/infoCommand.ts`)을 만들었다(`docs/specs/info-commands.md`). 두 명령 모두 부수효과 없는 조회다.

| 명령 | 원본 | 판정·문구 |
|---|---|---|
| 누구 `[l]` | `who`(command5.c:367) | 실명(PBLIND) → "당신은 눈이 멀어 있습니다!"(:380) / 접속자 전체 수가 30 초과이고 인자가 정확히 `l` 하나가 아니면 2열 압축(:390), 아니면 상세 목록(:416) / 행마다 가시성 필터(아래 §3.2) / 꼬리말: 보이는 수가 1이 아니면 "총 {n}명의 사용자가 무한대전을 이용하고 있습니다.", 1이면 "당신 혼자서 외로이 무한대전을 이용하고 있습니다."(:486-487) |
| 사용자검색 `<이름>` | `whois`(command5.c:503) | 인자 없음 → "누구를 검색하시려구요?"(:513) / 이름으로 찾기(`find_who`, player.c:1291 — 첫 일치) 실패·대상 PDMINV·관찰자 실명·(대상 투명이고 관찰자 은둔감지 없음) → "현재 이용중이 아닙니다."(:520-522) / 그 밖은 머리줄·구분선·한 행(:526-536) |

열 텍스트의 출처는 `global.c`의 `class_str`(:63, 13개)·`race_str`(:67, 10개)·`lev_title`(:172, 직업×8단계)이고, 칭호는 `title_ply`(player.c:947)의 `titlnum = min(7, (((level+3)/4)-1)/3)`(C 정수 나눗셈)로 고른다.

### 1.2 Purpose

#202의 마지막 하위 토픽으로 정보 명령 이식을 마무리한다. 이 토픽이 기준 문서 `info-commands.md`에 누구·사용자검색 절을 더한다.

## 2. Goals

1. 명령 계약: `info:query`에 `who`·`whois` action을 더한다(기존 variant는 바꾸지 않는다).
2. 누구: 라이브 레지스트리의 모든 엔트리를 원본 가시성 규칙으로 거르고, 압축·상세 배치와 `(*)` 표시를 원본대로 정한다.
3. 사용자검색: 이름으로 한 명을 찾아 원본 거부 판정 순서와 문구를 따른다.
4. 직업·종족·칭호 표를 shared 카탈로그로 옮기고 클라이언트가 원본 `printf` 폭(EUC-KR 바이트 폭, `%-4.4s` 자르기 포함)으로 그린다.
5. 거부는 `error{rule_rejected}`, 성공은 `info:result`로 보낸다.
6. 웹 명령 줄이 `[l] 누구`·`<이름> 사용자검색`(동사 후행, 기존 `<아이템> [n] 비교` 표기와 같음)을 해석한다(`oracleVerbTable.ts`의 handler `who`·`whois`).
7. `PROTOCOL_VERSION`을 다음 값으로 올리고 `transport-protocol.md`와 `info-commands.md`를 갱신한다.

## 3. Architecture

### 3.1 서버

- 판정은 순수 함수 `info/whoList.ts`에 둔다: `isListedInWho`·`isFoundByWhois`(가시성), `whoLayout(total, long)`(배치), `findWhoTarget`(이름 찾기). 핸들러는 라이브 조회·P-flag 합성(`composeCharacterFlags`)·이벤트 조립만 한다.
- 새 핸들러 함수는 `ws/handlers/infoWhoCommand.ts`에 두고 `infoCommand.ts`의 action 분기에서 위임한다. `InfoHandlerDeps`가 이미 `liveRegistry`·`now`를 싣고 있어 deps와 `assembleInfoDeps`는 바꾸지 않는다.
- 접속자 집합은 `liveRegistry.list()` 전체다(link-dead 포함, D2). 순서는 레지스트리 삽입 순(진입 순)이다(D3).
- 거부 원문 셋을 `INFO_MESSAGES`에 더한다: `whoBlind`·`whoisMissingTarget`·`whoisNotFound`.

### 3.2 가시성 (원본 그대로)

관찰자 o, 대상 t. P-flag는 각자 지금 시각으로 합성한다. class 상수는 `combat/constants.ts`의 `SUB_DM`(11)을 쓴다.

| 명령 | 숨김 조건 | 원문 위치 |
|---|---|---|
| 누구 | t가 PDMINV이고 o.class < SUB_DM | c5:430-434 |
| 누구 | t가 PINVIS, o에 PDINVI 없음, o.class < SUB_DM, t ≠ o | c5:435-437 |
| 사용자검색 | t가 PDMINV(관찰자 class 무관) | c5:520 |
| 사용자검색 | t가 PINVIS이고 o에 PDINVI 없음(본인 예외·class 예외 없음) | c5:521 |

- 은신(PHIDDN)은 두 명령 모두 보지 않는다. 은신한 사람도 목록에 나온다(원본에 검사가 없다).
- `(*)` 표시(`marked`)는 t가 PDMINV 또는 PINVIS면 켠다(c5:441-442). 관찰자가 볼 수 있는 행에만 붙는다.
- 압축 판정의 전체 수는 거르기 **전** 라이브 엔트리 수다(원본 `sum`, c5:385-388). 숨은 사람 수가 배치로 드러나는 것도 원본 그대로다.

### 3.3 와이어 계약

명령(클라이언트 → 서버):

```
info:query { action: 'who',   long: boolean, id?: string }                    // strict
info:query { action: 'whois', target: string(max CHARACTER_NAME_MAX), id?: string }  // strict, 빈 값 허용
```

- `long`은 입력 인자가 정확히 하나이고 ASCII 대소문자 무시로 `l`일 때 true다(원본은 입력 전체를 소문자로 바꾼 뒤 비교, command1.c:461).
- whois의 빈 `target`은 서버가 "누구를 검색하시려구요?"로 거부한다. 이름 상한은 지목 상한(32)이 아니라 캐릭터 이름 상한(40)이다. 서수는 받지 않는다(원본 `find_who`는 서수가 없다).

응답(서버 → 클라이언트):

```
info:result { action: 'who', layout: 'wide'|'compact',
              players: [{ name, marked: boolean, level: int≥1, class: int, race: int, familyId: int≥1|null }] }
info:result { action: 'whois', name, gender: 'male'|'female', level: int≥1, class: int, race: int }
```

- 보이는 수는 `players.length`다. `layout`은 서버가 `total > 30 && !long`이면 `compact`로 정한다.
- `familyId`는 `character.family?.id ?? null`, `gender`는 `character.gender === 1`이면 `male`, 그 밖(2·없음)은 `female`이다(원본 PMALES가 없으면 여, c5:531).
- 이름 찾기는 ASCII 대소문자를 무시한 완전 일치다(원본은 입력을 첫 글자 대문자로 바꿔 저장 이름과 `strcmp`, c5:517-518). 같은 이름이 둘이면 삽입 순 첫 엔트리다.
- 라이브 상태를 해석하지 못하면 `error{internal}`, 거부는 `error{rule_rejected, message}`이고 `id`를 `correlationId`로 반향한다.

### 3.4 클라이언트

- shared `naming/characterLabels.ts`: `CLASS_LABELS`·`RACE_LABELS`·`LEVEL_TITLES`(원본 표 그대로)와 `levelTitle(class, level)`. 범위 밖 코드는 직업·종족 `?`, 칭호 빈 문자열이다.
- `describeInfoEvent`가 원본 `printf` 형식으로 문구를 만든다. `legacyPad.ts`에 `%-N.Ns`용 바이트 폭 자르기(`truncLegacy`)를 더한다 — 직업 `%-4.4s`는 "권법가"→"권법", "운영자"→"운영"이 된다.
  - 상세 머리줄 `%-13s     레벨  %-4s %-8s %-6s %-32s`(사용자·직업·종족·패거리·칭호), 구분선 `-`×70, 행 `{이름 %-13s}{(*)|공백3} [{레벨}] {직업 %-4.4s} {종족 %-8s} {패거리} {칭호}`. 레벨은 100 미만이면 ` %02d `, 이상이면 `%02d `로 대괄호 안을 채운다. 패거리는 `familyId`가 null이면 `[중립]`, 아니면 id 숫자를 `%-4.4s`로 채운 `[{id}]`(D5).
  - 압축 머리줄 `%-14s    [레벨 직업]  %-14s    [레벨 직업]`(`%-14s` 자리는 `"사용자"`, `command5.c:391-392`), 구분선 `-`×60, 칸 `{이름 %-14s}{(*)|공백3} [{레벨}  {직업 %-4.4s}]  `을(여기서 `{레벨}`은 뒤 공백 없는 ` %02d`/`%02d`라 레벨과 직업 사이가 원본 `"[%s%02d "`+`" %-4.4s]"`처럼 2칸이다, `command5.c:405-407`) 두 칸마다 줄바꿈하고, 홀수면 마지막 줄을 닫는다.
  - 꼬리말은 빈 줄 하나 뒤에 §1.1의 문구다.
  - 사용자검색 머리줄 `%-18s  %-4s [레벨] %-4s %-20s  %-10s`(사용자·성별·직업·칭호·종족), 구분선 `-`×76, 행 `{이름 %-18s}  {' 남'|' 여' %-4s} [ {레벨 %02d} ] {직업 %-4.4s} {칭호 %-20s}  {종족 %-10s}`. 나이 열은 뺀다(D4).
- `info:result`는 이미 `MULTILINE_EVENT_TYPES`에 있어 정렬 공백이 보존된다. 원본 ANSI 색(머리줄 파랑·레벨 초록 등)은 재현하지 않는다.
- `interpretInfoCommand`의 `InfoHandler`에 `who`·`whois`를 더한다. 사용자검색은 첫 인자를 서수 해석 없이 그대로 보내고, 40자를 넘으면 보내지 않고 "현재 이용중이 아닙니다."로 로컬 거부한다.

### 3.5 병렬 토픽과의 충돌 지점

봐(대상)(`info-look-target`)도 같은 유니온을 늘린다. 이 토픽의 변경은 추가만 한다. 충돌 예상 지점: `protocol/commands.ts`·`protocol/infoEvents.ts`의 유니온 멤버 목록, `info/messages.ts`, `ws/handlers/infoCommand.ts`의 action 분기, `interpretInfoCommand.ts`·`interpretCommandLine.ts` HANDLERS, `describeInfoEvent.ts`, `version.ts`, 두 기준 문서. `PROTOCOL_VERSION`은 다음 값으로 올린다. 병렬 토픽과 충돌하면 나중에 병합하는 쪽이 한 번 더 올린다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 가시성 | §3.2 표를 원본 그대로 이식(누구의 SUB_DM 예외·본인 예외, 사용자검색의 예외 없음, 은신 무시) | 두 함수의 비대칭이 원본 동작이다. 포트에는 PDMINV를 켜는 명령이 아직 없지만 영속 필드(`dmInvisible`)가 있어 판정은 지금 넣는다 |
| D2 접속자 집합 | 라이브 레지스트리 전체, link-dead 포함 | link-dead 캐릭터는 grace 동안 방 점유자로 남아 보이고 지목된다. 원본 `fd == -1` 제외는 접속 끊김 즉시 퇴장하는 원본 구조의 산물이다 |
| D3 정렬 | 레지스트리 삽입 순(진입 순) | 원본은 fd 슬롯 순(c5:427)이다. 포트에 fd가 없고, 진입 순이 가장 가까운 근사다 |
| D4 나이 열 | 싣지 않고 머리줄·행에서 뺀다 | 원본 나이는 `18 + 누적 접속 초/86400`(c5:535)인데 포트 캐릭터에 누적 접속 시간 필드가 없다. 영속 필드 추가는 이 토픽 범위 밖이다 |
| D5 패거리 열 | `familyId`를 싣고, null이면 `[중립]`, 아니면 id 숫자를 4바이트로 잘라 표시 | 원본 패거리 이름 표(`family_list`, command11.c:481)가 원본 데이터에 없고 가입 경로도 이식되지 않았다. 이름 카탈로그는 패거리 토픽(E7 #37)이 채운다 |
| D6 문구 생성 위치 | 서버는 코드(class·race·level·familyId)만, 표시 문자열은 클라이언트가 shared 카탈로그로 | 첫 하위 토픽의 "문구는 클라이언트" 원칙. 캐릭터 요약(`characterSummarySchema`)도 정수 코드를 싣는다 |
| D7 이슈 닫기 | PR의 닫기 키워드는 PR 시점에 정한다. 봐(대상)보다 늦게 병합하면 `Closes #202`, 먼저 병합하면 `#202 (partial)` | 마지막으로 병합하는 하위 토픽만 #202를 닫는다 |

## 5. Non-goals

- 봐(대상)(다른 하위 토픽), 패거리누구(`family_who`), 운영자 전용 `*누구`(`dm_users`).
- 전쟁 줄 "{A} 패거리와 {B} 패거리가 전쟁중입니다."(c5:489-491) — 포트에 전쟁 상태가 없다.
- 사용자 지정 칭호(`ply_titles`, alias.c:75)와 마지막 명령 열(`LASTCOMMAND` 분기).
- ANSI 색 재현, 나이 계산용 누적 접속 시간 영속화, 오프라인 사용자 조회(사용자정보).

## 6. Open Questions

- D4로 뺀 나이 열을 되살리려면 누적 접속 시간 영속 필드가 필요하다. 후속 이슈로 남길지 #202 종결 때 정한다.

## 7. Related Documents

- 원본 `legacy/muhan/src/command5.c:367`(who)·`:503`(whois), `player.c:947`(title_ply)·`:1291`(find_who), `global.c:63·67·172`, `command1.c:461`
- `docs/specs/info-commands.md`, `docs/specs/transport-protocol.md`, `docs/specs/character-flags.md`, `docs/specs/session-lifecycle.md`
- `packages/server/src/world/liveCharacterRegistry.ts`, `character/flags.ts`, `ws/infoDeps.ts`, `ws/handlers/infoCommand.ts`, `packages/client/src/components/legacyPad.ts`
- 상위 스펙 `docs/topics/info-commands/spec.md`, 병렬 하위 토픽 `info-look-target`
