import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type Character, type ItemInstance, type RoomNode } from 'shared'
import { flagsHex, makeCreature, makeItem, makeRoom } from '../../world/roomFixtures.testutil.js'
import { MGUARD, ONOTAK } from '../../world/hexFlags.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { pickupMoney } from '../../economy/moneyService.js'
import { characterStatsEvent } from '../characterStatsEvent.js'

import { NOW, ACTOR_ID, makeChar, makeCoin, makeDeps, makeSword, run } from './get.testutil.js'
/**
 * item:get 핸들러 스펙(spec §3.1·§3.3·§3.4) — 라이브 조회·방 조회·`resolveGet` 판정 결과를 상태 변경과
 * 전송으로 사상한다. 판정 게이트 자체의 세부(서수·가시성·경계값)는 `items/get.test.ts`가 담당하고, 여기서는
 * 각 outcome이 상태 변경·마킹·전송·반환으로 어떻게 나가는지만 본다.
 *
 * `pickupMoney`는 원 구현에 위임하는 spy로 감싼다(attack 테스트의 부분 mock 관례) — overflow 거부가 가산
 * 함수 **호출 전에** 끊기는지(D12·D14)를 호출 횟수로 확인한다.
 */

vi.mock('../../economy/moneyService.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../economy/moneyService.js')>()
  return { ...actual, pickupMoney: vi.fn(actual.pickupMoney) }
})

// 스탯 파생 실패 회귀 테스트용 — 기본은 원 구현에 위임하고, 한 테스트만 mockImplementationOnce로 던지게 한다.
vi.mock('../characterStatsEvent.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../characterStatsEvent.js')>()
  return { ...actual, characterStatsEvent: vi.fn(actual.characterStatsEvent) }
})

beforeEach(() => {
  vi.clearAllMocks()
})

describe('createGetHandler — 소유 문서 변환 실패', () => {
  /** 최상위 게이트는 통과하지만 내용물이 저장 스키마 밖(type 15)인 컨테이너. */
  function badChest(): ItemInstance {
    const board = { ...makeItem('i-board', '게시물'), type: 15 }
    return makeSword('i-chest', { name: '상자', type: 5, contains: [board] })
  }

  it('error{internal}을 내고 방·라이브 인벤·마킹·관찰자 전송을 건드리지 않는다', () => {
    const chest = badChest()
    const other = makeCoin('i-coin')
    const room = makeRoom({ items: [chest, other] })
    const inventory = [makeObjectInstance({ _id: 'obj-a' })]
    const { deps, registry, registerSpy, markObjectDirty, markCharacterDirty, sendToRoom, logger } =
      makeDeps({ character: makeChar(), inventory, room })
    registerSpy.mockClear()

    const events = run(deps, { type: 'item:get', target: '상자', id: 'b1' })

    expect(events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'b1' }),
    ])
    expect(room.items).toHaveLength(2)
    expect(room.items[0]).toBe(chest)
    expect(room.items[1]).toBe(other)
    expect(registerSpy).not.toHaveBeenCalled()
    expect(registry.get(ACTOR_ID)?.inventory).toBe(inventory)
    expect(markObjectDirty).not.toHaveBeenCalled()
    expect(markCharacterDirty).not.toHaveBeenCalled()
    expect(sendToRoom).not.toHaveBeenCalled()
    expect(logger.error).toHaveBeenCalledTimes(1)
  })
})

describe('createGetHandler — 금화 줍기 스탯 파생 실패', () => {
  it('characterStatsEvent가 던지면 예외를 전파하고 방·라이브 레지스트리·마킹·관찰자 전송을 건드리지 않는다', () => {
    vi.mocked(characterStatsEvent).mockImplementationOnce(() => {
      throw new Error('파생 실패')
    })
    const coin = makeCoin('i-coin')
    const room = makeRoom({ items: [coin] })
    const character = makeChar()
    const { deps, registry, registerSpy, markCharacterDirty, sendToRoom } = makeDeps({
      character,
      room,
    })
    registerSpy.mockClear()

    expect(() => run(deps, { type: 'item:get', target: '동전' })).toThrow('파생 실패')

    expect(room.items).toEqual([coin])
    expect(registerSpy).not.toHaveBeenCalled()
    expect(registry.get(ACTOR_ID)?.character).toBe(character)
    expect(markCharacterDirty).not.toHaveBeenCalled()
    expect(sendToRoom).not.toHaveBeenCalled()
  })
})

// ── 거부 경로 ────────────────────────────────────────────────────────────────

type RejectCase = {
  readonly label: string
  readonly character: Character
  readonly room: () => RoomNode
  readonly target: string
  readonly message: string
}

