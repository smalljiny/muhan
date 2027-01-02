import { z } from 'zod'

/**
 * 명령 인자 패턴 building block — 와이어 명령 payload의 단일 출처.
 *
 * 무한의 명령 어휘는 인자 구조로 4가지 패턴에 수렴한다. 각 패턴을 독립 스키마로 못박아
 * command 봉투가 재사용하게 한다.
 */

/** (a) 무인자 — 대상·텍스트 없이 동작만 발동하는 명령(예: 둘러보기). */
export const noArgsPayloadSchema = z.strictObject({})

/**
 * 대상 지목의 접두 상한(문자 수) — 이름 전체를 담는 상한이 아니라 접두 상한이다. 대상 매칭이 접두
 * 기반이라 32자 접두면 어떤 아이템·몬스터도 지목된다. 상한을 두는 목적은 이름 표현이 아니라 입력
 * 위생이다(초과 입력은 지목 의도가 아니라 입력 사고다).
 *
 * 채팅의 CHAT_TARGET_MAX(64)와 값이 다르다 — 저쪽은 전파되는 **표시 문자열**이라 이름 전체를 담아야
 * 하고, 이쪽은 서버가 접두로 해석하는 **지목 키**다. 용도가 달라 상한도 따로 둔다.
 */
export const COMMAND_TARGET_MAX = 32

/** 서수의 상식적 외곽 — 그 이상은 지목 의도가 아니라 입력 사고다. */
export const COMMAND_ORDINAL_MAX = 99

/**
 * (b) 대상 + 서수 — 같은 이름의 대상이 여럿일 때 ordinal로 n번째를 지목한다(생략 시 첫 번째).
 *
 * ordinal 하한 1이 대상 리졸버의 ordinal 0 갈래를 라이브에서 도달 불가로 만든다 — 오라클 근거와
 * 그 갈래의 처리는 server/src/items/carriedTargetResolver.ts 헤더가 담당한다(중복 서술 방지).
 */
export const targetOrdinalPayloadSchema = z.strictObject({
  target: z.string().min(1).max(COMMAND_TARGET_MAX),
  ordinal: z.int().min(1).max(COMMAND_ORDINAL_MAX).optional(),
})

/**
 * 명령이 싣는 개체·사람 id(`instanceId`·`characterId`)의 길이 상한(문자 수).
 *
 * 실재 id 형식은 몬스터 `${roomId}:c${idx}`, 바닥 아이템 `${roomId}:${path}`(중첩 `0.1.2`), 몬스터 소지품
 * `${instanceId}:i${path}`(처치하면 이 id로 바닥에 떨어진다), 사망 금화 `${instanceId}:gold`,
 * 사람 `dev-char-1`·ObjectId hex(24자)라 64자 안에 넉넉히 든다 — 실 월드 데이터가 이 상한 안에 드는지는
 * server/src/world/instanceIdBound.test.ts가 고정한다. 상한의 목적은 입력 위생이다
 * (초과 입력은 지목 의도가 아니라 입력 사고다).
 *
 * 명령 쪽에만 적용한다. 이벤트 쪽(world:room 등)의 id는 서버가 만드는 값이라 좁히지 않는다 — 좁히면
 * 클라이언트의 strict 파싱이 프레임 전체를 버리는 위험만 생긴다. 예외는 `mail:letters`의 편지 `id`다 —
 * 클라이언트가 `mail:delete`의 `letterIds`로 그대로 돌려보내므로 같은 규칙을 쓴다.
 */
export const COMMAND_ID_MAX = 64

/** 명령이 지목하는 개체·사람 id — 비어 있지 않고 COMMAND_ID_MAX 이하. 완전 일치로 해석된다. */
export const commandIdSchema = z.string().min(1).max(COMMAND_ID_MAX)

