import { z } from 'zod'

/**
 * 계정·환경 명령 중 설정·해제 와이어(account-environment-commands 스펙 D13). commands.ts가 상한에 가까워
 * movementCommands.ts 선례대로 따로 두고 clientCommandSchema에는 variant 이름만 나열해 등록한다.
 *
 * - `character:setOption` — 원본 `설정 <키>`(global.c:294) 하나를 키 하나를 받는 모양으로 옮긴다. value 생략은
 *   원본 인자 없음(val[1] = 1)이고, 범위는 원본 C long 32비트다(D9) — 16비트 잘림과 최소값 보정은 서버
 *   해석(resolveWimpyThreshold)이 맡는다.
 * - `character:clearOption` — 원본 `해제 <키>`(global.c:295). 인자는 키 하나뿐이다.
 *
 * 결과는 상관 키 없는 상태 이벤트(character:options·character:optionCleared, accountEvents.ts)이고, 거부
 * (internal)만 error가 id를 correlationId로 반향한다.
 */

/**
 * 설정·해제 명령과 설정 이벤트가 공유하는 설정 키 — 지금은 도망수치(`wimpy`) 하나다. 다른 키는 #206이
 * 이 enum에 더한다(D8). accountEvents.ts가 이 스키마를 가져다 써 키 목록의 단일 출처를 지킨다.
 */
export const optionKeySchema = z.enum(['wimpy'])

/** setOption value 범위 — 원본 인자가 C `long`(i386 32비트)이라 그 범위만 와이어에서 받는다(D9). */
const INT32_MIN = -2147483648
const INT32_MAX = 2147483647

export const setOptionCommandSchema = z.strictObject({
  type: z.literal('character:setOption'),
  option: optionKeySchema,
  value: z.int().min(INT32_MIN).max(INT32_MAX).optional(),
  id: z.string().optional(),
})

export const clearOptionCommandSchema = z.strictObject({
  type: z.literal('character:clearOption'),
  option: optionKeySchema,
  id: z.string().optional(),
})
