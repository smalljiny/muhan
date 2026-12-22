import { z } from 'zod'
import { targetOrdinalPayloadSchema } from './payloads.js'

/**
 * 교환 명령(`item:trade`, item-trade-command 스펙 §3.3). commands.ts가 상한에 가까워 따로 두고
 * clientCommandSchema에는 union 등록만 더한다(giveCommands.ts 선례). 원본은 command10.c trade(:664-790)다.
 *
 * 지목 규칙
 * - 아이템(`target`·`ordinal`) — 미착용 소지품 이름 접두와 서수. 형태·상한은 기존 지목 필드
 *   (targetOrdinalPayloadSchema: 1..COMMAND_TARGET_MAX자, 서수 1..99·생략 = 1)를 그대로 쓴다.
 * - 몬스터(`trader`·`traderOrdinal`) — 같은 출처의 이름·서수. 같은 방 몬스터만 찾는다.
 *
 * id는 상관 키(선택) — 결과는 상관 키 없는 상태 이벤트(item:traded)이고 거부만 error가 이 id를
 * correlationId로 반향한다.
 */
export const itemTradeCommandSchema = z.strictObject({
  type: z.literal('item:trade'),
  ...targetOrdinalPayloadSchema.shape,
  trader: targetOrdinalPayloadSchema.shape.target,
  traderOrdinal: targetOrdinalPayloadSchema.shape.ordinal,
  id: z.string().optional(),
})

export type ItemTradeCommand = z.infer<typeof itemTradeCommandSchema>

/**
 * 원문 문구(`command10.c`, iconv -f euc-kr) — 서버는 거부 문구를, 클라이언트는 성공·관찰 문구를 가져온다.
 * 앞뒤 줄바꿈만 버리고 띄어쓰기는 원문대로 둔다. 원본이 받침을 보고 고르던 조사(`%j`)는 병기하고, 원본이
 * 고정한 조사(가·를·로)는 그대로 둔다. 큰따옴표가 두 줄에 걸친 대사는 줄마다 키를 나눈다.
 */
export const TRADE_TEXT = {
  // command10.c:678
  noArgs: '누구와 교환하시려구요?',
  // command10.c:683
  usage: '사용법: <물건> <괴물이름> 교환',
  // command10.c:691
  notHere: '그것은 여기 없습니다.',
  // command10.c:696
  notTrader: (trader: string) => `당신은 ${trader}과(와) 교역할 수 없습니다.`,
  // command10.c:705
  notCarried: '당신은 그런 물건을 갖고 있지 않습니다.',
  // command10.c:710
  named: '교역할 수 있는 물건이 아닙니다.',
  // command10.c:729
  noStock: (trader: string) => `${trader}은(는) 교역할 물건을 갖고있지 않습니다.`,
  // command10.c:744
  notWanted: (trader: string) => `${trader}이(가) "난 그런거 필요없어요!"라고 말합니다.`,
  // 포트 전용 — 임무 보상 교환은 임무 체계가 생길 때까지 거부한다(D3).
  questReward: '아직 교환할 수 없는 물건입니다.',
  // command10.c:750-752 — 줄 것 없음 두 줄
  thanksNoReward: (trader: string, item: string) =>
    `${trader}이(가) "고맙습니다! ${item}이(가) 필요했는데 잘됐군요.`,
  nothingToGive: '그런데 당신에게 줄게 없는데.."라고 말합니다.',
  // command10.c:767-770 — 보상 있음 세 줄
  thanks: (trader: string, item: string) =>
    `${trader}가 "고맙습니다. 절 위해 ${item}를 찾아주시다니..`,
  repay: (reward: string) => `당신에게 ${reward}로 보답을 하고싶습니다."라고 말합니다.`,
  gives: (trader: string, reward: string) => `${trader}가 당신에게 ${reward}를 줍니다.`,
  // command10.c:753·:771
  observed: (actor: string, trader: string, item: string) =>
    `${actor}님이 ${trader}에게 ${item}를 교환합니다.`,
} as const
