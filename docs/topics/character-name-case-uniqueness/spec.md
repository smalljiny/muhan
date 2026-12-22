# 대소문자만 다른 캐릭터 이름 금지 Spec

**Status**: Draft
**Date**: 2026-12-23
**Author**: @mario
**Issue**: #409 (partial — 첫 항목)

> **Scope**: ASCII 대소문자만 다른 캐릭터 이름(`Kim`·`kim`)을 새로 만들지 못하게 하고, 이미 있는 겹침을 찾는 읽기 전용 명령을 둔다. 기존 캐릭터의 이름과 문서는 바꾸지 않는다. #409의 공지 반복 제한은 범위 밖이다.

포트 줄 번호는 develop 707905d8에서 쟀다.

## 1. Overview

### 1.1 Background

입력란은 영문을 소문자로 바꾼다(`tokenizeCommandLine.ts:34` `lowercizeAscii`). 캐릭터 이름은 대소문자를 구분해 유일하다. 그래서 `Kim`과 `kim`이 함께 있으면 이름을 받는 명령이 누구를 뜻하는지 가릴 수 없다. 결혼은 의도하지 않은 사람과 성사될 수 있고, 가입허가·추방은 거부된다([`marriage.md`](../../specs/marriage.md)·[`family-guild.md`](../../specs/family-guild.md) 알려진 한계).

#### 1.1.1 원본

| 위치 | 동작 |
|---|---|
| `command1.c:81-85`, `ishan` `:693-709` | 이름의 모든 글자가 KS X 1001 한글 완성자가 아니면 거부한다. 영문 이름은 만들 수 없다 |
| `command1.c:87`, `lowercize` `misc.c:57-68` | 검사를 통과한 이름을 소문자로 바꾸고 첫 글자만 대문자로 올린다. 파일 이름이 곧 유일 키다 |

원본에서는 대소문자만 다른 이름이 생길 수 없다. 포트는 영문 이름을 허용하면서 이 정규화를 옮기지 않아 틈이 생겼다.

#### 1.1.2 포트의 현재 동작

| 항목 | 현재 |
|---|---|
| 생성 경로 | HTTP 라우트는 없다. 소켓 대화 `sessionFsm.ts` `createHandler`(8단계) → `SessionAuthPort.createCharacter` → `CharacterRepository.insert` 하나다. 개발 시드만 `insertIfAbsent`를 쓴다 |
| 이름 검증 | `sessionDeciders.ts` `createNameSchema`: 금지 문자, 앞뒤 공백 제거, 1~40자 |
| 유일 제약 | `characters`의 `{name:1}` unique 인덱스(`characterRepository.ts:63`). 삭제된 캐릭터도 포함하므로 이름은 재사용되지 않는다 |
| 이름 변경·복구 | 플레이어나 운영자가 이름을 바꾸는 경로, 삭제된 캐릭터를 되살리는 경로, 이름 예약은 없다 |
| 같은 이름으로 생성 | 마지막 `confirm` 단계에서 중복 키 오류가 나고 `error{internal}`이 간다. 대화는 `confirm`에 머물러 다시 눌러도 같은 오류다 |

### 1.2 Purpose

새 캐릭터의 이름은 삭제된 캐릭터를 포함한 모든 캐릭터와 ASCII 대소문자를 접어 비교해도 유일하다. 쓸 수 없는 이름은 이름 단계에서 바로 알린다. 운영자는 기존 겹침을 조회할 수 있다.

### 1.3 Mergeable Unit Check

| 기준 | 판정 |
|---|---|
| 독립 배포 | 된다. 와이어와 클라이언트가 바뀌지 않고 데이터 이전이 없다 |
| 독립 되돌림 | 된다. 새로 만든 캐릭터에 붙은 저장 전용 필드를 지우는 절차가 필요하다(§3.6) |
| 다른 PR과 독립 | 선행이 없다. 병행 `weapon-proficiency`와는 §3.7의 파일만 겹친다 |

## 2. Goals

- **G1** 접은 이름이 같은 캐릭터가 이미 있으면 생성이 거부된다. 상대가 삭제됐거나 이 변경 전에 만들어졌어도 같다.
- **G2** `Kim`과 `kim`의 생성이 동시에 들어와도 하나만 성공한다.
- **G3** 기존 데이터에 겹침이 있어도 서버가 뜨고, 겹친 캐릭터들은 지금처럼 접속하고 플레이한다. 기존 문서는 바뀌지 않는다.
- **G4** 쓸 수 없는 이름은 이름 단계에서 이유와 함께 거부되고 다른 이름을 바로 입력할 수 있다. 확정 순간의 경합에서 지면 이름 단계로 돌아간다.
- **G5** `ops:names check`가 겹치는 이름 묶음을 DB에 쓰지 않고 보여 준다.

