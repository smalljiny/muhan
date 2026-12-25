import { describe, expect, it, vi } from 'vitest'
import { SPELL_NO, type Character, type ServerEvent, type TalkEntry } from 'shared'

// 굴림 결정성 — `pvpLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})
// 말을 걸면 뇌전을 거는 몬스터 하나로 말뭉치를 바꾼다.
vi.mock('../talk/talkCorpus.js', async (importOriginal) => {
  const entry: TalkEntry = {
    key: '이놈',
    response: '이놈 응답',
    action: { kind: 'cast', spell: '뇌전' },
  }
  return {
    ...(await importOriginal<typeof import('../talk/talkCorpus.js')>()),
    loadTalkCorpus: () => new Map([['검객-60', [entry]]]),
  }
})

import { playerSelfDice } from '../combat/attackStats.js'
import { BARBARIAN } from '../combat/constants.js'
import { INDEFINITE_UNTIL } from '../combat/statusEffects.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { WIELD_SLOT } from '../items/taxonomy.js'
import { MTALKS } from '../world/hexFlags.js'
import { RSUVIV, XCLIMB } from '../world/moveGates.js'
import {
  exitFlags,
  flagsHex,
  makeCreature,
  makeExitTo,
  roomFlags,
} from '../world/roomFixtures.testutil.js'
import { castCommand, nameOf } from './castFixtures.testutil.js'
import {
  ARENA,
  COUNTER_HIT,
  MISS,
  MONSTER_HIT,
  REVIVE,
  START_TICK,
  monster,
  useTrackedHarness,
} from './creatureTickLiveWorld.testutil.js'
import {
  AT_WAR,
  CASTER,
  DECLARED,
  EVERYONE,
  PEACE,
  PEOPLE,
  attack,
  enterWarWorld,
  type Notice,
  type PersonId,
  type WarWorld,
  type WarWorldOptions,
} from './familyWarWorld.testutil.js'
import { spellBits } from './handlers/talkCast.testutil.js'
import { INITIAL_HEAL_INTERVAL_SEC } from './healthPulseWiring.js'
import { combatRngScript } from './scriptedCombatRng.testutil.js'

/**
 * 전쟁 중의 죽음(family-war 스펙 §3.3) — 전쟁 상대에게 죽은 사람의 숙련과 장비, 두목이 죽은 뒤의 종전과 공지.
 * 죽음을 알리는 길마다 프로덕션 조립을 거쳐 같은 상태에 닿는지 본다.
 */

const harness = useTrackedHarness()

/** 죽으면 잃을 숙련과 장비. */
const SKILLS = {
  weaponProficiency: [50_000, 0, 0, 0, 0],
  realm: [0, 0, 0, 0],
} satisfies Partial<Character>
const GEAR = [
  makeObjectInstance({ _id: 'blade', name: '장검', equipped: true, slot: WIELD_SLOT }),
  makeObjectInstance({ _id: 'plate', name: '갑옷', equipped: true, slot: 0, armor: 5 }),
]

interface DeathRoute {
  readonly label: string
  readonly killer?: Partial<Character>
  readonly victim?: Partial<Character>
  /** 죽음을 거치면 적 목록이 바뀌어 사례마다 새로 만든다. */
  readonly creatures?: () => NonNullable<WarWorldOptions['arenaCreatures']>
  /** `victim`을 죽인다. 사람이 죽이는 길은 `killer`가 죽인다. */
  readonly kill: (h: WarWorld, victim: PersonId, killer: PersonId) => void
}

const KICK_DICE = playerSelfDice({ class: BARBARIAN, flags: flagsHex() })

