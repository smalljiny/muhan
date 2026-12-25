import { z } from 'zod'
import { roomViewSchema } from './roomView.js'
import { healthResultSchema, infoSheetResultSchema } from './infoSheetEvents.js'
import { appraiseResultSchema } from './appraiseEvents.js'
import { familyNameSchema } from './familyText.js'
import { playerTitleTextSchema } from './titleDescriptionCommands.js'
import { helpResultSchema, welcomeResultSchema } from './helpDocs.js'
import { marriageNameSchema } from './marriageEvents.js'
import { AGE_BASE_YEARS } from '../progression/playTime.js'

/**
 * 정보 명령 결과 이벤트(info-compare-status-time 스펙 §3.3, 누구·사용자검색은 info-who-list 스펙 §3.3). events.ts가 상한에 가까워 merchantEvents.ts
 * 선례대로 따로 둔다.
 *
 * - 비교(compare)·상태(status)·시간(time) 결과 → `info:result` — **행위자 본인에게만** 1건. action 판별
 *   유니온이며 관찰자 통지는 없다. 판정 거부는 이 이벤트가 아니라 error{rule_rejected, 원문}이다.
 * - 문구(누구나 입을 수 있습니다·체력 막대·오전/오후 시각)는 클라이언트가 그린다. 서버는 판정 값만 싣는다.
 *
 * - 봐(look) 결과 → `info:result{action:'look'}` — kind(room·item·creature)로 다시 가르는 중첩 판별
 *   유니온이다(info-look-target 계획 P1). 생물을 보면 같은 방 다른 점유자에게 `info:observed`가 간다(P2).
 * - 건강(health)·정보(info) 결과 스키마는 `infoSheetEvents.ts`에 있고 여기서 유니온에 등록한다.
 * - 도움말(help)·환영(welcome) 결과 스키마는 `helpDocs.ts`에 있고 여기서 유니온에 등록한다.
 *
 * 상태 이벤트라 correlationId를 싣지 않는다 — 거부만 error가 상관 키를 반향한다.
 */

/** 체력 막대 색 단계 — 원본 display_status의 ANSI 색(creature.c:906-916) 순서대로다. */
export const hpBarTierSchema = z.enum(['cyan', 'green', 'yellow', 'magenta', 'red'])

/** 체력 막대 칸 수 상한 — 원본 막대 폭 15칸. */
const HP_BAR_CELLS_MAX = 15

type CompareFields = {
  kind: 'armor' | 'weapon'
  minLevel: number | null
  perClass?: unknown
}

// armor에는 perClass 키가 없고 weapon에는 반드시 있다(객체 또는 null) — 스펙 §3.3의 두 모양.
function hasPerClassOnlyForWeapon(event: CompareFields): boolean {
  return event.kind === 'weapon' ? event.perClass !== undefined : event.perClass === undefined
}

// 직업별 안내(perClass)는 관찰자 class ≥ INVINCIBLE일 때만 싣고, 그때 minLevel은 null이다.
function hasNoMinLevelWithPerClass(event: CompareFields): boolean {
  return event.perClass === undefined || event.perClass === null || event.minLevel === null
}

// 비교 결과 — 판별 유니온은 같은 action 값을 두 멤버에 둘 수 없어 kind를 한 strictObject에 두고 refine으로
// 모양을 강제한다(계획 P2). Zod 4의 refine은 ZodObject를 그대로 돌려줘 판별 유니온 멤버로 둘 수 있다.
const compareResultSchema = z
  .strictObject({
    type: z.literal('info:result'),
    action: z.literal('compare'),
    item: z.string().min(1),
    kind: z.enum(['armor', 'weapon']),
    minLevel: z.int().nullable(),
    perClass: z
      .strictObject({
        fighter: z.int(),
        assassinThief: z.int(),
        paladinRanger: z.int(),
        others: z.int(),
      })
      .nullable()
      .optional(),
  })
  .refine(hasPerClassOnlyForWeapon, {
    path: ['perClass'],
    message: 'perClass는 weapon에만 있고 weapon에는 반드시 있다',
  })
  .refine(hasNoMinLevelWithPerClass, {
    path: ['minLevel'],
    message: 'perClass가 객체면 minLevel은 null이다',
  })

