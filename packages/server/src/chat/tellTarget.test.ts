import { describe, expect, it } from 'vitest'
import { DM, SUB_DM } from '../combat/constants.js'
import { findTellTarget } from './tellTarget.js'

/**
 * 이야기 대상 찾기(command4.c:409-420, 스펙 D16) — 완전 일치(ASCII 대소문자 무시)가 우선이고, 없으면 목록 순서의
 * 마지막 접두 일치다. class < DM 발신자에게서 DM 투명(PDMINV) 대상을 뺀다.
 */

interface Entry {
  readonly tag: string
  readonly name: string
  readonly dmInvisible?: boolean
}

const view = (e: Entry) => ({ name: e.name, dmInvisible: () => e.dmInvisible === true })

/** `view`와 같되 DM 투명 여부를 읽은 후보의 tag를 차례로 적는다. */
const recordingView = (read: string[]) => (e: Entry) => ({
  name: e.name,
  dmInvisible: () => {
    read.push(e.tag)
    return e.dmInvisible === true
  },
})

describe('findTellTarget', () => {
  it('완전 일치가 앞선 접두 일치보다 우선한다', () => {
    const entries: Entry[] = [
      { tag: 'prefix', name: '철수왕' },
      { tag: 'exact', name: '철수' },
      { tag: 'later', name: '철수돌' },
    ]
    expect(findTellTarget(entries, '철수', 4, view)?.tag).toBe('exact')
  })

  it('접두 일치가 둘이면 뒤 항목이다', () => {
    const entries: Entry[] = [
      { tag: 'first', name: '영희야' },
      { tag: 'other', name: '민수' },
      { tag: 'second', name: '영희님' },
    ]
    expect(findTellTarget(entries, '영희', 4, view)?.tag).toBe('second')
  })

  it('PDMINV 대상은 class 11 발신자에게 안 보이고 class 12에게는 보인다', () => {
    const entries: Entry[] = [{ tag: 'dm', name: '운영자', dmInvisible: true }]
    expect(findTellTarget(entries, '운영자', SUB_DM, view)).toBeUndefined()
    expect(findTellTarget(entries, '운영자', DM, view)?.tag).toBe('dm')
  })

  it('PDMINV 대상을 건너뛰면 앞의 접두 일치가 남는다', () => {
    const entries: Entry[] = [
      { tag: 'visible', name: '철수왕' },
      { tag: 'dm', name: '철수', dmInvisible: true },
    ]
    expect(findTellTarget(entries, '철수', 4, view)?.tag).toBe('visible')
  })

  it('영문 대소문자를 무시한다', () => {
    const entries: Entry[] = [{ tag: 'kim', name: 'Kim' }]
    expect(findTellTarget(entries, 'kim', 4, view)?.tag).toBe('kim')
    expect(findTellTarget(entries, 'KI', 4, view)?.tag).toBe('kim')
  })

  it('빈 후보이면 undefined다', () => {
    expect(findTellTarget([], '철수', 4, view)).toBeUndefined()
  })

  it('빈 질의는 아무도 찾지 않는다(인자 없음, c4:404-407)', () => {
    expect(findTellTarget([{ tag: 'a', name: '철수' }], '', 4, view)).toBeUndefined()
  })

  it('일치가 없으면 undefined다', () => {
    expect(findTellTarget([{ tag: 'a', name: '철수' }], '영희', 4, view)).toBeUndefined()
  })

  it('접두로도 맞지 않는 후보의 DM 투명 여부는 읽지 않는다', () => {
    const read: string[] = []
    const entries: Entry[] = [
      { tag: 'other', name: '민수' },
      { tag: 'shorter', name: '철' },
      { tag: 'prefix', name: '철수왕' },
    ]
    const found = findTellTarget(entries, '철수', SUB_DM, recordingView(read))
    expect(found?.tag).toBe('prefix')
    expect(read).toEqual(['prefix'])
  })

  it('DM 이상 발신자에게는 아무 후보의 DM 투명 여부도 읽지 않는다', () => {
    const read: string[] = []
    const entries: Entry[] = [
      { tag: 'prefix', name: '철수왕', dmInvisible: true },
      { tag: 'exact', name: '철수', dmInvisible: true },
    ]
    const found = findTellTarget(entries, '철수', DM, recordingView(read))
    expect(found?.tag).toBe('exact')
    expect(read).toEqual([])
  })
})
