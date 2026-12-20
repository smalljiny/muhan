import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  SPELL_NO,
  type Character,
  type ClientCommand,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import { makeRoom } from '../../world/roomFixtures.testutil.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacterRegistry,
} from '../../world/liveCharacterRegistry.js'
import { F_SET, PDINVI } from '../../world/hexFlags.js'
import { PREPARE_MESSAGES } from '../../world/trapPrepare.js'
import { DM } from '../../combat/constants.js'
import { grantBlind } from '../../combat/statusEffects.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { normalizeHandlerEvents } from '../router.js'
import type { ActorContext } from '../actorContext.js'
import { pleaseWaitMessage } from '../castGates.js'
import { createRoomBroadcast } from '../roomBroadcast.js'
import type { PrepareHandlerDeps } from '../movementCommandDeps.js'
import { createPrepareHandler } from './prepare.js'

/**
 * world:prepare 핸들러 — 스펙 §3.4 1~5단계(판정 → flags 합성 → trapPrepare 영속 → 관찰자 통지 → 응답)와
 * 실명(D16)·관찰자 가시성(D5)·대기 영속(D7)을 고정한다. 순수 판정은 `world/trapPrepare.test.ts`가 맡는다.
 */

const ME = 'char-me'
/** 평범한 관찰자. */
const B = 'char-b'
/** 투명 감지(PDINVI) 관찰자. */
const SEER = 'char-seer'
const ROOM = 500
const NOW = 1000
const NAMES: Record<string, string> = { [ME]: '경계자', [B]: '비', [SEER]: '혜안' }

const actor: ActorContext = { accountId: 'acct-me', characterId: ME }
const prepare = (id?: string): ClientCommand =>
  id === undefined ? { type: 'world:prepare' } : { type: 'world:prepare', id }

function setup(character: Partial<Character> | Character = {}) {
  const room = makeRoom({ roomId: ROOM, name: '경계방', occupants: new Set([ME, B, SEER]) })
  const graph = new Map<number, RoomNode>([[ROOM, room]])
  const doc = makeCharacter({ _id: ME, name: NAMES[ME], currentRoom: ROOM, ...character })
  const registry: LiveCharacterRegistry = createLiveCharacterRegistry()
  registry.register({ character: doc, inventory: [] })
  const register = vi.spyOn(registry, 'register')

  const observerFlags: Record<string, string> = { [SEER]: F_SET('', PDINVI) }
  const resolveActorFlags = (id: string): string => {
    const fixed = observerFlags[id]
    if (fixed !== undefined) return fixed
    const live = registry.get(id)
    return live === undefined ? '' : composeCharacterFlags(live.character, NOW)
  }

  const log: Array<readonly [string, ServerEvent]> = []
  const logger = { error: vi.fn(), warn: vi.fn() }
  const sendToRoom = createRoomBroadcast({
    sendToCharacter: (id, event) => log.push([id, event]),
    logger,
  })
  const markCharacterDirty = vi.fn<(id: string, character: Character) => void>()
  const now = vi.fn(() => NOW)
  const deps: PrepareHandlerDeps = {
    liveRegistry: registry,
    tryMoveDeps: { resolveRoom: (roomId: number) => graph.get(roomId) },
    markCharacterDirty,
    sendToRoom,
    resolveCharacterName: (id: string) => NAMES[id],
    resolveActorFlags,
    now,
    logger,
  }
  const handler = createPrepareHandler(deps)
  const run = (command: ClientCommand = prepare()): ServerEvent[] => [
    ...normalizeHandlerEvents(handler(command, actor)),
  ]
  const observedBy = (): string[] =>
    log.filter(([, e]) => e.type === 'world:prepareObserved').map(([to]) => to)
  return { run, registry, register, markCharacterDirty, graph, log, observedBy, now, logger }
}

type Harness = ReturnType<typeof setup>

function expectUntouched(h: Harness, before: Character): void {
  expect(h.registry.get(ME)?.character).toBe(before)
  expect(h.register).not.toHaveBeenCalled()
  expect(h.markCharacterDirty).not.toHaveBeenCalled()
  expect(h.log).toEqual([])
}

