import { z } from 'zod'
import { correlationIdFieldSchema } from './payloads.js'

/**
 * 계정·환경 명령 와이어(account-environment-commands 스펙 D13). commands.ts가 상한에 가까워
 * movementCommands.ts 선례대로 따로 두고 clientCommandSchema에는 variant 이름만 나열해 등록한다.
 *
 * - `character:setOption` — 원본 `설정 <키>`(global.c:294) 하나를 키 하나를 받는 모양으로 옮긴다. option 생략은
 *   원본 `설정` 무인자·미지정 키 경로이고 서버는 설정 목록만 돌려준다(D6). value는 도망수치에만 실린다(refine).
 *   value 생략은 원본 인자 없음(val[1] = 1)이고, 범위는 원본 C long 32비트다(#198 D9) — 16비트 잘림과 최소값
 *   보정은 서버 해석(resolveWimpyThreshold)이 맡는다.
 * - `character:clearOption` — 원본 `해제 <키>`(global.c:295). 인자는 키 하나뿐이다. 무인자·미지정 키는 상태를
 *   보지 않는 고정 문구라 클라이언트가 로컬 거부하고 와이어에 싣지 않는다(D6).
 * - `session:quit` — 원본 `끝`. 인자가 없다. 통과하면 서버가 작별 이벤트 뒤 세션을 종결한다(D1·D2).
 * - `character:save` — 원본 `저장`. 인자가 없다. 라이브 문서를 다시 마킹한다(D4).
 *
 * 결과는 상관 키 없는 상태 이벤트(accountEvents.ts)이고, 거부만 error가 id를 correlationId로 반향한다.
 *
 * 프로토콜 번호(D12): 이 토픽은 46을 예정한다. 병합 직전 develop의 PROTOCOL_VERSION + 1이 규칙이고, 와이어를
 * 바꾸는 병행 토픽과 겹치면 나중에 병합하는 쪽이 develop을 병합한 뒤 자기 값을 develop + 1로 고친다.
 */

/**
 * 설정·해제 명령의 설정 키 — 도망수치(`wimpy`)·패거리귀환(`familyRecall`, PFRTUN)·수동공격(`manualAttack`,
 * 상태 없음 D9)과 아래 수신 거부 키. 나머지 원본 키는 소비자가 생기는 토픽이 더한다(D10). 해제 키는 여기서
 * 파생한 clearableOptionKeySchema이고 accountEvents.ts도 그것을 가져다 써 키 목록의 단일 출처를 지킨다.
 *
 * 수신 거부 키(chat-channels-and-tell D12) — 이야기듣기(`tells`, PIGNOR 35)·잡담듣기(`broadcast`, PNOBRD 3)·
 * 환호듣기(`cheer`, PNOBR2 50). 원본 set()은 이 세 키를 토글한다(command5.c:901-903·926-935) — 설정할
 * 때마다 거부가 켜지고 꺼지기를 반복한다.
 */
export const optionKeySchema = z.enum([
  'wimpy',
  'familyRecall',
  'manualAttack',
  'tells',
  'broadcast',
  'cheer',
])

/** 해제 키 — 원본 clear()에 환호듣기거부 갈래가 없어(command5.c:1062 else) cheer를 뺀다. */
export const clearableOptionKeySchema = optionKeySchema.exclude(['cheer'])

/** setOption value 범위 — 원본 인자가 C `long`(i386 32비트)이라 그 범위만 와이어에서 받는다(#198 D9). */
const INT32_MIN = -2147483648
const INT32_MAX = 2147483647

// Zod 4의 refine은 ZodObject를 그대로 돌려줘 discriminatedUnion 멤버로 둘 수 있다(item:drink 선례).
export const setOptionCommandSchema = z
  .strictObject({
    type: z.literal('character:setOption'),
    option: optionKeySchema.optional(),
    value: z.int().min(INT32_MIN).max(INT32_MAX).optional(),
    id: correlationIdFieldSchema,
  })
  .refine((c) => c.value === undefined || c.option === 'wimpy', {
    path: ['value'],
    message: 'value는 도망수치(wimpy)에만 허용한다',
  })

export const clearOptionCommandSchema = z.strictObject({
  type: z.literal('character:clearOption'),
  option: clearableOptionKeySchema,
  id: correlationIdFieldSchema,
})

export const quitCommandSchema = z.strictObject({
  type: z.literal('session:quit'),
  id: correlationIdFieldSchema,
})

export const saveCommandSchema = z.strictObject({
  type: z.literal('character:save'),
  id: correlationIdFieldSchema,
})
