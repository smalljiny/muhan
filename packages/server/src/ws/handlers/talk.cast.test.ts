import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  SPELL_NO,
  type Character,
  type CreatureInstance,
  type ServerEvent,
  type TalkEntry,
} from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { grantPoison, INDEFINITE_UNTIL } from '../../combat/statusEffects.js'
import { talkFileKey } from '../../talk/talkCorpus.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { MDINVI, MTALKS } from '../../world/hexFlags.js'
import { flagsHex } from '../../world/roomFixtures.testutil.js'
import { createPresenceBroadcaster } from '../presenceBroadcaster.js'
import { normalizeHandlerEvents } from '../router.js'
import type { TalkHandlerDeps } from '../talkDeps.js'
import { NOW, receivedBy } from './attack.testutil.js'
import { makeSpellWorld } from './spellWorld.testutil.js'
import { createTalkHandler } from './talk.js'
import {
  monster,
  MONSTER_MP,
  MONSTER_NAME,
  OBSERVER_ID,
  player,
  PLAYER_HP,
  PLAYER_ID,
  setupTalkCast,
} from './talkCast.testutil.js'

/**
 * talk:ask 핸들러 — 주문 행동의 응답·관찰자·사망 통지 순서(docs/specs/monster-talk.md §주문 행동). 실행기 갈래의
 * 세부 결과는 `talkCast.*.test.ts`가 본다.
 *
 * `resolveActorFlags`는 라이브 문서를 그때그때 읽는다 — 항상 빈 값을 주는 스텁은 은둔법이 방금 켠 투명으로
 * 관찰자가 걸러지는 회귀를 숨긴다.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

/** 투명을 감지하는 관찰자. */
const SEER_ID = 'char-3'
const INVISIBLE = { [String(SPELL_NO.SINVIS)]: { until: NOW + 100 } }
const DETECTING = { [String(SPELL_NO.SDINVI)]: { until: NOW + 100 } }
const SPELLS = ['해독', '회복', '뇌전', '공포', '은둔법', '성현진', '귀환', '동설주'] as const
type SpellName = (typeof SPELLS)[number]

/** 주문 이름이 곧 키워드인 말뭉치. */
const ENTRIES: readonly TalkEntry[] = [
  ...SPELLS.map((spell) => ({
    key: spell,
    response: `${spell} 응답`,
    action: { kind: 'cast' as const, spell },
  })),
  { key: '안녕', response: '안녕 응답', action: null },
]

interface CastTalkOptions {
  readonly creature?: Partial<CreatureInstance>
  readonly character?: Partial<Character>
}

/** 실 레지스트리·송신기·사망 seam·presence 방송기 위에 대화 핸들러를 세운다. */
function setupCastTalk(options: CastTalkOptions = {}) {
  const creature = monster(SPELLS, { flags: flagsHex(MDINVI, MTALKS), ...options.creature })
  const h = setupTalkCast({ creature, character: player(options.character) })
  h.liveRegistry.register({
    character: makeCharacter({ _id: SEER_ID, name: '도사', buffs: DETECTING }),
    inventory: [],
  })
  h.room.occupants.add(SEER_ID)
  const resolveActorFlags = (id: string): string => {
    const live = h.liveRegistry.get(id)
    return live === undefined ? '' : composeCharacterFlags(live.character, NOW)
  }
  const { resolveCharacterName, sendToRoom, logger } = h.deps
  const deps: TalkHandlerDeps = {
    ...h.deps,
    liveRegistry: h.liveRegistry,
    resolveActorFlags,
    presence: createPresenceBroadcaster({
      resolveCharacterName,
      resolveActorFlags,
      sendToRoom,
      logger,
    }),
    resolveRoom: () => h.room,
    now: () => NOW,
    releaseStealth: h.releaseStealth,
    markObjectDirty: vi.fn(),
    markCharacterDirtyRelocating: vi.fn(),
    newObjectId: () => '650000000000000000000001',
    objectTemplates: new Map(),
    corpus: new Map([[talkFileKey(creature), ENTRIES]]),
    spellWorld: makeSpellWorld([h.room]),
  }
  const handler = createTalkHandler(deps)
  /** 핸들러의 반환 그대로 — 사망 갈래만 undefined다. */
  const ask = (keyword: SpellName | '안녕') =>
    handler(
      { type: 'talk:ask', target: MONSTER_NAME, keyword },
      { accountId: 'acc-1', characterId: PLAYER_ID },
    )
  const sentTo = (id: string): ServerEvent[] => receivedBy(h.sendToCharacter, id)
  return { ...h, creature, ask, sentTo }
}

