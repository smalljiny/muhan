import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ServerEvent } from 'shared'

import { makeRoom, roomEvent } from '../test/roomFixtures.testutil'
import { unworded } from '../test/serverEventSamples.testutil'
import { describeEvent } from './describeEvent'
import { logCategoryOf } from './logCategory'

describe('describeEvent', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('summarizes world:room as "<room name> (#<roomId>)"', () => {
    expect(describeEvent(roomEvent(makeRoom()))).toBe('무한의 광장 (#1)')
  })

  it('keeps the roomId suffix when the room name is empty', () => {
    expect(describeEvent(roomEvent(makeRoom({ name: '', roomId: 5 })))).toBe(' (#5)')
  })

  it('renders the blind lines instead of "<name> (#id)" for an obscured blind world:room', () => {
    const event = roomEvent(makeRoom({ name: '', obscured: 'blind' }))
    expect(describeEvent(event)).toBe(
      '당신은 눈이 멀어 아무것도 볼 수 없습니다.\n너무 어두워서 볼 수가 없습니다.',
    )
  })

  it('renders the dark line for an obscured dark world:room', () => {
    const event = roomEvent(makeRoom({ name: '', obscured: 'dark' }))
    expect(describeEvent(event)).toBe('너무 어두워서 볼 수가 없습니다.')
  })

  it('renders a value without a sentence as its raw JSON', () => {
    const event = unworded()

    expect(describeEvent(event)).toBe(JSON.stringify(event))
  })

  it('does not serialize a world:room event', () => {
    const event = roomEvent(makeRoom())
    const other = unworded()
    const spy = vi.spyOn(JSON, 'stringify')

    describeEvent(event)
    describeEvent(other)

    expect(spy.mock.calls.filter(([arg]) => arg === event)).toHaveLength(0)
    // 양성 대조: spy가 실제로 호출을 잡고 있음을 같은 테스트에서 확인한다.
    expect(spy.mock.calls.filter(([arg]) => arg === other)).toHaveLength(1)
  })
})

describe('describeEvent item events', () => {
  const GOT_GOLD: ServerEvent = { type: 'item:gotGold', name: '37냥', amount: 37, gold: 537 }
  const OBSERVED: ServerEvent = {
    type: 'item:observed',
    actor: { characterId: 'c2', name: '무한도사' },
    action: 'get',
    itemNames: ['37냥'],
    containerName: null,
    amount: null,
    wearflag: null,
  }

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders item:gotGold as the pickup sentence followed by the new gold total', () => {
    expect(describeEvent(GOT_GOLD)).toBe(
      '당신은 37냥을 줍습니다. 당신은 이제 537냥을 갖고 있습니다.',
    )
  })

  it('renders item:observed as "<actor>이/가 <item>을/를 줍습니다."', () => {
    expect(describeEvent(OBSERVED)).toBe('무한도사가 37냥을 줍습니다.')
  })

  it('renders item:observed the same way even when the actor is self', () => {
    expect(describeEvent(OBSERVED, 'c2')).toBe('무한도사가 37냥을 줍습니다.')
  })

  it('keeps both item summaries on a single line', () => {
    expect(describeEvent(GOT_GOLD)).not.toMatch(/[\r\n]/)
    expect(describeEvent(OBSERVED)).not.toMatch(/[\r\n]/)
  })

  it('does not serialize item events', () => {
    const other = unworded()
    const spy = vi.spyOn(JSON, 'stringify')

    describeEvent(GOT_GOLD)
    describeEvent(OBSERVED)
    describeEvent(other)

    expect(spy.mock.calls.filter(([arg]) => arg === GOT_GOLD || arg === OBSERVED)).toHaveLength(0)
    // 양성 대조: spy가 실제로 호출을 잡고 있음을 같은 테스트에서 확인한다.
    expect(spy.mock.calls.filter(([arg]) => arg === other)).toHaveLength(1)
  })
})

