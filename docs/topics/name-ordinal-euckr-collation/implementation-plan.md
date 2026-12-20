# Implementation Plan: name-ordinal-euckr-collation

## Overview

오라클이 `strcmp` 이름 정렬 삽입으로 유지하는 다섯 목록(방 플레이어·방 몬스터·소지품·방 바닥 아이템·컨테이너 내용물)을 포트에서 같은 순서로 유지한다. 먼저 shared에 EUC-KR 바이트 `strcmp`와 같은 부호를 내는 `compareEucKr`를 만든다(정적 KS X 1001 표 + CP949 확장 한글 알고리즘 + 범위 밖 0xFF 키). 이 함수는 실데이터 원 바이트로 만든 골든 fixture로 검증한다. 그 위에 server의 삽입 도우미(`world/nameOrder.ts`)를 두고, 목록별 삽입 지점·읽기 지점을 차례로 바꾼다. 클라이언트 점유자 델타도 같은 비교로 제자리에 넣는다. 차이 기록과 기준 문서는 새 규칙으로 고친다. 와이어 스키마와 `PROTOCOL_VERSION`은 바꾸지 않는다(D7). 각 Story는 커밋 하나이고, 단독으로 테스트·타입 검사를 통과한다.

### 공통 가드 (모든 Story의 Completion Criteria에 포함)

- `git diff --name-only -- legacy/muhan data/world`가 빈 출력이고, `git status --porcelain -- legacy/muhan data/world`도 빈 출력이다(새 파일 포함). `legacy/muhan/objmon`은 S3 생성기가 읽기만 한다.
- `packages/port`에는 스펙이 지정한 표 생성기 `packages/port/ksx1001Table.js` 하나만 추가된다. S1은 `git status --porcelain -- packages/port`가 `?? packages/port/ksx1001Table.js` 한 줄만 출력하고, S2~S10은 빈 출력이다.
- `wc -l < packages/server/src/ws/liveWorldWiring.ts`가 **797 이하**다(계획 작성 시점 develop `c9a70639` 기준 797줄). 이 토픽은 이 파일을 바꾸지 않는다.
- `packages/shared/src/protocol/version.ts`를 바꾸지 않는다: `git diff --name-only -- packages/shared/src/protocol` 빈 출력(D7).

### 병행 토픽과 겹치는 지점

| 병행 토픽 | 겹치는 파일 | 이 계획의 처리 |
|---|---|---|
| `pvp-gate-opening` | `ws/assembleDeathSeams.ts`(PvP 사망 장비 낙하가 `placeDeathDrops`를 공유할 가능성), `ws/handlers/attack.test.ts` | S6에서 `assembleDeathSeams.ts`는 :285·:463의 `room.items.push(...)` 두 줄만 `insertFloorItem` 루프로 바꾸고 다른 줄은 건드리지 않는다. 공격 서수 회귀(`고 2`)는 `attack.test.ts`에 넣지 않고 새 파일 `ws/handlers/attack.nameOrder.test.ts`에 둔다. `ws/pvpWiring.ts`·`combatCommandDeps.ts`·프로토콜 이벤트·`version.ts`는 건드리지 않는다. 병합 순서에 따라 `assembleDeathSeams.ts` 텍스트 충돌이 날 수 있으며, 충돌은 두 줄 범위다 |
| `bank-write-behind-coordination` | `world/liveCharacterEntry.ts`(hydrate :262-276), `ws/handlers/shopTrade.ts`, `docs/specs/save-policy.md`·`persistence.md` | S8은 `liveCharacterEntry.ts`의 머리말 주석(:44, :57-70)만 고치고 hydrate 본문은 바꾸지 않는다. `shopTrade.ts`는 :34 import와 :98 호출 이름 두 줄만 바꾼다. S10은 save-policy.md·persistence.md에서 순서 문장(:101·:148·:157, save-policy.md:176)만 고치고 은행·write-behind 절은 건드리지 않는다. `save/`·`bank/`·`ws/liveEntryWiring.ts`·`ws/liveWorldWiring.ts`는 건드리지 않는다 |

## Spec Reference
> Based on: `docs/topics/name-ordinal-euckr-collation/spec.md`

## Story List

### [x] Story 1: KS X 1001 정적 표와 표 생성기
- **Type**: tdd
- **Goal**: 변환기와 같은 Node 디코더로 만든 KS X 1001 93행×94칸 정적 표를 shared에 커밋하고, 그 표가 디코더 결과와 칸마다 같음을 테스트로 고정한다(스펙 §3.1, D1·D2).
- **Tasks**:
  - [x] T1.1 — Write ksx1001Table.test.ts asserting rows match the Node euc-kr decoder
    - 위치: `packages/shared/src/naming/ksx1001Table.test.ts`
    - lead 0xA1~0xFD(93행) × trail 0xA1~0xFE(94칸)마다 `new TextDecoder('euc-kr', { fatal: true })`로 2바이트를 디코드한다. 성공이면 표 칸이 그 문자와 같고, 실패(throw)면 표 칸이 빈 칸 표시다.
    - 빈 칸이 아닌 칸 수가 8,412이고, 코드포인트가 중복되지 않는다.
    - KS 한글 2,350자(lead 0xB0~0xC8, trail 0xA1~0xFE)의 코드포인트가 바이트 순으로 단조 증가한다(스펙 §1.1의 사실 고정).
    - 호환 자모(A4A1~A4D3 → U+3131~)도 바이트 순으로 단조 증가한다.
    - 행 수 93, 행마다 길이 94(코드포인트 단위)를 단언한다.
  - [x] T1.2 — Add packages/port/ksx1001Table.js generator (CommonJS, no deps)
    - parseRoom.js:37·templates.js:29와 같은 `new TextDecoder('euc-kr', { fatal: true })`로 표를 만든다.
    - 사용법: `node packages/port/ksx1001Table.js <출력 경로>`. 인자가 없으면 사용법을 stderr에 쓰고 exit 1.
    - 빈 칸 표시는 U+0000으로 하고, TS 소스에는 `\u0000` 이스케이프로 쓴다(KS X 1001은 U+0000에 매핑되지 않는다). 출력 TS는 `export const KSX1001_ROWS: readonly string[]` 한 개와 생성 출처·재생성 명령을 적은 머리말만 담는다.
    - 출력은 결정적이어야 한다(타임스탬프를 넣지 않는다). 빌드·테스트 스크립트에 연결하지 않는다.
  - [x] T1.3 — Generate packages/shared/src/naming/ksx1001Table.ts with the generator
    - `node packages/port/ksx1001Table.js packages/shared/src/naming/ksx1001Table.ts`로 생성한다. 생성 파일에 prettier를 돌리지 않는다(재생성 결정성 유지). lint가 생성 파일에서 실패할 때만 eslint·prettier 무시 대상에 이 파일 하나를 추가한다.