## 3. Architecture

### 3.1 구성 요소

| 계층 | 파일 | 변경 |
|---|---|---|
| server util | `util/foldAscii.ts`(새 파일) | `info/whoList.ts:80`의 `foldAscii`를 옮긴다. `whoList.ts`는 재-export해 기존 import를 유지한다 |
| server repo | `repo/characterRepository.ts` | 인덱스 둘, `insert`·`insertIfAbsent`의 키 기록, `isNameTaken`, `listNameOverlaps`, 읽을 때 키 제거 |
| server repo | `repo/types.ts` | `DuplicateCharacterNameError` |
| server auth | `auth/sessionAuthPort.ts` | `isCharacterNameTaken(name)`, 계약 오류 `CharacterNameTakenError` |
| server auth | `auth/firebaseSessionAuthAdapter.ts`·`inMemorySessionAuthAdapter.ts` | 위 계약 구현 |
| server ws | `ws/fsm/sessionFsm.ts` | 이름 단계 확인, 확정 충돌 처리(§3.4) |
| server ops | `ops/nameCheckCli.ts`·`nameCheckMain.ts`(새 파일), `server/package.json`, `server/vitest.config.ts` | `ops:names`, 진입점 커버리지 제외 |

`shared`와 `client`는 고치지 않는다. `sessionDeciders.ts`의 순수 해석기도 그대로다.

### 3.2 저장과 인덱스

새 문서에 저장 전용 필드 `nameKey = foldAscii(name)`를 함께 넣는다. `name`은 입력한 그대로 둔다.

| 인덱스 | 옵션 | 역할 |
|---|---|---|
| `{name:1}`(기존) | unique | 그대로 둔다. 기존·신규를 통틀어 완전히 같은 이름을 막는다 |
| `{nameKey:1}` | unique, `partialFilterExpression: {nameKey: {$exists: true}}` | 새 문서끼리 접은 이름의 유일성을 보장한다. 기존 문서는 필드가 없어 인덱스에 들지 않으므로 겹침이 있어도 만들어진다 |
| `{name:1}`, 이름 `name_ci` | unique 아님, `collation: {locale:'en', strength:2}` | 기존 문서를 대소문자 구분 없이 찾는 조회용 |

`init()`은 기존 인덱스를 먼저 만들고 새 둘을 이어서 만든다. 겹침 때문에 실패할 수 있는 생성은 없다.

- `nameKey`는 `characterSchema`에 넣지 않는다. `parseCharacterDoc`이 strict parse 전에 이 키를 뺀다. 라이브 객체와 저장 스냅샷에는 나타나지 않고, 저장 엔진의 `updateById`는 `$set`이라 문서의 값을 지우지 않는다.
- `nameKey`를 쓰는 곳은 `insert`와 `insertIfAbsent`(`$setOnInsert`)뿐이다. 삭제는 상태만 바꾸므로 키가 남아 이름이 계속 막힌다.
- `schemaVersion`은 올리지 않고 backfill도 없다.

### 3.3 생성 규칙

`insert(doc)`:

1. 스키마를 검증한다.
2. **기존 문서 확인**: `nameKey`가 없는 문서 가운데 접은 이름이 같은 것이 있으면 `DuplicateCharacterNameError`를 던진다. `name_ci` 콜레이션으로 후보를 읽고 `foldAscii`로 다시 비교한다. 콜레이션은 전각 문자처럼 ASCII 밖의 차이도 접어 후보가 더 많을 수 있기 때문이다.
3. `nameKey`를 넣어 삽입한다. `name`이나 `nameKey` 인덱스의 중복 키 오류(`keyPattern`으로 구분)는 `DuplicateCharacterNameError`로 바꾼다. `_id` 중복과 다른 오류는 그대로 던진다.

동시성은 두 경우로 나뉜다.

- **새 이름끼리**: 둘 다 `nameKey`를 가지므로 unique 인덱스가 하나만 통과시킨다.
- **기존 이름과 새 이름**: `nameKey` 없는 문서는 이 빌드에서 새로 생기지 않고 이름도 바뀌지 않는다. 그래서 2와 3 사이에 결과가 달라질 수 없다.

이 논증은 옛 빌드가 같은 DB에 동시에 쓰지 않는다는 전제에 선다. 서버는 라이브 상태를 프로세스 메모리에 두는 단일 프로세스라 배포는 내리고 띄우는 방식이다.

