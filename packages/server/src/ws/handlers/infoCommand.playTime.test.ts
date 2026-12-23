import { describe, expect, it, vi } from 'vitest'
import { PLAYED_SECONDS_MAX, type Character } from 'shared'
import { actor, setupInfo, type InfoHarness } from './infoCommand.testutil.js'

/** 정보 결과의 누적 접속 시간(play-time-display 스펙 §3.2) — 라이브 값을 정산하지 않고 그대로 싣는다. */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

function liveCharacter(h: InfoHarness): Character {
  const live = h.liveRegistry.get(actor.characterId)
  if (live === undefined) throw new Error('행위자 라이브 엔트리가 없다')
  return live.character
}

describe('정보 info — playedSeconds', () => {
  it.each([
    ['0초', 0],
    ['하루를 넘긴 값', 97_925],
    ['상한', PLAYED_SECONDS_MAX],
  ])('필드가 있으면 그대로 싣는다 — %s', (_label, playedSeconds) => {
    const h = setupInfo({ character: { playedSeconds } })

    expect(h.run({ action: 'info' })).toEqual([
      expect.objectContaining({ type: 'info:result', action: 'info', playedSeconds }),
    ])
  })

  it('필드가 없으면 0을 싣는다', () => {
    const h = setupInfo()
    expect(liveCharacter(h)).not.toHaveProperty('playedSeconds')

    expect(h.run({ action: 'info' })).toEqual([
      expect.objectContaining({ type: 'info:result', action: 'info', playedSeconds: 0 }),
    ])
  })

  it.each([
    ['필드 있음', { playedSeconds: 97_925 }],
    ['필드 없음', {}],
  ])('명령 뒤에도 라이브 캐릭터가 그대로다 — %s', (_label, character) => {
    const h = setupInfo({ character })
    const live = liveCharacter(h)
    const before = structuredClone(live)

    h.run({ action: 'info' })

    expect(liveCharacter(h)).toBe(live)
    expect(live).toStrictEqual(before)
  })
})
