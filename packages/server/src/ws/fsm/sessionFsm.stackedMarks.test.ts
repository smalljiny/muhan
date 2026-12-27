import { describe, it, expect } from 'vitest'
import { CREATE, nameRejected, openSelect } from './characterRequests.testutil.js'

/**
 * 새 캐릭터 이름의 이어진 결합 문자(stacked-marks-limit 스펙 §3.2) — 셋까지 받고 넷부터 거부한다. 결합 문자는
 * 이스케이프로 적는다.
 */

const stacked = (marks: number): string => `가${'\u0301'.repeat(marks)}람`

describe('만들기 명령 — 이어진 결합 문자', () => {
  it.each([
    ['결합 문자 셋', stacked(3)],
    ['풀어 쓴 한글', '무한전사'.normalize('NFD')],
    ['풀어 쓴 베트남어', 'Việt'.normalize('NFD')],
  ])('%s: 고치지 않고 받아 그대로 저장한다', async (_label, name) => {
    const s = openSelect()

    await s.send({ ...CREATE, name })

    expect(s.auth.createCharacter.mock.calls[0]?.[1].name).toBe(name)
  })

  it.each([
    ['넷', stacked(4)],
    ['여럿', stacked(38)],
    ['끝에 넷', `가람${'\u0301'.repeat(4)}`],
  ])('%s이면 stacked_marks로 거부하고 만들지 않는다', async (_label, name) => {
    const s = openSelect()

    await s.send({ ...CREATE, name })

    expect(s.events).toEqual([nameRejected('stacked_marks')])
    expect(s.auth.createCharacter).not.toHaveBeenCalled()
  })

  it('거부된 뒤 셋인 이름을 넣으면 만든다', async () => {
    const s = openSelect()
    await s.send({ ...CREATE, name: stacked(4) })

    await s.send({ ...CREATE, name: stacked(3) })

    expect(s.auth.createCharacter.mock.calls[0]?.[1].name).toBe(stacked(3))
  })
})
