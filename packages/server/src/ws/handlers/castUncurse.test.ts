import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SPELL_NO, type ClientCommand, type ObjectInstance, type ServerEvent } from 'shared'
import { CLERIC } from '../../combat/constants.js'
import { maxRollRng } from '../../combat/dice.testutil.js'
import { grantFear, INDEFINITE_UNTIL } from '../../combat/statusEffects.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { loadObjectTemplates } from '../../items/objectTemplate.js'
import { ARMOR } from '../../items/taxonomy.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { F_ISSET, OCURSE } from '../../world/hexFlags.js'
import { flagsHex, NO_FLAGS } from '../../world/roomFixtures.testutil.js'
import { castCommand, expectWireValid, knownSpells, nameOf } from '../castFixtures.testutil.js'
import { receivedBy } from './attack.testutil.js'
import { createCastHandler } from './cast.js'
import {
  actor,
  eventsOf,
  liveOf,
  makePotion,
  makeScroll,
  makeWand,
  runDrink,
  runRead,
  runZap,
  setupItemUse,
  typesOf,
  readCommand,
  type ItemUseHarness,
  type ItemUseSetupOptions,
} from './itemUse.testutil.js'
import { createRemoveHandler } from './remove.js'

/**
 * 저주해소 시나리오 — 시전·두루마리·물약·막대가 같은 실행기로 저주와 공포를 풀고, 그 뒤 벗기가 되는지 본다
 * (magic6.c:216-308, 스펙 §3.2·§3.4). 표시 문구는 클라이언트 몫이라 이벤트만 고정한다.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

beforeEach(() => {
  vi.clearAllMocks()
})

const UNCURSE = nameOf(SPELL_NO.SREMOV)
const UNCURSE_POWER = SPELL_NO.SREMOV + 1
/** 저주해소비전 원형 번호. */
const UNCURSE_SCROLL_OBJNUM = 324
const ALLY_ID = 'char-2'
const WATCHER_ID = 'char-3'
const CURSED_REMOVE_MESSAGE = '이쿠! 그것이 몸에서 떨어지지 않습니다! 저주받은 물건 같군요.'

/** 저주 걸린 착용 갑옷. */
function cursedArmor(owner: string): ObjectInstance {
  return makeObjectInstance({
    _id: `${owner}-armor`,
    owner: { type: 'character', id: owner },
    name: '갑옷',
    keys: ['갑옷'],
    type: ARMOR,
    wearflag: 1,
    armor: 3,
    shotsmax: 10,
    shotscur: 10,
    equipped: true,
    slot: 0,
    flags: flagsHex(OCURSE),
  })
}

const ally = grantFear(
  makeCharacter({ _id: ALLY_ID, name: '조력자', accountId: 'acc-2' }),
  INDEFINITE_UNTIL,
)
const watcher = makeCharacter({ _id: WATCHER_ID, name: '구경꾼', accountId: 'acc-3' })

/** 시전자 — 불제자, 도력 50, 저주해소 습득, 공포와 저주 갑옷. 같은 방에 조력자(공포·저주 갑옷)와 구경꾼. */
function setup(options: ItemUseSetupOptions = {}): ItemUseHarness {
  const h = setupItemUse({
    others: [ally, watcher],
    ...options,
    inventory: [cursedArmor(actor.characterId), ...(options.inventory ?? [])],
    character: {
      class: CLERIC,
      level: 50,
      mpCurrent: 50,
      spells: knownSpells(SPELL_NO.SREMOV),
      statusEffects: { fear: { until: INDEFINITE_UNTIL } },
      ...options.character,
    },
  })
  h.liveRegistry.register({ character: ally, inventory: [cursedArmor(ALLY_ID)] })
  return h
}

function cast(h: ItemUseHarness, command: ClientCommand): readonly ServerEvent[] {
  return eventsOf(createCastHandler(h.itemDeps)(command, actor))
}

function removeArmor(h: ItemUseHarness): readonly ServerEvent[] {
  const command: ClientCommand = { type: 'item:remove', target: '갑옷', id: 'c1' }
  return eventsOf(createRemoveHandler(h.itemCommandDeps)(command, actor))
}

function entryOf(h: ItemUseHarness, id: string) {
  const live = h.liveRegistry.get(id)
  if (live === undefined) throw new Error(`라이브 엔트리 없음: ${id}`)
  return live
}

/** 그 사람의 갑옷 저주와 공포가 남아 있는지. */
function afflictionOf(h: ItemUseHarness, id: string) {
  const { character, inventory } = entryOf(h, id)
  const armor = inventory.find(({ _id }) => _id === `${id}-armor`)
  return {
    cursed: F_ISSET(armor?.flags ?? NO_FLAGS, OCURSE),
    feared: character.statusEffects?.fear !== undefined,
  }
}

