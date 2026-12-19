import { describe, expect, it } from 'vitest'

import { computeHpBar } from './enemyStatus.js'

describe('computeHpBar — display_status 칸 수·색 단계(creature.c:897-930, 스펙 §3.3)', () => {
  it.each([
    { hpcur: 100, hpmax: 100, cells: 15, tier: 'cyan' },
    { hpcur: 81, hpmax: 100, cells: 13, tier: 'cyan' },
    { hpcur: 80, hpmax: 100, cells: 12, tier: 'green' },
    { hpcur: 67, hpmax: 100, cells: 11, tier: 'green' },
    { hpcur: 47, hpmax: 100, cells: 8, tier: 'yellow' },
    { hpcur: 50, hpmax: 100, cells: 8, tier: 'yellow' },
    { hpcur: 27, hpmax: 100, cells: 5, tier: 'magenta' },
    { hpcur: 1, hpmax: 3, cells: 5, tier: 'magenta' },
    { hpcur: 26, hpmax: 100, cells: 4, tier: 'red' },
    { hpcur: 1, hpmax: 100, cells: 1, tier: 'red' },
    { hpcur: 0, hpmax: 100, cells: 0, tier: 'red' },
    { hpcur: -3, hpmax: 100, cells: 0, tier: 'red' },
    { hpcur: 5, hpmax: 0, cells: 0, tier: 'red' },
    { hpcur: 150, hpmax: 100, cells: 15, tier: 'cyan' },
  ])('($hpcur, $hpmax) → $cells칸 $tier', ({ hpcur, hpmax, cells, tier }) => {
    expect(computeHpBar(hpcur, hpmax)).toEqual({ cells, tier })
  })
})
