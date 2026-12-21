import { describe, it, expect, vi } from 'vitest'
import type { ClientCommand, CreatureInstance } from 'shared'
import { distributeCreatureDeath } from '../../combat/deathDistribution.js'
import { createDamageLedger } from '../../combat/enmity.js'
import { GIVE_TEXT } from '../../items/give.js'
import { PDINVI, PINVIS } from '../../world/hexFlags.js'
import { flagsHex, makeCreature } from '../../world/roomFixtures.testutil.js'
import { resolveRoomCreature } from '../../world/roomTargetResolvers.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { normalizeHandlerEvents } from '../router.js'
import { createGiveGoldHandler } from './giveGold.js'
import {
  GIVER_NAME,
  RECIPIENT_ID,
  RECIPIENT_NAME,
  sentTo,
  setupGive,
  type GiveSetupOptions,
} from './give.testutil.js'
import { ACTOR, ACTOR_ID, NOW, OBSERVER_ID, SEER_ID, receivedBy } from './itemHandler.testutil.js'

/**
 * item:giveGold 핸들러 — 스펙 §3.3 금화 표 단계 0~7, D5(받는 쪽 해석)·D6(은신 유지)·D8(마킹 순서)·D9(가산
 * 범위)·D10(몬스터 라이브 금화). 판정 게이트 자체는 `items/give.test.ts`가 고정한다.
 */

const HIDDEN = { hidden: { until: NOW + 1000 } }
const ORC = '오크'

const GIVE_GOLD: ClientCommand = {
  type: 'item:giveGold',
  amount: 30,
  recipient: RECIPIENT_NAME,
  id: 'gg1',
}

interface GoldRunOptions extends GiveSetupOptions {
  /** 같은 방 몬스터 — 실 몬스터 리졸버(`resolveRoomCreature`)로 찾는다. */
  readonly creatures?: readonly CreatureInstance[]
}

function run(command: ClientCommand = GIVE_GOLD, options: GoldRunOptions = {}) {
  const h = setupGive({ recipient: { gold: 10 }, ...options })
  h.room.creatures.push(...(options.creatures ?? []))
  const creatureResolver = vi.fn(resolveRoomCreature)
  const deps = { ...h.deps, resolveRoomCreature: creatureResolver }
  const events = normalizeHandlerEvents(createGiveGoldHandler(deps)(command, ACTOR))
  return { ...h, creatureResolver, events }
}

function rejected(message: string, correlationId = 'gg1') {
  return [{ type: 'error', code: 'rule_rejected', message, correlationId }]
}

const goldOf = (h: ReturnType<typeof run>, id: string): number | undefined =>
  h.registry.get(id)?.character.gold

/** 거부 경로의 부작용 0 — register·마킹·개별 전송·방 전송 모두 없음. */
function expectNoSideEffects(h: ReturnType<typeof run>): void {
  expect(h.register).not.toHaveBeenCalled()
  expect(h.marks).toEqual([])
  expect(h.sendToCharacter).not.toHaveBeenCalled()
  expect(h.sendToRoom).not.toHaveBeenCalled()
}

