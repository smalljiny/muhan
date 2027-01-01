import { z } from 'zod'
import { playerTitleTextSchema } from './titleDescriptionCommands.js'

/**
 * 연마·학습·전수 결과와 스탯 스냅샷 이벤트. events.ts가 상한에 가까워 doorEvents.ts 선례대로 따로 둔다.
 */

/**
 * 주문 지식 비트마스크의 바이트 폭 — `progress:studied`의 `spells` 길이와 `spellNo` 상한이 함께 파생한다.
 *
 * 값 자체는 `magic/spellStore.ts`의 `SPELL_STORE_BYTES`·`schema/character.ts`의 `spells`와 같지만
 * **import하지 않고 여기 따로 선언한다** — 프로토콜은 도메인·영속 모듈과 별개이고, 와이어 계약은
 * 도메인 상수가 움직였다고 따라 움직이면 안 된다(움직이면 version bump 대상이다). 대신 형태가
 * 어긋나면 교차 테스트(events.test.ts)가 잡는다.
 */
const SPELL_MASK_BYTES = 16

/**
 * 능력치 5-튜플(strength·dexterity·constitution·intelligence·piety)의 와이어 형태 — progress:trained와
 * character:stats가 이 상수 하나를 참조한다. `characterSchema.stats`와 같은 형태를 따로 선언하고
 * (SPELL_MASK_BYTES와 같은 이유), 형태 일치는 교차 테스트(events.stats.test.ts)가 강제한다.
 */
const wireStatsSchema = z.tuple([z.int(), z.int(), z.int(), z.int(), z.int()])

// 연마 성공 통지 — train()이 확정한 성장 결과 스냅샷을 본인에게 1회 발생시킨다(D-C 최소 상태 통지).
// world:room 선례를 따라 correlationId를 싣지 않는다(상태 이벤트 — 거부만 error로 상관 키를 반향한다).
// stats는 characterSchema.stats와 동일한 5-튜플이다 — 와이어 계약이라 길이 드리프트를 타입으로 막는다.
// 나머지 numeric 필드도 characterSchema의 하한을 그대로 미러한다 — 클라(wsClient)가 인바운드
// 프레임을 이 스키마로 safeParse하므로 형식적 일치가 아니라 실 입력 검증 접점이다.
// prestige는 이번 연마의 승급 결과(무적·초인 전이 또는 일반 상승)다.
export const progressTrainedEventSchema = z.strictObject({
  type: z.literal('progress:trained'),
  level: z.int().min(1),
  // 승급(무적·초인) 경로는 레벨을 올리지 않고 전이만 하므로 0이 유효하다.
  levelsGained: z.int().min(0),
  experience: z.int().min(0),
  gold: z.int().min(0),
  hpCurrent: z.int().min(0),
  mpCurrent: z.int().min(0),
  stats: wireStatsSchema,
  prestige: z.enum(['invincible', 'caretaker', 'none']),
})

// 학습 성공 통지 — study()가 확정한 주문 습득 결과를 본인에게 1회 발생시킨다. progress:trained 선례대로
// correlationId를 싣지 않는다(상태 이벤트 — 거부만 error로 상관 키를 반향한다).
//
// spells는 characterSchema.spells와 **같은 형태를 따로 선언한 것**이다 — 프로토콜은 schema/(영속·도메인)와
// 별개 모듈이라 파생하지 않는다(transport-protocol.md). 그래서 형태 일치는 이 파일이 아니라 두 스키마를
// 함께 import하는 교차 테스트(events.test.ts)가 보장한다. 이 주석만으로는 아무것도 강제되지 않는다.
//
// consumedObjectId는 study가 바꾸는 **두 번째 상태**다. progress:trained가 세운 원칙("그 연산이 실제로
// 바꾸는 필드를 싣는다")을 따르면, 주문 비트만 싣고 사라진 비법서를 빼는 것은 자기 연산을 절반만
// 보고하는 것이다. 특정 클라 소비자를 전제하지 않는다 — 인벤 패널(E12/E13)이 어떤 모양으로 오든
// 이 근거는 유효하다. 다만 그 토픽이 인벤 변경 신호를 따로 세우면 경로가 둘이 되므로, 그때 어느 쪽을
// 기준으로 삼을지 정해야 한다.
//
// spellName은 표시용 주문 이름이다. spellNo로 카탈로그를 찾으면 대개 파생되지만(spellByNo), 카탈로그는
// 0~55만 담고 spellNo 값 범위는 [0,127]이라 카탈로그 밖 주문에서는 파생이 불가능하다. 서버가 실어 보낸다.
export const progressStudiedEventSchema = z.strictObject({
  type: z.literal('progress:studied'),
  // 상한은 16바이트 = 128비트에서 파생한다(비트 f = 주문번호 f). 손으로 계산한 127을 적지 않는다.
  spellNo: z
    .int()
    .min(0)
    .max(SPELL_MASK_BYTES * 8 - 1),
  spellName: z.string().min(1),
  spells: z.array(z.int().min(0).max(255)).length(SPELL_MASK_BYTES),
  consumedObjectId: z.string().min(1),
})

