import { describe, expect, it, vi } from 'vitest'
import { createCombatRoundNotifier } from './combatRoundNotifier.js'
import {
  FIGHT_ROOM,
  fightRoom,
  makeOutcome,
  makeReport,
  makeState,
  setup,
} from './combatRoundNotifier.testutil.js'

/** 전투 디버그 로그 — "맞았는데 체력이 그대로다" 같은 상황을 서버 로그만으로 가를 수 있어야 한다. */

describe('몬스터 라운드 디버그 로그', () => {
  it('라운드마다 받은 피해·반격·몬스터 남은 체력을 한 줄로 남긴다', () => {
    const h = setup([fightRoom('t1')])
    h.place('t1', { hp: 50, mp: 10 })
    h.combatRegistry.register(makeState('t1', 30, 8))
    const debug = vi.fn()
    const report = makeReport(fightRoom('t1'), {
      incoming: { kind: 'melee', outcome: makeOutcome({ hit: true, damage: 20 }) },
      counters: [
        { characterId: 't1', outcome: makeOutcome({ hit: true, damage: 3 }), creatureHpAfter: 97 },
      ],
    })

    createCombatRoundNotifier({ ...h.deps, logger: { ...h.logger, debug } })(report)

    expect(debug).toHaveBeenCalledExactlyOnceWith(
      {
        roomId: FIGHT_ROOM,
        creatureInstanceId: report.creature.instanceId,
        creatureName: report.creature.name,
        creatureHp: report.creature.hpcur,
        targetId: 't1',
        incoming: { kind: 'melee', hit: true, damage: 20 },
        targetHpBefore: report.statsBefore.get('t1')?.hpCurrent,
        targetHp: 30,
        counters: [{ characterId: 't1', hit: true, damage: 3 }],
        monsterDied: false,
        playerDeaths: [],
      },
      '전투 라운드',
    )
  })

  it('시전 라운드는 시전 피해를 남기고, 로거가 던져도 통지를 계속한다', () => {
    const h = setup([fightRoom('t1')])
    h.place('t1', { hp: 50, mp: 10 })
    h.combatRegistry.register(makeState('t1', 30, 8))
    const debug = vi.fn(() => {
      throw new Error('sink')
    })
    const report = makeReport(fightRoom('t1'), { incoming: { kind: 'cast', damage: 20 } })

    createCombatRoundNotifier({ ...h.deps, logger: { ...h.logger, debug } })(report)

    expect(debug).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ incoming: { kind: 'cast', damage: 20 } }),
      '전투 라운드',
    )
    expect(h.order()).toEqual(['combat:round>t1', 'character:stats>t1'])
  })
})
