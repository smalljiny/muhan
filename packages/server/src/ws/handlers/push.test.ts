import { describe, expect, it, vi } from 'vitest'
import {
  SPELL_NO,
  type Character,
  type ClientCommand,
  type ItemInstance,
  type ObjectInstance,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import { makeItem, makeRoom } from '../../world/roomFixtures.testutil.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacterRegistry,
} from '../../world/liveCharacterRegistry.js'
import { F_SET, OINVIS } from '../../world/hexFlags.js'
import { normalizeHandlerEvents } from '../router.js'
import type { ActorContext } from '../actorContext.js'
import { LIVE_MISSING_MESSAGE } from '../writeBackCaster.js'
import type { PushHandlerDeps } from '../movementCommandDeps.js'
import { createPushHandler, PUSH_MESSAGES, SP_COMBO } from './push.js'

/**
 * world:push 핸들러 — 스펙 §3.5 1~5단계(인자 → 라이브·방 → 지목 → 미해석 → 비 SP_COMBO → SP_COMBO 격리)와
 * 지목 순서(D14: 미착용 소지품 → 착용품 → 방 바닥, OINVIS 게이트)를 고정한다. 조합 자물쇠는 이식하지 않는다(D1).
 */

const ME = 'char-me'
const ROOM = 700
const NOW = 1000
/** 원본 `SP_MAPSC`(mtype.h:553) — 지도·두루마리. 눌러에서는 비 SP_COMBO 거부다. */
const SP_MAPSC = 1

const actor: ActorContext = { accountId: 'acct-me', characterId: ME }

function push(target?: string, ordinal?: number, id?: string): ClientCommand {
  return {
    type: 'world:push',
    ...(target === undefined ? {} : { target }),
    ...(ordinal === undefined ? {} : { ordinal }),
    ...(id === undefined ? {} : { id }),
  }
}

interface SetupOptions {
  readonly character?: Partial<Character>
  readonly inventory?: readonly ObjectInstance[]
  readonly floor?: readonly ItemInstance[]
  readonly live?: boolean
  readonly roomExists?: boolean
}

function setup(options: SetupOptions = {}) {
  const room = makeRoom({ roomId: ROOM, items: [...(options.floor ?? [])] })
  const graph = new Map<number, RoomNode>(options.roomExists === false ? [] : [[ROOM, room]])
  const doc = makeCharacter({ _id: ME, name: '누르미', currentRoom: ROOM, ...options.character })
  const registry: LiveCharacterRegistry = createLiveCharacterRegistry()
  if (options.live !== false) {
    registry.register({ character: doc, inventory: [...(options.inventory ?? [])] })
  }
  const register = vi.spyOn(registry, 'register')
  const logger = { error: vi.fn() }
  const now = vi.fn(() => NOW)
  const deps: PushHandlerDeps = {
    liveRegistry: registry,
    tryMoveDeps: { resolveRoom: (roomId: number) => graph.get(roomId) },
    now,
    logger,
  }
  const handler = createPushHandler(deps)
  const run = (command: ClientCommand): ServerEvent[] => [
    ...normalizeHandlerEvents(handler(command, actor)),
  ]
  return { run, logger, register, room, doc, registry }
}

const rejected = (message: string, id?: string): ServerEvent =>
  id === undefined
    ? { type: 'error', code: 'rule_rejected', message }
    : { type: 'error', code: 'rule_rejected', message, correlationId: id }

const carried = (overrides: Partial<ObjectInstance>): ObjectInstance =>
  makeObjectInstance({ owner: { type: 'character', id: ME }, ...overrides })

const floorItem = (instanceId: string, name: string, special = 0, flags?: string): ItemInstance =>
  makeItem(instanceId, name, flags, [], { special })

describe('PUSH_MESSAGES', () => {
  it('원문 세 문구를 끝 줄바꿈 없이 싣고 SP_COMBO는 2다', () => {
    expect(PUSH_MESSAGES).toEqual({
      noTarget: '무얼 누릅니까?',
      notFound: '그같은 물건이 없습니다.',
      notCombo: '무얼 하려고 하는데요?.',
    })
    expect(SP_COMBO).toBe(2)
  })
})

describe('createPushHandler — 거부', () => {
  it('target이 없으면 "무얼 누릅니까?"이고 명령 id를 반향한다', () => {
    const h = setup()
    expect(h.run(push(undefined, undefined, 'p1'))).toEqual([
      rejected(PUSH_MESSAGES.noTarget, 'p1'),
    ])
  })

  it('target 검사는 라이브 해석보다 먼저다(라이브 미등록이어도 noTarget)', () => {
    const h = setup({ live: false })
    expect(h.run(push())).toEqual([rejected(PUSH_MESSAGES.noTarget)])
  })

  it('지목이 미해석이면 "그같은 물건이 없습니다."이고 명령 id를 반향한다', () => {
    const h = setup({
      inventory: [carried({ _id: 'o1', name: '사과' })],
      floor: [floorItem('i1', '바위')],
    })
    expect(h.run(push('단추', undefined, 'p2'))).toEqual([rejected(PUSH_MESSAGES.notFound, 'p2')])
  })

  it('비 SP_COMBO 소지품은 "무얼 하려고 하는데요?."이고 명령 id를 반향한다', () => {
    const h = setup({ inventory: [carried({ _id: 'o1', name: '단추', special: 0 })] })
    expect(h.run(push('단추', undefined, 'p3'))).toEqual([rejected(PUSH_MESSAGES.notCombo, 'p3')])
  })

  it('SP_MAPSC 소지품도 비 SP_COMBO 거부다', () => {
    const h = setup({ inventory: [carried({ _id: 'o1', name: '지도', special: SP_MAPSC })] })
    expect(h.run(push('지도'))).toEqual([rejected(PUSH_MESSAGES.notCombo)])
  })

  it('SP_MAPSC 바닥 물건도 비 SP_COMBO 거부다', () => {
    const h = setup({ floor: [floorItem('i1', '두루마리', SP_MAPSC)] })
    expect(h.run(push('두루마리'))).toEqual([rejected(PUSH_MESSAGES.notCombo)])
  })

  it('거부는 문서를 바꾸지 않고 로그를 남기지 않는다', () => {
    const h = setup({ floor: [floorItem('i1', '단추')] })
    h.run(push('단추'))
    expect(h.register).not.toHaveBeenCalled()
    expect(h.registry.get(ME)?.character).toBe(h.doc)
    expect(h.logger.error).not.toHaveBeenCalled()
  })
})

