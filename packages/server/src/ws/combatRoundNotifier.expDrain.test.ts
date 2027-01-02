import { describe, expect, it, vi } from 'vitest'
import type { ServerEvent } from 'shared'
import type { CombatRoundReport } from '../combat/index.js'
import { DEFAULT_REVIVE_ROOM } from '../progression/death.js'
import { F_SET, PDINVI, PINVIS } from '../world/hexFlags.js'
import { makeCreature } from '../world/roomFixtures.testutil.js'
import { createCombatRoundNotifier, type CombatRoundNotifierDeps } from './combatRoundNotifier.js'
import {
  fightRoom,
  makeOutcome,
  makeReport,
  makeState,
  reviveRoom,
  setup,
  type NotifierHarness,
} from './combatRoundNotifier.testutil.js'

/** 라운드 통지기의 경험치 흡수 통지(#396) — 방에는 사실만, 본인에게는 양과 새 경험치를 알린다. */

const EXP_AFTER = 800
const NO_DAMAGE = { kind: 'melee', outcome: makeOutcome({ damage: 0 }) } as const
const ISIS = makeCreature('m1', '이시스')

interface Fight {
  readonly occupants?: readonly string[]
  /** 라운드 끝 hp — 시작은 50이다. */
  readonly hp?: number
  readonly report?: Partial<CombatRoundReport>
  readonly deps?: Partial<CombatRoundNotifierDeps>
  readonly prepare?: (h: NotifierHarness) => void
}

/** 표적 t1이 경험치 200을 잃은 라운드를 통지한다. 문서에는 이미 줄어든 경험치가 들어 있다. */
function notify({ occupants = ['t1', 'o1'], hp = 50, report, deps, prepare }: Fight = {}) {
  const room = fightRoom(...occupants)
  const h = setup([room, reviveRoom()])
  h.place('t1', { hp: 50, mp: 10, exp: EXP_AFTER })
  h.combatRegistry.register(makeState('t1', hp, 10))
  prepare?.(h)
  createCombatRoundNotifier({ ...h.deps, ...deps })(
    makeReport(room, { creature: ISIS, incoming: NO_DAMAGE, expDrained: 200, ...report }),
  )
  return h
}

function eventsOf<T extends ServerEvent['type']>(h: NotifierHarness, type: T, to?: string) {
  return h.sent
    .filter((sent) => to === undefined || sent.to === to)
    .map(({ event }) => event)
    .filter((event): event is Extract<ServerEvent, { type: T }> => event.type === type)
}

const observersOf = (h: NotifierHarness): string[] =>
  h.sent.filter(({ event }) => event.type === 'combat:drainObserved').map(({ to }) => to)

describe('라운드 통지기 — 경험치 흡수', () => {
  it('되쓰기 → 방 → 본인 요약 → 스탯 순서로 알린다', () => {
    let sentAtWriteBack: number | undefined
    const h = notify({
      hp: 30,
      prepare: ({ deps, sent }) =>
        deps.markCharacterDirty.mockImplementation(() => {
          sentAtWriteBack = sent.length
        }),
    })

    expect(sentAtWriteBack).toBe(0)
    expect(h.order()).toEqual(['combat:drainObserved>o1', 'combat:round>t1', 'character:stats>t1'])
    expect(eventsOf(h, 'combat:drainObserved')).toEqual([
      {
        type: 'combat:drainObserved',
        creature: { instanceId: 'm1', name: '이시스' },
        target: { characterId: 't1', name: '표적' },
      },
    ])
  })

  it('본인 요약에 잃은 양을 싣고, 반격만 한 사람의 요약에는 싣지 않는다', () => {
    const h = notify({
      occupants: ['t1', 'c1'],
      report: { counters: [{ characterId: 'c1', outcome: makeOutcome(), creatureHpAfter: 95 }] },
    })
    expect(eventsOf(h, 'combat:round', 't1')[0]?.received).toMatchObject({ expDrained: 200 })
    const counterOnly = eventsOf(h, 'combat:round', 'c1')
    expect(counterOnly).toHaveLength(1)
    expect(JSON.stringify(counterOnly[0])).not.toContain('expDrained')
    expect(observersOf(h)).toEqual(['c1'])
  })

  it.each([
    ['피해가 0이어도', 50],
    ['HP도 줄었으면', 30],
  ])('%s 새 경험치를 담은 스탯이 한 번 간다', (_label, hp) => {
    const stats = eventsOf(notify({ hp }), 'character:stats')
    expect(stats).toHaveLength(1)
    expect(stats[0]).toMatchObject({ experience: EXP_AFTER })
  })

  it('경험치 수령자와 겹쳐도 스탯은 한 번이다', () => {
    const h = notify({ prepare: ({ awarded }) => awarded.ids.add('t1') })
    expect(eventsOf(h, 'character:stats')).toHaveLength(1)
  })

  it('잃은 양이 0이면 방과 본인에게 알리되 스탯은 보내지 않는다', () => {
    const h = notify({ report: { expDrained: 0 } })
    expect(h.order()).toEqual(['combat:drainObserved>o1', 'combat:round>t1'])
    expect(eventsOf(h, 'combat:round')[0]?.received).toMatchObject({ expDrained: 0 })
  })

  it('발동하지 않으면 요약만 간다', () => {
    const h = notify({ report: { expDrained: null } })
    expect(h.order()).toEqual(['combat:round>t1'])
    expect(eventsOf(h, 'combat:round')[0]?.received).toMatchObject({ expDrained: null })
  })

  it.each<[string, Fight]>([
    ['몬스터 이름이 빔', { report: { creature: makeCreature('m1', '') } }],
    ['표적 이름이 빔', { deps: { resolveCharacterName: () => '' } }],
    ['표적 이름을 모름', { deps: { resolveCharacterName: () => undefined } }],
  ])('%s — 방 통지만 생략한다', (_label, input) => {
    expect(notify(input).order()).toEqual(['combat:round>t1', 'character:stats>t1'])
  })

  it('투명한 표적의 흡수는 그를 감지하는 관찰자에게만 간다', () => {
    const flags: Record<string, string> = { t1: F_SET('', PINVIS), x1: F_SET('', PDINVI) }
    const h = notify({
      occupants: ['t1', 'o1', 'x1'],
      deps: { resolveActorFlags: (id) => flags[id] ?? '' },
    })
    expect(observersOf(h)).toEqual(['x1'])
  })

  it('방 전송이 던져도 나머지 단계가 이어진다', () => {
    const h = notify({
      deps: {
        sendToRoom: vi.fn(() => {
          throw new Error('send failed')
        }),
      },
    })
    expect(h.order()).toEqual(['combat:round>t1', 'character:stats>t1'])
    expect(h.logger.error).toHaveBeenCalled()
  })

  it('표적이 다른 방에서 부활해도 싸운 방에 알린다', () => {
    const room = fightRoom('o1')
    const revive = reviveRoom('t1', 'r1')
    const h = setup([room, revive])
    h.place('t1', { hp: 200, mp: 40, exp: EXP_AFTER, room: DEFAULT_REVIVE_ROOM })
    h.combatRegistry.register(makeState('t1', 200, 40))

    createCombatRoundNotifier(h.deps)(
      makeReport(room, { creature: ISIS, playerDeaths: ['t1'], expDrained: 200 }),
    )

    expect(observersOf(h)).toEqual(['o1'])
    expect(h.order().slice(0, 3)).toEqual([
      'combat:drainObserved>o1',
      'combat:round>t1',
      'character:stats>t1',
    ])
    expect(eventsOf(h, 'character:stats')).toHaveLength(1)
  })
})