const BY_MELEE: DeathRoute = {
  label: '근접 공격',
  kill: (h, victim, killer) => h.run(killer, attack(victim), COUNTER_HIT),
}
const BY_PERSON: readonly DeathRoute[] = [
  BY_MELEE,
  {
    label: '근접 기술',
    killer: { class: BARBARIAN },
    kill: (h, victim, killer) =>
      h.run(killer, { type: 'skill:melee', skill: 'kick', target: PEOPLE[victim].name }, [
        1,
        20,
        ...Array.from({ length: KICK_DICE.ndice }, () => 1),
      ]),
  },
  {
    label: '공격 주문',
    killer: CASTER,
    kill: (h, victim, killer) =>
      h.run(killer, castCommand(nameOf(SPELL_NO.SHURTS), { target: PEOPLE[victim].name }), [8]),
  },
]

const BY_POISON: DeathRoute = {
  label: '독',
  victim: { statusEffects: { poison: { until: INDEFINITE_UNTIL, interval: 0 } } },
  kill: (h) => {
    h.runHealthPulse()
    h.setNow(START_TICK + INITIAL_HEAL_INTERVAL_SEC + 1)
    combatRngScript.load([5])
    h.runHealthPulse()
  },
}
const byMonster = (victim: PersonId): DeathRoute => ({
  label: '몬스터',
  creatures: () => [monster(`${ARENA}:c0`, '고블린', { enemies: [victim] })],
  kill: (h) => {
    combatRngScript.load([MONSTER_HIT, MISS])
    h.runCreatureTick()
  },
})
const BY_OTHERS: readonly DeathRoute[] = [
  byMonster('foeBoss'),
  BY_POISON,
  {
    label: '낙상',
    victim: { stats: [16, 10, 12, 10, 14] },
    kill: (h, victim) => {
      h.arena.exits.push(makeExitTo('위', REVIVE, exitFlags(XCLIMB)))
      h.run(victim, { type: 'world:move', direction: '위' }, [49, 7])
    },
  },
  {
    label: '대화 주문',
    creatures: () => [
      makeCreature('swordsman', '검객', {
        level: 60,
        mpmax: 100,
        mpcur: 100,
        spells: spellBits('뇌전'),
        flags: flagsHex(MTALKS),
      }),
    ],
    kill: (h, victim) =>
      h.run(victim, { type: 'talk:ask', target: '검객', keyword: '이놈' }, [1, 1, 1]),
  },
]

/** 체력이 1인 사람을 죽인 뒤의 월드. 다른 사정이 없으면 `mate`가 죽인다. */
async function die(
  route: DeathRoute,
  victim: PersonId,
  {
    killer = 'mate',
    chaos = false,
    prepare,
    ...options
  }: WarWorldOptions & {
    readonly killer?: PersonId
    readonly chaos?: boolean
    readonly prepare?: (h: WarWorld) => void
  } = {},
): Promise<WarWorld> {
  const h = await enterWarWorld(harness, {
    arenaCreatures: route.creatures?.() ?? [],
    inventories: { [victim]: GEAR },
    ...options,
    docs: {
      [killer]: { ...route.killer, chaos },
      [victim]: { hpCurrent: 1, chaos, ...SKILLS, ...route.victim },
    },
  })
  prepare?.(h)
  route.kill(h, victim, killer)
  expect(h.live(victim).currentRoom).toBe(REVIVE)
  return h
}

const keptOf = (h: WarWorld, id: PersonId) => {
  const { weaponProficiency, realm } = h.live(id)
  return {
    skills: weaponProficiency?.[0] === SKILLS.weaponProficiency[0] && realm.every((v) => v === 0),
    worn: h.liveRegistry.get(id)?.inventory.filter(({ equipped }) => equipped).length,
    floor: h.arena.items.length,
  }
}
const KEPT = { skills: true, worn: 2, floor: 0 }