const AFFLICTED = { cursed: true, feared: true }
const FREE = { cursed: false, feared: false }

describe('저주해소 — 직접 시전', () => {
  it('자기 시전: 도력 18을 쓰고 자신의 저주와 공포를 풀며 관찰자에게 알린다', () => {
    const h = setup()
    const events = cast(h, castCommand(UNCURSE))

    expect(typesOf(events)).toEqual(['magic:cast', 'character:stats'])
    expect(events[0]).toEqual({
      type: 'magic:cast',
      outcome: 'restored',
      spellName: UNCURSE,
      effect: { kind: 'uncurse' },
      target: { kind: 'self' },
    })
    expectWireValid(events)
    expect(liveOf(h).character.mpCurrent).toBe(50 - 18)
    expect(afflictionOf(h, actor.characterId)).toEqual(FREE)
    expect(afflictionOf(h, ALLY_ID)).toEqual(AFFLICTED)
    expect(h.marks).toEqual([
      ['objectDirty', `${actor.characterId}-armor`],
      ['character', actor.characterId],
    ])
    expect(typesOf(receivedBy(h.sendToCharacter, WATCHER_ID))).toEqual(['magic:observed'])
  })

  it('타인 시전: 대상의 저주와 공포만 풀고 대상과 관찰자에게 알린다', () => {
    const h = setup()
    const events = cast(h, castCommand(UNCURSE, { target: '조력자' }))

    expect(typesOf(events)).toEqual(['magic:cast', 'character:stats'])
    expect(events[0]).toMatchObject({
      outcome: 'restored',
      effect: { kind: 'uncurse' },
      target: { kind: 'player', name: '조력자' },
    })
    expectWireValid(events)
    expect(liveOf(h).character.mpCurrent).toBe(50 - 18)
    expect(afflictionOf(h, ALLY_ID)).toEqual(FREE)
    expect(afflictionOf(h, actor.characterId)).toEqual(AFFLICTED)
    expect(h.marks).toEqual([
      ['objectDirty', `${ALLY_ID}-armor`],
      ['character', ALLY_ID],
      ['character', actor.characterId],
    ])
    const received = receivedBy(h.sendToCharacter, ALLY_ID)
    expect(typesOf(received)).toEqual(['character:stats', 'magic:received'])
    expect(received[1]).toMatchObject({ spellName: UNCURSE, effect: { kind: 'uncurse' } })
    expect(typesOf(receivedBy(h.sendToCharacter, WATCHER_ID))).toEqual(['magic:observed'])
  })

  it('도력 18이면 시전된다', () => {
    const h = setup({ character: { mpCurrent: 18 } })
    expect(typesOf(cast(h, castCommand(UNCURSE)))).toEqual(['magic:cast', 'character:stats'])
    expect(liveOf(h).character.mpCurrent).toBe(0)
  })

  it.each([
    ['도력 17', { mpCurrent: 17 }, '당신의 도력이 부족합니다.'],
    ['미습득', { spells: knownSpells() }, '당신은 아직 그런 주문을 터득하지 못했습니다.'],
  ])('%s이면 원본 문구로 거부하고 아무것도 바꾸지 않는다', (_label, character, message) => {
    const h = setup({ character })
    const before = liveOf(h)
    const events = cast(h, castCommand(UNCURSE, { id: 'req-1' }))

    expect(events).toEqual([
      { type: 'error', code: 'rule_rejected', message, correlationId: 'req-1' },
    ])
    expect(liveOf(h)).toBe(before)
    expect(h.marks).toEqual([])
  })

  it('spell_fail이면 도력만 줄고 저주와 공포는 그대로다', () => {
    const h = setup({ rng: maxRollRng, character: { level: 1 } })
    const events = cast(h, castCommand(UNCURSE))

    expect(events[0]).toMatchObject({ type: 'magic:cast', outcome: 'failed' })
    expect(liveOf(h).character.mpCurrent).toBe(50 - 18)
    expect(afflictionOf(h, actor.characterId)).toEqual(AFFLICTED)
    expect(h.markObjectDirty).not.toHaveBeenCalled()
  })

  it('시전 전에는 저주로 거부되던 벗기가 시전 뒤에는 된다', () => {
    const h = setup()
    expect(removeArmor(h)).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: CURSED_REMOVE_MESSAGE,
        correlationId: 'c1',
      },
    ])

    cast(h, castCommand(UNCURSE))

    expect(typesOf(removeArmor(h))).toEqual(['inventory:updated', 'item:unequipped'])
    expect(liveOf(h).inventory).toEqual([
      { ...cursedArmor(actor.characterId), flags: NO_FLAGS, equipped: false, slot: null },
    ])
  })
})