- **Completion Criteria**:
  - [x] `pnpm --filter shared exec vitest run src/naming/ksx1001Table.test.ts` 통과(93×94 대조, 8,412칸, 중복 없음, 한글·호환 자모 단조 증가)
  - [x] 생성 파일을 `git add`한 뒤 `node packages/port/ksx1001Table.js packages/shared/src/naming/ksx1001Table.ts`를 다시 실행하면 `git diff --exit-code -- packages/shared/src/naming/ksx1001Table.ts`가 exit 0(결정적 재생성)
  - [x] `node packages/port/ksx1001Table.js`(인자 없음)가 exit 1
  - [x] `pnpm --filter @muhan/port lint`·`pnpm --filter @muhan/port test` 통과(기존 변환기 테스트 회귀 없음)
  - [x] `pnpm --filter shared type-check`·`pnpm --filter shared lint` 통과
  - [x] 공통 가드: `git diff --name-only -- legacy/muhan data/world` 빈 출력, `git status --porcelain -- legacy/muhan data/world` 빈 출력, `git status --porcelain -- packages/port`가 `?? packages/port/ksx1001Table.js` 한 줄, `wc -l < packages/server/src/ws/liveWorldWiring.ts` ≤ 797
- **Done**: 24dbf30a42dc016e11e7ce7908d70dc7011a4161
- **Commit**: `feat(shared): KS X 1001 정적 표와 표 생성기를 더한다`
  ```
  변환기와 같은 Node euc-kr 디코더로 lead A1~FD, trail A1~FE 칸을 펼친
  정적 표를 생성해 커밋한다. 생성기는 packages/port/ksx1001Table.js이고
  수동 실행만 한다. 표 검증 테스트가 Node 디코드 변화를 잡는다.
  ```

### [x] Story 2: EUC-KR strcmp 비교 함수 `compareEucKr`
- **Type**: tdd
- **Goal**: 모든 이름 쌍에 대해 EUC-KR 바이트 `strcmp`(unsigned char)와 같은 부호를 내는 전순서 비교 `compareEucKr`·`eucKrKey`를 shared에서 공개한다(목표 1, D1·D3·D10).
- **Tasks**:
  - [x] T2.1 — Write fixed-vector tests for eucKrKey and compareEucKr
    - 위치: `packages/shared/src/naming/eucKrCollation.test.ts`
    - `eucKrKey('갂')`=`[0x81,0x41]`, `똠`=8C63, `햏`=C164, `쀍`=97CD. 표에 없는 한글 음절 8,822자를 코드포인트 순으로 돌면 마지막 키가 C652이고 키가 모두 다르다.
    - `똠` < `가`(8C63 < B0A1), 한자 `永`(E7B5) > 한글 `힝`, 전각 `Ｎ`(A3CE) < `가`(JS 기본 비교와 반대임을 함께 단언), U+FFFD·이모지가 같은 위치의 ASCII·KS·확장 한글 모두보다 뒤, ASCII 대소문자 바이트 순(`A` < `a`), 접두 관계(`고블린` < `고블린 대장`), `compareEucKr(x, x) === 0`.
    - 펼친 KS X 1001 Map이 8,412항목이다(모듈의 내부 접근자로 확인하고 `index.ts`에서는 내보내지 않는다).
  - [x] T2.2 — Write fast-check property tests against Buffer.compare
    - 위치: `packages/shared/src/naming/eucKrCollation.property.test.ts`
    - 바이트 공간 생성: 원소는 ASCII(0x20~0x7E) 1바이트와 표에서 디코드되는 KS 2바이트 칸을 섞고, 공통 접두 풀에서 앞부분을 뽑아 접두가 같은 쌍이 자주 나오게 한다. 바이트를 `TextDecoder('euc-kr', { fatal: true })`로 디코드해 이름을 얻는다.
    - `Math.sign(compareEucKr(na, nb)) === Math.sign(Buffer.compare(ba, bb))`, `Buffer.from(eucKrKey(decode(b)))`가 `b`와 같다.
    - 전순서: 임의 Unicode 문자열(확장 한글·이모지·U+FFFD·라틴 확장 포함, `fc.fullUnicodeString` 계열)에서 반대칭, 반사, 단사(`a !== b`면 0 아님), 정렬 결과의 이웃 쌍이 모두 음수(추이성 모순 없음).
    - 참조(Buffer 비교·ICU 디코더)는 비교 함수의 인코드 경로를 import하지 않는다.
  - [x] T2.3 — Implement packages/shared/src/naming/eucKrCollation.ts
    - `KSX1001_ROWS`를 모듈 로드 때 1회 `Map<codepoint, code>`로 펼친다. 빈 칸(U+0000)은 건너뛴다.
    - 문자별 키: U+0000~007F → 1바이트, 표에 있는 문자 → 2바이트, 표에 없는 한글 음절(U+AC00~D7A3) → CP949 확장 코드 2바이트, 그 밖 → `0xFF, cp>>16, (cp>>8)&0xFF, cp&0xFF` 4바이트. 문자열은 코드포인트 단위로 순회한다(서로게이트 쌍 처리).
    - CP949 확장 칸 순서: lead 0x81~0xC6, lead 0x81~0xA0은 trail 0x41~5A·0x61~7A·0x81~FE(178칸), lead 0xA1~0xC6은 0x41~5A·0x61~7A·0x81~A0(84칸). 표 없이 "KS 한글 집합에 없는 음절의 순번"으로 계산한다(순번 표는 모듈 로드 때 1회 계산해도 된다).
    - `eucKrKey(name): Uint8Array`, `compareEucKr(a, b): number`(부호만 의미). 키 캐시를 두지 않는다. 비교는 문자 단위로 앞에서부터 해도 되며, 결과는 키 바이트 사전순과 같아야 한다.
  - [x] T2.4 — Export compareEucKr and eucKrKey from packages/shared/src/index.ts
  - [x] T2.5 — Measure table expansion and 100k comparisons of 40-char names
    - 스크래치 스크립트로만 측정하고 커밋하지 않는다. 결과(표 펼치기 ms, 비교 10만 회 ms)를 Story 보고서에 적어 PR 본문에 옮긴다. 차단 기준은 두지 않는다.