describe('createPushHandler — internal', () => {
  it('라이브 엔트리가 없으면 error{internal}', () => {
    const h = setup({ live: false })
    expect(h.run(push('단추', undefined, 'p4'))).toEqual([
      { type: 'error', code: 'internal', message: LIVE_MISSING_MESSAGE, correlationId: 'p4' },
    ])
  })

  it('현재 방이 없으면 error{internal}', () => {
    const h = setup({ roomExists: false })
    expect(h.run(push('단추', undefined, 'p5'))).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'p5' }),
    ])
  })

  it('SP_COMBO 소지품은 error{internal}과 logger.error 1회(characterId·name·objnum)로 격리한다', () => {
    const h = setup({
      inventory: [carried({ _id: 'o1', objnum: 233, name: '빨간 단추', special: SP_COMBO })],
    })
    expect(h.run(push('빨간', undefined, 'p6'))).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'p6' }),
    ])
    expect(h.logger.error).toHaveBeenCalledTimes(1)
    expect(h.logger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        characterId: ME,
        name: '빨간 단추',
        objnum: 233,
        instanceId: 'o1',
      }),
      expect.any(String),
    )
    expect(h.register).not.toHaveBeenCalled()
  })

  it('SP_COMBO 바닥 물건도 error{internal}과 logger.error 1회로 격리한다', () => {
    const h = setup({ floor: [floorItem('i1', '석상', SP_COMBO)] })
    expect(h.run(push('석상'))).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal' }),
    ])
    expect(h.logger.error).toHaveBeenCalledTimes(1)
    expect(h.logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ characterId: ME, name: '석상', objnum: null, instanceId: 'i1' }),
      expect.any(String),
    )
  })
})

describe('createPushHandler — 지목 순서(D14)', () => {
  it('소지품이 바닥보다 먼저 지목된다', () => {
    const h = setup({
      inventory: [carried({ _id: 'o1', name: '단추', special: 0 })],
      floor: [floorItem('i1', '단추', SP_COMBO)],
    })
    expect(h.run(push('단추'))).toEqual([rejected(PUSH_MESSAGES.notCombo)])
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it('소지품 SP_COMBO가 바닥 비 SP_COMBO보다 먼저다', () => {
    const h = setup({
      inventory: [carried({ _id: 'o1', name: '단추', special: SP_COMBO })],
      floor: [floorItem('i1', '단추', 0)],
    })
    expect(h.run(push('단추'))).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal' }),
    ])
  })

  it('착용품은 미착용에서 못 찾을 때 지목된다(바닥보다 먼저)', () => {
    const h = setup({
      inventory: [
        carried({ _id: 'o1', name: '사과' }),
        carried({ _id: 'o2', name: '고리', special: SP_COMBO, equipped: true, slot: 0 }),
      ],
      floor: [floorItem('i1', '고리', 0)],
    })
    expect(h.run(push('고리'))).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal' }),
    ])
  })

  it('미착용 매치가 있으면 착용품을 보지 않는다', () => {
    const h = setup({
      inventory: [
        carried({ _id: 'o1', name: '고리', special: 0 }),
        carried({ _id: 'o2', name: '고리', special: SP_COMBO, equipped: true, slot: 0 }),
      ],
    })
    expect(h.run(push('고리'))).toEqual([rejected(PUSH_MESSAGES.notCombo)])
  })

  it('서수로 두 번째 매치를 지목한다', () => {
    const h = setup({
      floor: [floorItem('i1', '단추', 0), floorItem('i2', '단추', SP_COMBO)],
    })
    expect(h.run(push('단추', 2))).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal' }),
    ])
  })

  it('OINVIS 바닥 물건은 PDINVI가 없으면 미해석이다', () => {
    const h = setup({ floor: [floorItem('i1', '단추', 0, F_SET('', OINVIS))] })
    expect(h.run(push('단추'))).toEqual([rejected(PUSH_MESSAGES.notFound)])
  })

  it('OINVIS 바닥 물건은 PDINVI가 있으면 지목된다', () => {
    const h = setup({
      character: { buffs: { [String(SPELL_NO.SDINVI)]: { until: NOW + 100 } } },
      floor: [floorItem('i1', '단추', 0, F_SET('', OINVIS))],
    })
    expect(h.run(push('단추'))).toEqual([rejected(PUSH_MESSAGES.notCombo)])
  })
})
