import { describe, it, expect, vi } from 'vitest'
import { SPELL_NO } from 'shared'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { flagsHex } from '../../world/roomFixtures.testutil.js'
import { PINVIS } from '../../world/hexFlags.js'
import { NOW, attackCommand, run, setup } from './attack.testutil.js'

// 하네스가 `composeCharacterFlags` 호출 계수를 초기화하므로 attack.test.ts와 같은 부분 mock(실 구현 위임)을 둔다.
vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

/**
 * 근접 공격의 사람 지목 투명 게이트(스펙 §3.9 행 4, D12) — `resolveAttackTarget`이 공격자를 관찰자로 넘겨
 * 공격자에게 투명한 사람을 후보에서 뺀다. 감지(PDINVI) 없는 공격자는 투명한 사람을 지목하면 PvP 게이트가
 * 아니라 없음 문구이고, 은둔감지술(SDINVI) 공격자는 같은 사람을 PvP 게이트(선악 거부)로 받는다.
 * 공격자 flags는 핸들러가 `composeCharacterFlags`로 합성하고, 대상 flags는 하네스의 `resolveActorFlags`로 준다.
 */
describe('createAttackHandler — 투명한 사람 지목', () => {
  const invisibleOther = (id: string): string => (id === 'char-2' ? flagsHex(PINVIS) : '')
  const other = makeCharacter({ _id: 'char-2', name: '타이' })

  it('감지 없는 공격자가 투명한 사람을 지목하면 없음 문구다', () => {
    const { handler } = setup({ others: [other], resolveActorFlags: invisibleOther })

    const events = run(handler, attackCommand('타이'))

    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      type: 'error',
      code: 'rule_rejected',
      message: '그런 것이 여기에 없습니다',
    })
  })

  it('은둔감지 중인 공격자는 투명한 사람을 PvP 게이트의 선악 거부로 받는다', () => {
    const seer = makeCharacter({
      _id: 'char-1',
      buffs: { [String(SPELL_NO.SDINVI)]: { until: NOW + 100 } },
    })
    const { handler } = setup({
      character: seer,
      others: [other],
      othersInCombat: true,
      resolveActorFlags: invisibleOther,
    })

    const events = run(handler, attackCommand('타이'))

    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      type: 'error',
      code: 'rule_rejected',
      message: '당신은 선하다는걸 아세요.',
    })
  })
})