const types = (events: readonly ServerEvent[]): string[] => events.map(({ type }) => type)

function replied(keyword: string, action?: object): object {
  const reply = { kind: 'said', text: `${keyword} 응답` }
  const event = { type: 'talk:replied', creatureName: MONSTER_NAME, reply }
  return action === undefined ? event : { ...event, action }
}

function observed(keyword: string, action?: object): object {
  const actor = { characterId: PLAYER_ID, name: '무한도사' }
  return { ...replied(keyword, action), type: 'talk:observed', actor, keyword }
}

const cast = (spellName: SpellName, result: object): object => ({ kind: 'cast', spellName, result })
const CONCEALED: unknown = expect.objectContaining({
  type: 'world:presence',
  change: { change: 'concealed', announce: false },
})

afterEach(() => {
  vi.clearAllMocks()
})

describe('createTalkHandler — 주문 행동의 응답 순서(A3, command8.c:928-968)', () => {
  it('지원 — stats를 먼저 보내고 응답만 돌려준다', () => {
    const h = setupCastTalk({ character: grantPoison(player(), INDEFINITE_UNTIL, 10) })
    const events = normalizeHandlerEvents(h.ask('해독'))

    const effect = { kind: 'cure', status: 'poison' }
    expect(types(h.sentTo(PLAYER_ID))).toEqual(['character:stats'])
    expect(events).toEqual([replied('해독', cast('해독', { kind: 'support', effect }))])
    expect(h.sentTo(OBSERVER_ID)).toEqual([observed('해독', cast('해독', { kind: 'support' }))])
  })

  it('버프 — 응답만 돌려주고 관찰자도 버프를 본다', () => {
    const h = setupCastTalk()
    const action = cast('성현진', { kind: 'buff', effect: 'bless' })

    expect(h.ask('성현진')).toEqual([replied('성현진', action)])
    expect(h.sentTo(OBSERVER_ID)).toEqual([observed('성현진', action)])
  })

  it('공격 생존 — 응답 뒤에 stats를 붙이고 관찰자에게 수치를 보이지 않는다', () => {
    const h = setupCastTalk()
    const events = normalizeHandlerEvents(h.ask('뇌전'))

    const hit = { kind: 'offensive', damage: expect.any(Number) as unknown, died: false }
    expect(events).toEqual([
      replied('뇌전', cast('뇌전', hit)),
      expect.objectContaining({
        type: 'character:stats',
        hpCurrent: h.characterOf().hpCurrent,
      }),
    ])
    expect(h.characterOf().hpCurrent).toBeLessThan(PLAYER_HP)
    expect(h.sentTo(PLAYER_ID)).toEqual([])
    expect(h.sentTo(OBSERVER_ID)).toEqual([
      observed('뇌전', cast('뇌전', { kind: 'offensive', died: false })),
    ])
  })

  it('공포 — 응답 뒤에 stats를 붙인다', () => {
    const h = setupCastTalk()
    const action = cast('공포', { kind: 'debuff', effect: 'fear' })
    const events = normalizeHandlerEvents(h.ask('공포'))

    expect(events[0]).toEqual(replied('공포', action))
    expect(types(events)).toEqual(['talk:replied', 'character:stats'])
    expect(h.sentTo(OBSERVER_ID)).toEqual([observed('공포', action)])
  })
})

