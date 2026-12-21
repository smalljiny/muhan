import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SPELL_NO, type ClientCommand, type ObjectInstance } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { ONEWEV, ONOBUN } from '../../items/flags.js'
import { INCINERATE_TEXT } from '../../items/incinerate.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { OINVIS, PDINVI, PINVIS } from '../../world/hexFlags.js'
import { flagsHex } from '../../world/roomFixtures.testutil.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { normalizeHandlerEvents } from '../router.js'
import { createIncinerateHandler } from './incinerate.js'
import { setupIncinerate, type IncinerateSetupOptions } from './incinerate.testutil.js'
import { ACTOR, ACTOR_ID, NOW, OBSERVER_ID, SEER_ID, receivedBy } from './itemHandler.testutil.js'

/**
 * item:incinerate 핸들러 — 스펙 §3.3 단계 0~9. 게이트 순서·행운 식·보상 산술은 `items/incinerate.test.ts`가 고정한다.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

const APPLE_ID = '650000000000000000000aaa'
const PEAR_ID = '650000000000000000000aab'
const HIDDEN = { hidden: { until: NOW + 1000 } }
const ACTOR_NAME = '무한도사'

function apple(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({ _id: APPLE_ID, name: '사과', keys: ['사과'], ...overrides })
}

function pear(): ObjectInstance {
  return makeObjectInstance({ _id: PEAR_ID, name: '사과', keys: ['사과'], adjustment: 1 })
}

const BURN: ClientCommand = { type: 'item:incinerate', target: '사과', id: 'b1' }

function setup(options: IncinerateSetupOptions = {}) {
  const h = setupIncinerate({ inventory: [apple()], ...options })
  const handler = createIncinerateHandler(h.deps)
  const fire = (command: ClientCommand = BURN) => normalizeHandlerEvents(handler(command, ACTOR))
  return { ...h, fire }
}

function run(command: ClientCommand = BURN, options: IncinerateSetupOptions = {}) {
  const h = setup(options)
  return { ...h, events: h.fire(command) }
}

function rejected(message: string, correlationId = 'b1') {
  return [{ type: 'error', code: 'rule_rejected', message, correlationId }]
}

/** 거부 경로의 부작용 0 — register·마킹·방 전송·굴림 모두 없음(은신 해제 제외). */
function expectNoSideEffects(h: ReturnType<typeof setup>): void {
  expect(h.register).not.toHaveBeenCalled()
  expect(h.markCharacterDirty).not.toHaveBeenCalled()
  expect(h.markObjectDeleted).not.toHaveBeenCalled()
  expect(h.sendToRoom).not.toHaveBeenCalled()
  expect(h.rng).not.toHaveBeenCalled()
}

beforeEach(() => {
  vi.mocked(composeCharacterFlags).mockClear()
})

describe('createIncinerateHandler — 성공', () => {
  it('본인에게 [inventory:removed, item:incinerated, character:stats] 순서로 돌려준다', () => {
    const h = run()

    const character = h.registry.get(ACTOR_ID)?.character
    expect(character).toBeDefined()
    if (character === undefined) return
    expect(h.events).toEqual([
      { type: 'inventory:removed', ids: [APPLE_ID] },
      { type: 'item:incinerated', itemName: '사과', jackpot: false },
      characterStatsEvent(character, NOW),
    ])
  })

  it('소지품에서 빼고 금화 +4·경험치 +1을 라이브에 반영한다', () => {
    const h = run()

    const live = h.registry.get(ACTOR_ID)
    expect(live?.inventory).toEqual([])
    expect(live?.character.gold).toBe(104)
    expect(live?.character.experience).toBe(51)
  })

  it('register → markCharacterDirty → markObjectDeleted 순서로 한 번씩 반영한다', () => {
    const h = run()

    expect(h.calls).toEqual([
      `register:${ACTOR_ID}`,
      `character:${ACTOR_ID}`,
      `objectDeleted:${APPLE_ID}`,
    ])
    expect(h.markCharacterDirty).toHaveBeenCalledWith(
      ACTOR_ID,
      expect.objectContaining({ gold: 104, experience: 51 }),
    )
  })

  it('관찰자는 item:incinerateObserved를 받고 본인은 받지 않는다', () => {
    const h = run()

    const observed = {
      type: 'item:incinerateObserved',
      actor: { characterId: ACTOR_ID, name: ACTOR_NAME },
      itemName: '사과',
      jackpot: false,
    }
    expect(receivedBy(h.sendToRoom, OBSERVER_ID)).toEqual([observed])
    expect(receivedBy(h.sendToRoom, SEER_ID)).toEqual([observed])
    expect(receivedBy(h.sendToRoom, ACTOR_ID)).toEqual([])
  })

  it('투명한 행위자를 못 보는 관찰자는 건너뛰고 감지 관찰자는 받는다', () => {
    const h = run(BURN, {
      actorFlags: { [ACTOR_ID]: flagsHex(PINVIS), [SEER_ID]: flagsHex(PDINVI) },
    })

    expect(receivedBy(h.sendToRoom, OBSERVER_ID)).toEqual([])
    expect(receivedBy(h.sendToRoom, SEER_ID).map((e) => e.type)).toEqual([
      'item:incinerateObserved',
    ])
  })

  it('명령 하나에 composeCharacterFlags를 1회만 부른다', () => {
    run()

    expect(composeCharacterFlags).toHaveBeenCalledTimes(1)
  })

  it('임무 물건이 든 컨테이너도 태우고 툼스톤은 최상위 _id 한 건이다', () => {
    const { _id, owner, slot, equipped, schemaVersion, objnum, ...props } = apple()
    void [_id, owner, slot, equipped, schemaVersion, objnum]
    const bag = apple({ contains: [{ ...props, name: '열쇠', questnum: 3, shotscur: 1 }] })
    const h = run(BURN, { inventory: [bag] })

    expect(h.events[0]).toEqual({ type: 'inventory:removed', ids: [APPLE_ID] })
    expect(h.markObjectDeleted.mock.calls).toEqual([[APPLE_ID]])
  })
})

