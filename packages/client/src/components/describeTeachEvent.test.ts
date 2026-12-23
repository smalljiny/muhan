import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'

import { describeEvent } from './describeEvent'
import { describeTeachEvent } from './describeTeachEvent'

// 전수 결과 이벤트 세 종의 로그 문구 표(teach-command T3.4). 원문은 legacy/muhan/src/magic1.c 줄 번호로 적는다.
// 원문 `\n` 조각은 앞뒤 공백을 다듬어 공백 하나로 잇고, 이름 뒤 고정 조사 `이`는 받침에 맞춰 `이/가`에서 고른다.

const SPELLS = Array.from({ length: 16 }, () => 0)
const OTHER_SPELLS = Array.from({ length: 16 }, (_, i) => (i === 0 ? 0b1001 : 255))

const cases: readonly (readonly [string, ServerEvent, string])[] = [
  // :241 시전자
  [
    'progress:taught',
    { type: 'progress:taught', targetName: '철수', spellNo: 3, spellName: '회복' },
    '회복 주술을 철수에게 시범을 보이며 주문 전수를 시킵니다. ' +
      '오옷~~~ 이 주문을 외우자 주위에 이상한 기운이 모이는 것이 ' +
      '그 사람에게 상당한 도움이 될 것 같습니다.',
  ],
  // :238-239 대상 — 원문의 `것이 그 \n그 사람에게`(그 중복)를 그대로 둔다.
  [
    'progress:learned',
    {
      type: 'progress:learned',
      teacherName: '무한도사',
      spellNo: 3,
      spellName: '회복',
      spells: SPELLS,
    },
    '무한도사가 회복 주술의 시범을 보이며 주문 전수를 시킵니다. ' +
      '오옷~~~ 이 주문을 외우자 주위에 이상한 기운이 모이는 것이 그 ' +
      '그 사람에게 상당한 도움이 될 것 같습니다.',
  ],
  // :244-245 관찰자 — 원문 `주문 전수를 \n시킵니다.`는 공백 하나로 잇는다.
  [
    'progress:teachObserved',
    {
      type: 'progress:teachObserved',
      teacherName: '무한도사',
      targetName: '철수',
      spellName: '회복',
    },
    '무한도사가 철수에게 회복 주술의 시범을 보이며 주문 전수를 시킵니다. ' +
      '오옷~~~ 이 주문을 외우자 주위에 이상한 기운이 모이는 것이 ' +
      '그 사람에게 상당한 도움이 될 것 같습니다.',
  ],
  // magic1.c:330 연마 성공 — 첫 문장만(:332는 비법서 이름이 이벤트에 없어 기대값에 없다).
  [
    'progress:studied',
    {
      type: 'progress:studied',
      spellNo: 7,
      spellName: '화염구',
      spells: SPELLS,
      consumedObjectId: 'obj-1',
    },
    '당신은 화염구의 내용을 알아내고 연마하기 시작합니다. 연마를 해 나감에 따라 몸안에서 이상한 기운이 퍼져 나가는 것이 느껴집니다. 이야야~~~~~얍 그 기운이 안정되면서 완전히 당신의 것이 되었습니다.',
  ],
]

describe('describeTeachEvent', () => {
  it.each(cases)('%s', (_label, event, expected) => {
    expect(describeTeachEvent(event)).toBe(expected)
  })

  it('progress:learned.spells를 읽지 않는다 — spells만 바꿔도 문구가 같다', () => {
    const base = {
      type: 'progress:learned',
      teacherName: '무한도사',
      spellNo: 3,
      spellName: '회복',
    } as const
    expect(describeTeachEvent({ ...base, spells: SPELLS })).toBe(
      describeTeachEvent({ ...base, spells: OTHER_SPELLS }),
    )
  })

  it('progress:learned.teacherName이 null(투명한 시전자)이면 주어가 `누군가가`다', () => {
    const text = describeTeachEvent({
      type: 'progress:learned',
      teacherName: null,
      spellNo: 3,
      spellName: '회복',
      spells: SPELLS,
    })
    expect(text).toBe(
      '누군가가 회복 주술의 시범을 보이며 주문 전수를 시킵니다. ' +
        '오옷~~~ 이 주문을 외우자 주위에 이상한 기운이 모이는 것이 그 ' +
        '그 사람에게 상당한 도움이 될 것 같습니다.',
    )
  })

  it('전수 이벤트가 아니면 undefined를 돌려준다', () => {
    expect(describeTeachEvent({ type: 'debug:echo:result', text: '퐁' })).toBeUndefined()
  })
})

describe('describeEvent 전수 이벤트 위임', () => {
  it.each(cases)('%s를 원시 JSON이 아닌 원문 문구로 그린다', (_label, event, expected) => {
    const text = describeEvent(event)
    expect(text).toBe(expected)
    expect(text).not.toBe(JSON.stringify(event))
  })
})
