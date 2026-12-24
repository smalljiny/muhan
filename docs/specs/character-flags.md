# 캐릭터 P-flag 합성 계층

> 플레이어 상태 플래그의 영속 입력원(`statusEffects`·`buffs`·성격 플래그 5종 필드)을 네 변환으로 파생하고 OR해, 소비측이 `F_ISSET`으로 읽는 단일 16자 hex를 만드는 계층.

## 개요

원작 무한/Mordor에서 플레이어는 몬스터와 동일한 `creature` 구조체를 가지며, 모든 상태 플래그가 하나의 `flags[8]`(8바이트 = 64비트) 비트필드에 담긴다(`legacy/muhan/src/mstruct.h:197`). 축복·실명·침묵·은신·소심·혼돈 성향이 모두 같은 배열의 서로 다른 비트다.

이 포트는 그 단일 비트필드를 **분해 영속 + 뷰 변환** 모델로 재설계했다. 비트필드는 만료 시각을 담을 수 없어(오라클은 별도 `lasttime[]` 배열 사용) 타이머 보유 효과를 그대로 hex로 옮길 수 없기 때문이다. 명명 필드가 기준이고 hex는 **항상 파생값**이다.

`characterSchema`에 raw `flags` hex 필드를 두지 않는다. 두면 예컨대 PBLIND(42)가 `statusEffects.blind`와 `flags` 두 곳에서 표현돼 **drift**(한쪽만 갱신되는 이중 출처)가 생긴다.

### 플래그 폭 — 8바이트 / 16자 hex

| 출처 | 값 |
|---|---|
| `legacy/muhan/src/mstruct.h:197` | `char flags[8]` — 8바이트 = 64비트 |
| `packages/port/templates.js` CRT 오프셋 테이블 | `flags: 412`, `hexFixed(b, c('flags'), 8)` |
| `data/world/creatures.json` | 674개 샘플 전부 `flags.length === 16`(hex 문자) |
| `combat/statusEffects.ts`·`magic/buffEffects.ts`의 `ZERO_FLAGS` | `'0000000000000000'` — 16자 |

네 출처가 일치한다. 사용 중 최대 비트는 MNOCHA(62)로 64비트 안에 든다.

## 구조

| 모듈 | 책임 |
|---|---|
| `packages/server/src/character/flags.ts` | `composeCharacterFlags(character, now)` — 네 변환을 OR한 16자 hex 반환. 비트 소유권 파티션의 기준 JSDoc. |
| `packages/server/src/character/personalityFlags.ts` | `projectPersonalityFlags(character, now)` 변환과 갱신 seam 7개(`setHidden`·`setDmInvisible`·`setChaos`·`setWimpy`·`setFamily`·`setFamilyRecall`·`setChannelRefusal`). |
| `packages/server/src/world/hexFlags.ts` | `orFlags(a, b)` 바이트 OR 헬퍼 + `PSILNC`(44)·`PFEARS`(43) 상수. |
| `packages/server/src/combat/statusEffects.ts` | `projectStatusFlags` + silence·fear의 grant/clear/is\*Active 헬퍼. |
| `packages/server/src/magic/buffEffects.ts` | `projectResistFlags`·`projectBuffFlags`(기존). |
| `packages/shared/src/schema/character.ts` | `statusEffects.silence`·`.fear`(`{until}`), `alignment` required, 성격 플래그 5필드(`hidden`·`dmInvisible`·`chaos`·`wimpy`·`family`)와 `composeCharacterFlags` 밖의 `familyRecall`·수신 거부 3필드(`noTells`·`noBroadcast`·`noCheer`). |
| `packages/server/src/repo/characterBackfill.ts` | `backfillCharacterV6` — `alignment` 중립 sentinel 시딩, `backfillCharacterV8` — v7 이하 `alignment`를 0으로 되돌림, `CURRENT_CHARACTER_SCHEMA_VERSION = 8`. |

### 모듈 배치 — 순환 의존 회피

`composeCharacterFlags`는 `combat/statusEffects.ts`와 `magic/buffEffects.ts` 양쪽을 소비한다. 현 의존 방향은 `magic → combat`이므로(`debuffEffects.ts`가 `../combat/dice.js`·`../combat/combatant.js`를 import) 합성 함수를 `combat/`에 두면 `combat → magic → combat` 순환이 생긴다.

신규 모듈 `character/flags.ts`가 양쪽을 소비하되 **누구도 이 모듈을 역참조하지 않는다**(연결 계층만 소비). `combat/`·`magic/` 프로덕션 소스는 `character/flags.js`와 `character/personalityFlags.js`를 import하지 않으며, 변환이 필요한 하위 모듈은 각자의 `project*Flags`를 직접 쓴다. 테스트 파일은 이 제약 밖이다 — 런타임 모듈 그래프에 들어가지 않아 순환을 만들지 않는다.

### 데이터 흐름

```
characterSchema (MongoDB 영속, v7)
  ├─ statusEffects: { poison?, disease?, blind?, silence?, fear? }
  ├─ buffs: { "<spellNo>": { until } }
  ├─ familyRecall?   (composeCharacterFlags에 들어가지 않는다 — 아래 "패거리귀환")
  └─ hidden?·dmInvisible?·chaos?·wimpy?·family?
            │
            ├─ projectStatusFlags(character, now)      → hex(16자)
            ├─ projectResistFlags(character, now)      → hex(16자)
            ├─ projectBuffFlags(character, now)        → hex(16자)
            └─ projectPersonalityFlags(character, now) → hex(16자)
                        │
                        ▼  orFlags
            composeCharacterFlags(character, now)  → hex(16자)
                        │
        ┌───────────────┼────────────────────┐
        ▼               ▼                    ▼
  toPlayerCombatState   study(char, book)    teach(caster, target, spellNo)
  (…, flags)            F_ISSET(flags,       F_ISSET(flags, PBLIND/PSILNC)
        │               PBLIND)
        ▼
  attackStats: PFEARS +2 / PBLIND +5
```

