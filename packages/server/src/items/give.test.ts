import { describe, it, expect } from 'vitest'
import { maxWeight, type ContainedObject, type ObjectInstance } from 'shared'
import { DM, SUB_DM } from '../combat/constants.js'
import { OWTLES } from '../world/hexFlags.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { flagsHex, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { carryState } from './carryState.js'
import { ONEWEV } from './flags.js'
import { makeObjectInstance } from './objectFixtures.testutil.js'
import { GIVE_TEXT, judgeGiveGold, judgeGiveObject, type GiveObjectInput } from './give.js'

/**
 * 줘 판정 표 테스트 — 오라클 `give`(command8.c:86-117)·`give_money`(command8.c:155-163)의 행마다 앞 게이트를
 * 통과하는 입력으로 그 행의 결과를 고정한다(스펙 §1.1.1·§1.1.2·§3.8).
 */

const PLAYER = DM - 1

/** 줄 물건 — 미착용·플래그 없음·임무 없음. */
function apple(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: 'obj-apple',
    name: '사과',
    keys: ['사과'],
    weight: 3,
    ...overrides,
  })
}

/** 내장 내용물 — 소유 필드가 없다. */
function content(overrides: Partial<ContainedObject> = {}): ContainedObject {
  const { _id, owner, slot, equipped, schemaVersion, objnum, ...props } = makeObjectInstance({
    name: '구슬',
    weight: 0,
  })
  void [_id, owner, slot, equipped, schemaVersion, objnum]
  return { ...props, ...overrides }
}

function recipient(inventory: readonly ObjectInstance[] = []): LiveCharacter {
  return { character: makeCharacter({ _id: 'char-2', name: '철수' }), inventory }
}

/** 받는 사람의 최대 소지량 — 기본 캐릭터 스탯으로 `maxWeight`를 그대로 구한다. */
const CAP = maxWeight(carryState(recipient(), NO_FLAGS).context)

/** 무게만 있는 미착용 짐 n개(각 weight). */
function loose(n: number, weight = 0): ObjectInstance[] {
  return Array.from({ length: n }, (_, i) => makeObjectInstance({ _id: `l${i}`, weight }))
}

function input(overrides: Partial<GiveObjectInput> = {}): GiveObjectInput {
  return {
    object: apple(),
    giverClass: PLAYER,
    recipientCarrier: { live: recipient(), flags: NO_FLAGS },
    ...overrides,
  }
}

describe('GIVE_TEXT — 원문 문구 표', () => {
  it('문구는 원문 그대로이고 끝 문장부호를 보존한다', () => {
    // command8.c:43
    expect(GIVE_TEXT.noRecipient).toBe('누구에게 주시려구요?')
    // command8.c:57
    expect(GIVE_TEXT.notCarried).toBe('당신은 그런것을 갖고 있지 않습니다.')
    // command8.c:72 (같은 문구: command8.c:82, command8.c:174)
    expect(GIVE_TEXT.noSuchPerson).toBe('그런 사람은 여기 없어요!')
    // command8.c:78
    expect(GIVE_TEXT.self).toBe('자신에게는 물건을 줄 수 없습니다.')
    // command8.c:87
    expect(GIVE_TEXT.quest).toBe('임무에 관련되는 물건은 타인에게 줄 수 없습니다.')
    // command8.c:92
    expect(GIVE_TEXT.event).toBe('이벤트 아이템은 타인에게 줄 수 없습니다.')
    // command8.c:100
    expect(GIVE_TEXT.contentsQuest).toBe(
      '임무에 관련되는 물건이 들어있으면 타인에게 줄 수 없습니다.',
    )
    // command8.c:104
    expect(GIVE_TEXT.contentsEvent).toBe('이벤트 아이템이 들어있으면 타인에게 줄 수 없습니다.')
    // command8.c:115 — `%S%j`(`"0"` 은/는)는 이름의 받침으로 고른다.
    expect(GIVE_TEXT.cannotCarry('철수')).toBe('철수는 더이상 가질 수 없습니다.')
    expect(GIVE_TEXT.cannotCarry('홍길동')).toBe('홍길동은 더이상 가질 수 없습니다.')
    // command8.c:157
    expect(GIVE_TEXT.negativeAmount).toBe('돈의 단위는 음수가 될수 없습니다.')
    // command8.c:161
    expect(GIVE_TEXT.insufficientGold).toBe('당신은 그만큼의 돈을 가지고 있지 않습니다.')
  })

  it('표 항목 수는 11개다(§1.1.1 1·3·5·6·8·9·10(2)·11행, §1.1.2 1·2행 — 3행은 noSuchPerson 공유)', () => {
    expect(Object.keys(GIVE_TEXT).length).toBe(11)
  })
})