`isNameTaken(name)`은 삭제 여부와 무관하게 `nameKey`가 같은 문서나 2의 기존 문서가 있으면 참이다. 안내용 조회이고 최종 판정은 `insert`가 한다.

`insertIfAbsent`는 키만 기록하고 2를 하지 않는다. 개발 시드 전용이고 시드 이름 `개발전사`에는 영문이 없다. 중복 키 오류를 그대로 던져 부팅을 실패시키는 현재 계약도 유지한다.

겹치는 이름이 이미 둘 이상 있으면 같은 접은 이름의 새 캐릭터는 어떤 대소문자로도 만들 수 없다.

### 3.4 생성 대화

| 시점 | 처리 |
|---|---|
| `name` 응답이 형식 검증을 통과 | `isCharacterNameTaken`을 부른다. 참이면 `error{rule_rejected}`를 보내고 이름 단계에 머문다. 진행 데드라인은 재설정하지 않는다(다른 거부와 같다) |
| `confirm`에서 `CharacterNameTakenError` | 진행을 `name` 단계와 빈 입력으로 되돌리고 `session:prompt{create:name}` → `error{rule_rejected}` 순서로 보낸다 |
| 그 밖의 오류 | 지금처럼 던져 `error{internal}`이 된다 |

- 문구는 두 경우 모두 `이미 있는 이름입니다. 영문 대소문자만 다른 이름도 쓸 수 없습니다.`이다(포트 문구). 기존 오류 배너가 서버 문구를 그대로 보인다.
- 확정 충돌에서 prompt를 먼저 보내는 까닭은 클라이언트가 `session:prompt`를 받으면 일시 오류를 지우기 때문이다(`errorLifetime.ts:35`).
- 두 곳 모두 저장소를 기다린 뒤 `isClosed()`를 보고, 닫혔으면 진행을 바꾸거나 데드라인을 다시 걸지 않고 `create`를 돌려준다.
- 인메모리 어댑터도 모든 계정의 목록을 접어 비교해 같은 계약을 지킨다. 삭제하면 목록에서 사라지는 기존 차이는 그대로다.

와이어는 바뀌지 않는다. `rule_rejected`와 `session:prompt`는 이미 있고 `PROTOCOL_VERSION`을 올리지 않는다.

### 3.5 점검 명령 `ops:names`

개발은 `pnpm --filter server ops:names check`, 운영은 `node --env-file=<env 파일> packages/server/dist/ops/nameCheckMain.js check`이다. env와 대상 DB 표시, 오류 줄은 `ops:family`와 같은 공용 모듈(`opsEnv.ts`·`opsOutput.ts`)을 쓴다.

- `characters`에서 `_id`·`name`·`status`만 읽어 `foldAscii(name)`로 묶고, 둘 이상인 묶음만 접은 이름 순서로 출력한다. 묶음마다 각 캐릭터의 이름(JSON 문자열로 감싸 제어 문자를 드러낸다)·id·삭제 여부를 보인다. 계정 id는 출력하지 않는다.
- 끝에 `겹치는 이름 <n>묶음, 캐릭터 <m>명`을 낸다. 없으면 `겹치는 이름이 없습니다.`이다.
- 종료 코드는 점검을 마치면 0(겹침 유무와 무관), 사용법 오류 1, env·DB 오류 2다.
- `init()`을 부르지 않는다. 인덱스 생성도 쓰기이기 때문이다. 고치는 하위 명령은 없다.
- 서버가 떠 있어도, 이 변경을 배포하기 전에도 돌릴 수 있다.

### 3.6 배포와 되돌리기

- **배포**: 사전 작업이 없다. 부팅이 인덱스 둘을 만든다. 점검은 배포 전후 아무 때나 하고, 결과가 배포를 막지 않는다.
- **되돌리기**: 옛 빌드의 strict 스키마는 `nameKey`가 있는 문서를 거부한다. 서버를 내린 뒤 `db.characters.updateMany({nameKey: {$exists: true}}, {$unset: {nameKey: ''}})`를 실행하고 옛 빌드를 띄운다. 하지 않으면 그 사이 만든 캐릭터가 있는 계정은 목록을 읽지 못한다. 새 인덱스는 남겨도 된다.
- **다시 올리기**: 키가 지워졌거나 옛 빌드가 만든 문서는 기존 문서로 취급되어 §3.3의 2가 막는다. 별도 복구가 없다.

### 3.7 병행 토픽과 문서

