import { z } from 'zod'
import {
  CHARACTER_NAME_MAX,
  cleanGivenNameText,
  clientCommandSchema,
  containsForbiddenNameChars,
} from 'shared'
import type { CreateCharacterInput } from '../../auth/sessionAuthPort.js'
import { LAST_CREATE_CLASS, LAST_CREATE_RACE } from './createOptions.js'
import {
  ConnectionState,
  CREATE_CONFIRM_VALUE,
  CREATE_PROMPT_IDS,
  CREATE_SENTINEL,
  DELETE_CONFIRM_PROMPT_ID,
  DELETE_CONFIRM_VALUE,
  DELETE_SENTINEL,
  SELECT_CHARACTER_PROMPT_ID,
  type CreateCollected,
  type CreateProgress,
  type CreateStep,
} from './sessionModel.js'

/**
 * 세션 FSM 1층 — 순수 decider. 포트·emit·소켓 없음, plain-data 입력→결정으로 단위 테스트한다.
 * 상태 모델·상수는 `sessionModel.ts`, 2층 핸들러·3층 연결은 `sessionFsm.ts`에 있다.
 */

/**
 * characterSelect 프레임 해석 결정 — 1층 순수 decider의 출력.
 *
 * `select.nextState`는 프레임이 *요청한* 전이 목적지(command)다. 실제 전이는 2층 handleInput이
 * `assertOwnership` 포트 게이트를 통과해야 확정되며, 소유 불일치면 command 대신 현 상태를 유지한다
 * (요청 전이 ≠ 확정 전이 — 포트 게이트 대상). `create`는 select prompt에 CREATE_SENTINEL로 답한 신호로,
 * create 상태 진입을 요청한다. decider 자체는 순수하다(포트·emit 없음).
 */
export type CharacterSelectDecision =
  | { readonly kind: 'select'; readonly characterId: string; readonly nextState: ConnectionState.command }
  | { readonly kind: 'create'; readonly nextState: ConnectionState.create }
  | { readonly kind: 'delete'; readonly nextState: ConnectionState.delete }
  | { readonly kind: 'reject'; readonly code: 'session_state' }

/**
 * 1층 순수 decider — characterSelect 상태에서 프레임을 해석한다(포트·emit·소켓 없음).
 *
 * router의 strict 파싱을 미러한다: `clientCommandSchema.safeParse` + 세션 variant narrow로만 판별하고
 * 필드를 hand-parse하지 않는다(우회 표면 재도입 금지). session:selectCharacter로 좁혀지면 select,
 * SELECT_CHARACTER_PROMPT_ID에 CREATE_SENTINEL로 답한 session:reply면 create, 그 외(미지 type·payload
 * 위반·다른 상태의 명령·비객체·다른 promptId·다른 value의 reply)는 모두 session_state reject다.
 */
export function decideCharacterSelectInput(frame: unknown): CharacterSelectDecision {
  const parsed = clientCommandSchema.safeParse(frame)
  if (parsed.success) {
    if (parsed.data.type === 'session:selectCharacter') {
      return { kind: 'select', characterId: parsed.data.characterId, nextState: ConnectionState.command }
    }
    if (
      parsed.data.type === 'session:reply' &&
      parsed.data.promptId === SELECT_CHARACTER_PROMPT_ID &&
      parsed.data.value === CREATE_SENTINEL
    ) {
      return { kind: 'create', nextState: ConnectionState.create }
    }
    if (
      parsed.data.type === 'session:reply' &&
      parsed.data.promptId === SELECT_CHARACTER_PROMPT_ID &&
      parsed.data.value === DELETE_SENTINEL
    ) {
      return { kind: 'delete', nextState: ConnectionState.delete }
    }
  }
  return { kind: 'reject', code: 'session_state' }
}

/**
 * delete 프레임 해석 결정 — 1층 순수 decider의 출력(대상 선택/확인 두 갈래).
 *
 * `target`은 삭제 대상 선택(1단계) 결정, `confirm`은 「찐짜로」 정확 일치(2단계) 결정,
 * `cancel`은 확인 prompt에 정확 일치 실패 값(「뻥으로」·근사값)으로 답한 취소 결정(재시도 아님),
 * `reject`는 상관 실패(비-selectCharacter·미일치 promptId·비-reply)로 현재 단계 유지 결정이다.
 */
export type DeleteTargetDecision =
  | { readonly kind: 'target'; readonly characterId: string }
  | { readonly kind: 'reject'; readonly code: 'session_state' }