describe('createIncinerateHandler — 행운(command2.c:1745)', () => {
  it('주입 굴림·벽시계로 행운이면 본인·관찰자 jackpot이 참이고 금화 +100004·경험치 +11이다', () => {
    const h = run(BURN, { wallClockSec: 8, rng: () => 1 })

    expect(h.rng).toHaveBeenCalledTimes(1)
    expect(h.rng).toHaveBeenCalledWith(1, 100)
    expect(h.wallClockSec).toHaveBeenCalledTimes(1)
    expect(h.events[1]).toEqual({ type: 'item:incinerated', itemName: '사과', jackpot: true })
    expect(receivedBy(h.sendToRoom, OBSERVER_ID)).toMatchObject([{ jackpot: true }])
    const live = h.registry.get(ACTOR_ID)
    expect(live?.character.gold).toBe(100 + 100004)
    expect(live?.character.experience).toBe(50 + 11)
    expect(h.events[2]).toMatchObject({ gold: 100104, experience: 61 })
  })

  it('행운이 아니면 굴림은 1회이고 jackpot은 거짓이다', () => {
    const h = run(BURN, { wallClockSec: 158, rng: () => 100 })

    expect(h.rng).toHaveBeenCalledTimes(1)
    expect(h.events[1]).toEqual({ type: 'item:incinerated', itemName: '사과', jackpot: false })
  })

  it('실패 경로에서는 굴리지 않고 벽시계도 읽지 않는다', () => {
    const h = run(BURN, { inventory: [apple({ flags: flagsHex(ONOBUN) })] })

    expect(h.events).toEqual(rejected(INCINERATE_TEXT.noBurn))
    expect(h.rng).not.toHaveBeenCalled()
    expect(h.wallClockSec).not.toHaveBeenCalled()
  })
})

describe('createIncinerateHandler — 대기(command2.c:1707·:1751)', () => {
  it('성공 직후 같은 틱은 "2초동안 기다리세요.", +1틱은 "1초만 기다리세요.", +2틱은 통과한다', () => {
    const h = setup({ inventory: [apple(), pear()] })

    expect(h.fire()[0]?.type).toBe('inventory:removed')
    expect(h.fire()).toEqual(rejected('2초동안 기다리세요.'))
    h.setNow(NOW + 1)
    expect(h.fire()).toEqual(rejected('1초만 기다리세요.'))
    h.setNow(NOW + 2)
    expect(h.fire()[0]).toEqual({ type: 'inventory:removed', ids: [PEAR_ID] })
  })

  it('대기 거부는 부작용이 없다', () => {
    const h = setup({ inventory: [apple(), pear()] })
    h.fire()
    vi.clearAllMocks()

    expect(h.fire()).toEqual(rejected('2초동안 기다리세요.'))
    expectNoSideEffects(h)
    expect(h.deps.releaseStealth).not.toHaveBeenCalled()
  })

  it.each([
    ['물건 없음', { ...BURN, target: '방패' }, [apple()], INCINERATE_TEXT.notCarried],
    ['ONOBUN', BURN, [apple({ flags: flagsHex(ONOBUN) })], INCINERATE_TEXT.noBurn],
  ])('거부된 시도(%s)는 대기를 기록하지 않는다', (_label, command, inventory, message) => {
    const h = setup({ inventory })

    expect(h.fire(command)).toEqual(rejected(message))
    expect(h.deps.cooldowns.remaining(ACTOR_ID, NOW)).toBe(0)
    expect(h.fire(command)).toEqual(rejected(message))
  })
})