// 상태 결과 — 칸 수·색 단계는 서버가 원본 식으로 계산한다(스펙 §3.3).
const statusResultSchema = z.strictObject({
  type: z.literal('info:result'),
  action: z.literal('status'),
  name: z.string().min(1),
  cells: z.int().min(0).max(HP_BAR_CELLS_MAX),
  tier: hpBarTierSchema,
})

// 시간 결과 — gameHour는 게임 시각(0..23), realTimeMs는 서버 epoch ms다(D1).
const timeResultSchema = z.strictObject({
  type: z.literal('info:result'),
  action: z.literal('time'),
  gameHour: z.int().min(0).max(23),
  realTimeMs: z.int().min(0),
})

// 봐 — 방 결과. 인자 없는 봐와 출구 엿보기가 world:room과 같은 방 표시 묶음을 싣는다.
const lookRoomResultSchema = z.strictObject({
  type: z.literal('info:result'),
  action: z.literal('look'),
  kind: z.literal('room'),
  view: roomViewSchema,
})

// 봐 — 아이템 결과(command2.c:105-157). description 빈 문자열의 대체 문구는 클라이언트가 고른다.
// contents는 컨테이너(OCONTN)일 때만 배열이고, weaponClass·condition은 해당 type이 아니면 null이다.
const lookItemResultSchema = z.strictObject({
  type: z.literal('info:result'),
  action: z.literal('look'),
  kind: z.literal('item'),
  name: z.string().min(1),
  description: z.string(),
  goodGlow: z.boolean(),
  evilGlow: z.boolean(),
  contents: z.array(z.string()).nullable(),
  weaponClass: z.enum(['sharp', 'thrust', 'blunt', 'pole', 'missile']).nullable(),
  condition: z.enum(['broken', 'worn']).nullable(),
})

/** consider 포화 범위 — 원본 creature.c:676-678의 clamp(−4..4). */
const CONSIDER_LIMIT = 4

/** 착용 슬롯 상한 — 원본 착용 슬롯 20칸(0..19). */
const EQUIPMENT_SLOT_MAX = 19

// consider는 사람(player)을 볼 때만 비어 있다 — 몬스터·자신은 늘 정수다(스펙 §3.3).
function hasConsiderUnlessPlayer(event: { subject: string; consider: number | null }): boolean {
  return (event.consider === null) === (event.subject === 'player')
}

// 봐 — 생물 결과(command2.c:162-266). subject별 나머지 조합(self의 angry=false 등)은 서버가 보장한다.
const lookCreatureResultSchema = z
  .strictObject({
    type: z.literal('info:result'),
    action: z.literal('look'),
    kind: z.literal('creature'),
    subject: z.enum(['monster', 'self', 'player']),
    name: z.string().min(1),
    mirror: z.boolean(),
    male: z.boolean(),
    description: z.string(),
    glow: z.enum(['red', 'blue']).nullable(),
    wound: z.enum(['light', 'several', 'many', 'serious', 'dying']).nullable(),
    angry: z.boolean(),
    fighting: z
      .union([
        z.strictObject({ you: z.literal(true) }),
        z.strictObject({ name: z.string().min(1) }),
      ])
      .nullable(),
    consider: z.int().min(-CONSIDER_LIMIT).max(CONSIDER_LIMIT).nullable(),
    equipment: z.array(
      z.strictObject({ slot: z.int().min(0).max(EQUIPMENT_SLOT_MAX), name: z.string() }),
    ),
    // 배우자 이름(command2.c:178-181) — 미혼·몬스터는 키가 없다(marriage-commands §3.5).
    spouse: marriageNameSchema.optional(),
  })
  .refine(hasConsiderUnlessPlayer, {
    path: ['consider'],
    message: 'consider는 subject가 player일 때만 null이다',
  })