describe('createTalkHandler — 주문으로 죽음', () => {
  function kill() {
    const h = setupCastTalk({ character: { hpCurrent: 1 } })
    return { h, returned: h.ask('뇌전') }
  }

  it('반환은 undefined이고 본인은 응답 → 사망 공지 → 부활 알림 순서로 받는다', () => {
    const { h, returned } = kill()

    expect(returned).toBeUndefined()
    expect(types(h.sentTo(PLAYER_ID))).toEqual([
      'talk:replied',
      'chat:notice',
      'world:room',
      'inventory:snapshot',
      'character:stats',
    ])
    const [reply, notice] = h.sentTo(PLAYER_ID)
    const hit = { kind: 'offensive', damage: expect.any(Number) as unknown, died: true }
    expect(reply).toEqual(replied('뇌전', cast('뇌전', hit)))
    expect(notice).toMatchObject({
      notice: { kind: 'died', killer: { kind: 'creature', name: MONSTER_NAME } },
    })
    expect(h.firePlayerDeath).toHaveBeenCalledTimes(1)
  })

  it('관찰자는 죽음을 실은 관찰 통지를 사망 공지보다 먼저 받는다', () => {
    const { h } = kill()

    const seen = h.sentTo(OBSERVER_ID)
    expect(seen[0]).toEqual(observed('뇌전', cast('뇌전', { kind: 'offensive', died: true })))
    expect(types(seen).indexOf('chat:notice')).toBeGreaterThan(0)
  })

  it('응답 송신이 던져도 사망을 처리한다', () => {
    const h = setupCastTalk({ character: { hpCurrent: 1 } })
    h.sendToCharacter.mockImplementation((_id, event) => {
      if (event.type === 'talk:replied') throw new Error('소켓 끊김')
    })

    expect(h.ask('뇌전')).toBeUndefined()
    expect(h.firePlayerDeath).toHaveBeenCalledTimes(1)
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })
})

describe('createTalkHandler — 효과가 없는 주문은 관찰자에게 행동을 싣지 않는다', () => {
  it.each<{ name: string; spell: SpellName; creature?: Partial<CreatureInstance>; kind?: string }>([
    { name: '사과(직업 게이트)', spell: '회복', kind: 'castApology' },
    { name: '거부(적대)', spell: '해독', creature: { enemies: [PLAYER_ID] }, kind: 'castRefused' },
    { name: '무출력(미이식)', spell: '귀환' },
    { name: '무출력(마법사 전용)', spell: '동설주' },
  ])('$name', ({ spell, creature, kind }) => {
    const h = setupCastTalk({ creature })

    expect(h.ask(spell)).toEqual([replied(spell, kind === undefined ? undefined : { kind })])
    expect(h.sentTo(OBSERVER_ID)).toEqual([observed(spell)])
    expect(h.characterOf().hpCurrent).toBe(PLAYER_HP)
  })
})

describe('createTalkHandler — 키워드 응답이 아니면 주문을 걸지 않는다(command8.c:826-868)', () => {
  it('MTALKS가 없으면 주문 키워드에도 기본 대화를 한다', () => {
    const h = setupCastTalk({ creature: { flags: flagsHex(MDINVI), talk: '나무아미타불' } })

    expect(h.ask('뇌전')).toEqual([
      { ...replied('뇌전'), reply: { kind: 'said', text: '나무아미타불' } },
    ])
    expect(h.creature.mpcur).toBe(MONSTER_MP)
  })

  it('대화 파일이 없는 silent 몬스터는 주문을 걸지 않는다', () => {
    const h = setupCastTalk()
    h.creature.level = 26

    expect(h.ask('뇌전')).toEqual([{ ...replied('뇌전'), reply: { kind: 'silent' } }])
    expect(h.sentTo(OBSERVER_ID)).toEqual([])
    expect(h.creature.mpcur).toBe(MONSTER_MP)
  })
})

describe('createTalkHandler — 투명과 관찰자 통지', () => {
  it('은둔법 — 감지 없는 관찰자도 대화를 본 뒤에 concealed를 받는다', () => {
    const h = setupCastTalk()
    const action = cast('은둔법', { kind: 'buff', effect: 'invisibility' })

    expect(h.ask('은둔법')).toEqual([replied('은둔법', action)])
    expect(h.sentTo(OBSERVER_ID)).toEqual([observed('은둔법', action), CONCEALED])
    // 감지하는 관찰자의 목록에서는 사라지지 않으므로 대화만 받는다.
    expect(h.sentTo(SEER_ID)).toEqual([observed('은둔법', action)])
  })

  it.each(['안녕', '은둔법', '성현진'] as const)(
    '대화 전부터 투명하면 "%s" 대화는 감지하는 관찰자만 받는다',
    (keyword) => {
      const h = setupCastTalk({ character: { buffs: INVISIBLE } })
      h.ask(keyword)

      expect(h.sentTo(OBSERVER_ID)).toEqual([])
      expect(types(h.sentTo(SEER_ID))).toEqual(['talk:observed'])
    },
  )
})