/**
 * 방 대상 지목 규칙 — 이름(`target`, 선택 `ordinal`)과 개체 id(`instanceId`) 중 **정확히 하나**를 싣는다.
 * ordinal은 같은 이름 대상의 서수라 target이 있을 때만 뜻이 있다. 같은 지목 형태를 가진 명령(combat:attack,
 * talk:ask, world:hideItem)이 공유한다(복제 금지). commands.ts가 명령별 모듈을 import하므로 여기 둔다.
 */
export type RoomTargetFields = { target?: string; ordinal?: number; instanceId?: string }

export function hasExactlyOneRoomTarget(command: RoomTargetFields): boolean {
  return (command.target === undefined) !== (command.instanceId === undefined)
}

export function hasOrdinalOnlyWithTarget(command: RoomTargetFields): boolean {
  return command.ordinal === undefined || command.target !== undefined
}

/**
 * 명령의 상관 키 `id`의 길이 상한(문자 수) — UUID(36자)와 ObjectId hex(24자)가 넉넉히 든다. 목적은 입력
 * 위생이다. 라우터는 검증 전에 꺼낸 값에도 이 상한을 걸어, 넘는 값을 거부 응답에 되돌려 싣지 않는다.
 */
export const CORRELATION_ID_MAX = 64

/**
 * 모든 명령이 쓰는 상관 키 필드(선택) — 새 명령의 `id`도 이것을 쓴다(correlationId.test.ts가 강제한다).
 * 개체를 가리키는 commandIdSchema와 상한은 같지만 따로 둔다. 상관 키는 서버가 뜻을 읽지 않고 되돌려 주기만
 * 하는 값이라 빈 문자열도 유효하다. 이벤트 쪽 `correlationId`는 좁히지 않는다 — 서버가 상한 안의 값만 싣고,
 * 좁히면 클라이언트의 strict 파싱이 프레임 전체를 버리는 위험만 생긴다.
 */
export const correlationIdFieldSchema = z.string().max(CORRELATION_ID_MAX).optional()

/** (c) 대상 + 보조 대상 — 두 대상을 엮는 명령(예: 상자에 열쇠 사용). */
export const targetSecondaryPayloadSchema = z.strictObject({
  target: z.string().min(1),
  secondary: z.string().min(1),
})

/** (d) 자유 텍스트 — 임의 문자열 한 덩어리. 상한이 없어 이벤트(echo 응답)만 쓰고, 명령은 CHAT_TEXT_MAX를 건다. */
export const freeTextPayloadSchema = z.strictObject({
  text: z.string().min(1),
})

/**
 * 채팅 자유 텍스트 필드의 프로토콜 계층 상한(문자 수) — 인바운드 명령(chat:message·chat:action)과
 * 아웃바운드 전파 봉투(chat:said)가 공유하는 단일 출처. 프레임 상한(MAX_FRAME_BYTES)은 프레임 전체만
 * 막으므로, 채널로 전파되는 채팅 필드는 필드 단위로도 상한을 둔다(DoS 방어 floor). 한 곳에 두어
 * 인바운드·아웃바운드 상한이 구조적으로 같음을 보장한다 — E4/E7가 채널별 정책으로 더 좁힐 수 있다.
 * debug:echo 명령의 text도 이 상한을 쓴다.
 */
export const CHAT_TEXT_MAX = 512
export const CHAT_TARGET_MAX = 64

/**
 * 캐릭터 이름 상한(문자 수)의 유일한 정의 — 와이어의 이름 필드와 영속 name이 함께 쓴다. 원작
 * creature name 필드(80바이트 EUC-KR, 한글 2바이트 ≈ 40자) 기준이다. protocol 배럴이 내보내고
 * schema/character.ts가 같은 이름으로 다시 내보낸다.
 */
export const CHARACTER_NAME_MAX = 40

export type NoArgsPayload = z.infer<typeof noArgsPayloadSchema>
export type TargetOrdinalPayload = z.infer<typeof targetOrdinalPayloadSchema>
export type TargetSecondaryPayload = z.infer<typeof targetSecondaryPayloadSchema>
export type FreeTextPayload = z.infer<typeof freeTextPayloadSchema>
