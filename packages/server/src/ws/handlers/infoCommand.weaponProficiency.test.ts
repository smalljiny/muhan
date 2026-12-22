import { describe, it, expect, vi } from 'vitest'
import type { Character } from 'shared'
import { setupInfo } from './infoCommand.testutil.js'

/** 정보 화면의 무기 사용 능력 다섯 칸(도·검·봉·창·궁) — command4.c:293-296. */

// setupInfo가 이 mock의 호출 기록을 지운다.
vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

function proficiencyCells(character: Partial<Character>): unknown {
  const events = setupInfo({ character }).run({ action: 'info' })
  expect(events).toHaveLength(1)
  const [event] = events
  if (event?.type !== 'info:result' || event.action !== 'info')
    throw new Error('정보 결과가 아니다')
  return event.weaponProficiency
}

describe('정보 info — 무기 숙련', () => {
  it('다섯 칸을 저장 순서대로 환산해 싣는다', () => {
    const weaponProficiency: Character['weaponProficiency'] = [31214, 1024, 16000, 0, 1440]

    expect(proficiencyCells({ class: 4, weaponProficiency })).toEqual([60, 20, 50, 0, 30])
  })

  it('필드 없는 검사는 생성 때 고른 무기(2, 검) 칸만 20이다', () => {
    expect(proficiencyCells({ class: 4, weapon: 2 })).toEqual([0, 20, 0, 0, 0])
  })

  it('직업별 환산표를 쓴다 — 도술사의 1024는 1이다', () => {
    expect(proficiencyCells({ class: 5, weapon: 5 })).toEqual([0, 0, 0, 0, 1])
  })
})