## 동작

### 비트 소유권 파티션 (서로소·열거)

각 비트의 생산자는 **정확히 하나**다. 네 소유 집합은 서로소이며, 아래 표에 없는 비트는 어떤 입력에서도 세팅되지 않는다. 새 비트는 이 표에 **먼저 등재**한다(표 갱신 → 소유 변환 지정 → 구현 순서).

| 출처 | 영속 필드 | 소유 비트 | 성격 |
|---|---|---|---|
| `projectStatusFlags` | `statusEffects` | PPOISN(16)·PDISEA(41)·PBLIND(42)·PFEARS(43)·PSILNC(44) | 타이머 보유 디버프 |
| `projectResistFlags` | `buffs`(저항 4주문) | PRFIRE(30)·PRMAGI(32)·PRCOLD(36)·PSSHLD(38) | 타이머 보유 저항 버프 |
| `projectBuffFlags` | `buffs`(타이머 10주문)·`upDmg`·`selfBuffs` | PBLESS(0)·PINVIS(2)·PPROTE(8)·PLIGHT(17)·PDMAGI(20)·PDINVI(21)·PLEVIT(25)·PFLYSP(31)·PKNOWA(33)·PBRWAT(37)·PUPDMG(59)·PHASTE(19)·PPRAYD(22)·PPOWER(52)·PSLAYE(53)·PMEDIT(54) | 타이머 보유 이로운 버프. PUPDMG는 `isUpDmgActive(character, now)`일 때, 나머지 다섯은 해당 기술이 `isSelfBuffActive(character, skill, now)`일 때 선다(활보법 PHASTE·신원법 PPRAYD·기공집결 PPOWER·살기충전 PSLAYE·참선 PMEDIT) |
| `projectPersonalityFlags` | `hidden`·`dmInvisible`·`chaos`·`wimpy`·`family` | PHIDDN(1)·PDMINV(10)·PWIMPY(14)·PCHAOS(28)·PFAMIL(55) | 은신은 타이머 보유, 나머지 넷은 비-타이머 성격 플래그 |

`flags.test.ts`가 각 비트가 정확히 한 출처에서만 세팅됨을 검증한다. 출처가 없는 비트는 없다.

**PFEARS·PSILNC 이중 출처 금지.** 두 비트의 생산자는 `projectStatusFlags` 단독이다 — `magic/buffEffects.ts`의 `TIMED_BUFF_META`에 SFEARS/SSILNC를 추가하지 않는다. 소유 비트 정확일치 테스트만으로는 **등재 추가** 드리프트를 못 잡으므로, `flags.test.ts`가 SFEARS·SSILNC buffs 엔트리를 직접 활성화해 아무 비트도 서지 않음을 고정하는 회귀 케이스로 강제한다.

### 성격 플래그 5종 — 명명 필드와 `projectPersonalityFlags`

raw `flags` hex 필드를 두지 않는 규약대로, 성격 플래그도 플래그마다 명명 필드를 둔다. 필드는 전부 선택이고 `.default`를 쓰지 않는다(`buffs` 선례). 필드가 없거나 `null`/`false`면 꺼짐이다. 기존 문서는 backfill·`schemaVersion` bump 없이 꺼짐으로 읽힌다.

| 필드 | 스키마 | 비트 | 켜짐 조건 |
|---|---|---|---|
| `hidden` | `{ until: int ≥ 0 }` nullable optional | PHIDDN(1) | `hidden != null && hidden.until >= now` |
| `dmInvisible` | boolean optional | PDMINV(10) | `dmInvisible === true` |
| `wimpy` | `{ threshold: int ≥ 2 }` nullable optional | PWIMPY(14) | `wimpy != null` |
| `chaos` | boolean optional | PCHAOS(28) | `chaos === true` |
| `family` | `{ id: int ≥ 1 }` nullable optional | PFAMIL(55) | `family != null` |
| `familyRecall` | boolean optional | PFRTUN(58) | `familyRecall === true` (읽는 곳은 귀환 목적지뿐 — 아래 "패거리귀환") |
| `noTells` | boolean optional | PIGNOR(35) | `noTells === true` (읽는 곳은 이야기 핸들러뿐 — 아래 "수신 거부") |
| `noBroadcast` | boolean optional | PNOBRD(3) | `noBroadcast === true` (읽는 곳은 잡담 fan-out뿐) |
| `noCheer` | boolean optional | PNOBR2(50) | `noCheer === true` (읽는 곳은 환호 fan-out뿐) |