describe('전쟁 중의 죽음 — 숙련과 장비', () => {
  it.each(BY_PERSON)('전쟁 상대의 $label에 죽으면 잃지 않는다', async (route) => {
    expect(keptOf(await die(route, 'foe'), 'foe')).toEqual(KEPT)
  })

  it('숙련과 장비 말고는 전쟁이 없을 때의 PvP 사망과 같다', async () => {
    const outcome = (h: WarWorld) => {
      const { weaponProficiency: _skills, realm: _realm, ...character } = h.live('foe')
      return {
        character,
        hp: h.state('foe').hpCurrent,
        mp: h.state('foe').mpCurrent,
        revived: h.revive.occupants.has('foe'),
        notices: h.notices(),
        sent: h.allSent().map(([to, { type }]) => `${type}>${to}`),
      }
    }
    const extra = { chaos: true }
    const war = await die(BY_MELEE, 'foe', extra)
    const peace = await die(BY_MELEE, 'foe', { ...extra, status: PEACE })

    expect(outcome(war)).toEqual(outcome(peace))
    expect(keptOf(war, 'foe')).toEqual(KEPT)
    expect(keptOf(peace, 'foe')).toEqual({ skills: false, worn: 0, floor: 2 })
  })

  it.each([byMonster('foe'), BY_POISON])('$label에 죽으면 전쟁 중이어도 잃는다', async (route) => {
    const kept = keptOf(await die(route, 'foe'), 'foe')
    expect(kept).toMatchObject({ skills: false, worn: 0 })
    expect(kept.floor).toBeGreaterThan(0)
  })

  it.each(['third', 'foeBoss'] as const)('상대가 아닌 %s에게 죽으면 잃는다', async (killer) => {
    const h = await die(BY_MELEE, 'foe', { killer, chaos: true })
    expect(keptOf(h, 'foe')).toEqual({ skills: false, worn: 0, floor: 2 })
  })

  it('선포만 있으면 상대에게 죽어도 잃는다', async () => {
    const h = await die(BY_MELEE, 'foe', { chaos: true, status: DECLARED })
    expect(keptOf(h, 'foe')).toEqual({ skills: false, worn: 0, floor: 2 })
  })

  it('처치자가 라이브에 없으면 잃는다', async () => {
    const ghost: DeathRoute = {
      label: '떠난 처치자',
      kill: (h, victim) =>
        h.wiring.attackDeps.firePvpDeath(h.state(victim), h.arena, h.now(), 'gone'),
    }
    expect(keptOf(await die(ghost, 'foe'), 'foe')).toEqual({ skills: false, worn: 0, floor: 2 })
  })

  it('패거리는 죽는 시점의 라이브 문서에서 읽는다', async () => {
    const h = await die(BY_MELEE, 'foe', {
      chaos: true,
      prepare: ({ liveRegistry }) => {
        const live = liveRegistry.get('foe')
        if (live === undefined) throw new Error('라이브 엔트리 없음')
        liveRegistry.register({ ...live, character: { ...live.character, family: null } })
      },
    })
    expect(keptOf(h, 'foe')).toEqual({ skills: false, worn: 0, floor: 2 })
  })
})

const LOST: Notice = { kind: 'warLost', family: '사악' }
const toEveryone = (notice: unknown) => EVERYONE.map((to) => ({ to, notice }))
const DIED = expect.objectContaining({ kind: 'died', name: '나래' }) as unknown
const byRecipient = (h: WarWorld, kind: Notice['kind']) =>
  h
    .notices()
    .filter(({ notice }) => notice.kind === kind)
    .map(({ to }) => to)