export type DeleteConfirmDecision =
  | { readonly kind: 'confirm' }
  | { readonly kind: 'cancel' }
  | { readonly kind: 'reject'; readonly code: 'session_state' }

/**
 * 1층 순수 decider — delete 1단계(대상 선택). session:selectCharacter만 target으로 받고 그 외는 reject한다
 * (포트·emit 없음). 인바운드 selectCharacter 프레임은 promptId를 싣지 않으므로 여기서 promptId를 대조하지 않는다.
 */
export function decideDeleteTargetInput(frame: unknown): DeleteTargetDecision {
  const parsed = clientCommandSchema.safeParse(frame)
  if (parsed.success && parsed.data.type === 'session:selectCharacter') {
    return { kind: 'target', characterId: parsed.data.characterId }
  }
  return { kind: 'reject', code: 'session_state' }
}

/**
 * 1층 순수 decider — delete 2단계(확인). DELETE_CONFIRM_PROMPT_ID에 대한 session:reply만 대상으로,
 * value가 정확히 「찐짜로」(trim 없는 raw 일치)면 confirm, 그 외 값이면 cancel(재시도 아님)이다.
 * 미일치 promptId·비-reply는 상관 실패로 reject한다(현재 단계 유지). 정확 일치만 삭제를 확정하려면
 * value 비교에 trim·정규화를 넣지 않는다 — 「찐짜로 」는 confirm이 아니라 cancel이어야 한다.
 */
export function decideDeleteConfirmInput(frame: unknown): DeleteConfirmDecision {
  const parsed = clientCommandSchema.safeParse(frame)
  if (!parsed.success || parsed.data.type !== 'session:reply') {
    return { kind: 'reject', code: 'session_state' }
  }
  if (parsed.data.promptId !== DELETE_CONFIRM_PROMPT_ID) {
    return { kind: 'reject', code: 'session_state' }
  }
  // 정확 일치 게이트(원작 strcmp 충실 이식) — trim·소문자화 없이 raw 비교.
  if (parsed.data.value === DELETE_CONFIRM_VALUE) {
    return { kind: 'confirm' }
  }
  return { kind: 'cancel' }
}

/**
 * create 프레임 해석 결정 — 1층 순수 create reducer의 출력.
 *
 * `advance`는 현재 단계 값을 검증·누적하고 `nextStep`으로 전진하라는 결정(다음 prompt는 핸들러가
 * `nextStep`에서 파생해 발생시킨다 — promptId를 step에서 파생하는 규약과 동일, 결정에 중복 저장하지 않는다).
 * `complete`는 확인 통과 후 검증된 dto로 캐릭터를 생성하라는 결정. `reject`는 상관 실패(promptId 미일치·
 * 미해결)·값 검증 실패로, 핸들러가 현재 단계를 유지한 채 session_state error만 발생시킨다.
 */
export type CreateDecision =
  | { readonly kind: 'reject'; readonly code: 'session_state' }
  | {
      readonly kind: 'advance'
      readonly nextStep: CreateStep
      readonly collected: CreateCollected
    }
  | { readonly kind: 'complete'; readonly dto: CreateCharacterInput }

/**
 * 이름 검증 — 앞뒤 공백을 제거한 뒤 비어있지 않아야 하고(공백만 있는 이름 거부), 상한을 둔다.
 * 상한 40은 원작 creature name 필드(80바이트 EUC-KR, 한글 2바이트 ≈ 40자)를 기준으로 한 방어적
 * 캡이다 — 무한 길이 이름이 E5 영속 계층까지 미절단으로 도달하는 것을 막는다(프레임 64KB 캡의
 * 세분화). 상한은 영속 name과 같은 CHARACTER_NAME_MAX(shared protocol/payloads.ts)를 쓴다.
 *
 * 이름 금지 문자(제어문자·줄·문단 구분자·보이지 않거나 거의 보이지 않는 문자·짝 없는 서로게이트)가 든 이름은 거부한다 —
 * 이름은 chat:said.speakerName으로 다른 플레이어 화면에 실리므로 화자 위조·보이지 않는 이름을 막는다.
 * 정규화로 고치지 않고 거부하는 이유는 사용자가 고른 이름을 몰래 바꾸지 않기 위해서다. 검사는
 * trim 앞에 둔다(Zod 체크는 체인 순서대로 실행된다) — trim이 `\uFEFF`·`\n`·`\u2028` 같은 앞뒤 금지
 * 문자를 지운 뒤 통과시키면 같은 입력이 화자 이름 계약과 다른 판정을 내기 때문이다.
 *
 * 앞뒤를 지운 뒤에도 남은 공백(`\s`)은 거부한다 — 화면에서 이름 뒤의 표기를 밀어내고, 명령 줄이 인자를 공백으로
 * 나누며, 원작도 받지 않는다. 이미 있는 이름에는 공백이 남아 있을 수 있어 화자 이름 계약의 금지 집합은 넓히지 않는다.
 *
 * 결합 문자는 셋까지만 이어질 수 있고 넷부터 거부한다 — 수십 개를 쌓은 이름은 다른 사람 화면의 이웃 줄을 덮는다.
 * 새 이름에만 적용하고 이미 있는 이름은 그대로 둔다(stacked-marks-limit 스펙 §3.2).
 */
