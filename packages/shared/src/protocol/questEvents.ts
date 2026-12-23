import { z } from 'zod'

/**
 * 임무 완료와 "이미 완료했다"는 안내의 이벤트 와이어와 원문 문구(quest-completion-rewards 스펙 §3.5·D11,
 * monster-kill-quests 스펙 §3.5). 상태 이벤트라 correlationId를 받지 않는다(strict). 본인에게만 보내고 관찰자에게는 알리지 않는다.
 *
 * 완료 갈래마다 원문이 달라 `source`로 가른다. 서버는 값만 보내고 문구는 클라이언트가 `QUEST_TEXT`로 그린다.
 */

// 단일 줍기·`모두` 줍기·교환 보상·대화 주기·몬스터 처치
const questSourceSchema = z.enum(['get', 'getAll', 'trade', 'talk', 'kill'])
type QuestSource = z.infer<typeof questSourceSchema>

export const questCompletedEventSchema = z.strictObject({
  type: z.literal('quest:completed'),
  source: questSourceSchema,
  experience: z.int().min(0),
})

/** 이미 완료한 임무의 몬스터를 처치했을 때의 안내(monster-kill-quests 스펙 §3.5). 본인에게만 보낸다. */
const questAlreadyCompletedEventSchema = z.strictObject({
  type: z.literal('quest:alreadyCompleted'),
})

/** serverEventSchema에 펼치는 묶음. 튜플이라 판별 유니온의 타입 추론이 유지된다. */
export const QUEST_EVENT_SCHEMAS = [
  questCompletedEventSchema,
  questAlreadyCompletedEventSchema,
] as const

type QuestText = Readonly<Record<QuestSource, (experience: number) => readonly string[]>> & {
  readonly alreadyCompleted: string
}

/** 갈래별 완료 문장과 이미 완료한 임무의 안내. 원문의 오타·띄어쓰기를 고치지 않는다(D10). */
export const QUEST_TEXT: QuestText = {
  get: (experience) => [
    '임무를 완수하였습니다. 버리지 마십시요!.', // command2.c:796
    '버리면 다시는 주울 수가 없습니다.', // command2.c:797
    `당신은 경험치 ${experience}를 받았습니다.`, // command2.c:800
  ],
  getAll: (experience) => [
    '임무를 완수하였습니다! 버리지 마십시요!.', // command2.c:972
    '버리면 다시 주울 수 없습니다.', // command2.c:973
    `당신은 경험치 ${experience} 을 받았습니다.`, // command2.c:977
  ],
  trade: (experience) => [
    '임무를 완수했습니다! 버리지 마십시요!', // command10.c:778
    '당신은 버리면 그걸 다시 주울 수 없습니다.', // command10.c:779
    `당신은 경험치 ${experience} 를 얻었습니다.`, // command10.c:782
  ],
  talk: (experience) => [
    '임무 달성!  그것을 버리지 마십시요.', // command8.c:995 — `!` 뒤 공백 둘
    `당신은 경험치 ${experience}를 얻었습니다.`, // command8.c:998
  ],
  kill: (experience) => [
    '축하합니다. 당신은 임무를 달성하였습니다.', // creature.c:600
    `당신은 경험치 ${experience}를 얻었습니다.`, // creature.c:603
  ],
  alreadyCompleted: '당신은 이미 임무를 달성하여 경험치를 받을 자격이 없습니다.', // creature.c:607
}