describe('createIncinerateHandler — 은신 해제(command2.c:1714)', () => {
  it('대기 거부면 은신을 유지한다', () => {
    const h = setup({ character: HIDDEN })
    h.deps.cooldowns.consume(ACTOR_ID, NOW, 2)

    expect(h.fire()).toEqual(rejected('2초동안 기다리세요.'))
    expect(h.deps.releaseStealth).not.toHaveBeenCalled()
    expect(h.registry.get(ACTOR_ID)?.character.hidden).toEqual(HIDDEN.hidden)
  })

  it('물건이 없어도 은신을 풀고 거부한다', () => {
    const h = run({ ...BURN, target: '방패' }, { character: HIDDEN })

    expect(h.events).toEqual(rejected(INCINERATE_TEXT.notCarried))
    expect(h.deps.releaseStealth).toHaveBeenCalledWith(ACTOR_ID)
    expect(h.registry.get(ACTOR_ID)?.character.hidden).toBeNull()
    expectNoSideEffects(h)
  })

  it('성공하면 해제된 엔트리로 등록해 은신이 되살아나지 않는다', () => {
    const h = run(BURN, { character: HIDDEN })

    expect(h.registry.get(ACTOR_ID)?.character.hidden).toBeNull()
    expect(h.markCharacterDirty).toHaveBeenCalledWith(
      ACTOR_ID,
      expect.objectContaining({ hidden: null }),
    )
  })
})

describe('createIncinerateHandler — 지목(command2.c:1717-1723)', () => {
  it('착용품만 이름이 맞으면 "당신은 그런것을 갖고 있지 않습니다."', () => {
    const h = run(BURN, { inventory: [apple({ equipped: true, slot: 0 })] })

    expect(h.events).toEqual(rejected(INCINERATE_TEXT.notCarried))
    expectNoSideEffects(h)
  })

  it('OINVIS 물건은 PDINVI가 없으면 못 찾는다', () => {
    const h = run(BURN, { inventory: [apple({ flags: flagsHex(OINVIS) })] })

    expect(h.events).toEqual(rejected(INCINERATE_TEXT.notCarried))
    expectNoSideEffects(h)
  })

  it('OINVIS 물건도 PDINVI가 있으면 태운다', () => {
    const h = run(BURN, {
      inventory: [apple({ flags: flagsHex(OINVIS) })],
      character: { buffs: { [String(SPELL_NO.SDINVI)]: { until: NOW + 100 } } },
    })

    expect(h.events[0]).toEqual({ type: 'inventory:removed', ids: [APPLE_ID] })
  })

  it('서수 2는 두 번째 물건을 태우고 첫 번째는 참조 그대로 남긴다', () => {
    const first = apple()
    const h = run({ ...BURN, ordinal: 2 }, { inventory: [first, pear()] })

    expect(h.events[0]).toEqual({ type: 'inventory:removed', ids: [PEAR_ID] })
    expect(h.registry.get(ACTOR_ID)?.inventory[0]).toBe(first)
  })
})

describe('createIncinerateHandler — 판정 거부(command2.c:1724-1736)', () => {
  it.each([
    ['ONOBUN', apple({ flags: flagsHex(ONOBUN) }), INCINERATE_TEXT.noBurn],
    ['임무 물건', apple({ questnum: 3, shotscur: 1 }), INCINERATE_TEXT.quest],
    ['이벤트 물건', apple({ flags: flagsHex(ONEWEV), shotscur: 1 }), INCINERATE_TEXT.event],
  ])('%s는 원문 error 1건이고 부작용이 없다', (_label, object, message) => {
    const h = run(BURN, { inventory: [object] })

    expect(h.events).toEqual(rejected(message))
    expect(h.registry.get(ACTOR_ID)?.inventory[0]).toBe(object)
    expectNoSideEffects(h)
  })

  it('id가 없으면 correlationId 없이 거부한다', () => {
    const h = run({ type: 'item:incinerate', target: '방패' })

    expect(h.events).toEqual([
      { type: 'error', code: 'rule_rejected', message: INCINERATE_TEXT.notCarried },
    ])
  })
})

describe('createIncinerateHandler — 조립 오류', () => {
  it('행위자가 라이브에 없으면 error{internal}이다', () => {
    const h = run(BURN, { registered: false })

    expect(h.events).toMatchObject([{ type: 'error', code: 'internal', correlationId: 'b1' }])
    expectNoSideEffects(h)
  })

  it('관찰자 전송이 던져도 본인 응답은 돌아온다', () => {
    const h = setup()
    h.sendToRoom.mockImplementation(() => {
      throw new Error('boom')
    })

    expect(h.fire().map((e) => e.type)).toEqual([
      'inventory:removed',
      'item:incinerated',
      'character:stats',
    ])
    expect(h.deps.logger.error).toHaveBeenCalled()
  })

  it('다른 명령이면 undefined를 돌려준다', () => {
    const h = setupIncinerate()

    expect(
      createIncinerateHandler(h.deps)({ type: 'item:drop', target: '사과' }, ACTOR),
    ).toBeUndefined()
  })
})
