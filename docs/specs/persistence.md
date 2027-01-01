# 영속화 기반 (E2-1)

> MongoDB 네이티브 연결, Zod 문서 스키마 4종, 생성자 주입 repository 계층, 부팅 시 방 전량을 인메모리 그래프로 로드하는 방식을 정한 기준 문서.

## 개요

무한 포팅의 영속화 계층의 기반이다. [`monorepo.md`](monorepo.md)(E1)가 만든 pnpm workspace(`shared`/`server`/`port`/`client`)를 그대로 쓰고, ADR([`architecture.md`](architecture.md) D2)가 규정한 **인메모리 기준 그래프(authoritative) + MongoDB DB-네이티브 세이브** 구조를 확립한다. 원작의 `load_rom` LRU+write-back 캐시(오라클 A4 §9)는 폐기한다. 대신 부팅 시 월드 전체를 인메모리로 읽어 라이브 그래프로 쓴다.

두 경계가 이 토픽의 핵심이다.

1. **인메모리 기준 그래프 ↔ MongoDB 경계** — `data/world` JSON이 콘텐츠 기준이며, 부팅 시 `Map<roomNumber, RoomNode>`로 전량 로드된다. MongoDB는 플레이어 소유 상태(character, object, bankAccount)와 방 런타임 상태(roomState)만 담당한다.
2. **단일소유 `object.owner` ↔ 파생 뷰 경계** — character와 bankAccount는 인벤토리/보관 배열을 기준 데이터로 저장하지 않는다. 대신 `object.owner`를 역참조해 조회 시점에 파생한다.

**범위 밖**(후속 토픽):

- 세이브 정책, dirty-flag flush, 은행 트랜잭션 원자성: E2-2([`save-policy.md`](save-policy.md), 구현 완료)
- 인증, `accountId`, account:character 1:N: E5
- 출구 타이머 틱, 몬스터 리스폰 로직, objmon 템플릿 로딩, 이동 트랜잭션 원자성: E4

## 구조 / 스키마

### 영속 문서 스키마 (`packages/shared/src/schema/`)

네 스키마 모두 Zod를 단일 출처로 쓴다. TS 타입은 `z.infer`로만 파생하고, 병렬 `type`/`interface` 선언을 두지 않는다(`packages/shared/src/schema/index.ts` 배럴이 스키마와 타입을 함께 재노출). 또 모두 `z.strictObject`로 봉인해 unknown 키를 파싱 에러로 거부한다. 그래서 character나 bankAccount에 기준 인벤토리/보관 배열이 조용히 들어오는 것을 구조적으로 막는다.

**`character.ts`** — `characterSchema`:

| 필드 | 타입 | 비고 |
|------|------|------|
| `_id` | `string().min(1)` | 합성 ID |
| `name` | `string().min(1).max(CHARACTER_NAME_MAX)` | unique 인덱스 대상. 새 캐릭터는 영문 대소문자만 달라도 겹친 것으로 본다(저장 전용 `nameKey`, 아래 「캐릭터 이름의 유일성」). 상한 40(`CHARACTER_NAME_MAX`)의 정의는 `protocol/payloads.ts` 하나이고 `schema/character.ts`가 다시 내보낸다. 생성 이름 검증(`checkCharacterName`)과 와이어 `chat:said.speakerName`도 이 값을 쓰며 `chatEvents.test.ts`가 같은 정의인지 본다(#237·#394). 상한을 넘는 기존 문서는 읽기에서 거부된다. 이름 금지 문자 refine(`containsForbiddenNameChars`)은 영속 스키마에 걸지 않는다(#296 — 저장 데이터 점검 전에 읽기 거부를 늘리지 않음). 새 이름은 생성 경로(`checkCharacterName`)가 막는다. 안쪽 공백도 생성 경로만 거부하므로 저장된 이름에는 공백이 있을 수 있다(#459). 운영 배포 전에 기존 캐릭터 이름을 이름 금지 문자 규칙으로 다시 점검해야 한다(후속 후보) |
| `class` | `int()` | |
| `race` | `int()` | |
| `stats` | `tuple([int, int, int, int, int])` | 능력치 5종 고정 튜플(오라클 순서 유지) |
| `gold` | `int().min(0)` | 상한 없음(§제약사항 참조) |
| `currentRoom` | `int().min(0)` | 방 번호 자연키. data/world 로드 경로의 번호와 같은 체계 |
| `hpCurrent` | `int().min(0)` | 현재 HP(전투 required, 매 라운드 차감) |
| `mpCurrent` | `int().min(0)` | 현재 MP(마법 사용 시 차감) |
| `level` | `int().min(1)` | 레벨(파생 thaco/hpMax 계산에 필수) |
| `experience` | `int().min(0)` | 누적 경험치(진행 루프 required, level과 같은 지위) |
| `statusEffects` | `strictObject(...).partial().optional()` | 상태이상 영속 표현(선택). poison/disease=`{until,interval}`, blind/silence/fear=`{until}`, 절대-틱 만료 |
| `spells` | `array(int().min(0).max(255)).length(16)` | 주문 지식 비트마스크(uint8[16]=128비트, 마법 required). 비트 f는 주문번호 f의 습득 여부 |
| `realm` | `tuple([int.min(0)×4])` | realm[4] 누적경험치(흙/바람/불/물 숙련, 마법 required) |
| `buffs` | `strictObject(...).partial().optional()` | 버프/디버프 만료 영속(선택). 주문번호별 `{until}`, 절대-틱 만료(interval 없음) |
| `dailyUses` | `strictObject({ fullHeal: strictObject({ cur: int().min(0), lastReset: int().min(0) }) })` | 일일 사용 카운터(required, #232). `fullHeal`은 완치 잔여 횟수 `cur`와 마지막 리셋 시각 `lastReset`(epoch 초, 오라클 `daily.ltime`과 같은 의미, 리셋 때만 갱신). 최대치는 저장하지 않고 리셋 시점 `level`로 계산한다 |
| `gender` | `int().optional()` | 만들 때 고른 성별 1=남/2=여 |
| `alignment` | `int().min(-1000).max(1000)` | 성향 스칼라(원본 `short alignment`). 생성 시 0, 몬스터 처치 적립이 바꾸고 ±1000으로 자른다. 만들 때의 선/악 선택은 여기가 아니라 `chaos`에 저장한다. 만들 때 고른 스칼라와 달리 **required**다([character-flags.md](character-flags.md)) |
| `weapon` | `int().optional()` | 만들 때 고른 주력 무기 1~5(도/검/봉/창/궁) |
| `lastSeenTick` | `int().min(0).optional()` | 마지막 접속 틱(월드 틱 = epoch 초, 선택). 오라클 `lasttime[LT_HOURS].ltime`에 대응하며 스냅샷마다 찍힌다. 로그인 hydrate가 `now - lastSeenTick`으로 오프라인 경과를 계산해 영속 타이머를 보정한다([live-world-foundation.md](live-world-foundation.md) §오프라인 타이머 보정). 없는 문서(배포 전 데이터)는 보정 대상이 아니다 |
| `lastSeenAtMs` | `int().min(0).optional()` | 마지막 접속 벽시계(epoch ms, 선택). 원본 플레이어 파일의 `st_ctime`(마지막 저장 시각)에 대응하며 스냅샷마다 찍힌다. 사용자정보가 마지막 접속 시각으로 읽는다. 키가 없으면 `lastSeenTick`으로 근사한다. backfill·`schemaVersion` bump가 없다. 되돌릴 때는 서버를 내린 뒤 필드를 `$unset`한다([user-finger.md](user-finger.md)) |
| `playedSeconds` | `int().min(0).max(2147483647).optional()` | 누적 접속 시간(초, 선택). 원본 `lasttime[LT_HOURS].interval`. 접속 중 20초마다 더하고 세션 종료에서 정산한다. 나이 = 18 + 하루당 1. 키가 없으면 0이다. backfill·`schemaVersion` bump가 없다. 되돌릴 때는 서버를 내린 뒤 필드를 `$unset`한다([play-time-age.md](play-time-age.md)) |
| `exploredRooms` | `z.base64().max(1504).optional()` | 가 본 방(선택). 방 번호를 자리로 쓰는 비트열의 base64다. 키가 없거나 `''`이면 가 본 방이 없다. 처음부터 보이는 방은 담지 않는다. backfill·`schemaVersion` bump가 없다. 이 필드를 모르는 빌드로 되돌릴 때는 서버를 내린 뒤 필드를 `$unset`하고 띄운다([region-map.md](region-map.md) §저장 필드) |
| `spouseName` | `string().min(1).max(40).nullable().optional()` | 배우자 이름(선택). 원본 `key[2]`의 `"m"`+이름에서 이름만 둔다. 문자열이면 기혼, `null`·키 없음은 미혼이고 이혼은 `null` 대입이다. backfill·`schemaVersion` bump가 없다. 이 필드를 모르는 빌드로 되돌릴 때는 서버를 내린 뒤 `db.characters.updateMany({}, {$unset: {spouseName: ''}})`를 실행하고 띄운다([marriage.md](marriage.md)) |
| `completedQuests` | `z.array(int().min(1).max(128)).max(128).optional()` | 완료한 임무 번호(선택). 원본 완료 비트 128개(`quests[16]`). 쓰는 쪽이 오름차순·중복 없음을 지키고 스키마는 순서를 보지 않는다. 키가 없으면 완료한 임무가 없다. backfill·`schemaVersion` bump가 없다. 이 필드를 모르는 빌드로 되돌릴 때는 서버를 내린 뒤 `db.characters.updateMany({}, {$unset: {completedQuests: ''}})`를 실행하고 띄운다([quests.md](quests.md)) |
| `weaponProficiency` | `tuple([int.min(0)×5]).optional()` | 무기 숙련 누적값(선택). 칸 순서는 도·검·봉·창·궁이다. 키가 없으면 아직 바뀐 적이 없다는 뜻이고 시작값은 `weapon`으로 계산한다([combat.md](combat.md) §무기 숙련). backfill·`schemaVersion` bump가 없고 배포 때 실행할 명령도 없다. 되돌리기는 아래 「무기 숙련 되돌리기」 |
| `hidden` | `strictObject({ until: int().min(0) }).nullable().optional()` | 은신(PHIDDN) 만료 영속. 선택 필드, `null`=꺼짐, 절대-틱 만료([character-flags.md](character-flags.md)) |
| `upDmg` | `strictObject({ until: int().min(0).nullable(), readyAt: int().min(0) }).nullable().optional()` | 잠력격발(PUPDMG) 효과·대기 영속. 선택 필드, 키 없음·`null`=사용 이력 없음. `until`은 효과 만료 틱(`null`=꺼짐), `readyAt`은 다음 시도 가능 틱이며 둘 다 절대 틱이다. 끄기는 키 삭제가 아니라 `until: null` 대입이고 `readyAt`은 남는다. 로그인 hydrate의 오프라인 보정이 `until`(null이 아닐 때)과 `readyAt`을 함께 민다([character-flags.md](character-flags.md)) |
| `selfBuffs` | `strictObject({ haste?, pray?, power?, accurate?, meditate? })`, 각 엔트리 `strictObject({ until: int().min(0).nullable(), readyAt: int().min(0) })`, 전체 optional | 직업 자기 강화 기술 다섯 개(활보법·신원법·기공집결·살기충전·참선, PHASTE·PPRAYD·PPOWER·PSLAYE·PMEDIT) 효과·대기 영속. 엔트리 모양과 규칙은 `upDmg`와 같다 — 키·엔트리 없음=사용 이력 없음, `until`은 효과 만료 틱(`null`=꺼짐), `readyAt`은 다음 시도 가능 틱, 끄기는 `until: null` 대입이고 `readyAt`은 남는다. `.default`·backfill·`schemaVersion` bump가 없다. 오프라인 보정은 엔트리마다 `until`(null이 아닐 때)과 `readyAt`을 함께 민다. `buffs`는 주문번호 키 전용이라 쓰지 않는다([class-skills.md](class-skills.md)) |
| `aliases` | `array(strictObject({ name, body })).max(50)`, optional(엔트리는 와이어 `aliasEntrySchema` — 이름은 원본 바이트 폭 14·공백과 `#` 없음·`~!` 아님만, 본문은 1~256자만 본다. 이름·본문 금지 문자는 검사하지 않는다) | 줄임말 목록(원본 `alias/<이름>` 파일). 정의 순서를 유지한다. 키 없음=빈 목록, 모두 지우면 `[]` 대입. backfill·`schemaVersion` bump가 없다. 되돌릴 때는 필드를 먼저 `$unset`한다([command-aliases.md](command-aliases.md)) |
| `title` | `string`(원본 바이트 폭 ≤ 78), optional | 고른 칭호 원문(원본 `alias/<이름>` 파일의 칭호 구획, 색 코드·공백 포함). 키 없음·`''`=직업·레벨 칭호이고 지우기는 `''` 대입이다. 길이만 보고 금지 문자는 검사하지 않는다. backfill·`schemaVersion` bump가 없다. 되돌릴 때는 필드를 먼저 `$unset`한다([growth-personal-commands.md](growth-personal-commands.md)) |
| `description` | `string`(원본 바이트 폭 ≤ 79), optional | 묘사(원본 `creature.description[80]`). 끝 공백까지 원본 저장값 그대로다. 키 없음·`''`=없음. 나머지 규칙은 `title`과 같다([growth-personal-commands.md](growth-personal-commands.md)) |
| `hpMaxBonus` | `int().min(0)`, optional | 향상으로 산 최대 체력 영구 가산분. 초인의 기본 최대치 800에만 더하고 다른 직업은 읽지 않는다. 키 없음=0, 상한 없음. backfill·`schemaVersion` bump가 없다. 되돌릴 때는 필드를 먼저 `$unset`한다([growth-personal-commands.md](growth-personal-commands.md)) |
| `mpMaxBonus` | `int().min(0)`, optional | 향상으로 산 최대 도력 영구 가산분(기본 최대치 600). 나머지 규칙은 `hpMaxBonus`와 같다([growth-personal-commands.md](growth-personal-commands.md)) |
| `dmInvisible` | `boolean().optional()` | DM 투명(PDMINV). 선택 필드, `false`=꺼짐([character-flags.md](character-flags.md)) |
| `chaos` | `boolean().optional()` | 혼돈(PCHAOS). 선택 필드, `false`=꺼짐([character-flags.md](character-flags.md)) |
| `wimpy` | `strictObject({ threshold: int().min(2) }).nullable().optional()` | 자동 도주 임계값(PWIMPY). 선택 필드, `null`=꺼짐([character-flags.md](character-flags.md)) |
| `family` | `strictObject({ id: int().min(1) }).nullable().optional()` | 패거리 소속(PFAMIL). 선택 필드, `null`=꺼짐([character-flags.md](character-flags.md)) |
| `schemaVersion` | `int()` | |

기준 인벤토리 배열은 없다. `object.owner={type:'character'}`를 역참조해 파생한다. 게임 비밀번호는 담지 않는다(인증은 Firebase 담당).

- **E5 링크 필드**([`account-character.md`](account-character.md)): `accountId`(소유 계정 필수 FK), `status`(active/deleted soft-delete)·`deletedAt`, 만들 때 고른 스칼라 `gender`/`weapon`/`alignment` 3종이 추가됐다. 당시에는 전부 optional이었고, `alignment`는 이후 v6에서 required로 바뀌었다(아래 E6 P-flag 필드 참조). 이 표는 E5 이후 5번째 스키마 `account.ts`와 함께 확장됐다.
- **E6 전투 필드**([`combat.md`](combat.md)): `hpCurrent`/`mpCurrent`/`level` 3종이 전투 resolver의 매 라운드 operand로 required 추가됐다. `gender`/`weapon`이 optional인 것과 달리 required인 이유는 전투가 항상 값을 요구하기 때문이다. E6은 정의와 시딩만 담당하고, 변이 의미론(레벨업, 재생, exp)은 진행 루프(#81)가 더한다.
  - `experience`는 진행 루프(#81)가 level과 같은 지위의 required 필드로 추가했다.
  - `statusEffects`는 [combat.md](combat.md) 상태이상 DoT가 선택 필드로 추가했다. 지정하지 않으면 상태이상이 없다는 뜻이다. gender/weapon의 선택 관례를 따른 것으로, required로 하면 기존 fixture가 깨진다.
- **E6b-2 마법 필드**([`magic-progression.md`](magic-progression.md)): 마법 계층(#85)이 `spells`·`realm` 2종을 required 영속 필드로, `buffs`를 선택 필드로 추가했다. `spells`(uint8[16] 지식 비트마스크)와 `realm`(realm[4] 누적경험치)은 학습, 시전 게이트, realm 숙련 성장이 값을 요구하므로 required다(experience 선례). `buffs`(주문번호별 `{until}`)는 statusEffects 선례에 따라 선택이며, 지정하지 않으면 버프가 없다는 뜻이다.
- **E6 P-flag 필드**([`character-flags.md`](character-flags.md)): `statusEffects`에 `silence`·`fear`가 `{until}`로 추가됐다. blind 선례처럼 주기 피해가 아니므로 간격이 없다. 또 `alignment`가 optional에서 **required로 전환**됐다(`gender`/`weapon`은 optional 유지). 학습 게이트와 전투 상태가 판정마다 alignment 값을 요구하기 때문이다. 값이 없는 경우를 허용하면 소비 지점마다 폴백이 흩어진다.

- **E6 일일 카운터 필드**([`magic.md`](magic.md) §지원 주문 경로): 완치(SFHEAL)의 오라클 일일 제한(#232)이 `dailyUses`를 required로 추가했다. 판정 경로마다 필드 없음 분기를 두지 않기 위해서다(`hpCurrent`·`spells` 선례). 키는 `fullHeal` 하나뿐이며 다른 daily 항목은 필요해질 때 추가한다.

`schemaVersion`은 v8까지 올라갔다. load 직전에 **stepwise 합성 체인**(`backfillCharacterV8∘V7∘V6∘V5∘V4∘V3∘V2`)이 구버전 문서를 현재 버전으로 올린다.

- V2: v1→v2(`seedVitals`: class·level→`computeHpMax`/`computeMpMax`, `level=1` 고정)
- V3: v2→v3. `experience`를 level에 맞춰 시딩한다(`level<=1?0:neededExp(level-1)`).
- V4: v3→v4. `schemaVersion` 스탬프만 찍는다. statusEffects는 선택 필드라 시딩하지 않는다.
- V5: v4→v5. `spells`를 빈 비트마스크(16바이트 0)로, `realm`을 [0,0,0,0]으로 시딩한다. `buffs`는 선택 필드라 시딩하지 않는다.
- V6: v5→v6. `alignment`를 중립 sentinel `0`으로 시딩한다. `statusEffects.silence`/`fear`는 하위 선택 키라 시딩하지 않는다(V4 선례).
- V7: v6→v7. `dailyUses`를 `seedDailyUses(level)` = `{ fullHeal: { cur: fullHealDailyMax(level), lastReset: 0 } }`로 무조건 시딩한다(v6에는 필드가 있을 수 없었다). `lastReset = 0`이라 첫 판정에서 날짜가 달라 리셋되므로 기존 캐릭터는 손해 없이 꽉 찬 상태로 시작한다. 가드·스탬프는 리터럴 7, 나머지 필드는 passthrough, 정수가 아닌 `level`은 1로 보고 시딩한다.
- V8: v7→v8. `alignment`를 **무조건** `0`으로 되돌린다. v7 이하의 값은 성향 스칼라가 아니라 생성 선택 코드(1|2)나 V6 sentinel이었고 처치 적립은 꺼져 있었기 때문이다. 조건부로 두면 1·2가 스칼라로 오인된다. `chaos`는 건드리지 않아 기존 "악" 선택 캐릭터가 본인 동의 없이 PvP 대상이 되지 않는다. 가드·스탬프는 리터럴 8이다.

각 스텝의 가드와 스탬프는 자기 리터럴 버전에 고정된다. CURRENT를 참조하면 안 된다(silent 클로버 방지). write-back 없는 lazy 마이그레이션이며 멱등이다. 신규 문서는 생성 경로(`createCharacter`)에서 `CURRENT_CHARACTER_SCHEMA_VERSION`(현 8), 만피/만마, 빈 spells, [0,0,0,0] realm, `seedDailyUses(level)` 일일 카운터로 시딩한다. 개발 시드(`buildDevSeedCharacterDoc`)도 같은 `dailyUses` 시드를 갖는다(`insertIfAbsent`가 DB 접근 전 strict 검증하므로 빠지면 개발 부팅이 실패한다).

**일일 카운터 스냅샷 계약**: `markCharacterDirty`의 `snapshotCharacter`는 `dailyUses` 컨테이너와 `fullHeal` 엔트리를 각각 복사해(`copyDailyUses`) 마킹 뒤 라이브 문서를 바꿔도 마킹된 스냅샷 값이 그대로다. flush 전 재접속은 pending overlay가 문서 전체를 덮어 차감된 카운터가 이어진다.

**V6 시딩은 조건부이며 가드는 `Number.isInteger`다.** v5에서는 alignment가 선택이었으므로 일부 v5 문서는 이미 1|2 선택 코드를 갖는다(이 값은 V8이 이어서 0으로 되돌린다). V5는 무조건 시딩하지만(v4에는 spells가 있을 수 없었다), V6는 값이 있는 문서를 `0`으로 덮어쓰면 안 된다.

- 가드로 `=== undefined`를 쓰면 Mongo가 null로 저장한 값이 통과한다. 그러면 곧바로 `z.int()` parse가 깨진다(V2의 `raw.class`, V3의 `raw.level`이 이미 같은 관용을 쓴다).
- `typeof === 'number'`를 쓰면 손상 문서의 `NaN`이 보존된다. parse가 hard throw하면서 **그 캐릭터는 영구히 로드할 수 없게** 된다(자가 치유 없음).
- `Number.isInteger`는 null, undefined, NaN, 소수를 모두 "값이 아님"으로 보고 재시딩한다.

값 범위 위반(예: `5`)은 시딩 대상이 아니라 parse 에러로 드러나야 한다. 그래서 이 가드는 범위를 보지 않는다.

`characterRepository.parseCharacterDoc`이 담당하는 불변식은 하나다. **backfill은 parse보다 먼저 실행된다**. 스텝별 시딩 책임은 `characterBackfill.ts` 모듈 헤더를 기준으로 하며, 게이트 쪽에 다시 옮겨 적지 않는다. 옮겨 적으면 버전이 오를 때마다 두 설명이 어긋난다.

**`object.ts`** — `objectOwnerSchema`(discriminated union) + `objectSchemaV2`(= 현행 `objectSchema`) + `objectSchemaV1` + 툼스톤:

- `objectOwnerSchema`: `z.discriminatedUnion('type', [...])` — `{type:'character', id:string().min(1)}` | `{type:'bank', id:string().min(1)}`. 단일소유 canonical 구조를 정의하는 출처다.
- **`objectSchemaV2`**(`schemaVersion: 2`, `objectSchema` 별칭) — 템플릿 참조 없이 오라클 `struct object`의 게임 속성을 모두 싣는 **자기기술** 소유 문서다([`items-equipment.md`](items-equipment.md) §자기기술 아이템 인스턴스). `objectPropertiesSchema`(strict)를 확장한다.
  - 소유 필드: `_id`(`string().min(1)`), `owner`(`objectOwnerSchema`), `slot`(`int().nullable()`, 배치되지 않았으면 null), `equipped`(`boolean()`), `objnum`(`int().optional()`, **출처 표시**일 뿐 조회 키가 아니다), `schemaVersion`(`literal(2)`), `contains`(`containedObjectSchema[]`).
  - 속성 필드(`objectPropertiesSchema`): `name`·`description`(`string()`), `keys`(`string()[]`, 이름 매칭 별칭), `type`(`int().min(0).max(14)`, 오라클 type 0..14), `value`(`int().min(0)`), `weight`·`adjustment`·`shotsmax`·`shotscur`·`ndice`·`sdice`·`pdice`·`armor`·`wearflag`·`magicpower`·`magicrealm`·`special`·`questnum`(`int()`), `flags`(`/^[0-9a-f]{16}$/` 8바이트 hex).
  - `containedObjectSchema` — 컨테이너 내용물. 속성 + `contains`(재귀)이고 소유 필드가 없다. **내용물은 별도 문서가 아니라 소유 문서에 내장한다**(오라클 저장 형태와 같고, 꺼내기 전에는 내용물을 개별로 조작하지 않는다).
- **`objectSchemaV1`**(보존) — 옛 문서 형태 `{_id, objnum, type, owner, slot, equipped, value, shotscur, schemaVersion: int}`. 쓰기에는 쓰지 않고 읽기 경계의 올림 입력으로만 쓴다(아래 §ObjectRepository).
- `objectTombstoneSchema` — `{_id, deleted: true}`. objects 저장 라우트가 삭제 의도를 표현하는 스냅샷이다([`save-policy.md`](save-policy.md)). 영속 문서가 아니다.
- `compareIdBytes(a, b)` — `_id`를 UTF-8 바이트 사전순으로 비교한다. 인벤 순서 계약 `compareInventoryOrder`(이름 → `adjustment` → `_id`)의 3차 키이고, 저장소 조회 정렬도 같은 비교다. Mongo 기본(simple) 콜레이션 문자열 정렬이 UTF-8 바이트 비교라 저장소 조회와 일치하고, JS 기본 비교(UTF-16 코드 단위)는 보충 평면 문자에서 어긋나므로 쓰지 않는다.

방, 몬스터, 플레이어, 은행이 함께 쓰는 단일 스키마다. 템플릿 카탈로그(`objects.json`)는 새 인스턴스를 찍는 틀과 v1 올림의 출처일 뿐, 이제 v2 인스턴스의 이름·스탯을 조회하는 곳이 아니다.

**`bankAccount.ts`** — `bankAccountSchema`: `_id`(`string().min(1)`), `owner`(`string().min(1)`, 소유 캐릭터 `_id`), `gold`(`int().min(0).max(300_000_000)`, 불변식 6), `schemaVersion`(`int()`). 기준 보관 배열은 없고, `object.owner={type:'bank'}`를 역참조해 파생한다.

**`roomState.ts`** — `exitStateSchema`(`direction`, `closed`, `locked`) + `respawnStateSchema`(`interval`, `lastDeathTime`, `mobId`) + `roomStateSchema`: `roomId`(`int().min(0)`, 자연키, 합성 `_id` 없음), `exits`(`exitStateSchema[]`), `respawn`(`respawnStateSchema[]`), `schemaVersion`(`int()`). 문·출구 상태와 리스폰 타이밍까지 스키마는 완전히 정의하지만, 실제 flush 메커니즘은 E2-2가 담당한다.

네 스키마 모두 `zod` 4.x 라인의 관용구를 쓴다(`z.strictObject`, `z.int()`, `z.flattenError()`). v3 관용구인 `z.string().email()`, `error.flatten()`과는 다르다.

### 인메모리 그래프 타입 (`packages/shared/src/worldGraph.ts`)

영속 스키마와 별개인 순수 TS 타입이다(zod 미사용). 디스크에 저장되지 않는 라이브 상태를 표현한다.

- `ExitEdge { name, targetRoomId, flags: number[], key, timer }` — raw exit의 `room`(대상 방 번호)을 `targetRoomId`로 매핑한다. `timer`는 런타임 전용 필드다(raw에 없음, 기본 0). 대상 방이 그래프에 없어도(dangling) 엣지는 유지되고, 해석은 `Map.has` 조회 시점으로 미뤄진다.
- `ItemInstance { instanceId } & ObjectProperties & { contains: ItemInstance[] }` — `ObjectProperties`는 `object.ts` v2와 같은 19개 속성(`name`·`description`·`keys`·`type`·`value`·`weight`·`adjustment`·`shotsmax`·`shotscur`·`ndice`·`sdice`·`pdice`·`armor`·`wearflag`·`magicpower`·`magicrealm`·`special`·`questnum`·`flags`)이며 모두 필수다. `instanceId`는 부팅 시 생성되는 고유 id이며 non-durable이다. 컨테이너는 `contains`로 재귀적으로 중첩된다. 영속 문서와 속성 타입을 공유하므로 줍기로 소유 문서가 될 때 속성을 그대로 복사한다.
- `RoomNode { roomId, name, shortDesc, longDesc, exits: ExitEdge[], items: ItemInstance[] }` — raw의 `short_desc`/`long_desc`를 `shortDesc`/`longDesc`로 매핑한다.

`packages/shared/src/index.ts`가 `HealthStatus`(`{status:'ok'|'degraded', db:'up'|'down'}`), `loadWorldFile`, 그래프 타입(`ExitEdge`/`ItemInstance`/`RoomNode`), 영속 스키마 배럴을 함께 재노출한다.

## 동작

### 연결 계층 (`packages/server/src/db/`)

`connection.ts`의 `connectMongo(uri, dbName, options?)`가 네이티브 `mongodb` 드라이버로 부팅 시 연결한다. `new MongoClient(uri, { serverSelectionTimeoutMS })`로 client를 만든 뒤, `serverHeartbeatSucceeded`/`serverHeartbeatFailed` 리스너를 `client.connect()` 호출 **이전**에 붙인다. 그래야 초기 handshake heartbeat를 놓치지 않는다. `createConnectionState()`는 이 두 이벤트로 `isConnected()` boolean 플래그를 유지하는 `ConnectionState`를 만든다(SDAM heartbeat 기반 재연결 감시). 연결 실패와, 연결한 뒤 `client.db(dbName)`이 거부하는 잘못된 DB 이름은 삼키지 않고 그대로 propagate한다(fail-fast). 다만 실패한 client의 연결과 topology 모니터가 남지 않도록 `close()`한 뒤 원래 에러를 다시 던진다. `close()`가 실패해도 원래 에러를 던진다. 성공하면 `{ db, client, isConnected, close }` 형태의 `MongoConnection`을 반환한다.

`health.ts`의 `pingDb(db)`는 `db.command({ ping: 1 })`을 감싸, 예외를 밖으로 던지지 않고 성공/실패를 boolean으로 바꾼다. `/health` 상태의 **진실 원천**은 이 ping이다(감시 플래그가 아니다).

### `/health` 확장 (`packages/server/src/app.ts`)

`buildApp(deps?: { pingDb?: () => Promise<boolean> })`가 `deps.pingDb`를 주입받아 `/health` 핸들러에서 호출한다. `pingDb`가 성공하면 `{status:'ok', db:'up'}`, 실패하면 `{status:'degraded', db:'down'}`을 반환한다. 주입되지 않았을 때(테스트 등)도 `{status:'degraded', db:'down'}`을 반환한다.

### Zod env config (`packages/server/src/config/env.ts`)

`EnvSchema`(zod object, strictObject 아님)의 필드는 다음과 같다.

- `MONGODB_URI`(`z.string().min(1)`): **존재만** 검증한다. `z.url()`은 유효한 seed-list 복제셋 URI를 잘못 거부(false-reject)하므로, 문법 검증은 드라이버에 맡긴다.
- `MONGODB_DB_NAME`(`z.string().min(1).default('muhan_db_dev')`)
- `PORT`(`z.coerce.number().int().min(0).max(65535).default(3000)`)

`getConfig()`는 모듈 스코프 싱글턴(`configInstance`)을 캐시하는 fail-fast 함수다. 캐시가 없으면 `EnvSchema.safeParse(process.env)`를 실행하고, 실패하면 `z.flattenError(result.error).fieldErrors`를 콘솔에 출력한 뒤 `process.exit(1)`한다. `resetConfigForTests()`는 테스트 전용으로 캐시를 초기화한다.

### repository 계층 (`packages/server/src/repo/`)

`types.ts`가 `IRepository<T>` 인터페이스(`findById`/`insert`/`updateById`/`deleteById`)와 `DocumentNotFoundError`를 정의한다. 생성자 주입이 관례다. 구현체는 `constructor(private readonly db: Db)`로 mongodb `Db` 핸들을 받는다(서비스 로케이터나 전역 싱글턴은 쓰지 않는다). **write 계약**: `updateById`와 `deleteById`는 매칭 문서가 0건이면 `DocumentNotFoundError`를 던진다(silent lost write 방지). 판정은 `matchedCount`(NOT `modifiedCount`)로 하므로, 멱등 갱신(matched=1, modified=0)은 성공으로 처리된다. `_id`는 patch 타입(`Partial<Omit<T, '_id'>>`)에서 빠지므로 immutable-`_id` 에러를 타입 단계에서 막는다.

- **`ObjectRepository`**(`objectRepository.ts`) — `IRepository<ObjectInstance>` 구현. `_id`가 Mongo `_id`로 그대로 매핑된다(별도 매핑 계층 없음).
  - `findByOwner(owner: ObjectOwner)`는 `{'owner.type', 'owner.id'}` dot-notation 필터로 소유 집합을 조회하고 **`_id` 오름차순으로 정렬한다**. 이 정렬은 결정적 조회 순서이고 인벤 서수 계약이 아니다(Mongo 자연 순서는 조회마다 다를 수 있다). 인벤 서수(`비법서 2 연마`)는 진입 때 `overlayPendingObjects`가 `compareInventoryOrder`로 다시 정렬해 정한다([`name-matching.md`](name-matching.md) §서수 기준 순서).
  - `init()`은 `{'owner.type':1, 'owner.id':1, '_id':1}` 복합 인덱스를 만든다(멱등). `_id`를 뒤에 붙여 정렬을 인덱스가 직접 제공하게 한다. 없으면 IXSCAN 뒤에 blocking in-memory SORT 스테이지가 붙는다.
  - 구 2키 인덱스는 신 인덱스의 순수 prefix라 불필요하지만 **부팅 경로에서 드롭하지 않는다**. 피하려는 문제는 세 가지다: 롤링 배포 중 구·신 버전이 번갈아 인덱스를 만들고 지우는 thrash, 부팅 임계 경로의 컬렉션 락, 오퍼레이터가 만든 진단 인덱스의 무단 삭제. 정리는 1회성 마이그레이션이 담당한다.
  - **생성자는 `(db, templates, logger)`**다. `templates`(`ObjectTemplateIndex`)는 v1 문서 올림의 출처이고, `logger`(`warn(context, message)`)는 올림 불가 경고를 남긴다. 그래서 부팅이 템플릿 로드(`loadObjectTemplates`)를 저장소 생성 **앞**으로 옮겼다.
  - **경계 검증**: 쓰기(`insert`·`upsert`) 직전에 v2 스키마로 검증한다. 읽기(`findById`·`findByOwner`)는 원시 문서를 **v2로 먼저 파싱하고, 실패하면 v1으로 파싱해 올린다**. 둘 다 실패하면 v2 검증 오류를 던진다(손상 문서를 조용히 새게 하지 않는다). v1 올림 결과도 v2 스키마로 다시 검증하므로 템플릿 필드(`flags` 형식 등)가 어긋나면 읽기 경계에서 `ZodError`로 실패한다.
  - **v1 올림 규칙**(`repo/objectPromotion.ts`의 순수 함수 `promoteV1`) — 읽을 때마다 올리고 별도로 다시 쓰지 않는다. 게임 동작이 그 문서를 마킹하면(`markObjectDirty`) 그때 v2로 저장된다(올림만을 위한 재기록 없음, 캐릭터 backfill과 같은 "읽기 직전 올림" 관례).
    - **저장값 우선**: `_id`·`objnum`·`type`·`value`·`shotscur`·`owner`·`slot`·`equipped`는 문서에 저장된 값을 쓴다. 저장 이후 바뀌었을 수 있기 때문이다(충전 소모·판매가 변동 등). 템플릿 type이 SCROLL(7)이어도 저장 type이 다르면 올린 뒤 저장 type을 따른다(학습의 type 7 판정이 거부된다 — 의도된 변화).
    - **템플릿 출처**: 나머지 속성(`name`·`description`·`keys`·`weight`·`adjustment`·`shotsmax`·`ndice`·`sdice`·`pdice`·`armor`·`wearflag`·`magicpower`·`magicrealm`·`special`·`questnum`·`flags`)은 `objnum`의 템플릿에서 복사한다(`keys`는 새 배열). `contains`는 `[]`, `schemaVersion`은 2다. 비ASCII `_id`도 그대로 보존한다.
    - **템플릿이 없으면 제외**: `findByOwner`는 그 문서를 결과에서 빼고(나머지 순서는 그대로) `logger.warn({objectId, objnum})` 1건을 남긴다. `findById`는 `null`을 돌려주고 같은 경고를 남긴다(은행 서비스는 "없음"으로 처리한다).
  - **`findByOwner` 정렬 계약**: `_id` 오름차순(simple 콜레이션, UTF-8 바이트 사전순)이고 올림·제외 뒤에도 유지된다. 결정적 조회 순서일 뿐 서수 계약은 아니다 — 라이브 인벤(줍기 `insertByInventoryOrder`)과 pending 겹치기는 `compareInventoryOrder`를 쓰고, `compareIdBytes`는 그 3차 키다.
  - **부분 갱신 계약(`updateById`)** — 대상 문서가 v1일 수도 v2일 수도 있어 **두 버전이 같은 의미·같은 제약으로 공유하는 필드만** 받는다: `owner`·`slot`·`equipped`·`type`·`value`·`shotscur`. 패치는 v1·v2 각각의 `pick(...).partial()` strict 스키마를 **둘 다** 통과해야 한다(값 범위의 교집합 — 예: `value`는 0 이상). 그래야 v1 문서는 갱신 뒤에도 v1으로, v2 문서는 v2로 읽힌다. `schemaVersion`·`contains`·이름·스탯 같은 v2 전용 필드나 v1 범위 밖 값(`value -1` 등)은 ZodError로 거부하고 아무것도 쓰지 않는다(두 strict 스키마 어디서도 읽히지 않는 문서가 생기는 것을 막는다). 은행 owner 재지정 같은 기존 사용은 그대로 동작하고, v2 전용 변경은 완전한 문서 `upsert`로만 한다.
  - **`upsert(doc)`**(신규) — 완전한 v2 문서를 `replaceOne({_id}, doc, {upsert: true})`로 쓴다. 쓰기 전에 v2 검증을 하므로 실패하면 아무것도 쓰지 않는다. v1 문서도 v2로 교체된다. objects 저장 라우트의 문서 스냅샷 경로다.
  - **`deleteIfExists(id)`**(신규) — 문서가 없어도 성공하는 멱등 삭제다. objects 저장 라우트의 툼스톤 경로이며, 줍고 flush 전에 소비한 아이템처럼 영속된 적 없는 문서의 삭제도 오류 없이 끝나야 하기 때문이다. **`deleteById`는 `IRepository` 계약대로 유지**한다(0건이면 `DocumentNotFoundError`). 인터페이스 계약을 바꾸지 않고 멱등 삭제가 필요한 저장 라우트만 새 메서드를 쓴다.
- **`CharacterRepository`**(`characterRepository.ts`) — `IRepository<Character>` 구현. 생성자가 `Db`와 `ObjectRepository`(인벤토리 hydrate용)를 함께 주입받는다. `init()`은 `{name:1}` unique 인덱스를 만들고(원작의 FS 초성 샤딩을 대체), 이름 유일성에 쓰는 인덱스 둘을 더 만든다(아래 「캐릭터 이름의 유일성」). `hydrateInventory(characterId)`는 `objects.findByOwner({type:'character', id: characterId})`로 인벤토리 뷰를 파생한다. `insertIfAbsent(doc)`는 `characterSchema.parse` 뒤 `updateOne({_id}, {$setOnInsert: _id를 뺀 나머지와 nameKey}, {upsert: true})`로 없을 때만 삽입하고 새로 넣었으면 `true`를 돌려준다. 같은 `_id` 문서가 있으면 아무 필드도 바꾸지 않고, 다른 `_id`가 같은 `name`이나 같은 `nameKey`를 가지면 E11000을 그대로 전파한다(dev 시드의 멱등 삽입, [transport-shell.md](transport-shell.md) §G4). `updateById`의 부분 검증 스키마는 **자기 모듈이 아니라 `characterSchemas.ts`**에서 가져온다(아래).
- **`characterSchemas.ts`** — `characterPatchSchema`의 단일 출처이며, 의존이 0인 모듈이다. 이 스키마는 `characterSchema`에서 `status.removeDefault()`한 뒤 `.partial()`한 것이다.
  - 소비자가 둘이라 저장소 구현 모듈에서 분리했다. 영속 경로(`CharacterRepository.updateById`)와 재접속 hydrate의 pending overlay가 **같은 인스턴스**로 검증해야 한다([save-policy.md](save-policy.md) §미영속 스냅샷 조회). 그런데 후자는 `world/` 계층에 있다.
  - 저장소 구현에 두면 `world/`가 `repo/` 구현에 런타임 의존하게 된다. 그러면 이것이 이 서버에서 유일한 계층 역전 엣지가 된다(`world/`·`ws/`는 저장소를 구조적 타입으로만 받는다). 이 모듈은 `repo/types.ts`와 같은 지위다.
  - `characterRepository.ts`가 재-export해 기존 import 경로를 보존한다.
  - 재파생은 금지한다. `removeDefault()` 같은 교정이 한쪽에만 반영되면 허용 키가 달라지고, 그 불일치는 예외도 로그도 남기지 않기 때문이다.
- **`BankRepository`**(`bankRepository.ts`) — `IRepository<BankAccount>` 구현. 생성자가 `Db`와 `ObjectRepository`(보관 hydrate용)를 주입받는다. `init()`은 `{owner:1}` unique 인덱스(계좌 1:1)를 만든다. `hydrateHoldings(bankAccountId)`는 `objects.findByOwner({type:'bank', id: bankAccountId})`로 보관 뷰를 파생한다. **금화 무결성 가드(불변식 6)**는 별도 로직이 아니다. 스키마 경계(`gold: int().min(0).max(300_000_000)`)가 `insert`와 `updateById`(partial parse) 양쪽에서 강제한다.
- **`MailRepository`**(`mailRepository.ts`) — 편지 한 통 = `mails` 문서 하나(`IRepository`를 구현하지 않는다). `init()`은 `{recipientId:1, sentAt:1, _id:1}` 인덱스를 보장한다. 쓰기는 SaveEngine 밖에서 즉시 await하고, `insertLetter` 전에 경계 스키마로 검증한다(구조·길이만 보고 금지 문자는 보지 않는다). 필터는 비지 않은 문자열로 검증한 값만 쓴다. 모든 메서드가 `recipientId`를 쓰고, `countFromSender`는 `senderId`를, `deleteLetters`는 클라이언트가 준 편지 id를 `_id`의 `$in`으로 더한다. 메서드와 계약은 [`mail.md`](mail.md)가 담당한다.
- **`BoardRepository`**(`boardRepository.ts`) — 게시판 글 하나 = `boardPosts` 문서 하나, 번호는 `boardCounters` 원자 `$inc`로 발급한다(`IRepository`를 구현하지 않는다). `init()`은 `{board:1, number:-1}` unique 인덱스를 보장한다. 쓰기는 SaveEngine 밖에서 즉시 await하고 경계 스키마로 검증한다. 필터는 `BOARD_TYPES` 안의 `board`와 1~999999 `number`만 쓴다. 메서드와 계약은 [`bulletin-boards.md`](bulletin-boards.md)가 담당한다.
- **`MemoRepository`**(`memoRepository.ts`) — 메모 한 건 = `memos` 문서 하나(`IRepository`를 구현하지 않는다). `init()`은 `{recipientId:1, sentAt:1, _id:1}` 인덱스를 보장한다. 쓰기는 SaveEngine 밖에서 즉시 await하고 경계 스키마로 검증한다(구조·길이만 보고 금지 문자는 보지 않는다). 필터는 검증한 서버 값 `recipientId`와 메모 `_id` 목록만 쓴다. 받는 사람은 우편과 같이 아래 `findActiveByName`으로 찾는다. 메서드와 계약은 [`growth-personal-commands.md`](growth-personal-commands.md) §메모가 담당한다.
- **`CharacterRepository.findActiveByName(name)`** — 삭제되지 않은 캐릭터를 이름 정확 일치로 찾아 `{_id, name}`만 돌려준다(`status: {$ne:'deleted'}`, `status` 없는 구버전 문서 포함). 후보 3개(첫 ASCII 대문자화·원문·ASCII 소문자화)를 `$in`으로 기존 `{name:1}` unique 인덱스에서 찾는다. 우편과 메모의 받는 사람 조회가 함께 쓴다.
- **`CharacterRepository.findFingerProfileByName(name)`** — `findActiveByName`과 같은 후보 규칙으로 찾아 사용자정보 프로필 `{_id, name, class, race, lastSeenAtMs?, lastSeenTick?}`을 돌려준다. 결과를 같은 키를 고른 스키마로 검증한다. 계약은 [`user-finger.md`](user-finger.md)가 담당한다.
- **`CharacterRepository.findAccountRefByName(name)`** — `findActiveByName`과 같은 후보 규칙으로 찾아 저장된 이름과 `accountId`를 돌려준다. 살아 있는 캐릭터가 없으면 지운 캐릭터에서 찾는다. `*제한`과 `ops:account`가 쓴다([`admin-commands.md`](admin-commands.md)).
- **`CharacterRepository.findActiveRosterEntries(ids)`** — 삭제되지 않은 캐릭터를 id 목록으로 한 번에 찾아 `{_id, name, class}`만 돌려준다. 순서는 약속하지 않고, 빈 목록이면 DB를 부르지 않는다. 결과를 같은 키를 고른 스키마로 검증한다. 계약은 [`family-guild.md`](family-guild.md)가 담당한다.
- **`VoteRepository`**(`voteRepository.ts`) — 현재 안건 = `voteAgendas` 문서 하나(`_id: 'current'`), 지운 안건의 가장 큰 revision = 같은 컬렉션의 문서 하나(`_id: 'lastRevision'`), 투표 = 캐릭터마다 `voteBallots` 문서 하나(`_id`가 캐릭터 id)다(`IRepository`를 구현하지 않는다). `init()`은 `voteBallots`의 `{revision:1}` 인덱스를 보장하고, 서버 부팅과 `ops:vote set --yes`가 부른다. 쓰기는 SaveEngine 밖에서 즉시 await하고 경계 스키마로 검증한다. 메서드와 계약은 [`vote-ballot.md`](vote-ballot.md)가 담당한다.
- **`FamilyRepository`**(`familyRepository.ts`) — 패거리 하나 = `families` 문서 하나(`_id`가 번호 1~15), 소속·신청 = 캐릭터마다 `familyMembers` 문서 하나(`_id`가 캐릭터 id), 공지 = 패거리마다 `familyNews` 문서 하나(`_id`가 패거리 번호, 추가 인덱스 없음)다(`IRepository`를 구현하지 않는다). `init()`은 `families`의 `{name:1}` unique와 `familyMembers`의 `{familyId:1, since:1}` 인덱스를 보장한다. 쓰기는 SaveEngine 밖에서 즉시 await하고 경계 스키마로 검증한다. 메서드와 계약은 [`family-guild.md`](family-guild.md)가 담당한다.
- **`HouseRepository`**(`houseRepository.ts`) — 집 번호를 받은 캐릭터 = `houseResidents` 문서 하나(`_id`가 캐릭터 id), 초대 명단 = 번호마다 `houseInvites` 문서 하나(`_id`가 집 번호 1~127)다. 거주자는 운영 CLI만, 명단은 서버만 쓴다. 추가 인덱스가 없어 `init()`이 없다. 쓰기는 SaveEngine 밖에서 즉시 await하고 경계 스키마로 검증한다. 계약은 [`private-house.md`](private-house.md)가 담당한다.
- **`WorldRepository`**(`worldRepository.ts`) — `IRepository<T>`를 **구현하지 않는다**. roomState에는 `_id`가 없고 `roomId`(숫자)가 자연키라 문자열 `_id` 계약과 맞지 않기 때문이다. 저장 문서 타입은 `RoomStateDoc = RoomState & { _id: number }`다. 메서드는 세 개다: `findByRoomId(roomId)`, `upsert(state)`(`updateOne({_id: roomId}, {$set}, {upsert:true})`), `deleteByRoomId(roomId)`(0건 매칭 시 `DocumentNotFoundError`). `WorldRepository`에는 자체 `init()`이 없다(자연키라 unique 인덱스가 필요 없음). 그래서 `index.ts` 부팅 연결에도 포함되지 않는다.
- **읽기의 시간 제한** — 아래 읽기는 저마다 30초(`repo/readLimit.ts`의 `READ_TIMEOUT_MS`) 안에 결과를 주거나 오류로 끝나고 연결을 돌려준다. 호출자에게는 다른 저장소 오류와 같다. 운영 명령도 같은 제한을 받는다. 생성자의 마지막 선택 인자로 값을 바꿀 수 있다. 드라이버에 신호를 넘기는 방법과 묶음 크기를 늘리는 까닭은 [`family-guild.md`](family-guild.md) 「읽기 제한」에 있다.
  - 제한이 있는 읽기: `MailRepository`, `MemoRepository`, `BoardRepository`, `VoteRepository`, `FamilyRepository`, `HouseRepository`, `AccountRepository`, `ObjectRepository`, `BankRepository`, `WorldRepository`의 읽기 전부와 `CharacterRepository`의 읽기 가운데 `listNameOverlaps`를 뺀 전부. 투표 안건의 교체와 삭제가 안에서 먼저 하는 읽기도 들어간다. 그 읽기가 끊기면 아무것도 쓰지 않은 채 끝난다. 캐릭터를 넣는 `insert`가 삽입 앞에 하는 이름 조회도 같다. 계좌를 만드는 `ensureForOwner`가 중복 키 뒤에 하는 재조회에도 제한이 있다.
  - `isNameTaken`은 조회를 두 번 하며, 호출 하나에 제한 하나를 만들어 둘이 함께 쓴다.
  - 제한이 없는 읽기: 운영자가 손으로 돌리는 전체 훑기 `listNameOverlaps`와 은행 금화 트랜잭션 안의 조회.
  - 접속, 캐릭터 생성과 삭제의 조회가 끊겼을 때 보이는 것은 [`account-character.md`](account-character.md) 「조회가 끊겼을 때」에, 은행은 [`bank-items.md`](bank-items.md) 「제약사항」에 있다.
  - 모든 쓰기에는 제한이 없다. 읽으면서 바꾸는 호출(게시판의 `allocateNumber`, `readAndCount`, `deletePost`와 투표의 `setAgendaOpen`)도 쓰기다. 제한이 없는 호출은 응답이 오지 않으면 끝없이 기다리며 연결을 잡는다.
  - 101건을 넘을 수 있는 목록(`listBallots`, `listResidents`, `listInvites`, `findActiveRosterEntries`, `findByAccount`, 아이템의 `findByOwner`, 패거리의 소속 행 조회 둘)은 묶음 크기를 10,000건(`SINGLE_BATCH_SIZE`)으로 늘려 한 번의 응답으로 읽는다. 나머지 목록은 많아야 100건이라 드라이버의 첫 묶음(101건)에 다 들어온다.
  - **한계**: 결과가 10,000건을 넘으면 다음 묶음을 받는 요청에는 제한이 없다.

인덱스 수명주기는 각 repository가 자기 컬렉션의 `init()`으로 관리한다(`createIndex`는 멱등).

### 캐릭터 이름의 유일성 (`characterRepository.ts`)

새 캐릭터의 이름은 삭제된 캐릭터를 포함한 모든 캐릭터와 ASCII 대소문자를 접어 비교해도 유일하다. 원본은 한글 이름만 받고 이름을 정규화해 저장하므로 이런 겹침이 없다(`command1.c:81-87`). 포트는 영문 이름을 허용하고 입력한 대소문자를 그대로 저장한다.

`insert`와 `insertIfAbsent`는 문서에 저장 전용 필드 `nameKey = foldAscii(name)`를 함께 넣는다. 이 필드가 생기기 전에 만든 문서(아래 "기존 문서")에는 키가 없고, 채워 넣지도 않는다.

| 인덱스 | 옵션 | 역할 |
|---|---|---|
| `{name:1}` | unique | 완전히 같은 이름을 막는다. 기존 문서와 새 문서 모두에 걸린다 |
| `{nameKey:1}` | unique, `partialFilterExpression: {nameKey: {$exists: true}}` | 새 문서끼리 접은 이름의 유일성을 지킨다. 기존 문서는 인덱스에 들지 않으므로 이미 겹친 이름이 있어도 만들어진다 |
| `{name:1}`(이름 `name_ci`) | `collation: {locale:'en', strength:2}`, unique 아님 | 기존 문서를 대소문자 구분 없이 찾는다 |

- **`insert(doc)`**: 접은 이름이 같은 기존 문서가 있으면 `DuplicateCharacterNameError`를 던지고, 없으면 `nameKey`를 넣어 삽입한다. `name`이나 `nameKey` 인덱스의 중복 키 오류도 같은 오류로 바꾼다. `_id` 중복과 다른 오류는 그대로 던진다. 콜레이션은 전각 문자처럼 ASCII 밖의 차이도 접으므로 조회 결과를 `foldAscii`로 다시 비교한다.
- **동시 생성**: 새 이름끼리는 `nameKey` 인덱스가 하나만 통과시킨다. 기존 문서는 새로 생기지 않으므로 조회와 삽입 사이에 결과가 바뀌지 않는다. 옛 빌드가 같은 DB에 동시에 쓰지 않는다는 전제가 있다.
- **`insertIfAbsent(doc)`**: 키만 기록하고 기존 문서는 조회하지 않는다. 개발 시드 전용이고 시드 이름에는 영문이 없다.
- **`isNameTaken(name)`**: 접은 이름이 같은 문서가 있는지 돌려준다. 최종 판정은 `insert`가 한다. 지금 이 메서드를 부르는 곳은 테스트뿐이다.
- **`listNameOverlaps()`**: 접은 이름이 같은 캐릭터 묶음을 돌려준다. 읽기만 한다. `ops:names check`([`account-character.md`](account-character.md))가 쓴다.
- **읽기**: `nameKey`는 `characterSchema`에 없다. `parseCharacterDoc`이 strict parse 전에 빼므로 라이브 객체와 저장 스냅샷에 나타나지 않는다. `updateById`는 `$set`이라 문서의 키를 지우지 않고, 삭제해도 키가 남아 이름이 계속 막힌다. `schemaVersion`은 올리지 않았다.

콜레이션 unique 인덱스 하나로 막지 않은 까닭은 둘이다. 기존 겹침이 하나라도 있으면 인덱스를 만들지 못해 서버가 뜨지 않고, ASCII 밖의 차이까지 접어 문제가 없는 이름도 막는다.

**되돌리기**: `nameKey`를 모르는 옛 빌드는 strict 스키마 때문에 이 필드가 있는 문서를 거부한다. 옛 빌드로 내리기 전에 서버를 멈추고 아래를 실행한다.

```js
db.characters.updateMany({ nameKey: { $exists: true } }, { $unset: { nameKey: '' } })
```

실행하지 않으면 새 빌드에서 캐릭터를 만든 계정이 캐릭터 목록을 읽지 못한다. 그 캐릭터가 패거리원이면 그 패거리의 명부 조회와 추방도 실패한다. 인덱스는 남겨도 된다. 다시 올릴 때 할 일은 없다. 키가 없는 문서는 기존 문서로 다뤄진다.

### 무기 숙련 되돌리기

`weaponProficiency`를 모르는 옛 빌드는 strict 스키마 때문에 이 필드가 있는 문서를 거부한다. 옛 빌드로 내리기 전에 서버를 멈추고 아래를 실행한 뒤 옛 빌드를 올린다.

`$unset` 전에 `characters` 컬렉션을 백업한다(예: `mongodump --db=<DB 이름> --collection=characters`). 쌓은 숙련은 지우면 되살릴 수 없다.

```js
db.characters.updateMany({}, { $unset: { weaponProficiency: '' } })
```

쌓은 숙련은 사라진다. 다시 올리면 시작값부터 센다. `nameKey`도 모르는 빌드로 내릴 때는 위 「캐릭터 이름의 유일성」의 `$unset`도 함께 실행한다.

### 부팅 월드 로드 (`packages/server/src/world/worldGraph.ts`)

`loadWorldGraph(worldRoot?)`는 `loadWorldFile<RawRoom[]>('rooms.json', worldRoot)`로 `data/world/rooms.json`(방 2341개)을 1회 읽어 `Map<number, RoomNode>`를 만드는 순수 함수다(전역 상태나 부수효과 없음).

- `toExitEdge(raw)` — raw exit의 `room`(대상 방 번호)을 `targetRoomId`로 매핑한다. `flags`는 복사한다(원본 raw 번들과 배열을 공유하지 않도록). `timer`는 런타임 기본값 0이다.
- `toItemInstance(raw, idPrefix, path)`(`world/itemInstance.ts`) — 방 JSON에 임베드된 `items` 배열을 재귀적으로 변환한다. 내장 몬스터의 저장 소지품도 같은 함수로 변환한다(idPrefix = 몬스터 instanceId, path = `i<k>`, 예 `135:c0:i0`·`135:c0:i0.0`). 방 아이템의 `instanceId` 스킴은 `${roomId}:${path}`다. path는 방 아이템 트리의 인덱스 경로를 점으로 이은 값이다. 예를 들어 방 50의 첫 아이템은 `50:0`, 그 중첩 첫 자식은 `50:0.0`이다. 방 id는 Map 키로 유일하고 경로는 방 안에서 유일하므로, 결정적이고 순수하게 전역 유일성이 보장된다.
- `toRoomNode(raw)` — 위 두 변환을 조합해 `RoomNode`를 만든다.

objmon 템플릿 카탈로그(`objects.json`/`creatures.json`) 로딩과 몬스터·리스폰 로직은 포함하지 않는다(E4 범위). 방 바닥 아이템은 방 JSON에 임베드된 `items` 배열에서만 인스턴스화된다. 내장 몬스터는 `fromEmbedded`가 저장 소지품을 실은 인스턴스로 만든다([creature-spawn.md](creature-spawn.md)).

### 부팅 시퀀스 (`packages/server/src/index.ts`)

연결 전용 엔트리(커버리지 제외)이며, 다음 순서로 fail-fast 체인을 구성한다.

1. `getConfig()` — env를 검증하고, 실패하면 즉시 `process.exit(1)`한다.
2. `connectMongo(config.MONGODB_URI, config.MONGODB_DB_NAME)` — 실패하면 throw하고, `boot().catch()`에서 에러 메시지만 콘솔에 출력한 뒤 `process.exit(1)`한다. URI 같은 자격증명이 로그로 새지 않도록 `err.message`만 출력한다.
3. `loadObjectTemplates()`로 object 템플릿 인덱스를 먼저 읽은 뒤(v1 올림의 출처라 저장소 생성 전에 필요하다), `ObjectRepository`(`conn.db`·템플릿 인덱스·경고 로거)/`CharacterRepository`/`BankRepository`/`MailRepository`/`BoardRepository`/`MemoRepository`/`VoteRepository`/`FamilyRepository`를 생성한다(Character와 Bank에는 `objects`를 함께 주입). 그다음 `AccountRepository`를 포함한 저장소 아홉의 `init()`을 한 `Promise.all`로 기다려 프로덕션에 인덱스를 보장한다. 저마다 자기 컬렉션의 인덱스만 만들어 차례가 없고, 하나라도 실패하면 부팅을 멈춘다. 이어서 `HouseRepository`로 집 번호와 초대 명단의 표를 한 번 읽고, 실패하면 부팅을 멈춘다([`private-house.md`](private-house.md)).
4. `loadWorldGraph()` — 월드를 인메모리 그래프로 로드하고, boot 스코프 지역 변수 `world`에 보관한다.
5. `assembleSessionAuth(config, …)` — 세션 인증 어댑터를 조립한다. `DEV_LOGIN_ENABLED`가 true면 여기서 dev 시드 캐릭터를 `characters`에 보장하고, 정합성 실패는 throw로 부팅을 멈춘다([transport-shell.md](transport-shell.md) §G4). `/health`가 `ok`면 시드도 끝났다.
6. `buildApp({ pingDb: () => pingDb(conn.db), ... })` — ping을 `/health`의 진실 원천으로 주입하고, 5단계의 세션 인증 결과를 함께 넘긴다.
7. `app.listen({ port: config.PORT, host: '0.0.0.0' })` — 실패하면 `conn.close()` 후 `process.exit(1)`한다.

## 제약사항

- **세이브 정책·flush·은행 트랜잭션 원자성은 E2-2([`save-policy.md`](save-policy.md), 구현 완료)** — 이 토픽(E2-1)은 roomState 스키마를 완전히 정의한다. Mongo 오버레이, 주기 flush 메커니즘, dirty-flag 추적, 은행 gold 이동 트랜잭션 원자성은 E2-2 세이브 정책 엔진이 구현한다. 이동 트랜잭션 원자성은 E4가 담당한다.
- **인증·account는 E5([`account-character.md`](account-character.md), 구현 완료)** — 이 토픽(E2-1) 시점의 character는 크리덴셜이 없는 순수 게임 엔티티였다. `accountId` FK, account:character 1:N, accounts 컬렉션, firebase 세션 어댑터, 캐릭터 만들기, soft-delete는 E5가 구현했다.
- **타이머·리스폰은 E4** — `roomStateSchema.respawn` 필드는 상태 스키마만 정의한다. 출구 타이머 틱, 몬스터 리스폰 로직, objmon 템플릿 카탈로그 로딩은 이 토픽에 없다.
- **방 바닥 아이템은 non-durable** — `ItemInstance`는 인메모리 전용이며 Mongo에 저장되지 않는다. 서버를 재시작하면 방 JSON에 임베드된 `items`에서 다시 로드된다. 실측하면 2341방 중 items 219개, monsters 482개가 임베드돼 있고, monsters는 E4의 로딩 대상이다.
- **라이브 상태 핸드오프 미구현** — `index.ts` boot에서 `loadWorldGraph()`가 돌려준 `Map`과 4개 repository 인스턴스는 현재 `boot()` 함수 스코프의 지역 변수다. 게임 루프나 요청 핸들러가 이 라이브 그래프와 repository에 접근하려면, 후속 토픽에서 보존·핸드오프 메커니즘(모듈 상태, 앱 데코레이트, 컨텍스트 객체)을 마련해야 한다.
- **콘텐츠 SoT는 `data/world` JSON** — Mongo는 콘텐츠를 시드하지 않는다. 방과 템플릿의 안정 ID는 JSON 번호 자연키다. character/object/bankAccount는 합성 `_id`와 도메인 unique 인덱스를 쓴다.
- **repository 필터 인자는 런타임 미검증**
  - `findById(id)`/`findByOwner(owner)`/`updateById`의 `{_id:id}` 필터 쪽은 컴파일 타임 타입(`string`/`ObjectOwner`)만 강제되고 런타임 가드가 없다.
  - 지금은 모든 caller가 검증된 문자열을 넘기므로 악용되지 않는다. 하지만 사용자가 제어하는 id가 route 경계에서 repository로 바로 전달되기 시작하면(E5 인증·HTTP route) NoSQL operator 주입 가능성이 생긴다.
  - write body는 이미 `schema.partial().parse`로 안전하다(strictObject가 `$`-키를 차단). `WorldRepository`는 `roomId: number`라 안전하다.
  - E2-2([`save-policy.md`](save-policy.md))의 `BankTransactionService`·`saveNow`는 repo 계층을 우회하는 money·세이브 진입점이라 id 문자열 가드를 자체적으로 추가했다. 그러나 repository 계층 자체의 필터는 여전히 검증하지 않는다. E5 route 경계에서 통합 검증이 필요하다.
- **테스트 전략** — 스키마 검증(unit), env 파싱 fail-fast(unit), 그래프 구성(unit)은 순수 함수 테스트다. 연결·ping·재연결, `ObjectRepository` owner 조회와 인덱스, hydrate·unique·금화 가드는 `mongodb-memory-server` 통합 테스트로 확인한다. 각 패키지에 vitest 커버리지 80%+ 게이트를 둔다(연결 엔트리 `index.ts` 제외).
- **`character.gold`는 상한 없음** — `bankAccount.gold`(3억 상한, 불변식 6)와 달리 캐릭터 소지 gold에는 `z.int().min(0)`만 강제한다. 원작 오라클이 소지 gold에도 상한을 뒀는지는 확인하지 못했다. 확인한 뒤 후속 토픽에서 조정할 수 있다.

## 스펙과 달라진 점 — 캐릭터 이름의 유일성 (#409)

확정 스펙과 구현이 다른 곳이다. 목표와 동작 규칙은 바뀌지 않았다.

| 스펙 | 구현 | 이유 |
|---|---|---|
| 깨지는 기존 테스트 표에 `characterRepository.test.ts`의 `insertIfAbsent` 케이스가 없다 | 기댓값에 `nameKey`를 더했다 | 원시 문서 전체를 비교한다 |
| `firebaseSessionAuthAdapter.test.ts`는 고치지 않거나 오류 변환 한 건만 더한다 | 원시 문서 검사에서 `nameKey`를 확인한 뒤 빼고 스키마로 검사한다 | 저장 전용 필드가 있으면 strict 스키마가 거부한다 |
| Story 3개, `listNameOverlaps`는 저장소 변경에 포함 | Story 4개로 나누고 문서를 마지막에 두었다. `listNameOverlaps`는 점검 명령과 함께 넣었다 | 코드와 문서를 나누었고, 이 조회는 점검 명령만 쓴다 |
| 기준 문서 넷을 고친다 | `auth-session.md`와 `mail.md`도 고쳤다 | 포트 표가 `auth-session.md`에 있고, `mail.md`의 콜레이션 인덱스 설명이 새 인덱스와 어긋났다 |
| 점검 명령의 묶음 안 순서를 정하지 않았다 | 이름의 코드 유닛 순서, 같으면 `_id` 순서 | 출력이 늘 같다 |
| 점검 명령은 이름을 JSON 문자열로 감싼다 | DEL, C1 제어 문자, 줄·문단 구분자, 보이지 않는 서식 문자도 `\uXXXX`로 바꾼다. 지금은 이름 금지 문자도 모두 바꾼다([`account-character.md`](account-character.md)) | `JSON.stringify`가 이 문자들을 그대로 두어 출력 줄이 늘거나 이름이 다르게 보일 수 있다 |

## Decisions

캐릭터 이름의 유일성(#409)에서 정한 것이다.

| Decision | Rationale |
|---|---|
| 유일 제약: 새 문서에만 `nameKey`를 넣고 부분 unique 인덱스를 건다. 기존 문서는 삽입 전 조회로 막는다 | 콜레이션 unique 인덱스는 기존 겹침이 하나라도 있으면 만들지 못하고 ASCII 밖의 차이까지 접는다. 기존 문서에 키를 채우면 겹친 묶음에서 누가 키를 가질지 골라야 하고, 되돌릴 때 전원이 읽히지 않는다. 이름 예약 컬렉션은 쓰기가 둘로 나뉘어 중간에 끊기면 주인 없는 예약이 남는다 |
| 같은 이름의 기준: ASCII `A-Z`만 접는다 | 입력란의 소문자 변환, 서버의 `foldAscii`, 원본 `lowercize`가 모두 이 범위다. 더 넓게 접으면 문제가 없는 이름까지 막는다 |
| 저장 표기: 입력한 대소문자를 그대로 저장한다 | 사용자가 고른 이름을 몰래 바꾸지 않는다. 유일성은 키만으로 지켜진다 |
| 삭제된 이름: 계속 막는다 | `{name:1}` unique 인덱스가 삭제된 문서를 포함한다. 두목·배우자 판정도 이름이 재사용되지 않는다는 데 기댄다 |
| 기존 겹침: 자동으로 고치지 않고 `ops:names check`로 보여 주기만 한다. 부팅을 막지 않는다 | 배우자·두목 기록이 이름 문자열을 가리키므로 일괄 변경은 다른 데이터를 깨뜨린다. 처리는 결과를 본 운영자가 정한다 |
| 영문 이름: 계속 허용한다 | 원본처럼 한글만 받으면 새 정책이 된다 |
| `nameKey` 위치: 저장소 안에만 두고 공유 스키마에 넣지 않는다 | 게임 로직이 쓰지 않는 값이다. 스냅샷이 키를 덮어쓸 일도 없다 |
| 안내 시점: 만들기를 누를 때 `insert`가 판정한다 (#547) | 치는 동안 물으면 요청이 늘고, 그때 비어 있어도 만들 때 다시 봐야 한다. 거부돼도 다른 칸은 그대로 남는다 |
| 오류 코드: 기존 `rule_rejected`를 쓴다 | 형식과 단계는 맞고 규칙이 막은 경우다. 새 코드는 프로토콜 번호를 올리고 클라이언트 표를 고치게 한다 |
| 이름 존재 노출: 삭제된 이름을 구분하지 않고 같은 문구로 알린다 | 이름 중복 안내에는 존재 여부가 드러날 수밖에 없고, 사용자정보 명령이 이미 이름으로 조회한다. 소켓은 인증과 유량 제한을 지난다 |

읽기의 시간 제한(#411)에서 정한 것이다. 패거리의 읽기와 캐릭터의 이름·명부 조회에 관한 결정은 [`family-guild.md`](family-guild.md)에 있다.

| Decision | Rationale |
|---|---|
| 우편, 메모, 게시판, 투표, 집의 제한 값: 30초 | 패거리와 캐릭터 조회가 이미 쓰는 값이다. 달리할 근거가 없다 |
| 쓰기: 제한을 걸지 않는다 | 끊긴 쓰기는 반영됐는지 알 수 없다. 편지가 두 번 가거나 조회수가 두 번 오를 수 있다 |
| 접속, 캐릭터 생성, 계정, 은행, 아이템, 방 상태 조회의 제한 값: 다른 조회와 같은 30초 | 접속 진행 제한이 소켓을 먼저 닫아도 멈춘 조회는 그 뒤 30초 안에 끝난다 |
| 접속 실패의 화면: 새로 만들지 않는다 | 오류 띠와 다시 연결 단추가 이미 있다 |
| 끊긴 접속 조회의 자동 재시도: 하지 않는다 | 답하지 않는 DB에 조회를 더 보내지 않는다. 다시 고르거나 연결하는 것으로 충분하다 |