const observed: ServerEvent = {
  type: 'world:prepareObserved',
  actor: { characterId: ME, name: NAMES[ME]! },
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('createPrepareHandler — 성공', () => {
  it('trapPrepare를 active·readyAt=now+15로 저장하고 world:prepared를 돌려준다', () => {
    const h = setup()
    expect(h.run(prepare('p1'))).toEqual([{ type: 'world:prepared' }])

    const doc = h.registry.get(ME)!.character
    expect(doc.trapPrepare).toEqual({ active: true, readyAt: NOW + 15 })
    expect(h.register).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledWith(ME, doc)
    expect(h.now).toHaveBeenCalledTimes(1)
  })

  it('DM이면 readyAt === now다', () => {
    const h = setup({ class: DM })
    h.run()
    expect(h.registry.get(ME)!.character.trapPrepare).toEqual({ active: true, readyAt: NOW })
  })

  it('대기시간이 정확히 끝난 시각(now == readyAt)이면 성공한다', () => {
    const h = setup({ trapPrepare: { active: false, readyAt: NOW } })
    expect(h.run()).toEqual([{ type: 'world:prepared' }])
    expect(h.registry.get(ME)!.character.trapPrepare).toEqual({ active: true, readyAt: NOW + 15 })
  })

  it('실명(PBLIND)이면 active는 거짓이지만 readyAt 갱신·world:prepared·관찰 이벤트가 모두 있다(D16)', () => {
    const h = setup(
      grantBlind(makeCharacter({ _id: ME, name: NAMES[ME], currentRoom: ROOM }), NOW + 100),
    )
    expect(h.run()).toEqual([{ type: 'world:prepared' }])
    expect(h.registry.get(ME)!.character.trapPrepare).toEqual({
      active: false,
      readyAt: NOW + 15,
    })
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.observedBy()).toEqual([B, SEER])
  })

  it('행위자를 뺀 관찰자 전원이 world:prepareObserved를 받는다', () => {
    const h = setup()
    h.run()
    expect(h.log).toEqual([
      [B, observed],
      [SEER, observed],
    ])
  })

  it('투명 행위자는 비감지 관찰자에게 world:prepareObserved가 없다', () => {
    const h = setup({ buffs: { [String(SPELL_NO.SINVIS)]: { until: NOW + 100 } } })
    h.run()
    expect(h.observedBy()).toEqual([SEER])
  })

  it('PDMINV 행위자도 관찰 이벤트가 있다', () => {
    const h = setup({ dmInvisible: true })
    h.run()
    expect(h.observedBy()).toEqual([B, SEER])
  })

  it('trapPrepare 외 필드는 바꾸지 않는다', () => {
    const hidden = { until: NOW + 50 }
    const h = setup({ hidden, gold: 321 })
    h.run()
    const doc = h.registry.get(ME)!.character
    expect(doc.hidden).toEqual(hidden)
    expect(doc.gold).toBe(321)
    expect(doc.currentRoom).toBe(ROOM)
  })
})

describe('createPrepareHandler — 거부', () => {
  it('world:prepare가 아닌 명령은 undefined다(방어선)', () => {
    const h = setup()
    expect(h.run({ type: 'debug:echo', text: 'x' })).toEqual([])
  })

  it('이미 경계 중이면 원문으로 거부하고 아무것도 바꾸지 않는다', () => {
    const h = setup({ trapPrepare: { active: true, readyAt: NOW + 10 } })
    const before = h.registry.get(ME)!.character
    expect(h.run(prepare('a1'))).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: '당신은 이미 함정들을 주의하고 있습니다.',
        correlationId: 'a1',
      },
    ])
    expect(PREPARE_MESSAGES.already).toBe('당신은 이미 함정들을 주의하고 있습니다.')
    expectUntouched(h, before)
  })

  it.each([
    [1, '1초만 기다리세요.'],
    [7, '7초동안 기다리세요.'],
  ])('대기 %i초가 남았으면 pleaseWaitMessage 문구로 거부한다', (left, message) => {
    const h = setup({ trapPrepare: { active: false, readyAt: NOW + left } })
    const before = h.registry.get(ME)!.character
    expect(h.run(prepare('w1'))).toEqual([
      { type: 'error', code: 'rule_rejected', message, correlationId: 'w1' },
    ])
    expect(message).toBe(pleaseWaitMessage(left))
    expectUntouched(h, before)
  })

  it('라이브 미등록이면 error{internal}이고 id를 반향한다', () => {
    const h = setup()
    h.registry.remove(ME)
    expect(h.run(prepare('l1'))).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'l1' }),
    ])
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.log).toEqual([])
  })

  it('현재 방을 해석하지 못하면 error{internal}이고 대기를 소모하지 않는다', () => {
    const h = setup()
    h.graph.delete(ROOM)
    const before = h.registry.get(ME)!.character
    expect(h.run(prepare('r1'))).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'r1' }),
    ])
    expectUntouched(h, before)
  })

  it('관찰자 송신이 던져도 본인 응답과 저장은 유지된다', () => {
    const h = setup()
    h.log.push = () => {
      throw new Error('boom')
    }
    expect(h.run()).toEqual([{ type: 'world:prepared' }])
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
  })
})