describe('judgeGiveObject — 8행 임무 (command8.c:86-89)', () => {
  it('questnum이 있으면 quest', () => {
    expect(judgeGiveObject(input({ object: apple({ questnum: 3 }) }))).toEqual({ kind: 'quest' })
  })

  it('임무와 이벤트가 함께면 임무가 이긴다', () => {
    const object = apple({ questnum: 3, flags: flagsHex(ONEWEV) })
    expect(judgeGiveObject(input({ object }))).toEqual({ kind: 'quest' })
  })

  it('DM(12)은 통과하고 SUB_DM(11)은 거부된다', () => {
    const object = apple({ questnum: 3 })
    expect(judgeGiveObject(input({ object, giverClass: DM })).kind).toBe('give')
    expect(judgeGiveObject(input({ object, giverClass: SUB_DM }))).toEqual({ kind: 'quest' })
  })
})

describe('judgeGiveObject — 9행 이벤트 (command8.c:90-95)', () => {
  it('ONEWEV면 event', () => {
    const object = apple({ flags: flagsHex(ONEWEV) })
    expect(judgeGiveObject(input({ object }))).toEqual({ kind: 'event' })
  })

  it('이벤트와 무게 초과가 함께면 이벤트가 이긴다', () => {
    const object = apple({ flags: flagsHex(ONEWEV), weight: CAP + 1 })
    expect(judgeGiveObject(input({ object }))).toEqual({ kind: 'event' })
  })

  it('최상위 물건의 keys[2]가 "이벤트"면 통과한다(이벤트 열쇠 예외)', () => {
    const object = apple({ flags: flagsHex(ONEWEV), keys: ['상자', '열쇠', '이벤트'] })
    expect(judgeGiveObject(input({ object }))).toEqual({ kind: 'give', object })
  })

  it('keys[2]가 없거나 다르면 예외가 아니다', () => {
    const short = apple({ flags: flagsHex(ONEWEV), keys: ['이벤트'] })
    const other = apple({ flags: flagsHex(ONEWEV), keys: ['a', 'b', '이벤트상자'] })
    expect(judgeGiveObject(input({ object: short }))).toEqual({ kind: 'event' })
    expect(judgeGiveObject(input({ object: other }))).toEqual({ kind: 'event' })
  })

  it('DM(12)은 통과하고 SUB_DM(11)은 거부된다', () => {
    const object = apple({ flags: flagsHex(ONEWEV) })
    expect(judgeGiveObject(input({ object, giverClass: DM })).kind).toBe('give')
    expect(judgeGiveObject(input({ object, giverClass: SUB_DM }))).toEqual({ kind: 'event' })
  })
})

describe('judgeGiveObject — 10행 내용물 한 단계 (command8.c:97-108)', () => {
  it('임무 내용물이면 contents-quest', () => {
    const object = apple({ contains: [content({ questnum: 1 })] })
    expect(judgeGiveObject(input({ object }))).toEqual({ kind: 'contents-quest' })
  })

  it('이벤트 내용물이면 contents-event', () => {
    const object = apple({ contains: [content({ flags: flagsHex(ONEWEV) })] })
    expect(judgeGiveObject(input({ object }))).toEqual({ kind: 'contents-event' })
  })

  it('앞 항목이 이긴다 — 임무 내용물 뒤 이벤트 내용물이면 임무 문구', () => {
    const object = apple({
      contains: [content({ questnum: 1 }), content({ flags: flagsHex(ONEWEV) })],
    })
    expect(judgeGiveObject(input({ object }))).toEqual({ kind: 'contents-quest' })
  })

  it('앞 항목이 이긴다 — 이벤트 내용물 뒤 임무 내용물이면 이벤트 문구', () => {
    const object = apple({
      contains: [content({ flags: flagsHex(ONEWEV) }), content({ questnum: 1 })],
    })
    expect(judgeGiveObject(input({ object }))).toEqual({ kind: 'contents-event' })
  })

  it('같은 항목이 임무·이벤트를 함께 가지면 임무가 먼저다', () => {
    const object = apple({ contains: [content({ questnum: 1, flags: flagsHex(ONEWEV) })] })
    expect(judgeGiveObject(input({ object }))).toEqual({ kind: 'contents-quest' })
  })

  it('내용물의 keys[2]가 "이벤트"여도 예외 없이 거부한다', () => {
    const object = apple({
      contains: [content({ flags: flagsHex(ONEWEV), keys: ['상자', '열쇠', '이벤트'] })],
    })
    expect(judgeGiveObject(input({ object }))).toEqual({ kind: 'contents-event' })
  })

  it('이벤트 열쇠 예외로 최상위를 통과해도 같은 조건의 내용물은 거부한다', () => {
    const keyed = { flags: flagsHex(ONEWEV), keys: ['상자', '열쇠', '이벤트'] }
    const object = apple({ ...keyed, contains: [content(keyed)] })
    expect(judgeGiveObject(input({ object }))).toEqual({ kind: 'contents-event' })
  })

  it('손자 항목은 보지 않는다', () => {
    const grandchild = content({ questnum: 1 })
    const object = apple({ contains: [content({ contains: [grandchild] })] })
    expect(judgeGiveObject(input({ object })).kind).toBe('give')
  })

  it('DM(12)은 통과하고 SUB_DM(11)은 거부된다', () => {
    const object = apple({ contains: [content({ questnum: 1 })] })
    expect(judgeGiveObject(input({ object, giverClass: DM })).kind).toBe('give')
    expect(judgeGiveObject(input({ object, giverClass: SUB_DM }))).toEqual({
      kind: 'contents-quest',
    })
  })
})

