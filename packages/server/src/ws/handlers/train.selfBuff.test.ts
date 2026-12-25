import { describe, it, expect } from 'vitest'
import { effectiveStatsAt, StatIndex, upLevel } from 'shared'
import { trainingFlagsForClass } from '../../progression/train.testutil.js'
import {
  NOW,
  SUCCESS_LEVEL,
  makeDeps,
  makeRoom,
  makeSuccessChar,
  run,
} from './trainHandler.testutil.js'

/**
 * progress:train 성공 응답의 능력치 — `progress:trained.stats`와 뒤이은 `character:stats.stats`가 같은 유효값이다
 * (class-self-buff-skills D4, 계획 OQ2). 확정 문서의 `stats`는 base(+성장분)다. 활성 기술이 없을 때의 값은
 * `train.test.ts`·`train.upDmg.test.ts`가 그대로 고정한다.
 */

const CLERIC = 3

describe('createTrainHandler — 자기 강화 기술 활성 중 연마', () => {
  it('참선(지식 +3) 활성 → progress:trained·character:stats의 stats가 둘 다 유효값이고 같다, 문서는 base', () => {
    const before = makeSuccessChar({
      class: CLERIC,
      stats: [10, 11, 12, 13, 14],
      selfBuffs: { meditate: { until: NOW + 60, readyAt: NOW + 700 } },
    })
    const h = makeDeps({
      live: { character: before },
      room: makeRoom(1, trainingFlagsForClass(CLERIC)),
    })

    const events = run(h.deps, { type: 'progress:train' })

    const after = h.registry.get('char-1')?.character
    if (after === undefined) throw new Error('라이브 엔트리 없음')
    expect(after.level).toBe(SUCCESS_LEVEL + 1)
    const trained = events[0]
    const stats = events[1]
    if (trained?.type !== 'progress:trained') throw new Error('progress:trained 아님')
    if (stats?.type !== 'character:stats') throw new Error('character:stats 아님')

    const effective = effectiveStatsAt(after, NOW)
    expect(effective[StatIndex.intelligence]).toBe(after.stats[StatIndex.intelligence] + 3)
    expect(trained.stats).toEqual(effective)
    expect(stats.stats).toEqual(effective)
    expect(trained.stats).toEqual(stats.stats)
    // 확정 문서는 base(+성장분) — 유효값을 문서에 쓰지 않는다. 성장분은 같은 base 문서의 upLevel과 같다.
    expect(after.stats).toEqual(upLevel(before).stats)
    expect(after.stats).not.toEqual(effective)
  })
})