describe('저주해소 — 아이템', () => {
  /** 저주해소비전(실데이터 원형)으로 만든 두루마리. */
  function uncurseScroll(): ObjectInstance {
    const template = loadObjectTemplates().get(UNCURSE_SCROLL_OBJNUM)
    if (template === undefined) throw new Error('저주해소비전 원형 없음')
    return makeScroll({ ...template, keys: [...template.keys] })
  }

  /** 주문을 모르고 도력도 없는 사람 — 아이템 경로는 습득과 도력을 보지 않는다. */
  const unskilled = { mpCurrent: 0, spells: knownSpells() }

  it('저주해소비전을 읽으면 저주와 공포가 풀리고 두루마리가 사라진다', () => {
    const h = setup({ inventory: [uncurseScroll()], character: unskilled })
    const events = runRead(h)

    expect(events[0]).toEqual({
      type: 'magic:cast',
      outcome: 'restored',
      spellName: UNCURSE,
      effect: { kind: 'uncurse' },
      target: { kind: 'self' },
      delivery: 'scroll',
    })
    expect(events.at(-2)).toEqual({
      type: 'item:consumed',
      action: 'read',
      itemName: '저주해소비전',
    })
    expect(events.at(-1)).toEqual({ type: 'inventory:removed', ids: ['scr-1'] })
    expectWireValid(events)
    expect(afflictionOf(h, actor.characterId)).toEqual(FREE)
    // 소비가 푼 저주를 덮어쓰지 않는다.
    expect(liveOf(h).inventory.map(({ _id }) => _id)).toEqual([`${actor.characterId}-armor`])
    expect(typesOf(receivedBy(h.sendToCharacter, WATCHER_ID))).toContain('magic:observed')
  })

  it('저주해소비전을 같은 방 사람에게 읽어 주면 그 사람만 풀린다', () => {
    const h = setup({ inventory: [uncurseScroll()], character: unskilled })
    const events = runRead(h, readCommand({ objectId: 'scr-1', castTarget: '조력자' }))

    expect(events[0]).toMatchObject({ outcome: 'restored', target: { kind: 'player' } })
    expect(events.at(-1)).toEqual({ type: 'inventory:removed', ids: ['scr-1'] })
    expect(afflictionOf(h, ALLY_ID)).toEqual(FREE)
    expect(afflictionOf(h, actor.characterId)).toEqual(AFFLICTED)
  })

  it('물약은 물약 문구 키(item)를 싣고 시전 관찰 통지를 보내지 않는다', () => {
    const potion = makePotion({ magicpower: UNCURSE_POWER })
    const h = setup({ inventory: [potion], character: unskilled })
    const events = runDrink(h)

    expect(events[0]).toMatchObject({
      outcome: 'restored',
      effect: { kind: 'uncurse' },
      delivery: 'potion',
      notice: 'item',
    })
    expectWireValid(events)
    expect(afflictionOf(h, actor.characterId)).toEqual(FREE)
    expect(typesOf(receivedBy(h.sendToCharacter, WATCHER_ID))).not.toContain('magic:observed')
  })

  it('막대는 시전 문구 키(cast, 와이어 생략)이고 관찰자에게 알린다', () => {
    const h = setup({ inventory: [makeWand({ magicpower: UNCURSE_POWER })], character: unskilled })
    const events = runZap(h)

    expect(events[0]).toMatchObject({ effect: { kind: 'uncurse' }, delivery: 'wand' })
    expect(events[0]).not.toHaveProperty('notice')
    expect(afflictionOf(h, actor.characterId)).toEqual(FREE)
    expect(typesOf(receivedBy(h.sendToCharacter, WATCHER_ID))).toContain('magic:observed')
  })

  it('저주 걸린 착용 막대로 풀면 막대의 저주도 풀리고 충전만 준다', () => {
    const wand = makeWand({
      magicpower: UNCURSE_POWER,
      equipped: true,
      slot: 16,
      shotscur: 5,
      flags: flagsHex(OCURSE),
    })
    const h = setup({ inventory: [wand], character: unskilled })
    runZap(h)

    // 소비가 명령 시작 때의 문서를 다시 쓰면 저주가 되살아난다.
    expect(liveOf(h).inventory.find(({ _id }) => _id === wand._id)).toEqual({
      ...wand,
      flags: NO_FLAGS,
      shotscur: 4,
    })
  })
})