`weapon-proficiency`(#396)와 겹칠 수 있는 파일:

| 파일 | 이 토픽 | 충돌 처리 |
|---|---|---|
| `repo/characterRepository.ts` | `init`·`insert`·`insertIfAbsent`·`parseCharacterDoc` 첫 줄 | 상대가 backfill 체인을 늘리면 `nameKey` 제거를 체인 입력에 두고 둘 다 남긴다 |
| `auth/firebaseSessionAuthAdapter.ts` | `createCharacter`의 `insert` 호출 감싸기 | 문서 리터럴은 건드리지 않는다 |
| `repo/characterRepository.test.ts`·`firebaseSessionAuthAdapter.test.ts` | 고치지 않거나 오류 변환 한 건 추가 | 새 테스트는 새 파일에 둔다 |

`shared/src/schema/character.ts`·`characterBackfill.ts`·`characterSchemas.ts`와 프로토콜 번호는 이 토픽이 고치지 않는다.

기준 문서는 `persistence.md`(인덱스·`nameKey`·되돌리기), `account-character.md`(생성 거부), `marriage.md:214`와 `family-guild.md:304`(새로는 생기지 않고 기존 데이터에만 남는 한계, `ops:names` 안내)를 고친다.

### 3.8 원본과의 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 영문 이름 | 거부 | 허용(현행 유지, D6) |
| 정규화 | 첫 글자만 대문자로 저장 | 입력한 대소문자를 저장하고 비교만 접는다 |

### 3.9 테스트 전략

**새 테스트**

- 저장소(실 Mongo, 새 파일 `characterRepository.nameKey.test.ts`):
  - `Kim`이 있으면 `kim`·`KIM`이 거부된다. 상대가 새 문서·키 없는 문서·삭제된 문서인 경우를 각각 본다.
  - `Kim`과 `kim`을 `Promise.allSettled`로 동시에 넣으면 정확히 하나만 성공하고 문서도 하나다. 2의 조회를 둘 다 통과시킨 뒤에도 인덱스가 막는지는 원시 `insertOne` 둘로 따로 고정한다.
  - 키 없는 `Kim`·`kim`이 있는 컬렉션에서 `init()`이 성공하고, 두 문서가 읽히며 내용이 그대로다.
  - 전각 `Ｋim`과 `Kim`은 함께 만들어진다(ASCII만 접는다). 한글 이름은 완전히 같을 때만 거부된다.
  - `findById`·`findByAccount` 결과에 `nameKey`가 없고, `updateById`·`softDelete` 뒤에도 문서에 남는다. `_id` 중복은 이름 오류로 바뀌지 않는다.
- 어댑터: 두 구현이 같은 계약(참·거짓, `CharacterNameTakenError`)을 지킨다.
- FSM: 이름 단계 거부 뒤 다른 이름으로 진행, 확정 충돌의 이벤트 순서와 진행 초기화, 기다리는 사이 닫힌 소켓은 데드라인을 걸지 않음, 다른 오류의 전파.
- CLI: 겹침 없음·있음·삭제 포함, 사용법 오류, 실행 전후 문서와 인덱스 목록이 같음.
- 새 e2e는 없다. 화면이 바뀌지 않고 오류 배너는 이미 검증돼 있다.

**깨지는 기존 테스트**(grep으로 확인)

| 파일 | 까닭과 고칠 것 |
|---|---|
| `repo/characterRepository.finger.test.ts:98-100` | `Kim`·`kim`, `kim`·`kIm`을 `repo.insert`로 함께 만든다. 기존 데이터를 흉내 내는 원시 삽입으로 바꾼다 |
| `repo/characterRepository.findActiveByName.test.ts:81-85` | 같음 |
| `family/familyStore.test.ts:57-58·101-128` | `real()`이 `characters.insert`로 `abc`·`Abc`·`ABC`·`aBc`·`abC`를 만든다. 시드를 원시 삽입으로 바꾼다 |
| `ws/frameSerialization.regression.test.ts:62·120·172·224`, `ws/fsm/sessionFsm.test.ts:242` | 포트 가짜 객체에 새 메서드를 더한다(컴파일 오류) |

`repo/characterRepository.test.ts:234-241`은 키가 `{name:1}`인 첫 인덱스가 unique인지 본다. 기존 인덱스를 먼저 만들면 통과한다. `ws/handlers/family.caseTwins.test.ts`와 `marriageMarry.test.ts`는 저장소에 삽입하지 않으므로 그대로 두고, 기존 방어의 회귀 테스트로 쓴다. `info/whoList.test.ts`도 그대로다.

### 3.10 예상 Story

1. 저장소: `foldAscii` 이동, `nameKey`와 인덱스, 생성 규칙, 깨지는 저장소 테스트 수정
2. 생성 대화: 포트 계약, 두 어댑터, 이름 단계 확인과 확정 충돌
3. 운영: `ops:names check`

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 유일 제약 | 새 문서에만 `nameKey`를 넣고 부분 unique 인덱스를 건다. 기존 문서는 삽입 전 조회로 막는다 | 콜레이션 unique 인덱스는 기존 겹침이 하나라도 있으면 생성이 실패하고(실측 E11000), ASCII 밖의 차이까지 접는다. 기존 문서에 키를 채우면 겹친 묶음에서 누가 키를 가질지 골라야 하고, 되돌릴 때 전원이 읽히지 않는다. 이름 예약 컬렉션은 쓰기가 둘로 나뉘어 중간에 죽으면 주인 없는 예약이 남는다. 선택한 방식은 한 번의 삽입으로 끝난다 |
| D2 같은 이름의 기준 | ASCII `A-Z`만 접는다 | 입력란의 `lowercizeAscii`, 서버의 `foldAscii`, 원본 `lowercize`가 모두 이 범위다. 더 넓게 접으면 문제가 없는 이름까지 막는다 |
| D3 저장 표기 | 입력한 대소문자를 그대로 저장한다 | 사용자가 고른 이름을 몰래 바꾸지 않는 현재 규칙이다(`sessionDeciders.ts:143`). 유일성은 키만으로 지켜진다 |
| D4 삭제된 이름 | 계속 막는다 | 현행 unique 인덱스가 삭제된 문서를 포함한다. 두목·배우자 판정도 이름이 재사용되지 않는다는 데 기댄다 |
| D5 기존 겹침 | 자동으로 고치지 않고 `ops:names check`로 보여 주기만 한다. 부팅을 막지 않는다 | 이름은 배우자·두목 기록이 문자열로 가리키므로 일괄 변경은 다른 데이터를 깨뜨린다. 처리는 결과를 본 운영자가 정한다 |
| D6 영문 이름 | 계속 허용한다 | 원본처럼 한글만 받으면 새 정책이 된다. 이슈는 겹침만 다룬다 |
| D7 `nameKey` 위치 | 저장소 안에만 두고 공유 스키마에 넣지 않는다 | 게임 로직이 쓰지 않는 값이다. 병행 토픽이 고치는 스키마와 충돌하지 않고 스냅샷이 키를 덮어쓸 일도 없다 |
| D8 안내 시점 | 이름 단계에서 미리 확인하고 확정에서 다시 판정한다 | 확정에서만 막으면 8단계를 마친 뒤에야 안다. 미리 확인만 하면 경합을 막지 못한다 |
| D9 오류 코드 | 기존 `rule_rejected`를 쓴다 | 형식과 단계는 맞고 규칙이 막은 경우다. 새 코드는 프로토콜 번호를 올리고 클라이언트 표를 고치게 한다 |
| D10 이름 존재 노출 | 삭제된 이름을 구분하지 않고 같은 문구로 알린다 | 이름 중복 안내에는 존재 여부가 드러날 수밖에 없고, 사용자정보 명령이 이미 이름으로 조회한다. 소켓은 인증과 유량 제한을 지난다 |

## 5. Non-goals

- 결혼·이혼 공지와 청혼 통지의 반복 제한(#409의 둘째 항목). 정책 결정이 따로 필요하다.
- 기존 겹친 캐릭터의 이름 변경·삭제·병합, 이름 변경 기능.
- 결혼·패거리의 "둘 이상이면 거부" 방어 제거. 기존 데이터 때문에 남긴다.
- `findActiveByName`의 후보 규칙 변경(`KIM`을 `kim`으로 찾지 못하는 알려진 차이).
- 한글 전용 이름 강제, 전각·유니코드 유사 글자 막기, 패거리 이름의 대소문자.

## 6. Open Questions

없다. 갈림길은 모두 §4에서 정했다.

## 7. Related Documents

- 원본: `legacy/muhan/src/command1.c:66-90·693-709`, `misc.c:50-68`
- [`account-character.md`](../../specs/account-character.md), [`persistence.md`](../../specs/persistence.md) — 생성 대화와 저장소
- [`marriage.md`](../../specs/marriage.md), [`family-guild.md`](../../specs/family-guild.md) — 알려진 한계와 `ops:family` 선례
- [`session-entry.md`](../../specs/session-entry.md) — 오류 배너와 일시 오류