const REJECT_CASES: readonly RejectCase[] = [
  {
    label: 'stone',
    character: makeChar(),
    room: () =>
      makeRoom({
        items: [{ ...makeItem('i-stone', '초인의 돌'), value: 1001, type: 13 }, makeCoin('i-coin')],
      }),
    target: '동전',
    message: '초인의 돌의 힘이 당신이 무언가를 줍는것을 방해합니다.',
  },
  {
    label: 'guarded',
    character: makeChar(),
    room: () =>
      makeRoom({
        items: [makeCoin('i-coin')],
        creatures: [makeCreature('m-1', '문지기', { flags: flagsHex(MGUARD) })],
      }),
    target: '동전',
    message: '문지기이(가) 당신이 어떤것을 줍는 것을 방해합니다.',
  },
  {
    label: 'blind',
    character: makeChar({ statusEffects: { blind: { until: NOW + 10 } } }),
    room: () => makeRoom({ items: [makeCoin('i-coin')] }),
    target: '동전',
    message: '그런 건 보이지 않습니다.',
  },
  {
    label: 'not-found',
    character: makeChar(),
    room: () => makeRoom({ items: [makeCoin('i-coin')] }),
    target: '사과',
    message: '그런건 여기 없어요.',
  },
  {
    label: 'not-takeable',
    character: makeChar(),
    room: () => makeRoom({ items: [makeCoin('i-coin', { flags: flagsHex(ONOTAK) })] }),
    target: '동전',
    message: '주을 수 있는 물건이 아닙니다.',
  },
  {
    label: 'not-yet(type 15)',
    character: makeChar(),
    room: () => makeRoom({ items: [makeSword('i-board', { name: '게시물', type: 15 })] }),
    target: '게시물',
    message: '아직 주울 수 없는 물건입니다.',
  },
  {
    label: 'too-heavy',
    character: makeChar(),
    // 힘 10 캐릭터의 상한(20 + 10*10 = 120)을 넘는다.
    room: () => makeRoom({ items: [makeSword('i-anvil', { name: '모루', weight: 121 })] }),
    target: '모루',
    message: '당신은 더이상 가질 수 없습니다.',
  },
  {
    label: 'quest-done',
    character: makeChar({ completedQuests: [1] }),
    room: () => makeRoom({ items: [makeSword('i-quest', { questnum: 1 })] }),
    target: '장검',
    message: '당신은 그것을 주울수 없습니다. 이미 당신은 임무를 완수하였습니다..',
  },
  {
    label: 'overflow',
    character: makeChar({ gold: Number.MAX_SAFE_INTEGER - 10 }),
    room: () => makeRoom({ items: [makeCoin('i-coin')] }),
    target: '동전',
    message: '당신은 더이상 가질 수 없습니다.',
  },
]

describe('createGetHandler — 게임 규칙 거부(spec §3.3)', () => {
  it.each(REJECT_CASES)(
    '$label: 상태·마킹·전송 없이 rule_rejected 1개를 correlationId와 함께 낸다',
    ({ character, room: buildRoom, target, message }) => {
      const room = buildRoom()
      const itemsBefore = [...room.items]
      const inventory = [makeObjectInstance({ _id: 'obj-a' })]
      const { deps, registry, markCharacterDirty, markObjectDirty, newObjectId, sendToRoom } =
        makeDeps({ character, inventory, room })

      const events = run(deps, { type: 'item:get', target, id: 'r1' })

      expect(events).toEqual([
        { type: 'error', code: 'rule_rejected', message, correlationId: 'r1' },
      ])
      expect(room.items).toEqual(itemsBefore)
      room.items.forEach((item, i) => expect(item).toBe(itemsBefore[i]))
      expect(registry.get(ACTOR_ID)?.character.gold).toBe(character.gold)
      expect(registry.get(ACTOR_ID)?.inventory).toBe(inventory)
      expect(markCharacterDirty).not.toHaveBeenCalled()
      expect(markObjectDirty).not.toHaveBeenCalled()
      expect(newObjectId).not.toHaveBeenCalled()
      expect(sendToRoom).not.toHaveBeenCalled()
    },
  )

  it('overflow는 pickupMoney를 호출하기 전에 거부한다(D12·D14)', () => {
    const room = makeRoom({ items: [makeCoin('i-coin')] })
    const { deps } = makeDeps({ character: makeChar({ gold: Number.MAX_SAFE_INTEGER - 10 }), room })

    const events = run(deps, { type: 'item:get', target: '동전' })

    expect(events[0]).toMatchObject({ type: 'error', code: 'rule_rejected' })
    expect(vi.mocked(pickupMoney)).not.toHaveBeenCalled()
  })
})

describe('createGetHandler — 조립 오류(internal)', () => {
  it('라이브 미등록 actor는 error{internal}', () => {
    const room = makeRoom({ items: [makeCoin('i-coin')] })
    const { deps, sendToRoom } = makeDeps({ room })

    const events = run(deps, { type: 'item:get', target: '동전', id: 'x1' })

    expect(events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'x1' }),
    ])
    expect(room.items).toHaveLength(1)
    expect(sendToRoom).not.toHaveBeenCalled()
  })

  it('방 미해석은 error{internal}', () => {
    const { deps, markCharacterDirty } = makeDeps({ character: makeChar() })

    const events = run(deps, { type: 'item:get', target: '동전', id: 'x2' })

    expect(events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'x2' }),
    ])
    expect(markCharacterDirty).not.toHaveBeenCalled()
  })
})

// ── instanceId 지목 ──────────────────────────────────────────────────────────