const createNameSchema = z
  .string()
  .refine((name) => !containsForbiddenNameChars(name), {
    message:
      '캐릭터 이름은 제어문자·줄·문단 구분자·보이지 않거나 거의 보이지 않는 문자·짝 없는 서로게이트를 담을 수 없다',
  })
  // 판정에만 쓴다 — 정리한 값으로 이름을 바꾸지 않는다.
  .refine((name) => cleanGivenNameText(name) === name, {
    message: '캐릭터 이름에는 결합 문자를 셋까지만 이어 쓸 수 있다',
  })
  .trim()
  .refine((name) => !/\s/.test(name), { message: '캐릭터 이름 안에는 공백을 넣을 수 없다' })
  .min(1)
  .max(CHARACTER_NAME_MAX)

/** 정수 코드 변환 — reply.value(string)를 정수로 강제 변환한다(비정수·비수치 거부). */
const createIntSchema = z.coerce.number().int()

/** 성별 검증 — 1=남/2=여만 허용. */
const createGenderSchema = createIntSchema.refine((n) => n === 1 || n === 2)

/** 주력 무기 검증 — 1~5(도/검/봉/창/궁)만 허용. */
const createWeaponSchema = createIntSchema.refine((n) => n >= 1 && n <= 5)

/** 선악 선택 코드(1=선/2=악) 검증 — PCHAOS 동의 선택이고 성향 스칼라가 아니다(command1.c:302-316). */
const createAlignmentSchema = createIntSchema.refine((n) => n === 1 || n === 2)

/** 직업 검증 — 1~8만 허용. 9 이상은 무적·초인·운영자·관리자라 만들 때 고를 수 없다(command1.c create_ply). */
const createClassSchema = createIntSchema.refine((n) => n >= 1 && n <= LAST_CREATE_CLASS)

/** 종족 검증 — 1~8(오라클 RACE 상수 8종)만 허용. */
const createRaceSchema = createIntSchema.refine((n) => n >= 1 && n <= LAST_CREATE_RACE)

/** 포인트바이 스탯 한 원소의 상·하한. */
const STAT_MIN = 3
const STAT_MAX = 18
/** 포인트바이 총점 상한(합 ≤ 54). */
const POINT_BUY_TOTAL = 54

/**
 * 54점 포인트바이 검증 — reply.value(공백 구분 정수 5개 "## ## ## ## ##")를 파싱한다.
 * 순서 [힘,민첩,맷집,지식,신앙심](= characterSchema.stats 튜플 순서). 검증: 정확히 5개 정수, 각 3~18,
 * 합 ≤54. 위반 시 reject(reducer가 stats 단계 유지 → 재응답 가능). 종족 보정은 이 검증 *후* 어댑터가 적용한다.
 */
const pointBuyStatsSchema = z
  .string()
  .transform((raw) => raw.trim().split(/\s+/))
  .refine((parts) => parts.length === 5, { message: '능력치는 정확히 5개여야 한다' })
  // 순수 10진수 토큰만 허용한다 — Number()는 "1e1"(10)·"0x10"(16)·"+5"를 조용히 받아들이므로,
  // 지수·16진·부호 표기가 능력치로 새는 것을 파싱 전에 차단한다(3~18 범위라 비악용이나 입력 계약을 엄격화).
  .refine((parts) => parts.every((p) => /^\d+$/.test(p)), { message: '능력치는 10진수 정수여야 한다' })
  .transform((parts) => parts.map((p) => Number(p)))
  .refine((nums) => nums.every((n) => Number.isInteger(n)), { message: '능력치는 정수여야 한다' })
  .refine((nums) => nums.every((n) => n >= STAT_MIN && n <= STAT_MAX), {
    message: '각 능력치는 3~18이어야 한다',
  })
  .refine((nums) => nums.reduce((a, b) => a + b, 0) <= POINT_BUY_TOTAL, {
    message: '능력치 총합은 54를 넘을 수 없다',
  })
  .transform(
    (nums) => [nums[0], nums[1], nums[2], nums[3], nums[4]] as [number, number, number, number, number],
  )

