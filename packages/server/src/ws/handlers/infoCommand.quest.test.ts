import { describe, expect, it, vi } from 'vitest'
import { setupInfo } from './infoCommand.testutil.js'

/** 정보 결과의 임무 진행 수(quest-completion-rewards 스펙 §3.5) — 1번부터 끊기지 않고 완료한 개수. */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

describe('정보 info — questProgress', () => {
  it.each([
    ['기록 없음', undefined, 0],
    ['1·2·4 완료', [1, 2, 4], 2],
    ['1번 미완료', [2, 3], 0],
  ])('%s', (_label, completedQuests, questProgress) => {
    const h = setupInfo({ character: { completedQuests } })

    expect(h.run({ action: 'info' })).toEqual([
      expect.objectContaining({ type: 'info:result', action: 'info', questProgress }),
    ])
  })
})
