import fc from 'fast-check'

/**
 * 우편과 메모의 동시성 property 테스트가 함께 쓰는 준비 — 생성기, 늘 도는 경계, 양보하는 저장소.
 * 둘 다 받는 사람당 20건, 보낸이별 5건을 본다. 상한은 제품 상수를 쓰지 않고 숫자로 적어 상수가
 * 바뀌면 드러난다. 편지·메모의 모양과 판정·단언은 각 테스트에 있다.
 */

export const RECIPIENTS = ['c-kim', 'c-lee'] as const
export const SENDERS = ['s0', 's1', 's2', 's3', 's4', 's5', 's6', 's7'] as const

export interface Send {
  readonly to: string
  readonly from: string
}

/** 시작 상태의 보낸이 목록 — 보낸이마다 0~5건, 합쳐서 20건까지만 넣는다. */
export const seedArb = fc
  .array(fc.integer({ min: 0, max: 5 }), {
    minLength: SENDERS.length,
    maxLength: SENDERS.length,
  })
  .map((perSender) =>
    perSender.flatMap((n, i) => Array.from({ length: n }, () => SENDERS[i]!)).slice(0, 20),
  )

export const sendsArb: fc.Arbitrary<Send[]> = fc.array(
  fc.record({ to: fc.constantFrom(...RECIPIENTS), from: fc.constantFrom(...SENDERS) }),
  { minLength: 2, maxLength: 30 },
)

/** 저장소 호출마다 돌아가며 쓰는 양보 횟수. */
export const delaysArb = fc.array(fc.integer({ min: 1, max: 6 }), { minLength: 1, maxLength: 12 })

/** 난수와 무관하게 늘 도는 경계 — 19건에 두 보낸이, 4건을 보낸 사람이 두 건. */
const FULL_BUT_ONE = SENDERS.slice(0, 4)
  .flatMap((s) => Array.from({ length: 5 }, () => s))
  .slice(1)
export const INBOX_CAP_EXAMPLES: [string[], Send[], number[]][] = [
  [
    FULL_BUT_ONE,
    [
      { to: 'c-kim', from: 's6' },
      { to: 'c-kim', from: 's7' },
    ],
    [1],
  ],
  [
    ['s0', 's0', 's0', 's0'],
    [
      { to: 'c-kim', from: 's0' },
      { to: 'c-kim', from: 's0' },
    ],
    [1],
  ],
]

interface InboxItem {
  readonly recipientId: string
  readonly senderId: string
}

/** 개수를 센 뒤와 저장하기 전에 양보하는 메모리 저장소의 공통 부분. `items`에 직접 넣는다. */
export function yieldingInbox<T extends InboxItem>(items: T[], delays: readonly number[]) {
  let calls = 0
  const pause = async (): Promise<void> => {
    const turns = delays[calls % delays.length] ?? 1
    calls += 1
    for (let i = 0; i < turns; i += 1) await Promise.resolve()
  }
  const countWhere = async (match: (item: T) => boolean): Promise<number> => {
    const count = items.filter(match).length
    await pause()
    return count
  }
  return {
    findActiveByName: async (name: string) => {
      await pause()
      return { _id: name, name }
    },
    insert: async (item: T): Promise<void> => {
      await pause()
      items.push(item)
    },
    countForRecipient: (to: string) => countWhere((item) => item.recipientId === to),
    countFromSender: (to: string, from: string) =>
      countWhere((item) => item.recipientId === to && item.senderId === from),
  }
}
