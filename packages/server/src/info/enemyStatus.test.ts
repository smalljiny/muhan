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
    // 정확한 경계 — st가 문턱과 같으면 아래 단계다(원본 `st > 12`·`> 10`·`> 7`·`> 4`).
    { hpcur: 10, hpmax: 15, cells: 10, tier: 'yellow' },
    { hpcur: 7, hpmax: 15, cells: 7, tier: 'magenta' },
    { hpcur: 4, hpmax: 15, cells: 4, tier: 'red' },
    // 음수 hpmax — 원본과 달리 방어적으로 0칸 red(info-commands.md 원본과의 차이).
    { hpcur: 5, hpmax: -10, cells: 0, tier: 'red' },
  ])('($hpcur, $hpmax) → $cells칸 $tier', ({ hpcur, hpmax, cells, tier }) => {
    expect(computeHpBar(hpcur, hpmax)).toEqual({ cells, tier })
  })
})
