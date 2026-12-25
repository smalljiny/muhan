import { z } from 'zod'
import { clearableOptionKeySchema } from './accountCommands.js'

/**
 * 계정·환경 이벤트(account-environment-commands 스펙 D13). events.ts가 상한에 가까워 movementEvents.ts
 * 선례대로 따로 둔다. 모두 **본인에게만** 가는 상태 이벤트라 correlationId를 싣지 않는다.
 *
 * - `character:options` — 설정 목록. 원본 flag_list()의 투영이고 도망수치·패거리귀환 두 줄과 수신 거부 세 줄을
 *   싣는다(D10, chat-channels-and-tell G5). wimpy는 해석된 임계값(2 이상 정수), 꺼짐은 null이다.
 *   familyRecall은 키 부재를 false로 싣는다(D7). tells·broadcast·cheer는 듣는 중(거부 필드 꺼짐·부재)이면 true다.
 *   character:setOption의 도망수치·무인자 목록·패거리귀환·수동공격·수신 거부 토글 경로가 낸다.
 * - `character:optionCleared` — character:clearOption의 결과. 원본 clear()는 이전 상태를 보지 않아 이미 꺼진
 *   키를 해제해도 같은 결과다.
 * - `character:optionSet` — 패거리귀환·수동공격 설정의 원문 줄(목록보다 먼저 간다). notInFamily는 패거리원이
 *   아닐 때의 패거리귀환 거부뿐이다(refine).
 * - `session:farewell` — 끝 통과. 종결 직전 마지막 프레임이다(D2).
 * - `character:saved` — 저장 완료(D4).
 */

export const characterOptionsEventSchema = z.strictObject({
  type: z.literal('character:options'),
  wimpy: z.int().min(2).nullable(),
  familyRecall: z.boolean(),
  tells: z.boolean(),
  broadcast: z.boolean(),
  cheer: z.boolean(),
})

export const characterOptionClearedEventSchema = z.strictObject({
  type: z.literal('character:optionCleared'),
  option: clearableOptionKeySchema,
})

export const characterOptionSetEventSchema = z
  .strictObject({
    type: z.literal('character:optionSet'),
    // 원문 줄이 있는 두 키로 고정한다 — exclude(['wimpy'])는 수신 거부 키까지 받아들인다.
    option: z.enum(['familyRecall', 'manualAttack']),
    outcome: z.enum(['set', 'notInFamily']),
  })
  .refine((e) => e.outcome !== 'notInFamily' || e.option === 'familyRecall', {
    path: ['outcome'],
    message: 'notInFamily는 패거리귀환(familyRecall)에만 허용한다',
  })

export const sessionFarewellEventSchema = z.strictObject({
  type: z.literal('session:farewell'),
})

export const characterSavedEventSchema = z.strictObject({
  type: z.literal('character:saved'),
})
