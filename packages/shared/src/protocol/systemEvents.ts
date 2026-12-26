import { z } from 'zod'
import { freeTextPayloadSchema } from './payloads.js'
import { characterSummarySchema, promptKindSchema, promptOptionSchema } from './session.js'

/**
 * 핸드셰이크·리로드·진단 echo·오류·세션 흐름 이벤트와 오류 코드. events.ts가 상한에 가까워 doorEvents.ts 선례대로
 * 따로 둔다.
 */

/**
 * 오류 코드 열거 — error 이벤트가 싣는 기계가 읽는 사유의 단일 출처.
 *
 * handshake_required(핸드셰이크 전 명령 수신), unknown_type(미지 discriminator),
 * bad_payload(payload 형식 위반), internal(서버 내부 오류),
 * unauthorized(인증되지 않은 세션의 명령 수신), session_state(현재 세션 단계에서 허용되지 않는 명령).
 *
 * unauthorized와 forbidden은 client-visible 의미가 다르다:
 * - unauthorized = **미인증** 세션이 명령을 보냈다(신원 자체가 없다 — 핸드셰이크·로그인 필요).
 * - forbidden = **인증된** 세션이나 RBAC 권한이 부족해 거부됐다(신원은 있으나 자격이 없다 — Open Q3).
 * 클라이언트는 unauthorized에는 재인증을, forbidden에는 권한 없음 안내를 띄우도록 두 코드를 구분한다.
 */
export const errorCodeSchema = z.enum([
  'handshake_required',
  'unknown_type',
  'bad_payload',
  'internal',
  'unauthorized',
  'session_state',
  'forbidden',
  // rate_limited = 인바운드 프레임이 연결·계정 속도 상한을 초과해 파싱 전 drop됐다(1회 경고 통지).
  'rate_limited',
  // rule_rejected = 게임 규칙에 의한 거부(잠긴 문·막힌 길). forbidden(RBAC 자격 없음)·bad_payload(형식
  // 위반)·session_state(현재 단계에서 불허)·internal(서버 오류)와 구분한다 — 형식·권한·단계는 옳으나
  // 게임 세계의 규칙이 명령을 막은 경우다(D-D).
  'rule_rejected',
])

// 핸드셰이크 응답 — server가 자신의 프로토콜 버전을 실어 되돌린다.
export const systemHelloEventSchema = z.strictObject({
  type: z.literal('system:hello'),
  protocolVersion: z.int(),
})

// 월드/세션 리로드 통지 — client에게 재연결·재동기를 지시한다. reason은 사람용 사유.
export const systemReloadEventSchema = z.strictObject({
  type: z.literal('system:reload'),
  reason: z.string().min(1),
})

// 진단용 echo 응답 — 요청 text를 되돌린다. correlationId는 요청 id와 짝짓는 상관 키.
export const debugEchoResultEventSchema = z.strictObject({
  type: z.literal('debug:echo:result'),
  ...freeTextPayloadSchema.shape,
  correlationId: z.string().optional(),
})

// 오류 통지 — code는 기계가 읽는 값, message는 사람용. correlationId는 유발 명령과의 상관 키.
export const errorEventSchema = z.strictObject({
  type: z.literal('error'),
  code: errorCodeSchema,
  message: z.string().min(1),
  correlationId: z.string().optional(),
})

// 세션 prompt 제시 — promptId로 질문을 식별하고, kind로 단계를, options로 선택지를 싣는다.
export const sessionPromptEventSchema = z.strictObject({
  type: z.literal('session:prompt'),
  promptId: z.string().min(1),
  kind: promptKindSchema,
  options: z.array(promptOptionSchema).optional(),
})

// 캐릭터 목록 통지 — 선택 화면이 실을 와이어 전용 요약 배열.
export const sessionCharacterListEventSchema = z.strictObject({
  type: z.literal('session:characterList'),
  characters: z.array(characterSummarySchema),
})

// 이름을 쓸 수 없는 까닭의 단일 출처. taken만 저장소를 봐야 알고 나머지는 checkCharacterName이 판정한다.
const nameRejectReasonSchema = z.enum([
  'empty',
  'too_long',
  'forbidden_char',
  'space',
  'stacked_marks',
  'taken',
])

export type NameRejectReason = z.infer<typeof nameRejectReasonSchema>

// 이름 거부 — 만들기 명령의 이름만 고치면 된다. correlationId는 그 명령과의 상관 키.
export const sessionNameRejectedEventSchema = z.strictObject({
  type: z.literal('session:nameRejected'),
  reason: nameRejectReasonSchema,
  correlationId: z.string().optional(),
})

// 세션 입장 확정 — characterId가 지목한 캐릭터로 월드에 진입했음을 통지한다.
export const sessionEnteredEventSchema = z.strictObject({
  type: z.literal('session:entered'),
  characterId: z.string().min(1),
})

// 세션 재개 확정 — 재연결 시 characterId가 지목한 기존 세션으로 복귀했음을 통지한다.
export const sessionResumedEventSchema = z.strictObject({
  type: z.literal('session:resumed'),
  characterId: z.string().min(1),
})