- **Completion Criteria**:
  - [x] `pnpm --filter shared exec vitest run src/naming/eucKrCollation` 통과(고정 벡터 + property 두 파일)
  - [x] `grep -nE 'compareEucKr|eucKrKey' packages/shared/src/index.ts`가 두 이름의 export를 출력한다
  - [x] property 테스트 파일에 `Buffer.compare`와 `TextDecoder('euc-kr'`가 있고, 기대 부호 계산에 `eucKrKey`·`compareEucKr`를 쓰지 않는다(키 왕복 단언 제외) — 리뷰로 확인
  - [x] `pnpm --filter shared test`(커버리지 포함)·`pnpm --filter shared type-check`·`pnpm --filter shared lint` 통과
  - [x] 측정 결과(표 펼치기·비교 10만 회 시간)가 Story 보고서에 있다
  - [x] 공통 가드: `git diff --name-only -- legacy/muhan data/world` 빈 출력, `git status --porcelain -- legacy/muhan data/world packages/port` 빈 출력, `wc -l < packages/server/src/ws/liveWorldWiring.ts` ≤ 797
- **Done**: 85bfbfcabcbeeba1a96d9944a109d96222093f89
- **Commit**: `feat(shared): EUC-KR 바이트 strcmp와 같은 이름 비교 함수를 더한다`
  ```
  KS X 1001 표, 표에 없는 한글 음절의 CP949 확장 코드, 그 밖 문자의
  0xFF 4바이트 키를 이어 붙여 바이트 사전순으로 비교한다. 접두 없는
  키라 문자별 비교와 같고 단사 전순서다. 서버·클라이언트가 함께 쓴다.
  ```

### [x] Story 3: 원본 이름 원 바이트 골든 fixture
- **Type**: tdd
- **Goal**: `legacy/muhan/objmon` 몬스터·아이템 레코드의 이름 원 바이트를 `Buffer.compare`로 정렬한 골든 fixture를 만들고, `approve`로 `compareEucKr` 정렬과 대조한다(스펙 §8 실데이터 골든 fixture).
- **Tasks**:
  - [x] T3.1 — Write nameOrderFixture.test.ts for generator, fixture file, and approve
    - 위치: `packages/shared/src/oracle/generators/nameOrderFixture.test.ts`
    - 손계산 lock: 데이터에 실재하는 한자·전각·기호 이름 각 1개와 한글 이름 1개를 골라, 원 바이트 첫 바이트로 손계산한 상대 순서를 기대값으로 직접 적는다.
    - `buildFixture`가 `goldenFixtureSchema`를 통과하고 `fn === 'name_order'`, `oracle.method === 'manual'`, `oracle.source`가 `legacy/muhan/objmon` 레코드와 `strcmp` 출처를 적는다. 주입 clock으로 `generatedAt`이 결정적이다.
    - 체크인 `fixtures/name_order.json`이 스키마를 통과하고 `cases`가 `buildCases()`와 같다.
    - 체크인 fixture의 이름 집합에 CJK 한자(U+4E00~9FFF) 1개 이상, 전각(U+FF00~FFEF) 1개 이상, 기호(KS 0xA1·0xA2·0xA6·0xA8·0xA9 행 문자) 1개 이상이 있고, U+FFFD를 담은 이름은 없다.
    - `approve(fixture, (input) => [...input.names].sort(compareEucKr))`가 통과한다.
  - [x] T3.2 — Implement packages/shared/src/oracle/generators/nameOrderFixture.ts
    - `legacy/muhan/objmon`의 `o00`~`o26`(352B 레코드)·`m00`~`m28`(1184B 레코드) 중 존재하는 파일을 읽는다. 레코드 크기와 name 오프셋(0, 80B, NUL까지)은 templates.js:4·:13·:20의 값을 독립 상수로 옮겨 적는다(CommonJS 변환기를 import하지 않는다).
    - 빈 이름 레코드는 건너뛴다. `TextDecoder('euc-kr', { fatal: true })`로 디코드가 실패하는 이름(U+FFFD가 될 이름)은 뺀다. 같은 바이트 이름은 하나만 둔다.
    - 케이스: `input.names`는 파일·레코드 순 이름 목록, `expected`는 원 바이트를 `Buffer.compare`로 정렬한 이름 목록. 목록을 묶음(몬스터 전체, 아이템 전체, 한자·전각·기호 이름과 같은 첫 글자 한글 이름을 섞은 소집합)으로 나눠 불일치 diff가 읽히게 한다.
    - 생성기는 `compareEucKr`·`eucKrCollation`을 import하지 않는다(anti-tautology). 기존 생성기처럼 `writeFixtureFile`을 re-export하고 머리말에 tsx 재생성 명령을 적는다.
  - [x] T3.3 — Generate and check in packages/shared/src/oracle/fixtures/name_order.json
