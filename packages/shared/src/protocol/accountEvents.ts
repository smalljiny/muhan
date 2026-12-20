import { z } from 'zod'
import { optionKeySchema } from './accountCommands.js'

/**
 * 계정·환경 이벤트 중 설정 목록·해제 결과(account-environment-commands 스펙 D13). events.ts가 상한에 가까워
 * movementEvents.ts 선례대로 따로 둔다. 둘 다 상태 이벤트라 correlationId를 싣지 않는다.
 *
 * - `character:options` — character:setOption 성공 시 **본인에게만** 1회 발생시킨다(핸들러 반환). 원본
 *   flag_list()의 투영이고 지금은 도망수치만 싣는다(D8). wimpy는 해석된 임계값(2 이상 정수), 꺼짐은 null이다.
 * - `character:optionCleared` — character:clearOption이 본인에게만 1회 발생시킨다. 원본 clear()는 이전 상태를
 *   보지 않아 이미 꺼진 키를 해제해도 같은 결과다.
 */

export const characterOptionsEventSchema = z.strictObject({
  type: z.literal('character:options'),
  wimpy: z.int().min(2).nullable(),
})

export const characterOptionClearedEventSchema = z.strictObject({
  type: z.literal('character:optionCleared'),
  option: optionKeySchema,
})