describe('createGiveGoldHandler — 사람에게', () => {
  it('본인에게 [item:given, character:stats]를 돌려주고 두 금화를 옮긴다', () => {
    const h = run()

    expect(h.events).toEqual([
      {
        type: 'item:given',
        recipientName: RECIPIENT_NAME,
        recipientKind: 'player',
        itemName: null,
        amount: 30,
      },
      characterStatsEvent({ ...h.registry.get(ACTOR_ID)!.character }, NOW),
    ])
    expect(goldOf(h, ACTOR_ID)).toBe(70)
    expect(goldOf(h, RECIPIENT_ID)).toBe(40)
  })

  it('받는 사람은 item:received → character:stats를 받는다', () => {
    const h = run()

    expect(sentTo(h.sendToCharacter, RECIPIENT_ID)).toEqual([
      { type: 'item:received', giverName: GIVER_NAME, itemName: null, amount: 30 },
      characterStatsEvent(h.registry.get(RECIPIENT_ID)!.character, NOW),
    ])
  })

  it('두 register 뒤 markCharacterDirty(받는 사람) → markCharacterDirtyRelocating(주는 사람)', () => {
    const h = run()

    expect(h.calls).toEqual([`register:${ACTOR_ID}`, `register:${RECIPIENT_ID}`])
    expect(h.marks).toEqual([
      ['character', RECIPIENT_ID],
      ['characterRelocating', ACTOR_ID],
    ])
  })

  it('소지금 전부(amount = gold)를 줄 수 있다', () => {
    const h = run({ ...GIVE_GOLD, amount: 100 })

    expect(h.events[0]?.type).toBe('item:given')
    expect(goldOf(h, ACTOR_ID)).toBe(0)
    expect(goldOf(h, RECIPIENT_ID)).toBe(110)
  })

  it('관찰자는 item:giveObserved를 받고 두 당사자는 받지 않는다', () => {
    const h = run()

    const observed = {
      type: 'item:giveObserved',
      giverName: GIVER_NAME,
      recipientName: RECIPIENT_NAME,
      recipientKind: 'player',
      itemName: null,
      amount: 30,
    }
    expect(receivedBy(h.sendToRoom, OBSERVER_ID)).toEqual([observed])
    expect(receivedBy(h.sendToRoom, ACTOR_ID)).toEqual([])
    expect(receivedBy(h.sendToRoom, RECIPIENT_ID)).toEqual([])
  })

  it('투명한 주는 사람을 받는 사람이 못 보면 giverName이 null이다', () => {
    const h = run(GIVE_GOLD, { actorFlags: { [ACTOR_ID]: flagsHex(PINVIS) } })

    expect(sentTo(h.sendToCharacter, RECIPIENT_ID)[0]).toEqual({
      type: 'item:received',
      giverName: null,
      itemName: null,
      amount: 30,
    })
  })

  it('투명한 받는 사람을 못 보는 관찰자는 건너뛰고 감지 관찰자는 받는다(subjectIds)', () => {
    const h = run(GIVE_GOLD, {
      actorFlags: { [RECIPIENT_ID]: flagsHex(PINVIS), [SEER_ID]: flagsHex(PDINVI) },
      resolveRoomPlayer: () => RECIPIENT_ID,
    })

    expect(receivedBy(h.sendToRoom, OBSERVER_ID)).toEqual([])
    expect(receivedBy(h.sendToRoom, SEER_ID).map((e) => e.type)).toEqual(['item:giveObserved'])
  })

  it('받는 사람이 있으면 몬스터를 찾지 않는다', () => {
    const h = run(GIVE_GOLD, { creatures: [makeCreature('mon-1', RECIPIENT_NAME)] })

    expect(h.creatureResolver).not.toHaveBeenCalled()
    expect(goldOf(h, RECIPIENT_ID)).toBe(40)
  })
})

describe('createGiveGoldHandler — 몬스터에게', () => {
  const toOrc: ClientCommand = { ...GIVE_GOLD, recipient: ORC }

  it('같은 방 사람이 없으면 같은 질의·서수로 몬스터를 찾아 라이브 gold에 in-place로 더한다', () => {
    const orc = makeCreature('mon-1', ORC, { gold: 5 })
    const second = makeCreature('mon-2', ORC, { gold: 7 })
    const h = run({ ...toOrc, recipientOrdinal: 2 }, { creatures: [orc, second] })

    expect(h.creatureResolver).toHaveBeenCalledWith(h.room, ORC, expect.any(String), 2)
    expect(second.gold).toBe(37)
    expect(orc.gold).toBe(5)
    expect(h.room.creatures[1]).toBe(second)
    expect(goldOf(h, ACTOR_ID)).toBe(70)
  })

  it('본인에게 [item:given(creature), character:stats], 관찰자 item:giveObserved, 개별 전송 없음', () => {
    const h = run(toOrc, { creatures: [makeCreature('mon-1', ORC)] })

    expect(h.events).toEqual([
      {
        type: 'item:given',
        recipientName: ORC,
        recipientKind: 'creature',
        itemName: null,
        amount: 30,
      },
      characterStatsEvent(h.registry.get(ACTOR_ID)!.character, NOW),
    ])
    expect(h.sendToCharacter).not.toHaveBeenCalled()
    expect(receivedBy(h.sendToRoom, OBSERVER_ID)).toEqual([
      {
        type: 'item:giveObserved',
        giverName: GIVER_NAME,
        recipientName: ORC,
        recipientKind: 'creature',
        itemName: null,
        amount: 30,
      },
    ])
  })

  it('주는 사람 register → markCharacterDirtyRelocating(주는 사람) 1회만 한다', () => {
    const h = run(toOrc, { creatures: [makeCreature('mon-1', ORC)] })

    expect(h.calls).toEqual([`register:${ACTOR_ID}`])
    expect(h.marks).toEqual([['characterRelocating', ACTOR_ID]])
  })

  it('자기 자신을 지목했고 같은 이름 몬스터가 있으면 몬스터가 받는다', () => {
    const twin = makeCreature('mon-1', GIVER_NAME, { gold: 1 })
    const h = run({ ...GIVE_GOLD, recipient: GIVER_NAME }, { creatures: [twin] })

    expect(twin.gold).toBe(31)
    expect(goldOf(h, ACTOR_ID)).toBe(70)
    expect(h.events[0]).toMatchObject({ recipientName: GIVER_NAME, recipientKind: 'creature' })
  })

  it('준 금화가 그 몬스터 처치 드롭 금액(deathDistribution 기존 경로)에 반영된다', () => {
    const orc = makeCreature('mon-1', ORC, { gold: 5 })
    const h = run(toOrc, { creatures: [orc] })

    const { drops } = distributeCreatureDeath(
      h.room.creatures[0]!,
      h.room,
      createDamageLedger(),
      {},
    )

    expect(drops).toHaveLength(1)
    expect(drops[0]).toMatchObject({ name: '35냥', value: 35 })
  })
})

