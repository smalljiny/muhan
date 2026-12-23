import { describe, it, expect } from 'vitest'
import { HOUSE_INVITES_MAX } from './houseEvents.js'
import { HOUSE_TEXT } from './houseText.js'

/**
 * 초대 문구 표(private-house-invite 스펙 §3.4). 기대값은 원본(iconv -f euc-kr)을 그대로 적는다 —
 * 제목 줄 끝의 공백과 `추가했습니다`·`추가하였습니다`의 차이도 원문이다.
 */

const ORACLE: readonly [source: string, key: keyof typeof HOUSE_TEXT, expected: string][] = [
  ['command12.c:349', 'noHouse', '당신은 사용할 권한이 없습니다.'],
  ['command12.c:353', 'notHome', '당신의 집에서만 가능합니다.'],
  ['command12.c:359', 'listEmpty', '초대한 사람이 없습니다.'],
  ['command12.c:363', 'listHeader', '당신이 초대한 사람들 : '],
  ['command12.c:374', 'badName', '사람의 이름은 한글로 적어야 합니다.'],
  ['command12.c:383', 'first', '초대 대상에 추가했습니다.'],
  ['command12.c:410', 'removed', '초대 대상에서 삭제하였습니다.'],
  ['command12.c:424', 'added', '초대 대상에 추가하였습니다.'],
]

describe('HOUSE_TEXT', () => {
  it.each(ORACLE)('%s %s 문구가 원문과 같다', (_source, key, expected) => {
    expect(HOUSE_TEXT[key]).toBe(expected)
  })

  it('명단이 찼을 때의 포트 문구가 상한과 맞는다', () => {
    expect(HOUSE_TEXT.full).toBe('초대 대상은 10명까지입니다.')
    expect(HOUSE_TEXT.full).toContain(`${HOUSE_INVITES_MAX}명`)
  })

  it('앞의 명령을 기다리는 사람이 너무 많을 때의 포트 문구가 있다', () => {
    expect(HOUSE_TEXT).toHaveProperty('busy', '초대 명단을 고치고 있습니다. 잠시 후 다시 하세요.')
  })

  it('키 집합이 원문 여덟 줄과 포트 문구 두 줄이다', () => {
    const covered = [...ORACLE.map(([, key]) => key), 'full', 'busy']
    expect(Object.keys(HOUSE_TEXT).sort()).toEqual(covered.sort())
  })
})
