import { describe, it, expect } from 'vitest'
import { createTickAwardCollector } from './tickAwardCollector.js'
import { withOpenerAwards } from './withOpenerAwards.js'

/**
 * 오프너 범위 수령자 수집 래퍼 — begin → 작업 → current 복사 → finally end 계약을 검증한다.
 */
describe('withOpenerAwards', () => {
  it('작업 중 기록된 수령자를 end() 전에 복사해 작업 반환값과 함께 돌려준다', () => {
    const openerAwards = createTickAwardCollector()

    const out = withOpenerAwards({ openerAwards }, () => {
      openerAwards.record(['a', 'b'])
      return 42
    })

    expect(out).toEqual({ value: 42, awardedIds: ['a', 'b'], quests: [] })
    // end()가 불렸다 — 범위 밖 기록은 무시되고 집합도 비었다.
    openerAwards.record(['c'])
    expect([...openerAwards.current()]).toEqual([])
  })

  it('작업 중 기록된 임무 결과를 처치 순서대로 함께 돌려준다', () => {
    const openerAwards = createTickAwardCollector()
    const quest = { characterId: 'a', outcome: { kind: 'completed', experience: 500 } } as const

    const out = withOpenerAwards({ openerAwards }, () => openerAwards.record(['a'], quest))

    expect(out.quests).toEqual([quest])
    // 다음 범위로 새지 않는다.
    expect(withOpenerAwards({ openerAwards }, () => undefined).quests).toEqual([])
  })

  it('범위 시작 시 이전 잔여 기록을 비운다(begin)', () => {
    const openerAwards = createTickAwardCollector()
    openerAwards.begin()
    openerAwards.record(['stale'])

    const out = withOpenerAwards({ openerAwards }, () => undefined)

    expect(out.awardedIds).toEqual([])
  })

  it('작업이 던져도 수집기를 끄고 예외를 그대로 전파한다(finally)', () => {
    const openerAwards = createTickAwardCollector()

    expect(() =>
      withOpenerAwards({ openerAwards }, () => {
        openerAwards.record(['a'])
        throw new Error('boom')
      }),
    ).toThrow('boom')

    openerAwards.record(['late'])
    expect([...openerAwards.current()]).toEqual([])
  })
})