- **Completion Criteria**:
  - [x] `pnpm --filter shared exec vitest run src/oracle/generators/nameOrderFixture.test.ts` 통과(손계산 lock, 스키마, 체크인 일치, 한자·전각·기호 포함, U+FFFD 제외, approve)
  - [x] `grep -nE 'compareEucKr|eucKrCollation' packages/shared/src/oracle/generators/nameOrderFixture.ts`가 exit 1, 출력 없음
  - [x] 머리말의 재생성 명령(같은 clock 인자)을 다시 실행한 뒤 `git diff --exit-code -- packages/shared/src/oracle/fixtures/name_order.json`이 exit 0
  - [x] `pnpm --filter shared test`·`pnpm --filter shared type-check`·`pnpm --filter shared lint` 통과
  - [x] 공통 가드: `git diff --name-only -- legacy/muhan data/world` 빈 출력, `git status --porcelain -- legacy/muhan data/world packages/port` 빈 출력, `wc -l < packages/server/src/ws/liveWorldWiring.ts` ≤ 797
- **Done**: b638a828a4d25f5ffac325c3ed9571b8691bcf0f
- **Commit**: `test(shared): 원본 이름 원 바이트 정렬 골든 fixture를 더한다`
  ```
  legacy objmon 레코드의 이름 바이트를 Buffer.compare로 정렬한 순서를
  기록하고 compareEucKr 정렬과 대조한다. 한자·전각·기호 이름을 포함하고
  디코드가 실패하는 이름은 뺀다.
  ```

### [x] Story 4: 서버 삽입 도우미 `world/nameOrder.ts`
- **Type**: tdd
- **Goal**: 오라클 `add_crt_rom`·`add_obj_rom`·`add_obj_obj` 삽입 루프와 점유자 이름 순서 읽기를 재현하는 순수(+라이브 가변 carve-out) 도우미를 만든다(스펙 §3.2). 이 Story에서는 호출부를 바꾸지 않는다.
- **Tasks**:
  - [x] T4.1 — Write nameOrder.test.ts with an independent Buffer-based oracle loop
    - 위치: `packages/server/src/world/nameOrder.test.ts`
    - 테스트 안에 오라클 루프를 독립 구현한다: 이름을 KS 표 칸 + ASCII 바이트 열로 생성(`Buffer`)하고 `TextDecoder('euc-kr')`로 디코드해 이름을 얻으며, 참조는 "`Buffer.compare(기존, 새것) > 0`(동률이면 adjustment 비교)인 첫 원소 앞, 없으면 끝"으로 넣는다. 참조는 `compareEucKr`를 import하지 않는다.
    - property: 임의 초기 목록(미정렬 포함) + 임의 삽입열에서 `insertCreature`·`insertFloorItem`·`withContained` 결과가 참조와 같다.
    - 고정 케이스: 동률은 기존 원소 뒤에 붙음, `adjustment` 2차 키(같은 이름이면 작은 adjustment가 앞), 미정렬 초기 목록 `[나, 가]`에 `다`를 넣으면 `[나, 가, 다]`(전체 정렬 `[가, 나, 다]`와 다름)이고 `가`를 넣으면 첫 원소 `나`가 더 크므로 `[가, 나, 가]`가 되는 사례.
    - `withContained`는 입력 배열을 바꾸지 않고 `{ contains, index }`를 돌려준다.
    - `orderOccupants`: 도착 순서와 무관한 이름 순서, `nameOf`가 `undefined`·빈 문자열을 돌려준 id 제외, 입력 `Set`을 바꾸지 않음.
  - [x] T4.2 — Implement packages/server/src/world/nameOrder.ts
    - `compareObjectOrder(a, b)` = `compareEucKr(a.name, b.name)`, 0이면 `a.adjustment - b.adjustment`. 인자 타입은 `{ readonly name: string; readonly adjustment: number }`.
    - `insertionIndex(list, item, cmp)` = `cmp(list[i], item) > 0`인 첫 `i`, 없으면 `list.length`. 목록이 정렬돼 있다고 가정하지 않는다.
    - `insertCreature(room, creature)` — 이름만 비교해 `room.creatures`를 `splice`로 제자리 삽입(기존 `push`와 같은 carve-out, 머리말에 근거 기록).
    - `insertFloorItem(items, item)` — `compareObjectOrder`로 제자리 삽입(`room.items`·바닥 컨테이너 `contains`용).
    - `withContained(contains, item)` — 불변 버전, `{ contains, index }` 반환.
    - `orderOccupants(ids: Iterable<string>, nameOf)` — 이름이 해석되는 점유자를 `{ characterId, name }[]`로 만들어 `compareEucKr(name)` 순으로 정렬한 새 배열. 이름이 unique라 안정 정렬 가정이 필요 없음을 주석에 적는다.
    - `nameOrder.ts`는 `items/`를 import하지 않는다(S8에서 items가 이 모듈을 import하므로 순환 방지).
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/world/nameOrder.test.ts` 통과(참조 대조 property, 동률·adjustment·미정렬 고정 케이스, `withContained` 불변, `orderOccupants`)
  - [x] 테스트의 참조 구현이 `Buffer.compare`로 기대값을 계산하고 `compareEucKr`를 쓰지 않는다 — 리뷰로 확인
  - [x] `grep -n "from '../items" packages/server/src/world/nameOrder.ts`가 exit 1, 출력 없음
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint` 통과
  - [x] 공통 가드: `git diff --name-only -- legacy/muhan data/world` 빈 출력, `git status --porcelain -- legacy/muhan data/world packages/port` 빈 출력, `wc -l < packages/server/src/ws/liveWorldWiring.ts` ≤ 797
- **Done**: f4322295bb0ff88cc5a2e954658b76a9418e2583
- **Commit**: `feat(server): 오라클 이름 정렬 삽입을 재현하는 도우미를 더한다`
  ```
  첫 번째로 더 큰 원소 앞에 넣는 add_crt_rom/add_obj_rom 루프를 그대로
  옮기고, 아이템은 이름이 같으면 adjustment로 비교한다. 점유자는 이름
  순으로 읽는다. 호출부는 아직 바꾸지 않는다.
  ```