describe('전쟁 중인 두목의 죽음 — 종전', () => {
  it.each([...BY_PERSON, ...BY_OTHERS])(
    '$label에 죽으면 끝나고 죽음 공지 바로 뒤에 모두에게 알린다',
    async (route) => {
      const h = await die(route, 'foeBoss')

      expect(h.war.current()).toEqual(PEACE)
      // 잡담듣기를 끈 사람도 받는다.
      expect(h.notices()).toEqual([...toEveryone(DIED), ...toEveryone(LOST)])
      const mine = h
        .eventsFor('foeBoss')
        .map((event: ServerEvent) =>
          event.type === 'chat:notice' ? event.notice.kind : event.type,
        )
      expect(mine.slice(mine.indexOf('died')).slice(0, 3)).toEqual([
        'died',
        'warLost',
        'world:room',
      ])
      expect(h.logger.error).not.toHaveBeenCalled()
    },
  )

  it.each([BY_MELEE, byMonster('foeBoss')])(
    '대련장의 $label에 죽으면 죽음 공지 없이 패전만 알린다',
    async (route) => {
      const h = await die(route, 'foeBoss', { arenaFlags: roomFlags(RSUVIV) })

      expect(h.war.current()).toEqual(PEACE)
      expect(h.notices()).toEqual(toEveryone(LOST))
    },
  )

  it('건 쪽의 두목이 죽어도 끝난다', async () => {
    const h = await die(BY_MELEE, 'boss', { killer: 'foe' })

    expect(h.war.current()).toEqual(PEACE)
    expect(h.notices().at(-1)?.notice).toEqual({ kind: 'warLost', family: '낭인' })
  })

  it('전쟁 상대에게 죽은 그 죽음에도 숙련과 장비를 잃지 않는다', async () => {
    expect(keptOf(await die(BY_MELEE, 'foeBoss'), 'foeBoss')).toEqual(KEPT)
  })

  it.each([
    ['두목이 아닌 패거리원', 'foe', AT_WAR],
    ['전쟁과 상관없는 두목', 'third', AT_WAR],
    ['선포만 받은 두목', 'foeBoss', DECLARED],
  ] as const)('%s이 죽어도 상태가 그대로다', async (_label, victim, status) => {
    const deaths = [
      await die(BY_MELEE, victim, { status, chaos: true }),
      await die(byMonster(victim), victim, { status }),
    ]
    for (const h of deaths) {
      expect(h.war.current()).toEqual(status)
      expect(byRecipient(h, 'died')).toEqual(EVERYONE)
      expect(byRecipient(h, 'warLost')).toEqual([])
    }
  })

  it('패거리를 옮긴 옛 두목이 죽어도 상태가 그대로다', async () => {
    const h = await die({ ...BY_MELEE, victim: { family: { id: 3 } } }, 'foeBoss', { chaos: true })
    expect(h.war.current()).toEqual(AT_WAR)
  })
})

describe('패전 단계의 격리', () => {
  const ROUTES = [BY_MELEE, byMonster('foeBoss')]

  it.each(ROUTES)('$label — 패전 단계가 던져도 뒤의 통지가 나간다', async (route) => {
    const h = await die(route, 'foeBoss', {
      prepare: ({ war }) => {
        vi.spyOn(war, 'change').mockImplementation(() => {
          throw new Error('종전 실패')
        })
      },
    })

    expect(h.logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ characterId: 'foeBoss', step: 'war-defeat' }),
      expect.any(String),
    )
    const mine = h.eventsFor('foeBoss').map(({ type }) => type)
    expect(mine).toContain('world:room')
    expect(mine).toContain('inventory:snapshot')
  })

  it.each(ROUTES)('$label — 죽음 공지가 던져도 전쟁이 끝난다', async (route) => {
    const h = await die(route, 'foeBoss', {
      prepare: ({ liveRegistry }) => {
        // 죽은 뒤의 첫 목록 조회가 죽음 공지의 것이다.
        const list = liveRegistry.list.bind(liveRegistry)
        let failed = false
        vi.spyOn(liveRegistry, 'list').mockImplementation(() => {
          if (!failed && liveRegistry.get('foeBoss')?.character.currentRoom === REVIVE) {
            failed = true
            throw new Error('목록 실패')
          }
          return list()
        })
      },
    })

    expect(h.logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ step: 'death-notice' }),
      expect.any(String),
    )
    expect(h.war.current()).toEqual(PEACE)
    expect(h.notices()).toEqual(toEveryone(LOST))
  })
})
