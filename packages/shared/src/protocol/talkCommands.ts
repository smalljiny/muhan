import { z } from 'zod'
import { withJosa } from '../naming/josa.js'
import { containsForbiddenChatChars } from './chatText.js'
import {
  COMMAND_TARGET_MAX,
  commandIdSchema,
  correlationIdFieldSchema,
  hasExactlyOneRoomTarget,
  hasOrdinalOnlyWithTarget,
  targetOrdinalPayloadSchema,
} from './payloads.js'

/**
 * 물어볼 말. 플레이어가 쓴 글이 방 관찰자에게 보이므로 채팅 본문과 같은 금지 문자를 막는다.
 * 입력란은 보내기 전에 이 문자를 지운다. 이어진 결합 문자는 서버가 셋까지만 남겨 보낸다.
 */
export const talkKeywordSchema = z
  .string()
  .min(1)
  .max(COMMAND_TARGET_MAX)
  .refine((text) => !containsForbiddenChatChars(text), 'keyword에 금지 문자가 있다')

/**
 * 대화 명령(`talk:ask`, monster-keyword-talk 스펙 §3.6). commands.ts가 상한에 가까워 따로 두고
 * clientCommandSchema에는 union 등록만 더한다(tradeCommands.ts 선례). 원본은 command8.c talk(:798-869)이다.
 *
 * - `target`·`ordinal` — 같은 방 몬스터의 이름 접두와 서수. 형태·상한은 기존 지목 필드
 *   (targetOrdinalPayloadSchema: 1..COMMAND_TARGET_MAX자, 서수 1..99·생략 = 1)를 그대로 쓴다.
 * - `instanceId` — 같은 방 몬스터의 개체 id. 이름이 같은 몬스터가 여럿이어도 그 몬스터와 대화한다.
 *   `target`과 `instanceId` 중 정확히 하나를 싣고 `ordinal`은 `target`과만 쓴다(combat:attack과 같은 규칙).
 * - `keyword` — 물어볼 말. 없으면 기본 대화다(원본 `cmnd->num == 2`). 두 지목 방식 모두와 쓸 수 있다.
 *
 * id는 상관 키(선택) — 결과는 상관 키 없는 상태 이벤트(talk:replied)이고 거부만 error가 이 id를
 * correlationId로 반향한다.
 */
export const talkAskCommandSchema = z
  .strictObject({
    type: z.literal('talk:ask'),
    target: targetOrdinalPayloadSchema.shape.target.optional(),
    ordinal: targetOrdinalPayloadSchema.shape.ordinal,
    instanceId: commandIdSchema.optional(),
    keyword: talkKeywordSchema.optional(),
    id: correlationIdFieldSchema,
  })
  .refine(hasExactlyOneRoomTarget, {
    message: 'target·instanceId 중 정확히 하나가 필요하다',
  })
  .refine(hasOrdinalOnlyWithTarget, {
    path: ['ordinal'],
    message: 'ordinal은 target이 있을 때만 허용한다',
  })

export type TalkAskCommand = z.infer<typeof talkAskCommandSchema>

/**
 * 원문 문구(`command8.c`, iconv -f euc-kr) — 서버는 거부 문구를, 클라이언트는 결과·관찰 문구를 가져온다.
 * 앞뒤 줄바꿈만 버리고 띄어쓰기는 원문대로 둔다. 몬스터·물건 이름 뒤의 조사는 원본이 `%j`로
 * 고르던 자리도, 한쪽으로 고정한 자리도 이름의 받침으로 고른다. 사람 이름에는 `님`이 붙는다(원본 `%M`).
 */
export const TALK_TEXT = {
  // command8.c:812
  noArgs: '누구에게 이야기하시려구요?',
  // command8.c:820
  notHere: '그런 것은 여기 없습니다.',
  // command8.c:827
  talksWith: (actor: string, creature: string) =>
    `${actor}님이 ${withJosa(creature, '과/와')} 이야기를 합니다.`,
  // command8.c:832·:856
  saysTo: (creature: string, actor: string, text: string) =>
    `${withJosa(creature, '이/가')} ${actor}님에게 "${text}"라고 이야기합니다.`,
  // command8.c:834·:858
  saysToYou: (creature: string, text: string) =>
    `${withJosa(creature, '이/가')} 당신에게 "${text}"라고 이야기합니다.`,
  // command8.c:839 — 방 전체 방송이라 관찰자도 "당신을"로 본다(원문 그대로, D7).
  stares: (creature: string) => `${withJosa(creature, '은/는')} 단지 당신을 멍하니 바라봅니다.`,
  // command8.c:849
  asks: (actor: string, creature: string, keyword: string) =>
    `${actor}님이 ${creature}에게 "${keyword}"에 관해 물어봅니다.`,
  // command8.c:865
  shrugs: (creature: string) => `${withJosa(creature, '이/가')} 어깨를 으쓱 거립니다.`,
  // command8.c:906
  attacks: (creature: string, actor: string) =>
    `${withJosa(creature, '이/가')} ${actor}님을 공격합니다.`,
  // command8.c:907
  attacksYou: (creature: string) => `${withJosa(creature, '이/가')} 당신을 공격합니다.`,
  // command8.c:1003 — 원문에 마침표가 없다.
  givesYou: (creature: string, item: string) =>
    `${withJosa(creature, '이/가')} 당신에게 ${withJosa(item, '을/를')} 줍니다`,
  // command8.c:1005
  gives: (creature: string, actor: string, item: string) =>
    `${withJosa(creature, '이/가')} ${actor}님에게 ${withJosa(item, '을/를')} 줍니다.`,
  // command8.c:984
  cannotCarry: '당신은 더이상 가질 수 없습니다.',
  // command8.c:1008 — 원문은 `는` 고정이다
  nothingToGive: (creature: string) =>
    `${withJosa(creature, '은/는')} 당신에게 줄 물건을 아무것도 가지고 있지 않습니다.`,
  // command8.c:988-992 — 이미 완료한 임무의 물건
  questItem: '당신은 그것을 가질 수 없습니다. 당신은 이미 이 임무를 달성했습니다.',
  // command8.c:957
  castRefused: (creature: string) =>
    `${withJosa(creature, '이/가')} 당신에게 어떤 주문을 거는것을 거부했습니다.`,
  // command8.c:966
  castApology: (creature: string) =>
    `${withJosa(creature, '이/가')} 지금은 당신에게 주문을 걸어줄 수 없다고 사과합니다.`,
} as const