// action 판별 유니온의 멤버로 kind 판별 유니온을 둔다 — Zod 4는 중첩 판별 유니온을 허용한다.
const lookResultSchema = z.discriminatedUnion('kind', [
  lookRoomResultSchema,
  lookItemResultSchema,
  lookCreatureResultSchema,
])

// 누구 결과의 접속자 한 명(info-who-list 스펙 §3.3) — 직업·종족 문구는 클라이언트가 정수 코드로 그린다.
// title은 고른 칭호 원문이고 고르지 않았으면 키가 없다. 칭호는 displayTitle이 그리며, 없으면 직업·레벨로 그린다.
// marked는 대상이 PDMINV 또는 PINVIS라 (*)를 붙이는지다. familyId 0("패거리 없음")은 null이고,
// familyName은 번호를 표에서 찾지 못할 때도 null이다.
const whoPlayerSchema = z.strictObject({
  name: z.string().min(1),
  marked: z.boolean(),
  level: z.int().min(1),
  class: z.int(),
  race: z.int(),
  familyId: z.int().min(1).nullable(),
  familyName: familyNameSchema.nullable(),
  title: playerTitleTextSchema.optional(),
})

// 누구 결과 — layout은 상세 목록(wide) 또는 2열 압축(compact), players는 라이브 진입 순이다.
const whoResultSchema = z.strictObject({
  type: z.literal('info:result'),
  action: z.literal('who'),
  layout: z.enum(['wide', 'compact']),
  players: z.array(whoPlayerSchema),
  // 전쟁 중인 두 패거리(command5.c:489-491). first가 선전포고를 받아들인 쪽이고, 전쟁이 없으면 키가 없다.
  war: z.strictObject({ first: familyNameSchema, second: familyNameSchema }).optional(),
})

// 사용자검색 결과 — 한 명의 저장 이름·성별·레벨·직업·종족·나이. 나이는 서버가 누적 접속 시간으로 구하고,
// 남의 접속 시간 자체는 싣지 않는다(play-time-display 스펙 §3.1).
// title은 고른 칭호 원문이고 고르지 않았으면 키가 없다. 그리기는 displayTitle이 한다.
const whoisResultSchema = z.strictObject({
  type: z.literal('info:result'),
  action: z.literal('whois'),
  name: z.string().min(1),
  gender: z.enum(['male', 'female']),
  level: z.int().min(1),
  class: z.int(),
  race: z.int(),
  age: z.int().min(AGE_BASE_YEARS),
  title: playerTitleTextSchema.optional(),
})

export const infoResultEventSchema = z.discriminatedUnion('action', [
  compareResultSchema,
  appraiseResultSchema,
  statusResultSchema,
  timeResultSchema,
  lookResultSchema,
  whoResultSchema,
  whoisResultSchema,
  healthResultSchema,
  infoSheetResultSchema,
  helpResultSchema,
  welcomeResultSchema,
])

/**
 * 봐 관찰 통지 — 생물 결과 뒤 같은 방 다른 점유자에게 간다. 문장 전용이라 correlationId를 싣지 않는다.
 *
 * - `mirror`가 참이면 거울(행위자가 자기 자신이나 제 이름으로 시작하는 몬스터를 봄)이고 `target`은 null이다.
 * - 거울이 아닌데 `target`이 null이면 대상 플레이어가 그 수신자에게 투명(PINVIS, 수신자 PDINVI 없음)해 이름을
 *   가린 것이다 — 클라이언트가 "누군가"로 그린다(원본 crt_str, misc.c:138-140. `chat:said` 화자 null 관례).
 */
export const infoObservedEventSchema = z
  .strictObject({
    type: z.literal('info:observed'),
    actor: z.string().min(1),
    mirror: z.boolean(),
    target: z.string().min(1).nullable(),
  })
  .refine((event) => !event.mirror || event.target === null, {
    path: ['target'],
    message: '거울(mirror)이면 target은 null이다',
  })

export type HpBarTier = z.infer<typeof hpBarTierSchema>
export type InfoResultEvent = z.infer<typeof infoResultEventSchema>
export type InfoObservedEvent = z.infer<typeof infoObservedEventSchema>