describe('createGiveGoldHandler — 거부', () => {
  it('amount > gold → 소지금 부족 문구이고 받는 쪽을 찾지 않는다', () => {
    const h = run({ ...GIVE_GOLD, amount: 101 })

    expect(h.events).toEqual(rejected(GIVE_TEXT.insufficientGold))
    expect(h.resolveRoomPlayer).not.toHaveBeenCalled()
    expect(h.creatureResolver).not.toHaveBeenCalled()
    expectNoSideEffects(h)
  })

  it('사람도 몬스터도 없으면 "그런 사람은 여기 없어요!"', () => {
    const h = run({ ...GIVE_GOLD, recipient: '영희' })

    expect(h.events).toEqual(rejected(GIVE_TEXT.noSuchPerson))
    expect(h.creatureResolver).toHaveBeenCalledTimes(1)
    expectNoSideEffects(h)
  })

  it('자기 자신이고 같은 이름 몬스터가 없으면 "그런 사람은 여기 없어요!"', () => {
    const h = run({ ...GIVE_GOLD, recipient: GIVER_NAME })

    expect(h.events).toEqual(rejected(GIVE_TEXT.noSuchPerson))
    expect(goldOf(h, ACTOR_ID)).toBe(100)
    expectNoSideEffects(h)
  })

  it('받는 사람 가산이 범위 밖이면 한도 문구이고 상태가 그대로다', () => {
    const h = run(GIVE_GOLD, { recipient: { gold: Number.MAX_SAFE_INTEGER } })

    expect(h.events).toEqual(rejected(GIVE_TEXT.cannotCarry(RECIPIENT_NAME)))
    expect(goldOf(h, ACTOR_ID)).toBe(100)
    expect(goldOf(h, RECIPIENT_ID)).toBe(Number.MAX_SAFE_INTEGER)
    expectNoSideEffects(h)
  })

  it('몬스터 가산이 범위 밖이면 몬스터 이름 한도 문구이고 gold가 그대로다', () => {
    const orc = makeCreature('mon-1', ORC, { gold: Number.MAX_SAFE_INTEGER - 10 })
    const h = run({ ...GIVE_GOLD, recipient: ORC }, { creatures: [orc] })

    expect(h.events).toEqual(rejected(GIVE_TEXT.cannotCarry(ORC)))
    expect(orc.gold).toBe(Number.MAX_SAFE_INTEGER - 10)
    expectNoSideEffects(h)
  })

  it('id가 없으면 correlationId 없이 거부한다', () => {
    const h = run({ type: 'item:giveGold', amount: 101, recipient: RECIPIENT_NAME })

    expect(h.events).toEqual([
      { type: 'error', code: 'rule_rejected', message: GIVE_TEXT.insufficientGold },
    ])
  })
})

describe('createGiveGoldHandler — 은신 유지(D6)', () => {
  const cases: ReadonlyArray<readonly [string, ClientCommand, GoldRunOptions]> = [
    ['사람에게 성공', GIVE_GOLD, {}],
    ['몬스터에게 성공', { ...GIVE_GOLD, recipient: ORC }, { creatures: [makeCreature('m', ORC)] }],
    ['소지금 부족', { ...GIVE_GOLD, amount: 101 }, {}],
    ['받는 쪽 없음', { ...GIVE_GOLD, recipient: '영희' }, {}],
    ['가산 범위 밖', GIVE_GOLD, { recipient: { gold: Number.MAX_SAFE_INTEGER } }],
  ]

  it.each(cases)('%s — 은신을 풀지 않는다', (_label, command, options) => {
    const h = run(command, { character: HIDDEN, ...options })

    expect(h.deps.releaseStealth).not.toHaveBeenCalled()
    expect(h.registry.get(ACTOR_ID)?.character.hidden).toEqual(HIDDEN.hidden)
  })
})

describe('createGiveGoldHandler — 조립 오류', () => {
  it('받는 사람 라이브 엔트리가 없으면 error{internal}이고 아무것도 바꾸지 않는다', () => {
    const h = run(GIVE_GOLD, { resolveRoomPlayer: () => 'char-ghost' })

    expect(h.events).toMatchObject([{ type: 'error', code: 'internal', correlationId: 'gg1' }])
    expectNoSideEffects(h)
  })

  it('행위자가 라이브에 없으면 error{internal}이다', () => {
    const h = run(GIVE_GOLD, { registered: false })

    expect(h.events).toMatchObject([{ type: 'error', code: 'internal' }])
  })

  it('다른 명령이면 undefined를 돌려준다', () => {
    const h = setupGive()
    const result = createGiveGoldHandler(h.deps)(
      { type: 'item:give', target: 'x', recipient: 'y' },
      ACTOR,
    )

    expect(result).toBeUndefined()
  })
})
