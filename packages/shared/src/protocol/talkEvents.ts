import { z } from 'zod'
import { TALK_RESPONSE_MAX } from '../talk/talkCorpus.js'
import { SPELL_NAME_MAX } from '../talk/talkCorpus.js'
import { buffEffectKindSchema, debuffEffectKindSchema, supportEffectSchema } from './magicEvents.js'
import { occupantRefShape } from './occupantRef.js'
import { socialActionSchema } from './socialActions.js'
import { talkKeywordSchema } from './talkCommands.js'

/**
 * 대화 이벤트(`talk:replied`·`talk:observed`, monster-keyword-talk 스펙 §3.6). events.ts가 상한에 가까워
 * tradeEvents.ts 선례대로 따로 둔다.
 *
 * 응답 순서
 * - 본인에게 `inventory:added{item, index}`(주기 성공일 때만) → `talk:replied`.
 * - 같은 방 관찰자(본인 제외)에게 `talk:observed` 1건씩. 투명 행위자를 못 보는 관찰자는 건너뛴다.
 *
 * 형태
 * - `reply`는 몬스터의 응답, `action`은 응답 뒤 행동이다. `silent`는 원본이 아무것도 출력하지 않는 갈래로,
 *   요청이 응답 없이 남지 않게 본인에게만 보낸다(D8). 관찰자에게는 이벤트가 없다.
 * - 주기 거부(`giveRefused`)는 본인만 본다(원본 문구).
 * - `keyword`는 물어본 말이고, null이면 기본 대화다.
 * - `said.text`·`creatureName`은 원본 데이터 그대로다. 색 코드·백스페이스가 든 원문이 있어 금지 문자를 막지
 *   않고, 표시할 때 푼다.
 * - 주문 행동: 거부·사과·무출력은 관찰자에게 보내지 않는다. 관찰자의 주문 결과에는 수치를 싣지 않는다.
 *
 * 상태 이벤트라 correlationId를 싣지 않는다 — 판정 거부는 error{rule_rejected, 원문}이 상관 키를 반향한다.
 */

const nameSchema = z.string().min(1)
const MODIFIER_MAX = 20
const modifierSchema = z.string().min(1).max(MODIFIER_MAX).optional()

const talkSeenReplySchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('said'), text: z.string().max(TALK_RESPONSE_MAX) }),
  z.strictObject({ kind: z.literal('stare') }),
  z.strictObject({ kind: z.literal('shrug') }),
])
const talkReplySchema = z.discriminatedUnion('kind', [
  ...talkSeenReplySchema.options,
  z.strictObject({ kind: z.literal('silent') }),
])

const attackActionSchema = z.strictObject({ kind: z.literal('attack') })
const givenActionSchema = z.strictObject({ kind: z.literal('given'), itemName: nameSchema })

const spellNameSchema = z.string().min(1).max(SPELL_NAME_MAX)
/** 방 전체가 보는 발광은 대상 문구가 없어 `buff`가 아니라 `light`로 따로 둔다. */
const talkBuffResultSchema = z.strictObject({
  kind: z.literal('buff'),
  effect: buffEffectKindSchema.exclude(['light']),
})
const lightResultSchema = z.strictObject({ kind: z.literal('light') })
const talkDebuffResultSchema = z.strictObject({
  kind: z.literal('debuff'),
  effect: debuffEffectKindSchema.extract(['befuddle', 'fear']),
})
const talkCastResultSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('support'), effect: supportEffectSchema }),
  talkBuffResultSchema,
  lightResultSchema,
  talkDebuffResultSchema,
  z.strictObject({
    kind: z.literal('offensive'),
    damage: z.int().min(0),
    died: z.boolean(),
  }),
])
const talkSeenCastResultSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('support') }),
  talkBuffResultSchema,
  lightResultSchema,
  talkDebuffResultSchema,
  z.strictObject({ kind: z.literal('offensive'), died: z.boolean() }),
])

const talkActorActionSchema = z.discriminatedUnion('kind', [
  attackActionSchema,
  z.strictObject({
    kind: z.literal('social'),
    verb: socialActionSchema,
    /** 본인이 행동의 대상이면 target, 대상 없는 행동을 보기만 하면 observer다. */
    perspective: z.enum(['target', 'observer']),
    modifier: modifierSchema,
  }),
  givenActionSchema,
  z.strictObject({
    kind: z.literal('giveRefused'),
    reason: z.enum(['noTemplate', 'full', 'questItem']),
  }),
  z.strictObject({ kind: z.literal('castRefused') }),
  z.strictObject({ kind: z.literal('castApology') }),
  z.strictObject({
    kind: z.literal('cast'),
    spellName: spellNameSchema,
    result: talkCastResultSchema,
  }),
])
const talkSeenActionSchema = z.discriminatedUnion('kind', [
  attackActionSchema,
  z.strictObject({
    kind: z.literal('social'),
    verb: socialActionSchema,
    /** 행동의 대상이 대화한 플레이어(`actor`)면 참이다. */
    targeted: z.boolean(),
    modifier: modifierSchema,
  }),
  givenActionSchema,
  z.strictObject({
    kind: z.literal('cast'),
    spellName: spellNameSchema,
    result: talkSeenCastResultSchema,
  }),
])

export const talkRepliedEventSchema = z.strictObject({
  type: z.literal('talk:replied'),
  creatureName: nameSchema,
  reply: talkReplySchema,
  action: talkActorActionSchema.optional(),
})

export const talkObservedEventSchema = z.strictObject({
  type: z.literal('talk:observed'),
  actor: z.strictObject(occupantRefShape),
  creatureName: nameSchema,
  keyword: talkKeywordSchema.nullable(),
  reply: talkSeenReplySchema,
  action: talkSeenActionSchema.optional(),
})

export type TalkReply = z.infer<typeof talkReplySchema>
export type TalkSeenReply = z.infer<typeof talkSeenReplySchema>
export type TalkActorAction = z.infer<typeof talkActorActionSchema>
export type TalkSeenAction = z.infer<typeof talkSeenActionSchema>
export type TalkRepliedEvent = z.infer<typeof talkRepliedEventSchema>
export type TalkObservedEvent = z.infer<typeof talkObservedEventSchema>