- `projectPersonalityFlags(character, now)`는 입력을 바꾸지 않는 순수 함수이고 16자 hex를 돌려준다. 5개 비트가 각각 정확히 한 비트만 세운다. `composeCharacterFlags`가 기존 세 변환과 OR한다.
- `hidden.until`은 `buffs`·`statusEffects`와 같은 절대 틱(`worldClock`, 1틱=1초)이다. 활성 판정이 buffs와 같고(`until >= now`), 만료된 `hidden`은 지우지 않고 비트만 내지 않는다.
- `wimpy.threshold ≥ 2`는 오라클 `MAX(WIMPYVALUE, 2)`를, `family.id ≥ 1`은 `daily[DL_EXPND].max`의 0이 "패거리 없음"인 규약을 반영한다. 포트에서는 `wimpy: null`·`family: null`이 그 상태다. 이동 핸들러는 `family?.id ?? 0`을 패거리 번호로 읽어 패거리 전용 게이트(`RONFML`, 방 `special`과 대조)의 입력으로 쓰고, PFAMIL 비트는 패거리 게이트(`RFAMIL`)의 입력이다([movement-rooms.md](movement-rooms.md) §게이트 검사).
- `characterPatchSchema`는 `characterSchema`에서 파생되므로 새 필드가 같은 검증을 받는다.
- **패거리귀환(`familyRecall`, PFRTUN)은 `composeCharacterFlags`·`projectPersonalityFlags`에 넣지 않는다.** 읽는 곳이 귀환 목적지 계산(`world/recall.ts` `recallDestination`) 하나뿐이고 필드를 직접 읽는다. 키 부재는 꺼짐이고 끄기는 `false` 대입이다. 켜기 자격(`family != null`)은 호출자인 설정 핸들러가 검사한다. 패거리 탈퇴·해체 때 끄지 않으므로(원본 player.c:72-76) `family: null`에 `familyRecall: true`가 남을 수 있고, 이때 귀환 목적지는 `3300 + 0`이다([movement-rooms.md](movement-rooms.md) §귀환). 새 비트를 합성에 넣으려면 위 파티션 표에 먼저 등재한다.
- **수신 거부(`noTells`·`noBroadcast`·`noCheer`, #37)도 `composeCharacterFlags`·`projectPersonalityFlags`에 넣지 않는다.** 판정에 쓰는 곳이 전역 채널 fan-out(`ws/globalChatBroadcast.ts`, `character[field] === true`이면 건너뜀)과 이야기 핸들러(`handlers/tell.ts`, `noTells === true`이고 발신자 class < DM이면 거부) 둘뿐이고 필드를 직접 읽는다(`familyRecall` 선례). 키 부재는 꺼짐(듣는다)이고 끄기는 `false` 대입이다. 필드 3개는 optional이라 `schemaVersion`을 올리지 않고 backfill도 없다. 켜고 끄는 경로는 설정·해제 명령이고, 설정은 현재 값을 뒤집는 토글이며 해제는 `false`다(환호는 해제 키가 없다). `character:options`의 `tells`·`broadcast`·`cheer`는 거부 필드의 반대(듣는 중이 `true`)로 투영한다.

소비처는 연결 계층이 `composeCharacterFlags`로 받은 hex를 읽는다.

| 소비처 | 읽는 비트 | 동작 |
|---|---|---|
| `combat/aggro.ts` `selectAggroTarget` | PHIDDN(1)·PDMINV(10) | 은신·DM투명 대상을 선공 후보에서 제외한다(같은 함수가 읽는 PINVIS는 `projectBuffFlags` 소유) |
| `combat/pvp.ts` `checkPvpGate` | PCHAOS(28)·PFAMIL(55) | 근접 공격과 공격 주문의 사람 대상 경로가 부른다(주문은 `SPELL_PVP_RULES` 규칙표, `level < 128` 조건 없음 — [combat.md](combat.md)). 공격자 PCHAOS·대상 PCHAOS는 선악 동의이고(`level < 128 ∧ ¬RSUVIV`일 때 한쪽이라도 PCHAOS가 아니면 거부), 양쪽 PFAMIL은 `checkWar` 결과가 선악 검사 적용 여부를 정한다. `check_war`는 전쟁 미이식이라 항상 true(`checkWar(a, b, atWar = 0)`)이고 `InitiateContext.checkWarResult` 기본값도 true다. 패거리 번호는 `family?.id ?? 0`이다([combat.md](combat.md) §개시 게이트) |
| `world/presence.ts` | PHIDDN·PDMINV | `announce` 억제 판정과 숨은 주체 등장·종료 이벤트 미전송 판정 |
| `world/roomView.ts` | PHIDDN | 방 점유자 목록에서 숨은 사람을 뺀다(본인 목록은 유지) |
| `world/moveGates.ts` `familyGate` | PFAMIL(55) | 패거리 방(`RFAMIL`) 이동 게이트(18)의 입력. PFAMIL이 없으면 막는다(class 면제 없음). 가입 여부만 보며 `world/tryMove.ts`가 합성 flags를 그대로 넘긴다 |
| `combat/flee.ts` `wimpyValue` | PWIMPY(14) | 자동 도주 판정. `ws/autoFleeWiring.ts`의 `profile`이 판정 시각에 `resolveActorFlags`로 합성한 hex와 `wimpy?.threshold ?? 0`을 넣는다([#198](https://github.com/smalljiny/muhan/issues/198), [combat.md](combat.md) §자동 도주) |

은신의 활성 판정은 `isHiddenActive(c, now)`(`hidden != null && hidden.until >= now`) 한 곳이다. 비트 변환과 이동 은신 유지, 숨어 재시도 판정이 같은 기준을 쓴다. 해제 헬퍼만 만료 은신도 정리하려고 `hidden != null`을 본다(아래 §은신 라이브 작성자와 해제 지점). `until === now`는 활성이고 `until < now`는 만료다.

플래그를 켜고 끄는 명령(혼돈 물약, "도망수치", 패거리, DM 투명)은 이 계층 밖이다. 그 명령은 아래 갱신 seam으로 필드만 바꾼다. 도망수치·패거리귀환·수신 거부는 설정·해제 핸들러(`ws/handlers/options.ts`)가 `setWimpy`·`setFamilyRecall`·`setChannelRefusal`을 부른다(아래 표).

### 은신 라이브 작성자와 해제 지점 ([#247](https://github.com/smalljiny/muhan/issues/247))

`hidden`의 라이브 작성자는 두 곳이다.

- **숨어(`world:hide`)** — 성공하면 `setHidden(c, now + 300)`, 실패하면 이미 활성 은신일 때만 `setHidden(c, null)`이다. `now`는 묶음 단일 월드 틱이다. 만료 기준 "마지막 시도 시각 + 300"은 실패 시 은신이 꺼지므로 "성공 시각 + 300"과 같다.
- **해제 헬퍼(`ws/stealthRelease.ts`의 `releaseStealth`)** — `hidden` 키가 남아 있으면 만료 여부와 무관하게 null로 정리하고 dirty 표시한 뒤 같은 방 관찰자에게 `revealed`를 보낸다. `hidden`이 null이거나 키가 없으면 쓰지 않는다. 반환 엔트리를 이후 단계에서 써야 하며(`releaseStealth(id) ?? live`), 이전 엔트리로 되쓰면 `hidden`이 되살아난다.

해제 지점은 원본 `F_CLR(PHIDDN)` 위치를 따른다.

| 명령 | 해제 시점 |
|---|---|
| say·yell(`chat:message`) | 핸들러 진입 직후(포트 chat에는 침묵 검사가 없다) |
| 소셜(`chat:action`) | 핸들러 진입 직후 |
| 줍기(`item:get`) | 인자 검증 뒤, 대상 해석 전(판정 거부여도 풀린다) |
| 연마(`progress:study`) | 클래스 검사 뒤(성공과 `no-spell` 거부) |
| 공격(`combat:attack`) | 쿨다운 게이트와 대상 해석 뒤, 공격 타이머 세팅 앞 |
| 시전(`progress:cast`) | 대기 검사 통과 직후(`passedWait`), 미지원 주문 거부 앞 |
| 도망(`combat:flee`) | 출구 확정 뒤 |
| 이동(`world:move`) | 은신 유지 굴림 단계([movement-rooms.md](movement-rooms.md) §은신 유지 단계) |

잡담(`broadcast` 채널)·환호는 원본이 은신을 풀지 않아 해제하지 않는다.

**sneak(은신술)·MBLOCK은 이식하지 않는다.** 원본에서 도달할 수 없기 때문이다. 명령표 항목이 주석 처리돼 있고(`global.c:351` `/* { "은신술", 70, sneak }, */`, 같은 번호 70은 환호가 쓴다), 배포 바이너리(`bin/frp`·`bin/frp.new`·`bin/MUHAN.EXE`)의 명령표 문자열 영역에도 `은신술`이 없다. 디스패치는 명령표 문자열로만 함수를 찾으므로 sneak 본문과 그 안의 MBLOCK 루프(`command10.c:153-168`)는 죽은 코드다. move·go의 MBLOCK 루프도 전투 중 이동 차단에 막혀 도달하지 않는다. `hexFlags`에 MBLOCK 상수를 두지 않는다.

### 갱신 seam — `personalityFlags.ts`

각 함수는 입력 `Character`를 바꾸지 않고 새 객체를 돌려준다.

| 함수 | 결과 | 입력 검증 | 호출자 권한 책임 |
|---|---|---|---|
| `setHidden(c, until \| null)` | `hidden: { until }` 또는 `null` | `until` 0 이상 정수 | 만료 시각(성공 시각 + 300초를 틱으로) 계산은 숨어 명령 몫 |
| `setDmInvisible(c, on)` | `dmInvisible: on` | — | DM 명령(오라클 dm1.c:652·dm2.c:681)에서만 호출하고 호출처가 DM 등급을 먼저 검사한다. seam은 등급을 보지 않는다 |
| `setChaos(c, on)` | `chaos: on` | — | 오라클 경로(물약 magic1.c:548)에서만 켠다. 다른 경로에서 켜면 본인 동의 없이 PvP 대상이 된다. 생성 인터뷰 경로(command1.c:302-316)는 신규 문서 리터럴에 `chaos: 선택 === 2`를 직접 싣는다(기존 `Character`가 없어 seam을 거치지 않는다) |
| `setWimpy(c, threshold \| null)` | `wimpy: { threshold }` 또는 `null` | `threshold` 2 이상 정수 | 호출처는 설정·해제 핸들러(`ws/handlers/options.ts`, #198)다. 오라클 해석(1·생략 → 10, 16비트 잘림, 최소 2)은 `character/wimpyThreshold.ts` `resolveWimpyThreshold`가 하고, 해제는 `null`을 넘긴다 |
| `setFamily(c, id \| null)` | `family: { id }` 또는 `null` | `id` 1 이상 정수 | 가입허가(command11.c:636)와, 소속 문서가 패거리원인 사람의 소속 정리(운영자가 지정한 두목 포함)에서만 켠다. 다른 경로에서 켜면 본인 동의 없이 PvP 대상이 된다 |
| `setFamilyRecall(c, on)` | `familyRecall: on` | — | 호출처는 설정·해제 핸들러(`ws/handlers/options.ts`)다. 켜기 자격(`family != null`)은 호출자 책임이고 seam은 보지 않는다. 끄기는 `false` 대입이다 |
| `setChannelRefusal(c, field, on)` | `[field]: on` (`field`는 `noTells`·`noBroadcast`·`noCheer`) | — | 호출처는 설정·해제 핸들러(`ws/handlers/options.ts`)다. 설정은 현재 값을 뒤집어(`character[field] !== true`) 넘기는 토글이고, 해제는 `false`를 넘긴다. 끄기는 키를 지우지 않고 `false` 대입이다 |

- 범위 밖 입력에는 `RangeError`를 던진다. 호출자 버그를 저장 전에 드러내기 위해서다(flush 단계의 스키마 거부는 로그만 남아 원인 추적이 어렵다).
- **끄기는 명시값 대입이다.** `null`/`false`를 대입하고 키를 지우지 않는다. 저장 flush는 `$set`만 쓰고 `$unset` 경로가 없어, 키를 지우면 저장된 값이 남는다.
- **`family` 필드는 소속 문서(`familyMembers`)를 비춘 사본, 곧 거울이다.** `family` 거울을 켜고 끄는 경로는 패거리 명령(가입허가·탈퇴·추방)과 소속 정리(새 접속, 본인 소속을 보는 패거리 명령(패거리말 제외)의 시작, 60초 주기의 소속 점검, 허가·탈퇴가 어긋난 뒤)뿐이다([`family-guild.md`](family-guild.md)).

### 스냅샷 복사 규칙

`world/markCharacterDirty.ts`의 `snapshotCharacter`는 `...snapshot` spread로 새 필드를 함께 싣는다. 객체 필드 3개(`hidden`·`wimpy`·`family`)는 `buffs` 선례대로 복사한다.

| 원본 값 | 스냅샷 |
|---|---|
| `undefined`(키 없음) | 키를 만들지 않는다 |
| `null` | `null` 유지 |
| 객체 | `{ ...value }` 새 참조 |

boolean 6개(`dmInvisible`·`chaos`·`familyRecall`·`noTells`·`noBroadcast`·`noCheer`)는 원시값이라 spread로 충분하다(`markCharacterDirty.ts`는 `familyRecall`·수신 거부 필드를 위해 바뀌지 않았다 — rest spread가 `false`·`true`를 싣고 키 부재는 키를 만들지 않는다).

### 성격 플래그의 알려진 차이(known-divergence)

- **패거리 해체 검사는 접속 정리와 60초 주기의 소속 점검이 맡는다** — 소속 문서와 패거리 표로 `family` 거울을 다시 맞춘다. 원본의 로그인 검사(player.c:75)에 해당한다([`family-guild.md`](family-guild.md)).
- **은신은 절대 틱 기준이며 로그인 때 오프라인 경과만큼 보정된다** — 오라클 `init_ply`는 모든 `lasttime[]`을 오프라인 시간만큼 뒤로 밀어 은신 잔여 시간이 로그아웃을 건너 이어진다. 포트의 `hidden.until`은 buffs·statusEffects와 같이 절대 틱(epoch 초)이고, hydrate가 `delta = now - lastSeenTick > 0`일 때 세 필드를 함께 `delta`만큼 민다([live-world-foundation.md](live-world-foundation.md) §오프라인 타이머 보정). 월드 틱이 epoch 초로 시작하므로 재시작을 건너서도 `until`의 기준이 유지된다([runtime-foundation.md](runtime-foundation.md)). `hidden: null`은 그대로 두며, 크래시·시계 역행 같은 남은 차이는 같은 절이 담당한다.
- **PFMBOS(57)·PRDFML(56)은 합성하지 않는다** — 두목은 패거리 표의 두목 이름과 비교해 계산하고, 가입 대기는 소속 문서의 `status: 'applicant'`가 나타낸다([`family-guild.md`](family-guild.md)).
- **PMARRI(60)·PRDMAR(61)·PRDDIV(40)는 합성하지 않는다(#37)** — 기혼(PMARRI)은 `spouseName`이 문자열인지로 판정하고(`marriage/marriageRules.ts` `isMarried`), 청혼(PRDMAR)과 이혼 신청(PRDDIV)은 저장하지 않는 메모리 원장이 맡는다([marriage.md](marriage.md)).
- **프로토콜 노출은 은신뿐** — 은신 명령과 이벤트만 와이어에 노출한다([protocol-commands.md](protocol-commands.md)·[protocol-events.md](protocol-events.md)). 나머지 성격 플래그는 노출하지 않는다.
- **순수 만료는 관찰자 목록에 늦게 반영된다** — 해제 지점 명령 없이 `hidden.until`이 지나면 PHIDDN은 내려가지만 전이 델타는 없다. 관찰자 목록 복귀는 해제 지점 명령의 `revealed` 또는 다음 `world:room`에서 일어난다.
- **sneak·MBLOCK 미이식** — 위 §은신 라이브 작성자와 해제 지점을 따른다.
- **숨어 대기(LT_HIDES)는 비영속이다** — 방 바닥 물건 숨기기(`world:hideItem`)와 함께 쓰므로 한쪽을 쓰면 다른 쪽도 기다린다. 물건 숨기기는 은신을 풀거나 켜지 않는다([movement-rooms.md](movement-rooms.md) §물건 숨기기). 원본은 `lasttime`을 영속하지만 포트는 메모리에만 둔다. 대기 저장소는 세션 연결 계층이 소유하고 세션 종결이 비우지 않으므로 다시 로그인해도 이어진다(#426). 서버를 다시 시작하면 사라지고, 원본과 달리 나가 있는 동안에도 줄어든다. 은신 만료는 영속 `hidden.until`이 맡아 대기와 분리된다.
- **숨어 재시도는 방에 이름을 알린다** — 이미 숨은 상태에서 숨어를 다시 시도하면 `world:hideObserved`로 같은 방에 알린다. 원본도 PHIDDN 여부와 무관하게 방에 알리는 의도적 노출이다.
- **숨어 실패는 만료된 은신에 쓰지 않는다** — 실패했을 때 `hidden`이 이미 만료돼 있으면 쓸 것이 없어 `revealed`도 보내지 않는다.
- **해제 지점이 없는 명령** — 원본에서 은신을 푸는 명령 가운데 포트에 아직 없는 명령(버리기·착용·열기·사기·주기 등)은 각 명령을 옮길 때 함께 연다. 원본 attack의 실명·이미 공격 중 거부가 포트에 없어 그 경우에도 은신이 풀린다. 사람 지목 공격은 자기·짧은 질의 거부 뒤 PvP 게이트 앞에서 은신이 풀려 안전지대·선악 거부에도 풀린다([combat.md](combat.md)).

### `orFlags` — 폭 보존 불변식

합성은 16자 hex 네 개를 OR한다. 헬퍼가 `Math.min(a.length, b.length)`까지만 순회하면 짧은 피연산자에서 **고바이트가 조용히 잘린다** — PBLIND(42)·PFEARS(43)·PSILNC(44)가 전부 byte 5(문자 인덱스 10-11)에 있어 정확히 이 절단에 걸린다.

`orFlags`는 **8바이트를 고정 순회**한다. `byteAt`이 범위 밖을 0으로 돌려주므로 짧은 입력은 자연히 0바이트가 되고, 반환 폭은 입력과 무관하게 항상 16자다. 반대 방향(16자 초과)은 byte 8 이후를 절단한다 — P/M/O-flag가 전부 `char flags[8]`이라 실 데이터가 이 경계를 넘지 않는다.

원작 `mtype.h` 매크로가 아닌 포트 고유 헬퍼라 `F_` 접두를 쓰지 않는다(원작은 flags가 고정 8바이트 배열이라 폭 문제 자체가 없다).

### 캐시 없음

`composeCharacterFlags`는 캐시·메모이제이션 없는 순수 함수다. 결과는 `(character, now)`의 함수이고 `now`는 매 틱 변하므로, 캐시를 두면 만료 경계에서 stale 비트를 돌려주고 **무효화 규칙이 곧 재계산과 같아진다**. 만료된 효과는 각 변환이 이미 제외하므로 합성 지점에서 별도 만료 판정을 하지 않는다.

### `toPlayerCombatState` — flags를 인자로 받는다

```ts
toPlayerCombatState(character, effectiveContext, weaponDamage, flags: string): PlayerCombatState
```

조립 헬퍼는 합성하지 않고 hex를 **인자로만** 받는다. 호출부(연결 계층)가 `composeCharacterFlags(character, now)`를 계산해 주입한다. 두 가지 이유다:

1. `now` 의존성을 조립 헬퍼 밖에 두면 헬퍼가 시간에 무관한 순수 매핑으로 남는다 — `debuffEffects`가 절대 시각이 아니라 상대 `dur`만 보고하고 `now+dur` 계산을 연결 계층에 넘기는 선례와 동형이다.
2. 의존 방향 규약(위 §순환 의존 회피).

`PlayerCombatState.flags`는 **조립 시점 스냅샷**이며 `readonly`다 — 라운드 중 in-place mutation 경로를 두지 않는다. 만료로 비트가 내려가야 하면 재조립이 기준 경로다.

### 영속 표현 — `statusEffects.silence`·`.fear`

`{ until: z.int().min(0) }`(`untilOnlyEffectSchema`, blind와 공용). 오라클에서 둘 다 dur를 보유하므로(silence는 CAST=3600 고정, fear는 표준 디버프 공식) `{until}`이 정확한 표현이고, 주기 피해가 아니라 `interval`을 갖지 않는다(blind 선례).

`untilOnlyEffectSchema`는 셰이프가 `buffEntrySchema`와 같지만 **상수를 공유하지 않는다** — `buffs`와 `statusEffects`의 결합 접점을 분리한 결정에 따라 두 계약은 독립적으로 진화할 수 있어야 한다.

`grantSilence`/`grantFear`/`clearSilence`/`clearFear`/`isSilenceActive`/`isFearActive` 순수 헬퍼를 blind 대칭으로 제공한다. 전부 입력 `Character`를 변형하지 않고 새 객체를 반환한다.

### `alignment` — required로 올림

`alignment: z.int().min(ALIGNMENT_MIN).max(ALIGNMENT_MAX)`(required, `shared`의 `ALIGNMENT_MIN = -1000`·`ALIGNMENT_MAX = 1000`). 학습 게이트와 전투 상태가 매 판정마다 값을 요구해, 값이 없는 것을 허용하면 소비 지점마다 폴백이 흩어진다. `toPlayerCombatState`의 기존 `alignment ?? 0` 폴백을 제거하고 폴백 출처를 backfill 한 곳으로 고정했다.

**값은 원본 성향 스칼라다.** 오라클의 alignment는 부호 있는 int16이고(`port/templates.js`의 `readInt16LE`), 생성 시 0이며(command1.c:217), 몬스터 처치만 바꾸고 ±1000으로 자른다(creature.c:305-309). 범위 밖 값은 적립 버그이므로 저장 전에 스키마가 드러낸다. 생성 인터뷰의 선/악 선택(1|2)은 성향이 아니라 PvP 동의(PCHAOS)이며 `chaos`로 저장한다. v7 이하 문서의 `alignment`는 선택 코드 또는 sentinel이었으므로 `backfillCharacterV8`이 무조건 0으로 되돌린다.

### alignment 소비처 4곳

다음 게이트는 오라클 임계값을 그대로 두고, `-1000..+1000` 실제 값으로 동작한다.

| 위치 | 게이트 | 오라클 임계값 | 동작 |
|---|---|---|---|
| `magic/learning.ts` | study OGOODO/OEVILO | `< -100` / `> 100` | 해당 성향이면 연마를 거부한다 |
| `combat/aggro.ts` | MGAGGR/MEAGGR 선공 | `< 100` / `> -100`은 제외 | MGAGGR은 성향 ≥100, MEAGGR은 ≤-100만 선공 표적이다 |
| `combat/attackStats.ts` | PALADIN 성향 보정 | `< 0` / `> 250` | `<0`이면 `trunc(n/2)`, `>250`이면 `n+rng(1,3)` |
| `items/flags.ts` | `alignmentAllowed` 착용 | `< -50` / `> 50` | OGOODO/OEVILO 장비 착용을 막는다 |

임계값은 오라클 상수 그대로다. 성향 값을 바꾸는 규칙은 몬스터 처치 적립 하나뿐이며 상세는 [combat.md](combat.md)를 따른다.

### PUPDMG와 소비 지점

`PUPDMG`(59)는 영속 필드 `upDmg`(`{ until, readyAt }`)에서 `projectBuffFlags`가 파생한다. 활성 판정은 `isUpDmgActive(character, now)`(`now <= until`) 하나뿐이며, 만료 뒤 정리 전 값(`until < now`)도 비활성으로 읽는다. 효과·만료·해제 규칙은 [combat.md](combat.md)·[progression.md](progression.md)를 따른다.

| 소비 지점 | 읽는 비트 | 결과 |
|---|---|---|
| `combat/resolveAttack.ts`의 `multiAttackCount` | `PUPDMG` | 비트가 서면 무적(class 9) 레벨 100 초과·초인(class 10) 이상이 다중공격을 한다. 비트가 없으면 굴림 없이 1타다. 와이어 `combat:attacked.attacks`는 배열이라 타수가 늘어도 프로토콜 형태는 같다 |
| `combat/attackStats.ts`의 `playerBaseDamage` | `PUPDMG` | 맨손 `pdice`에 5를 더한다. 무기 분기는 바뀌지 않는다 |
| `combat/selfBuffModifiers.ts`의 `selfBuffStatModifiersFromFlags`·`selfBuffThacoDelta`(전투 조립 `buildStatContext`·`toPlayerCombatState`) | `PHASTE`·`PPRAYD`·`PPOWER`·`PSLAYE`·`PMEDIT` | 시각을 읽지 않는 전투 조립 경로가 flags 비트로 가산을 고른다. 활보법은 민첩 +15, 신원법은 신앙심 +5, 기공집결은 힘 +3, 참선은 지식 +3이고 살기충전은 THAC0 −3이다. 가산 값은 shared `SELF_BUFF_RULES`가 소유한다. 상세는 [class-skills.md](class-skills.md)를 따른다 |
| `ws/handlers/itemUseSpecialPotion.ts`의 약병(`pdice 4`) | 활성 기술(`activeSelfBuffs`) | 상한 `total_st`에 활보법 15·기공집결 3·참선 3·신원법 3을 더한다. 살기충전은 더하지 않는다. 비트가 아니라 `selfBuffs`를 직접 읽는다 |
| `combat/pvp.ts`의 `checkPvpGate` | `PCHAOS`·`PFAMIL` | 두 비트가 근접 공격의 사람 대상 게이트 입력이다. 피해자 비트는 공격 직전 `refreshCombatState`로 다시 합성한 값을 읽는다. PCHAOS는 특수 물약(`chaos` 토글)이나 생성 인터뷰의 "악" 선택으로 켜진다 |

`world:presence`의 `announce` 판정(`world/presence.ts`의 `isPresenceAnnounced`)은 `PHIDDN`·`PDMINV`를 읽는다. 이동자 플래그는 `ws/liveWorldWiring.ts`의 `resolveActorFlags`가 라이브 레지스트리 문서에 `composeCharacterFlags`를 적용해 넘기며(미등록이면 빈 hex), 이 경계 밖에서 플래그를 따로 합성하지 않는다. 두 비트가 켜진 이동자는 `moved-out`이 `PDMINV`일 때 `announce`가 억제된다(퇴장은 은신을 억제하지 않는 원본 비대칭). `moved-in`·`entered`는 `PDMINV`면 `announce`가 억제되고, 숨은 주체(`PHIDDN`)면 이벤트 자체를 보내지 않는다. `announce`만 false로 보내면 이벤트의 `subject`로 클라이언트가 그 사람을 점유자 목록에 넣어 이름이 새기 때문이다. `exited`는 원본이 알리지 않아 `announce: false`이고, 숨은 주체의 `exited`도 보내지 않는다(관찰자 목록에 이미 없다). 은신 전이 `concealed`·`revealed`는 `announce: false`다. `moved-out`은 숨은 주체여도 원본대로 보낸다. PINVIS는 `isPresenceListed`가 수신자별로 판정하고(#229), PDMINV 점유자 필터는 [#206](https://github.com/smalljiny/muhan/issues/206) 담당이다.

### 경계 영속 필드 `trapPrepare`

원본 PPREPA(24, 함정 주의)와 경계 대기시간 `LT_PREPA`는 비트가 아니라 영속 필드 하나에 담는다. 쓰는 곳은 경계 명령(`world:prepare`)과 이동·도망 도착 해제이고 규칙은 [movement-rooms.md](movement-rooms.md) §경계와 도착 해제를 따른다.

| 필드 | 스키마 | 비트 | 켜짐 조건 |
|---|---|---|---|
| `trapPrepare` | `{ active: boolean, readyAt: int ≥ 0 }` nullable optional | 합성하지 않음(PPREPA 24) | `trapPrepare?.active === true`(`isPrepareActive`) |

- 키 부재·`null`은 꺼짐·대기 없음이다. `schemaVersion`을 올리지 않고 backfill하지 않는다(`hidden` 선례).
- 끄기는 키 삭제가 아니라 `active: false` 대입이다. flush가 `$set`만 쓰므로 꺼짐을 저장하려면 값이 남아야 한다. `readyAt`은 끌 때도 남는다.
- `readyAt`은 절대 틱이다. `character/timerShift.ts`가 오프라인 시간만큼 밀고(값이 객체일 때만, `null`은 그대로), `markCharacterDirty`는 `upDmg`처럼 객체를 1단 복사한다.
- **PPREPA를 `composeCharacterFlags`에 합성하지 않는다.** 읽는 소비자가 없다(원본에서 PPREPA를 읽는 `check_traps`의 함정 발동과 DM 상태 표시가 미이식). 그래서 위 비트 소유권 파티션 표에도 없다. 함정 발동 토픽이 필요하면 `trapPrepare.active`에서 합성을 더하고 파티션 표에 먼저 등재한다.

### `ActorContext.flags` 타입

`readonly flags?: readonly string[]` → `readonly flags?: string`으로 정정했다. 이 포트의 플래그 기준 표현은 hex **문자열**이며 `F_ISSET(hex, bit)`로 읽는다 — PBLIND(42)·PFEARS(43)·PSILNC(44)가 비트 인덱스 > 31이라 number bitfield로도 담을 수 없다.

방 flags(`number[]`, `door.ts`의 `hasFlag`가 소비)와는 별개 표현이다. `buildActorContext`가 이 필드를 채우지 않고 읽는 코드도 0건이라 정정 파급이 없다 — **잘못된 타입을 남겨 두면 후속 연결이 배열을 채우는 함정이 되므로** 미연결 상태에서 타입만 먼저 바로잡았다.

## 제약사항

- **명령 연결 미포함** — teach(#119) 명령의 파싱·대상 해석·broadcast·응답 메시지는 연결 토픽이 담당한다. 이 계층은 그들이 소비할 입력원과 합성 경로만 세운다. study(#120)·attack(#121)·cast(#122 공격 주문, #228 회복·치유)는 연결이 끝났고, 실제로 이 계층의 `composeCharacterFlags`를 소비한다 — attack 핸들러가 `now` 1회로 합성한 스냅샷을 대상 리졸버·전투상태 조립기·실명 판정 셋에 같은 값으로 넘긴다(두 번 합성하면 두 `now()` 사이 만료로 판정이 갈린다).
- **플레이어 대상 디버프 부여 경로(pvp-spell-debuff-opening)** — 사람 실명·공포·봉합구는 이제 PvP 디버프로도 생긴다. `magic/debuffPlayerEffects.ts`의 `applyDebuffToPlayer`가 `grantBlind(INDEFINITE_UNTIL)`·`grantFear(now + dur)`·`grantSilence(now + dur)`로 `statusEffects`에 부여하고, `ws/handlers/debuffAtPlayer.ts`가 문서를 등록한 뒤 `refreshCombatState`가 PBLIND·PFEARS·PSILNC를 합성한다([magic.md](magic.md) §디버프 주문 경로). 이 계층은 값이 안착할 영속 필드와 읽기 경로를 제공한다.
- **플레이어 매혹(PCHARM)은 플래그가 아니다** — 이혼대법이 사람에게 걸려도 PCHARM(45) 비트나 `statusEffects` 항목을 만들지 않는다. 전투상태의 `charmedUntil`(만료 절대 틱, 0 = 매혹 아님)과 시전자 전투상태의 `charmedPlayers`(characterId 목록)로 표현하고 저장하지 않는다(비영속 carry). `composeCharacterFlags`·`projectStatusFlags`는 PCHARM을 내지 않으며, 거부 판정은 `isPlayerCharmRefused`가 한다([combat.md](combat.md) §근접 공격의 사람 대상).
- **은신·도망수치 외 성격 플래그를 켜는 명령 미포함** — 패거리 명령이 필드를 갱신 seam으로 바꾼다. PCHAOS는 특수 물약과 신규 캐릭터 생성 인터뷰의 "악" 선택이 켠다(선은 `chaos: false`). 이 매핑은 신규 문서에만 적용하고, 스키마 v8 backfill은 기존 캐릭터의 `chaos`를 켜지 않는다(옛 생성 화면에 PvP 동의 안내가 없었으므로 본인 동의 없이 PvP 대상이 되지 않게 한다). 도망수치(PWIMPY)는 설정·해제 명령(`character:setOption`·`character:clearOption`, [#198](https://github.com/smalljiny/muhan/issues/198))이 켜고 끈다. 패거리귀환(PFRTUN)도 같은 명령이 켜고 끈다(`familyRecall`, 켜기는 패거리원만). 이 계층은 필드·변환·seam만 제공한다.
- **PUPDMG는 `upDmg` 필드에서만 파생한다** — 저장·읽기 규칙은 [persistence.md](persistence.md)의 `upDmg` 항목을 따른다.
- **PHASTE·PPRAYD·PPOWER·PSLAYE·PMEDIT는 `selfBuffs` 필드에서만 파생한다** — 다른 writer가 없고(`character/flags.ts`는 비트를 세우지 않는다), 저장·읽기 규칙은 [persistence.md](persistence.md)의 `selfBuffs` 항목을 따른다.
- **`ActorContext.flags`는 채우지 않는다** — 플래그 소비처는 모두 연결 계층에서 `composeCharacterFlags(character, now)`로 직접 합성하므로 이 필드를 읽는 코드가 없다. 명령마다 `now` 1회로 합성하는 규약(위 "`flags` 스냅샷 재조립 시점")과 어긋나는 세션 수명 캐시가 되지 않도록 비워 둔다.
- **몬스터 M-flag 경로 무변경** — `CreatureInstance.flags`는 이미 라이브 hex를 보유한다.
- **`statusEffects.blind`의 영구 실명 표현 미결** — 오라클의 `blindEffect`는 dur를 부여하지 않으나(개안술 전까지 영구) 스키마는 `until`이 필수다. 플레이어 실명 부여 writer(사람 대상 실명, pvp-spell-debuff-opening)는 `INDEFINITE_UNTIL` sentinel(`combat/statusEffects.ts`)을 `until`에 넣어 개안술(SRMBLD)로만 풀리게 한다. 사망은 실명을 지우지 않는다(원본 `die()`와 같다). 침묵·공포는 실 dur이 있어 이 문제가 없다.
- **`flags` 스냅샷 재조립 시점** — 명령 핸들러는 명령마다 `now` 1회로 합성한다(`ws/handlers/`의 `attack.ts` `prepareAttack`, `cast.ts` `prepareCast`, `get.ts`, `study.ts`, `inventory.ts`, `train.ts`). 전투상태 스냅샷은 진입 때 조립하고(`ws/liveWorldWiring.ts` 진입 래퍼의 `place`), 상태가 바뀌는 지점에서 `refreshCombatState`(`ws/refreshCombatState.ts`)로 다시 조립한다(호출처 `statusGrant.ts`, `healthPulseWiring.ts`, `handlers/castOffensive.ts`, `handlers/castSupport.ts`, `applySupportEffect.ts`, `applyBuffEffect.ts`, 연마 `handlers/train.ts`, 잠력격발 `handlers/upDmg.ts`, 자기 강화 기술 성공 `handlers/selfBuff.ts`, 잠력격발·자기 강화 기술 만료 루틴 `ws/upDmgExpiry.ts`). 몬스터 선공 후보 flags는 tick 시각에 다시 합성한다(`ws/tickHandlerWiring.ts`가 `liveWorldWiring.ts`의 `resolveActorFlags`를 넘긴다, [combat.md](combat.md) D7).

## 관련 문서

- [persistence.md](persistence.md) — `characterSchema` 필드 표, backfill 체인(V2~V7)
- [combat.md](combat.md) — `toPlayerCombatState`, 명중 임계 PFEARS/PBLIND, PALADIN 성향 보정
- [magic-progression.md](magic-progression.md) — study·teach 게이트, `statusEffects` 헬퍼
- [items-equipment.md](items-equipment.md) — `alignmentAllowed` 착용 게이트
- [save-policy.md](save-policy.md) — `STATUS_EFFECT_COPIERS` 스냅샷 복사
- [account-character.md](account-character.md) — 생성 인터뷰 스칼라와 `alignment` required