### [x] Story 5: 방 몬스터 삽입 순서
- **Type**: tdd
- **Goal**: 몬스터 추가 4곳을 `insertCreature`로 바꿔 `room.creatures`가 오라클 순서가 되고, 공격 서수가 그 순서를 따른다(목표 2, D6).
- **Tasks**:
  - [x] T5.1 — Write regression tests for spawn order and attack ordinal
    - `world/spawn.test.ts`·`randomSpawn.test.ts`·`invasion.test.ts`·`creatureDeath.test.ts`(소환)에 "기존 몬스터 뒤 끝에 붙지 않고 이름 순서 자리에 들어간다" 케이스를 하나씩 더한다.
    - 새 파일 `ws/handlers/attack.nameOrder.test.ts`: `고블린 대장`이 먼저, `고블린`이 나중에 스폰된 방에서 `고 2` 공격이 `고블린 대장`을 고른다(스폰 순서와 무관하게 `고블린`이 1번). 병행 토픽 충돌을 피하려고 `attack.test.ts`는 고치지 않는다.
  - [x] T5.2 — Replace room.creatures.push with insertCreature at four sites
    - `world/spawn.ts:187`, `world/randomSpawn.ts:123`, `world/invasion.ts:91`, `world/creatureDeath.ts:81`. 동명 MPERMT 계산(spawn.ts:177-179)은 그대로다.
  - [x] T5.3 — Update roomTargetResolvers comments and monster resolver test notes
    - `world/roomTargetResolvers.ts` 머리말 "알려진 divergence — 서수 기준 순서"(:59-71) 중 몬스터(`first_mon`) 부분(바닥 아이템은 S6에서 고친다)을 "삽입이 오라클 순서를 만든다"로 고친다(플레이어 부분은 S7).
    - `world/roomTargetResolvers.test.ts` :146-160 몬스터 테스트는 "리졸버가 배열 순서를 쓴다"를 계속 단언하고 주석만 고친다.
  - [x] T5.4 — Fix existing tests that relied on arrival order of creatures
    - 깨지는 테스트는 새 순서로 기대값만 고치고, 검증하던 게이트·문구가 그대로인지 확인한다. seeded rng 테스트는 rng 소비 순서가 바뀌지 않았는지 본다(§5 Non-goals: tick 순회 순서 자체는 바꾸지 않는다).
- **Completion Criteria**:
  - [x] `grep -rn 'room.creatures.push' packages/server/src --include='*.ts' --exclude='*.test.ts' --exclude='*.testutil.ts'`가 exit 1, 출력 없음
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/attack.nameOrder.test.ts src/world/spawn src/world/randomSpawn src/world/invasion src/world/creatureDeath src/world/roomTargetResolvers` 통과
  - [x] `git diff --name-only -- packages/server/src/ws/handlers/attack.test.ts`가 빈 출력(병행 토픽 보존)
  - [x] `pnpm --filter server test`·`pnpm --filter server type-check`·`pnpm --filter server lint` 통과
  - [x] 공통 가드: `git diff --name-only -- legacy/muhan data/world` 빈 출력, `git status --porcelain -- legacy/muhan data/world packages/port` 빈 출력, `wc -l < packages/server/src/ws/liveWorldWiring.ts` ≤ 797
- **Done**: d2130f0bdec0232301f31634eac69b60f22cc6e0
- **Commit**: `feat(server): 방 몬스터를 오라클 이름 순서 자리에 넣는다`
  ```
  고정 스폰·랜덤 스폰·침공·소환이 끝에 붙이던 몬스터를 첫 번째로 더 큰
  이름 앞에 넣는다. 공격·주문·봐의 서수가 원본처럼 이름 순서를 따른다.
  ```

### [x] Story 6: 방 바닥 아이템과 컨테이너 내용물 삽입 순서
- **Type**: tdd
- **Goal**: 바닥 추가 5곳·바닥 컨테이너 2곳을 `insertFloorItem`으로, 소유 컨테이너 2곳을 `withContained`로 바꿔 바닥·내용물 순서가 (이름, adjustment) 오라클 삽입이 된다(목표 2·3, D9).
- **Tasks**:
  - [x] T6.1 — Write handler regression tests for floor and container order
    - 버리기 뒤 `room.items`·`world:room.items` 순서, `모두` 버리기 여러 개가 원래 넣던 순서대로 하나씩 삽입된 결과, `냥` 버리기, 몬스터 처치 드롭 위치, 플레이어 사망 드롭 위치, 넣기(소유·바닥 컨테이너, `모두` 넣기 포함) 뒤 봐 내용물 순서와 꺼내기 서수.
    - 기존 테스트 파일(`carriedToFloor`·`dropAll`·`dropGold`·`put`·`putAll`·`assembleDeathSeams` 테스트, `items/containerContents.test.ts`)에 케이스를 더한다. `assembleDeathSeams` 케이스는 기존 테스트 파일 끝에 독립 `describe`로 추가해 병행 토픽과 겹치는 범위를 줄인다.
  - [x] T6.2 — Replace floor appends with insertFloorItem at seven sites
    - `ws/handlers/carriedToFloor.ts:86`, `dropAll.ts:79`(`push(...floors)` → 순서대로 루프), `dropGold.ts:63`, `ws/assembleDeathSeams.ts:285`·`:463`(isolateStep 콜백 안에서 루프, 그 외 줄은 건드리지 않음), 바닥 컨테이너 `put.ts:156`·`putAll.ts:113`.
  - [x] T6.3 — Use withContained in addToOwnedContainer and putAll withPutContents
    - `items/containerContents.ts:18` `addToOwnedContainer`의 `[...container.contains, contained]`를 `withContained`로 바꾼다(put.ts:189 호출부는 그대로).
    - `ws/handlers/putAll.ts:68` `withPutContents`는 `put` 목록을 순서대로 `withContained`로 접는다.
    - 줍기·꺼내기의 제거(`splice`·`filter`)는 바꾸지 않는다.
  - [x] T6.4 — Fix existing tests that expected end-append on floor and containers
- **Completion Criteria**:
  - [x] `grep -rnE 'room\.items\.push|contains\.push' packages/server/src --include='*.ts' --exclude='*.test.ts' --exclude='*.testutil.ts'`가 exit 1, 출력 없음
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/carriedToFloor src/ws/handlers/dropAll src/ws/handlers/dropGold src/ws/handlers/put src/ws/assembleDeathSeams src/items/containerContents` 통과
  - [x] `git diff -U0 -- packages/server/src/ws/assembleDeathSeams.ts`의 변경 hunk가 :285·:463 주변과 import 1줄에만 있다(병행 토픽 보존)
  - [x] `pnpm --filter server test`·`pnpm --filter server type-check`·`pnpm --filter server lint` 통과
  - [x] 공통 가드: `git diff --name-only -- legacy/muhan data/world` 빈 출력, `git status --porcelain -- legacy/muhan data/world packages/port` 빈 출력, `wc -l < packages/server/src/ws/liveWorldWiring.ts` ≤ 797
