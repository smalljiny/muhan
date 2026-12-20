import { z } from 'zod'

/**
 * 정보 명령 결과 이벤트(info-compare-status-time 스펙 §3.3, 누구·사용자검색은 info-who-list 스펙 §3.3). events.ts가 상한에 가까워 merchantEvents.ts
 * 선례대로 따로 둔다.
 *
 * - 비교(compare)·상태(status)·시간(time) 결과 → `info:result` — **행위자 본인에게만** 1건. action 판별
 *   유니온이며 관찰자 통지는 없다. 판정 거부는 이 이벤트가 아니라 error{rule_rejected, 원문}이다.
 * - 문구(누구나 입을 수 있습니다·체력 막대·오전/오후 시각)는 클라이언트가 그린다. 서버는 판정 값만 싣는다.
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

// 누구 결과의 접속자 한 명(info-who-list 스펙 §3.3) — 직업·종족·칭호 문구는 클라이언트가 정수 코드로 그린다.
// marked는 대상이 PDMINV 또는 PINVIS라 (*)를 붙이는지다. familyId 0("패거리 없음")은 null이다.
const whoPlayerSchema = z.strictObject({
  name: z.string().min(1),
  marked: z.boolean(),
  level: z.int().min(1),
  class: z.int(),
  race: z.int(),
  familyId: z.int().min(1).nullable(),
})

// 누구 결과 — layout은 상세 목록(wide) 또는 2열 압축(compact), players는 라이브 진입 순이다.
const whoResultSchema = z.strictObject({
  type: z.literal('info:result'),
  action: z.literal('who'),
  layout: z.enum(['wide', 'compact']),
  players: z.array(whoPlayerSchema),
})

// 사용자검색 결과 — 한 명의 저장 이름·성별·레벨·직업·종족.
const whoisResultSchema = z.strictObject({
  type: z.literal('info:result'),
  action: z.literal('whois'),
  name: z.string().min(1),
  gender: z.enum(['male', 'female']),
  level: z.int().min(1),
  class: z.int(),
  race: z.int(),
})

export const infoResultEventSchema = z.discriminatedUnion('action', [
  compareResultSchema,
  statusResultSchema,
  timeResultSchema,
  whoResultSchema,
  whoisResultSchema,
])

export type HpBarTier = z.infer<typeof hpBarTierSchema>
export type InfoResultEvent = z.infer<typeof infoResultEventSchema>