describe('describeEvent inventory events', () => {
  type InventorySnapshot = Extract<ServerEvent, { type: 'inventory:snapshot' }>
  type Item = InventorySnapshot['items'][number]

  function item(name: string, overrides: Partial<Item> = {}): Item {
    return { id: `obj-${name}`, name, equipped: false, slot: null, ...overrides }
  }

  function snapshot(reason: InventorySnapshot['reason'], items: Item[]): InventorySnapshot {
    return { type: 'inventory:snapshot', reason, items }
  }

  it('lists carried items comma-separated with adjacent same names grouped as "<name> N개"', () => {
    expect(describeEvent(snapshot('list', [item('A'), item('B'), item('B')]))).toBe(
      '소지품: A, B 2개.',
    )
  })

  it('groups only adjacent same names (non-adjacent duplicates stay separate)', () => {
    expect(
      describeEvent(snapshot('list', [item('A'), item('B'), item('A'), item('A'), item('A')])),
    ).toBe('소지품: A, B, A 3개.')
  })

  it('excludes equipped items from the list', () => {
    const event = snapshot('list', [
      item('갑옷', { equipped: true, slot: 1 }),
      item('단검'),
      item('갑옷'),
    ])
    expect(describeEvent(event)).toBe('소지품: 단검, 갑옷.')
  })

  it('groups items across an equipped item that was excluded in between', () => {
    const event = snapshot('list', [
      item('단검'),
      item('갑옷', { equipped: true, slot: 1 }),
      item('단검'),
    ])
    expect(describeEvent(event)).toBe('소지품: 단검 2개.')
  })

  it('renders "소지품: 없음." when the inventory is empty', () => {
    expect(describeEvent(snapshot('list', []))).toBe('소지품: 없음.')
  })

  it('renders "소지품: 없음." when every item is equipped', () => {
    expect(describeEvent(snapshot('list', [item('갑옷', { equipped: true, slot: 1 })]))).toBe(
      '소지품: 없음.',
    )
  })

  it('returns null for an entry snapshot (state sync only, no log line)', () => {
    expect(describeEvent(snapshot('entry', [item('A')]))).toBeNull()
    expect(describeEvent(snapshot('entry', []))).toBeNull()
  })

  it('사망 스냅샷은 "당신은 죽으면서 몇가지 물건을 떨어뜨렸습니다."를 쓴다', () => {
    const event = snapshot('death', [item('단검'), item('갑옷', { equipped: true, slot: 1 })])
    expect(describeEvent(event)).toBe('당신은 죽으면서 몇가지 물건을 떨어뜨렸습니다.')
  })

  it('사망 스냅샷은 소지품이 비어도 같은 문구를 쓴다', () => {
    // 오라클은 낙하 여부와 무관하게 무조건 출력한다 — 빈 소지품도 같은 문구다.
    expect(describeEvent(snapshot('death', []))).toBe(
      '당신은 죽으면서 몇가지 물건을 떨어뜨렸습니다.',
    )
  })

  it('renders item:got as "당신은 <itemName>을/를 줍습니다."', () => {
    expect(describeEvent({ type: 'item:got', itemName: '단검' })).toBe('당신은 단검을 줍습니다.')
  })

  it('writes no line for inventory:added', () => {
    const event: ServerEvent = { type: 'inventory:added', item: item('단검'), index: 0 }
    expect(describeEvent(event)).toBeNull()
  })
})

describe('describeEvent chat:said', () => {
  type ChatSaidEvent = Extract<ServerEvent, { type: 'chat:said' }>

  function chatSaid(overrides: Partial<ChatSaidEvent> = {}): ChatSaidEvent {
    return {
      type: 'chat:said',
      channel: 'say',
      speakerCharacterId: 'c2',
      speakerName: '가람',
      text: '안녕',
      ...overrides,
    }
  }

  it('summarizes the say channel as "<speakerName>: <text>"', () => {
    expect(describeEvent(chatSaid())).toBe('가람: 안녕')
    expect(logCategoryOf(chatSaid(), null).label).toBe('말')
  })

  it.each([
    ['yell', '외침'],
    ['broadcast', '잡담'],
    ['pose', '표현'],
  ] as const)('leaves the %s channel to the category label %s', (channel, label) => {
    const event = chatSaid({ channel, text: '모두 들어라' })
    expect(describeEvent(event)).toBe('가람: 모두 들어라')
    expect(logCategoryOf(event, null).label).toBe(label)
  })

  it('renders the summary for the speaker too (self speech is not distinguished)', () => {
    const event = chatSaid({ speakerCharacterId: 'c1' })
    expect(describeEvent(event, 'c1')).toBe('가람: 안녕')
    expect(logCategoryOf(event, 'c1').label).toBe('말')
  })
})