- **Done**: 460d4c13a3dba89129a00ce0c6b737f4890704c9
- **Commit**: `feat(server): 바닥 아이템과 컨테이너 내용물을 이름 순서로 넣는다`
  ```
  버리기·모두 버리기·냥 버리기·처치 드롭·사망 드롭과 넣기·모두 넣기가
  끝에 붙이던 아이템을 이름, adjustment 순 첫 번째로 더 큰 원소 앞에
  넣는다. 여러 개는 원래 순서대로 하나씩 넣는다.
  ```

### [x] Story 7: 방 플레이어를 이름 순서로 읽기
- **Type**: tdd
- **Goal**: 플레이어 리졸버와 방 표시가 `room.occupants`(Set)를 도착 순서가 아니라 `orderOccupants` 이름 순서로 읽는다(목표 2, D5).
- **Tasks**:
  - [x] T7.1 — Rewrite player resolver test to assert name order regardless of arrival
    - `world/roomTargetResolvers.test.ts` :189-200: `테이`가 먼저, `테스토스`가 나중에 도착해도 `테 1`이 `테스토스`(둘째 글자 `스` BDBA < `이` C0CC)다. 투명 점유자는 서수 슬롯을 쓰지 않는 기존 단언을 유지한다.
    - `world/roomView.test.ts`: 투영 점유자 순서가 이름 순서이고(관찰자 본인 포함), 숨은 점유자에게 이름 리졸버를 부르지 않는 기존 계약 테스트가 그대로 통과한다.
  - [x] T7.2 — Order player resolver candidates with orderOccupants
    - `createRoomPlayerResolver`(roomTargetResolvers.ts:311): `orderOccupants(room.occupants, (id) => resolveTargetableOccupantName(resolveCharacterName, resolveActorFlags, id, observer))`로 후보를 세운다. id 리졸버(`createRoomPlayerByIdResolver`)는 바꾸지 않는다.
  - [x] T7.3 — Apply orderOccupants after the visibility filter in createRoomViewProjector
    - roomView.ts:182: `isHiddenFrom` 필터를 먼저 적용한 id 목록에만 `orderOccupants(visibleIds, nameOf)`를 적용한다. `projectRoomView`는 projector를 쓰므로 따로 바꾸지 않는다.
  - [x] T7.4 — Update player resolver comments and module header divergence note
    - roomTargetResolvers.ts :305-306 주석과 머리말(:59-71)의 플레이어 부분을 "이름 순서로 읽는다(이름이 unique라 `first_ply` 정렬 삽입과 같다)"로 고친다. 머리말의 "알려진 divergence — 서수 기준 순서" 절에 남은 내용이 없으면 절을 지운다.
  - [x] T7.5 — Fix existing tests that relied on occupant arrival order
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/world/roomTargetResolvers src/world/roomView` 통과(이름 순서, 투명 점유자 서수 미소모, 숨은 점유자 이름 미해석 보존)
  - [x] `grep -n '도착 순서' packages/server/src/world/roomTargetResolvers.ts packages/server/src/world/roomView.ts`가 exit 1, 출력 없음
  - [x] `pnpm --filter server test`·`pnpm --filter server type-check`·`pnpm --filter server lint` 통과
  - [x] 공통 가드: `git diff --name-only -- legacy/muhan data/world` 빈 출력, `git status --porcelain -- legacy/muhan data/world packages/port` 빈 출력, `wc -l < packages/server/src/ws/liveWorldWiring.ts` ≤ 797
- **Done**: eac440f602ec2a889bd47b309739a02decb43446
- **Commit**: `feat(server): 방 플레이어 서수와 방 표시를 이름 순서로 읽는다`
  ```
  점유 Set은 그대로 두고 리졸버와 방 표시가 읽을 때 이름 순으로 정렬한다.
  이름이 유일해 원본의 정렬 삽입 리스트와 결과가 같다. 숨은 점유자는
  가시성 필터 뒤에 정렬해 이름을 해석하지 않는다.
  ```

### [x] Story 8: 소지품 순서를 (이름, adjustment, _id)로
- **Type**: tdd
- **Goal**: 진입 정렬과 라이브 삽입이 같은 전순서 `compareInventoryOrder`를 써서 소지품 서수가 오라클 순서가 되고 재접속 전후에 같다(목표 3, D4).
- **Tasks**:
  - [x] T8.1 — Write inventory order tests for insertion, index, and reconnect parity
    - `items/inventoryOrder.test.ts`: 삽입 결과가 `compareInventoryOrder` 전체 정렬과 같음(property), `index`가 새 배열 위치, 동명 `adjustment` 오름차순, (이름, adjustment) 동률이면 `_id` 바이트 순, 입력 배열 불변.
    - `world/overlayPendingObjects.test.ts`(:9·:75): 겹친 결과가 새 순서다.
    - `world/liveCharacterEntry.test.ts` :466: 진입 결과 기대값을 이름 순서로 바꾸고, "같은 문서 집합을 라이브 삽입으로 만든 순서 = 진입 정렬 순서"(재접속 전후 서수 동일)를 더한다. :751-753 주석은 `docs/specs/name-matching.md`를 가리키게 고친다.
    - 핸들러: 줍기·꺼내기·사기의 `inventory:added.index`가 서버 배열 위치와 같다(기존 `get`·`take`·`shopTrade` 테스트에 케이스 추가).
  - [x] T8.2 — Rename insertById/insertAllById to insertByInventoryOrder variants
    - `items/inventoryOrder.ts`: `compareInventoryOrder(a, b)` = `compareObjectOrder`, 0이면 `compareIdBytes(a._id, b._id)`. 반환 형태 `{ inventory, index }`·`{ inventory, inserted }`는 그대로. 제네릭 제약을 `{ _id, name, adjustment }`로 넓힌다.
    - 호출 4곳 이름만 바꾼다: `ws/handlers/get.ts:16·153`, `take.ts:14·188`, `shopTrade.ts:34·98`, `itemHandlerCommon.ts:12·178`. get.ts:120 주석의 함수 이름도 고친다.
  - [x] T8.3 — Sort overlayPendingObjects result with compareInventoryOrder
    - `world/overlayPendingObjects.ts:53`. 머리말(:11) 설명도 고친다. 저장소 `findByOwner`의 `sort({_id:1})`은 그대로 둔다.
  - [x] T8.4 — Update ordering notes in liveCharacterEntry and carriedTargetResolver
    - `world/liveCharacterEntry.ts` 머리말 "순서"(:44)·"알려진 divergence — 인벤 서수"(:57-70)를 새 순서 계약·3차 키·재접속 차이(D4: 비 ObjectId `_id`, 수리처럼 제자리 변경된 동명 아이템)로 바꾼다. hydrate 본문은 건드리지 않는다.
    - `items/carriedTargetResolver.ts` "1단 서수 기준 순서"(:64-71) 차이 기록을 지운다.
  - [x] T8.5 — Fix handler tests whose fixture _id order differs from name order
- **Completion Criteria**:
  - [x] `grep -rnE 'insertById|insertAllById' packages/server/src --include='*.ts'`가 exit 1, 출력 없음
  - [x] `pnpm --filter server exec vitest run src/items/inventoryOrder src/world/overlayPendingObjects src/world/liveCharacterEntry src/ws/handlers/get src/ws/handlers/take src/ws/handlers/shopTrade` 통과(전체 정렬 동등 property, index 위치, 재접속 전후 동일, 동명 adjustment·_id 동률)
  - [x] `git diff -U0 -- packages/server/src/world/liveCharacterEntry.ts`의 변경이 머리말 주석 범위(:40-75 부근)에만 있다(병행 토픽의 hydrate 본문 보존)
  - [x] `git diff -U0 -- packages/server/src/ws/handlers/shopTrade.ts`의 변경이 import 1줄과 호출 1줄뿐이다
  - [x] `git diff --name-only -- packages/server/src/repo`가 빈 출력(`findByOwner` 정렬·저장 문서·인덱스 불변)
  - [x] `pnpm --filter server test`·`pnpm --filter server type-check`·`pnpm --filter server lint` 통과
  - [x] 공통 가드: `git diff --name-only -- legacy/muhan data/world` 빈 출력, `git status --porcelain -- legacy/muhan data/world packages/port` 빈 출력, `wc -l < packages/server/src/ws/liveWorldWiring.ts` ≤ 797
- **Done**: c8c151eda4f8457eefb91a8d3df2368246eab3ff
- **Commit**: `feat(server): 소지품을 이름·adjustment·_id 순서로 정렬하고 넣는다`
  ```
  진입 때 pending 겹치기 정렬과 줍기·꺼내기·사기 삽입이 같은 전순서를
  쓴다. 소지품 서수가 원본처럼 이름 순서를 따르고 재접속 전후에 같다.
  저장소 조회 정렬과 저장 문서는 그대로다.
  ```

### [x] Story 9: 클라이언트 점유자 델타 제자리 삽입
- **Type**: tdd
- **Goal**: `world:presence` 등장 델타가 점유자 목록 끝이 아니라 `compareEucKr(name)` 순 자리에 들어가 서버 `world:room` 순서와 같아진다(목표 4, D8). 와이어 스키마는 바꾸지 않는다.
- **Tasks**:
  - [x] T9.1 — Write presence tests for name-ordered insertion
    - `packages/client/src/transport/presence.test.ts`: `moved-in`·`entered`·`revealed`가 이름 순서 자리에 들어간다. 이름 순으로 정렬된 목록에 델타를 연속 적용한 결과가 같은 점유자 집합을 이름 순으로 정렬한 목록(서버 `world:room` 순서)과 같다(property). 이미 있는 점유자는 그대로, 퇴장 계열 동작은 기존 단언 유지. 전각·한자 이름이 섞인 사례를 하나 둔다.
  - [x] T9.2 — Insert occupants in compareEucKr order in nextOccupants
    - `presence.ts` `nextOccupants`의 `[...occupants, { characterId, name }]`를 "`compareEucKr(o.name, name) > 0`인 첫 자리 앞, 없으면 끝" 불변 삽입으로 바꾼다. `compareEucKr`는 `shared`에서 import한다. 머리말 주석에 순서 근거를 한 줄 더한다.
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/transport/presence.test.ts` 통과
  - [x] `git diff --name-only -- packages/shared/src/protocol packages/shared/src/schema`가 빈 출력(와이어 스키마·`PROTOCOL_VERSION` 불변)
  - [x] `pnpm --filter client test`·`pnpm --filter client type-check`·`pnpm --filter client lint`·`pnpm --filter client build` 통과(표 데이터가 번들에 들어가도 빌드 성공)
  - [x] 공통 가드: `git diff --name-only -- legacy/muhan data/world` 빈 출력, `git status --porcelain -- legacy/muhan data/world packages/port` 빈 출력, `wc -l < packages/server/src/ws/liveWorldWiring.ts` ≤ 797