// 전수 결과 통지 세 종 — 원본 teach(magic1.c:236-245)는 성공 시 세 수신자에게 서로 다른 문장을 보낸다.
// 수신자별로 variant를 나눈다(teach-command D2): 한 variant에 역할 필드를 두면 수신자마다 필요한 필드
// (대상의 spells)가 달라 strict 스키마가 느슨해진다. 셋 다 상태 이벤트라 correlationId를 싣지 않는다
// (progress:studied 선례 — 거부만 error가 상관 키를 반향한다). spellNo 상한은 progress:studied와 같이
// SPELL_MASK_BYTES에서 파생한다. SPELL_MASK_BYTES가 비공개 상수라 progress:studied와
// 같은 파일에 둔다.
//
// 시전자 통지 — 원본 magic1.c:241 `print(fd, …)`. 누구에게 어떤 주문을 전수했는지 싣는다.
export const progressTaughtEventSchema = z.strictObject({
  type: z.literal('progress:taught'),
  targetName: z.string().min(1),
  spellNo: z
    .int()
    .min(0)
    .max(SPELL_MASK_BYTES * 8 - 1),
  spellName: z.string().min(1),
})

// 대상 통지 — 원본 magic1.c:238 `print(crt_ptr->fd, …)`. spells는 전수 후 대상 주문 지식 비트마스크
// 전체다(teach-command D7, progress:studied 선례). 형태는 characterSchema.spells와 같은 형태를 따로
// 선언한 것이고, 일치는 교차 테스트(events.test.ts)가 강제한다. 현재 클라는 이 필드를 읽지 않는다.
// teacherName이 null이면 시전자가 대상에게 투명하다(PINVIS, 대상 PDINVI 없음)는 뜻이다 — 원본 `%M`이
// "누군가"로 가리는 규칙(io.c print)이고, 클라는 주어를 `누군가가`로 쓴다(magic:received actor null 선례, #229 D20).
export const progressLearnedEventSchema = z.strictObject({
  type: z.literal('progress:learned'),
  teacherName: z.string().min(1).nullable(),
  spellNo: z
    .int()
    .min(0)
    .max(SPELL_MASK_BYTES * 8 - 1),
  spellName: z.string().min(1),
  spells: z.array(z.int().min(0).max(255)).length(SPELL_MASK_BYTES),
})

// 관찰자 통지 — 원본 magic1.c:244 `broadcast_rom2`. 같은 방에서 시전자·대상을 뺀 사람이 받는다.
// 관찰 문장에 주문 번호가 필요 없어 spellNo를 싣지 않는다.
export const progressTeachObservedEventSchema = z.strictObject({
  type: z.literal('progress:teachObserved'),
  teacherName: z.string().min(1),
  targetName: z.string().min(1),
  spellName: z.string().min(1),
})

// 스탯 스냅샷 통지 — 전투·회복으로 바뀐 자원과 성장 수치를 본인에게 발생시킨다. 델타가 아니라 스냅샷이라
// 놓친 이벤트가 있어도 다음 통지에서 상태가 수렴한다(world:room 선례).
// progress:trained 선례대로 correlationId를 싣지 않는다(상태 이벤트).
//
// hpCurrent·mpCurrent·experience·level은 characterSchema에 대응 필드가 있어 그 하한을 미러한다 —
// 클라(wsClient)가 인바운드 프레임을 이 스키마로 safeParse하므로 형식적 일치가 아니라 실 입력 검증
// 접점이다. level 하한 1은 progress:trained와 같다.
//
// hpMax·mpMax는 characterSchema에 없다 — 저장하지 않고 stats/derived.ts의 computeHpMax·computeMpMax로
// 매번 파생하는 값이라(compute-on-read), 미러할 대응 필드가 없어 자원 하한 0만 둔다. 그래서 hpMax 0이
// 형식상 통과한다 — 살아 있는 캐릭터에서는 나타나지 않는 값이고, 값 범위 해석은 성장 규칙이 담당한다.
// hpCurrent ≤ hpMax 같은 교차 필드 불변식도 두지 않는다(progress:trained와 같은 결).
//
// 능력치(stats 5-튜플)·금화(gold)는 characterSchema.stats·gold를 그대로 미러한다(v17). 클라 스탯 패널이
// 이 이벤트 하나만 보고 수렴하도록 출처를 모은 것이다 — progress:trained·item:gotGold에서 따로 조립하면
// 출처가 여럿으로 갈리고 진입 직후 값이 없다.
//
// class는 지금의 직업 번호로 characterSchema.class를 그대로 미러한다(하한 없는 정수). 접속 중의 직업 변경
// (직업전환·승급) 뒤에도 이 이벤트가 오므로, 클라는 이 값으로 지금의 직업을 안다.
//
// name은 캐릭터 이름, title은 고른 칭호의 원문(색 코드 포함)이고 고르지 않았으면 null이다(character:title과 같다).
// 직업과 레벨의 칭호는 싣지 않는다 — class와 level로 정해지므로 클라가 그린다.
export const characterStatsEventSchema = z.strictObject({
  type: z.literal('character:stats'),
  hpCurrent: z.int().min(0),
  hpMax: z.int().min(0),
  mpCurrent: z.int().min(0),
  mpMax: z.int().min(0),
  experience: z.int().min(0),
  level: z.int().min(1),
  stats: wireStatsSchema,
  gold: z.int().min(0),
  class: z.int(),
  name: z.string().min(1),
  title: playerTitleTextSchema.nullable(),
})