/** 최종 dto 검증 — createCharacter 호출 전 누적 필드가 완성됐는지 확인한다(BLOCKER 2). */
/* 각 단계별 범위 검증은 개별 step 스키마가 이미 강제하므로 여기선 presence·타입(정수·5튜플)만 확인한다. */
const createDtoSchema = z.object({
  name: createNameSchema,
  gender: z.int(),
  class: z.int(),
  stats: z.tuple([z.int(), z.int(), z.int(), z.int(), z.int()]),
  weapon: z.int(),
  alignment: z.int(),
  race: z.int(),
})

/**
 * 1층 순수 create reducer — 현재 progress를 기준으로 프레임을 해석한다(포트·emit·소켓 없음, ctx 미변이).
 *
 * Lock C: `clientCommandSchema.safeParse` + `session:reply` narrow로만 판별한다(hand-parse 금지).
 * Q3 상관: reply.promptId가 현재 step의 고정 promptId와 불일치하면 reject(미일치·stale reply 거부).
 * BLOCKER 2: 각 단계 값을 Zod로 검증·변환하고, confirm에서 누적 dto를 최종 검증한다. 무효 값은 reject로
 * 돌려 핸들러가 현재 단계를 유지하게 한다(클라가 같은 prompt에 재응답 가능).
 */
export function decideCreateInput(progress: CreateProgress, frame: unknown): CreateDecision {
  const parsed = clientCommandSchema.safeParse(frame)
  if (!parsed.success || parsed.data.type !== 'session:reply') {
    return { kind: 'reject', code: 'session_state' }
  }
  const replyFrame = parsed.data
  if (replyFrame.promptId !== CREATE_PROMPT_IDS[progress.step]) {
    return { kind: 'reject', code: 'session_state' }
  }

  switch (progress.step) {
    case 'name': {
      const result = createNameSchema.safeParse(replyFrame.value)
      if (!result.success) return { kind: 'reject', code: 'session_state' }
      return { kind: 'advance', nextStep: 'gender', collected: { ...progress.collected, name: result.data } }
    }
    case 'gender': {
      const result = createGenderSchema.safeParse(replyFrame.value)
      if (!result.success) return { kind: 'reject', code: 'session_state' }
      return { kind: 'advance', nextStep: 'class', collected: { ...progress.collected, gender: result.data } }
    }
    case 'class': {
      const result = createClassSchema.safeParse(replyFrame.value)
      if (!result.success) return { kind: 'reject', code: 'session_state' }
      return { kind: 'advance', nextStep: 'stats', collected: { ...progress.collected, class: result.data } }
    }
    case 'stats': {
      const result = pointBuyStatsSchema.safeParse(replyFrame.value)
      if (!result.success) return { kind: 'reject', code: 'session_state' }
      return { kind: 'advance', nextStep: 'weapon', collected: { ...progress.collected, stats: result.data } }
    }
    case 'weapon': {
      const result = createWeaponSchema.safeParse(replyFrame.value)
      if (!result.success) return { kind: 'reject', code: 'session_state' }
      return {
        kind: 'advance',
        nextStep: 'alignment',
        collected: { ...progress.collected, weapon: result.data },
      }
    }
    case 'alignment': {
      const result = createAlignmentSchema.safeParse(replyFrame.value)
      if (!result.success) return { kind: 'reject', code: 'session_state' }
      return { kind: 'advance', nextStep: 'race', collected: { ...progress.collected, alignment: result.data } }
    }
    case 'race': {
      const result = createRaceSchema.safeParse(replyFrame.value)
      if (!result.success) return { kind: 'reject', code: 'session_state' }
      return { kind: 'advance', nextStep: 'confirm', collected: { ...progress.collected, race: result.data } }
    }
    case 'confirm': {
      if (replyFrame.value !== CREATE_CONFIRM_VALUE) return { kind: 'reject', code: 'session_state' }
      const dto = createDtoSchema.safeParse(progress.collected)
      if (!dto.success) return { kind: 'reject', code: 'session_state' }
      return { kind: 'complete', dto: dto.data }
    }
  }
}