- **Done**: 8d15d919bdadede79fe11debfc10a70bc2ca9045
- **Commit**: `feat(client): 등장한 점유자를 이름 순서 자리에 넣는다`
  ```
  방 입장·도착·은신 해제 통지로 더하는 점유자를 목록 끝이 아니라 서버와
  같은 EUC-KR 이름 순서 자리에 넣는다. 와이어 형식은 그대로다.
  ```

### [ ] Story 10: 기준 문서의 순서 기록 정정
- **Type**: config
- **Goal**: 기준 문서의 서수·목록 순서 차이 기록(#137 포인터)을 새 순서 규칙으로 바꾸거나 지운다(목표 5, 스펙 §3.6).
- **Tasks**:
  - [ ] T10.1 — Rewrite ordinal divergence section in docs/specs/name-matching.md
    - §알려진 divergence "서수 기준 순서"(:125)를 오라클 순서 규칙(몬스터·바닥·내용물은 삽입, 플레이어는 이름 순 읽기, 소지품은 (이름, adjustment, _id))과 `compareEucKr` 키 규칙(D1·D3)으로 바꾸고, 남는 알려진 차이(U+FFFD 이름, D4 재접속 차이)를 적는다. 후속 목록(:149)에서 #137을 뺀다.
  - [ ] T10.2 — Update items-equipment.md ordering notes
    - :37(`insertById` → `insertByInventoryOrder`·`compareInventoryOrder`), :147·186·197·205·222·368·458·594의 "#137"·"끝에 붙는다"·"`_id` 순" 문장을 새 규칙으로 고친다. :458 벗은 아이템 위치는 "같은 자리 유지(장착 여부만 바뀌고 순서 키가 같다)"로 정리한다.
  - [ ] T10.3 — Update ordering sentences in persistence, live-world-foundation, save-policy
    - `persistence.md` :101(`compareIdBytes`는 3차 키), :148·:157(`findByOwner` `_id` 정렬은 결정적 조회 순서이고 서수 계약이 아님). `live-world-foundation.md` :196(인벤 서수 divergence 해소), :198(정렬 기준 문구). `save-policy.md` :176(겹치기 정렬 기준). 은행·write-behind 절은 건드리지 않는다(병행 토픽).
  - [ ] T10.4 — Update world-view, info-commands, shop-commands, transport-shell notes
    - `world-view.md:137`(방 목록 순서), `info-commands.md:310`(비범위에서 "이름 서수 정렬(#137)" 제거), `shop-commands.md:269`, `transport-shell.md:31`(CastForm "도착 순서 번호" → "목록 순서 번호"). `creature-spawn.md:170`은 몬스터 소지품 순서가 범위 밖이므로 "#137" 포인터만 "이름순 소지품 정렬은 다루지 않는다"로 정리하고 내용은 유지한다.
- **Completion Criteria**:
  - [ ] `grep -rn '#137' docs/specs`가 exit 1, 출력 없음
  - [ ] `grep -rnE 'insertById|insertAllById' docs/specs`가 exit 1, 출력 없음
  - [ ] `grep -n '도착 순서' docs/specs/name-matching.md docs/specs/transport-shell.md`가 exit 1, 출력 없음
  - [ ] `git diff -U0 -- docs/specs/transport-protocol.md`의 변경이 `inventory:added` 항목의 함수 이름(`insertById` → `insertByInventoryOrder`) 한 줄뿐이다(버전 정책·스키마 서술 불변, D7; 구현 중 정정 — 원래 기준은 `insertById` 제거 기준과 충돌)
  - [ ] `git diff --name-only`가 `docs/specs/` 아래 파일만 출력한다
  - [ ] 공통 가드: `git diff --name-only -- legacy/muhan data/world` 빈 출력, `git status --porcelain -- legacy/muhan data/world packages/port` 빈 출력, `wc -l < packages/server/src/ws/liveWorldWiring.ts` ≤ 797
- **Commit**: `docs(specs): 이름 서수와 목록 순서를 원본 정렬 규칙으로 고친다`
  ```
  방 몬스터·바닥·내용물은 이름 순 삽입, 방 플레이어는 이름 순 읽기,
  소지품은 이름·adjustment·_id 순서라는 규칙과 EUC-KR 비교 키를 적고
  남는 차이(디코드 실패 이름, 동명 아이템의 재접속 위치)를 기록한다.
  ```

## 구현 순서와 의존 관계

| Story | 선행 | 비고 |
|---|---|---|
| S1 표 | — | |
| S2 비교 함수 | S1 | |
| S3 골든 fixture | S2 | approve가 `compareEucKr`를 쓴다 |
| S4 삽입 도우미 | S2 | |
| S5 몬스터 | S4 | |
| S6 바닥·내용물 | S4 | S5와 독립 |
| S7 플레이어 | S4 | S5의 머리말 수정 뒤에 하면 roomTargetResolvers.ts 충돌이 없다 |
| S8 소지품 | S4 | |
| S9 클라이언트 | S2 | 서버 Story와 독립 |
| S10 문서 | S5~S9 | 코드 이름(`insertByInventoryOrder` 등)이 확정된 뒤 |

## 위험과 대응

- **Node ICU 디코더 차이**: 표가 Node 24(ICU 78.3) 디코더로 만들어진다. Node 버전이 바뀌면 S1 표 검증 테스트와 S2 property가 실패해 드러난다(D2). 대응은 표 재생성 여부를 판단하는 것이며, 자동 재생성은 하지 않는다.
- **기존 테스트 대량 수정**: S5~S8에서 도착 순서·`_id` 순서에 기댄 테스트가 깨질 수 있다. 기대값만 새 순서로 고치고, 테스트가 검증하던 게이트·문구가 그대로인지 Story마다 리뷰한다. seeded rng 테스트는 tick 순회가 바뀌지 않았음을 확인한다(Non-goals).
- **items → world 의존**: S8에서 `items/inventoryOrder.ts`가 `world/nameOrder.ts`의 `compareObjectOrder`를 import한다. S4가 `nameOrder.ts`에서 items import를 금지해 순환을 막는다.
- **병행 토픽 텍스트 충돌**: 위 "병행 토픽과 겹치는 지점" 표대로 변경 범위를 줄 단위로 제한한다. 먼저 병합되는 쪽에 맞춰 재병합하고, 충돌은 해당 줄 범위에서 해결한다.
- **클라이언트 번들 크기**: 표 데이터(UTF-8 약 26KB)가 들어간다(D8). S9에서 `client build` 성공만 확인하고 크기 기준은 두지 않는다.