describe('judgeGiveObject — 11행 받는 사람 소지 한도 (command8.c:110-117)', () => {
  function carrier(inventory: readonly ObjectInstance[]): GiveObjectInput['recipientCarrier'] {
    return { live: recipient(inventory), flags: NO_FLAGS }
  }

  it('무게 합이 maxWeight와 같으면 통과한다', () => {
    const object = apple({ weight: 3 })
    const recipientCarrier = carrier(loose(1, CAP - 3))
    expect(judgeGiveObject(input({ object, recipientCarrier }))).toEqual({ kind: 'give', object })
  })

  it('무게 합이 maxWeight + 1이면 too-heavy', () => {
    const object = apple({ weight: 4 })
    const recipientCarrier = carrier(loose(1, CAP - 3))
    expect(judgeGiveObject(input({ object, recipientCarrier }))).toEqual({ kind: 'too-heavy' })
  })

  it('개수 150이면 통과, 151이면 too-heavy', () => {
    expect(judgeGiveObject(input({ recipientCarrier: carrier(loose(150)) })).kind).toBe('give')
    expect(judgeGiveObject(input({ recipientCarrier: carrier(loose(151)) }))).toEqual({
      kind: 'too-heavy',
    })
  })

  it('최상위 OWTLES 물건도 자기 무게를 센다', () => {
    const object = apple({ weight: CAP + 1, flags: flagsHex(OWTLES) })
    expect(judgeGiveObject(input({ object }))).toEqual({ kind: 'too-heavy' })
  })

  it('물건 무게에 내용물 무게가 포함된다', () => {
    const object = apple({ weight: 1, contains: [content({ weight: CAP })] })
    expect(judgeGiveObject(input({ object }))).toEqual({ kind: 'too-heavy' })
  })

  it('DM도 소지 한도는 통과하지 못한다', () => {
    const object = apple({ weight: CAP + 1 })
    expect(judgeGiveObject(input({ object, giverClass: DM }))).toEqual({ kind: 'too-heavy' })
  })

  it('통과 결과의 object는 입력 참조 그대로다', () => {
    const object = apple()
    const outcome = judgeGiveObject(input({ object }))
    expect(outcome.kind === 'give' && outcome.object).toBe(object)
  })
})

describe('judgeGiveGold — give_money (command8.c:155-163) + 받는 쪽 가산 범위(D9)', () => {
  it('amount < 1이면 negative(1행)', () => {
    expect(judgeGiveGold({ gold: 100, amount: 0 })).toEqual({ kind: 'negative' })
  })

  it('amount = gold면 통과한다(소지금이 0이 된다)', () => {
    expect(judgeGiveGold({ gold: 100, amount: 100, recipientGold: 0 })).toEqual({
      kind: 'give',
      amount: 100,
    })
  })

  it('amount = gold + 1이면 insufficient(2행)', () => {
    expect(judgeGiveGold({ gold: 100, amount: 101, recipientGold: 0 })).toEqual({
      kind: 'insufficient',
    })
  })

  it('소지금 0이면 1냥도 insufficient', () => {
    expect(judgeGiveGold({ gold: 0, amount: 1, recipientGold: 0 })).toEqual({
      kind: 'insufficient',
    })
  })

  it('받는 사람이 정해지기 전(recipientGold 생략)에는 2행까지만 본다', () => {
    expect(judgeGiveGold({ gold: 100, amount: 50 })).toEqual({ kind: 'give', amount: 50 })
    expect(judgeGiveGold({ gold: 100, amount: 101 })).toEqual({ kind: 'insufficient' })
  })

  it('받는 쪽 가산이 MAX_SAFE_INTEGER와 같으면 통과, 넘으면 overflow', () => {
    const near = Number.MAX_SAFE_INTEGER - 10
    expect(judgeGiveGold({ gold: 10, amount: 10, recipientGold: near })).toEqual({
      kind: 'give',
      amount: 10,
    })
    expect(judgeGiveGold({ gold: 11, amount: 11, recipientGold: near })).toEqual({
      kind: 'overflow',
    })
  })

  it('소지금 부족이 가산 범위보다 먼저다', () => {
    const outcome = judgeGiveGold({ gold: 5, amount: 6, recipientGold: Number.MAX_SAFE_INTEGER })
    expect(outcome).toEqual({ kind: 'insufficient' })
  })
})