describe('describeEvent stealth events', () => {
  const actor = { characterId: 'c2', name: '가람' }

  it.each([
    [true, '당신은 애써 숨어보려고 합니다. 당신은 성공적으로 숨었습니다.'],
    [false, '당신은 애써 숨어보려고 합니다.'],
  ] as const)('renders world:hid{succeeded:%s} with the oracle sentences', (succeeded, line) => {
    expect(describeEvent({ type: 'world:hid', succeeded })).toBe(line)
  })

  it.each([
    [true, '가람이 그림자 사이로 숨었습니다.'],
    [false, '가람이 애써 숨어보려고 합니다.'],
  ] as const)(
    'renders world:hideObserved{succeeded:%s} from actor.name alone',
    (succeeded, line) => {
      expect(describeEvent({ type: 'world:hideObserved', actor, succeeded })).toBe(line)
    },
  )

  it('renders world:stealthFailed with the oracle sentence', () => {
    expect(describeEvent({ type: 'world:stealthFailed' })).toBe(
      '당신은 은신술을 사용하는데 실패하였습니다.',
    )
  })
})

describe('describeEvent fall events', () => {
  const actor = { characterId: 'c2', name: '가람' }

  it.each([
    [{ kind: 'hurt', damage: 7 }, '당신은 구덩이에 떨어져서 7 만큼의 상처를 입었습니다'],
    [{ kind: 'died' }, '당신은 죽음이 다가오는것같은 느낌이 듭니다.'],
  ] as const)('renders world:fell %o with the oracle sentence', (outcome, line) => {
    expect(describeEvent({ type: 'world:fell', outcome })).toBe(line)
  })

  it.each([
    [false, '가람이 구덩이에 떨어졌습니다.'],
    [true, '가람이 구덩이에 떨어져서 죽었습니다.'],
  ] as const)('renders world:fellObserved{died:%s} from actor.name alone', (died, line) => {
    expect(describeEvent({ type: 'world:fellObserved', actor, died })).toBe(line)
  })
})

describe('describeEvent weapon drop event', () => {
  it('renders combat:weaponDropped with the oracle sentence', () => {
    expect(describeEvent({ type: 'combat:weaponDropped' })).toBe('당신은 무기를 떨어뜨렸습니다.')
  })
})

describe('describeEvent up-damage events', () => {
  const actor = { characterId: 'c2', name: '가람' }

  it.each([
    [
      true,
      '당신은 자신의 혈도를 짚으며 몸의 잠력을 격발시킵니다. 온몸으로 기가 퍼져나가는것을 느낍니다.',
    ],
    [false, '힘을 격발시키는데 실패했습니다.'],
  ] as const)(
    'renders combat:upDmgResult{succeeded:%s} with the oracle sentences',
    (succeeded, line) => {
      expect(describeEvent({ type: 'combat:upDmgResult', succeeded })).toBe(line)
    },
  )

  it.each([
    [true, '가람이 자신의 혈도를 짚으며 힘을 끌어들입니다.'],
    [false, '가람이 잠력격발을 시도합니다.'],
  ] as const)(
    'renders combat:upDmgObserved{succeeded:%s} from actor.name alone',
    (succeeded, line) => {
      expect(describeEvent({ type: 'combat:upDmgObserved', actor, succeeded })).toBe(line)
    },
  )

  it('renders combat:upDmgExpired with the oracle sentence', () => {
    expect(describeEvent({ type: 'combat:upDmgExpired' })).toBe('당신의 기가 빠져나갑니다.')
  })

  it('does not serialize up-damage events', () => {
    const events: ServerEvent[] = [
      { type: 'combat:upDmgResult', succeeded: true },
      { type: 'combat:upDmgResult', succeeded: false },
      { type: 'combat:upDmgObserved', actor, succeeded: true },
      { type: 'combat:upDmgExpired' },
    ]
    const spy = vi.spyOn(JSON, 'stringify')

    for (const event of events) {
      expect(describeEvent(event)).not.toMatch(/[\r\n]/)
    }
    expect(spy.mock.calls.filter(([arg]) => events.includes(arg as ServerEvent))).toHaveLength(0)
    spy.mockRestore()
  })
})

describe('describeEvent teach events', () => {
  it('renders the three teach result events as oracle sentences, not raw JSON', () => {
    const events: ServerEvent[] = [
      { type: 'progress:taught', targetName: '철수', spellNo: 3, spellName: '회복' },
      {
        type: 'progress:learned',
        teacherName: '무한도사',
        spellNo: 3,
        spellName: '회복',
        spells: Array.from({ length: 16 }, () => 0),
      },
      {
        type: 'progress:teachObserved',
        teacherName: '무한도사',
        targetName: '철수',
        spellName: '회복',
      },
    ]

    for (const event of events) {
      const text = describeEvent(event)
      expect(text).not.toBe(JSON.stringify(event))
      expect(text).toContain('회복 주술')
      expect(text).not.toMatch(/[\r\n]/)
    }
  })
})
