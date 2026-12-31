import { cleanup } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import type { Suggestion } from '../commandLine/suggestions'
import { alignClocks } from '../test/alignedClock.testutil'
import { button, enterAt, renderBar, scrollBar, tapAt } from '../test/suggestionBar.testutil'

// 고른 말이 생기고 사라지며 줄이 바뀐 자리를 이어 두드리는 것을 본다. 휴대폰의 연속 탭은 탭마다 detail이 1이다.

const run = (label: string, text: string, chat = false): Extract<Suggestion, { kind: 'run' }> => ({
  kind: 'run',
  label,
  text,
  chat,
})
const PIRATE: Suggestion = { kind: 'fill', label: '해적', text: '해적 ' }
const CAST: Suggestion = {
  kind: 'cast',
  label: '해적에게 주문',
  spell: '삭풍',
  target: { kind: 'creature', instanceId: 'm1' },
}
const CLEAR = '해적 지우기'
/** 같은 자리로 보는 끝과 그 밖. */
const [NEAR, FAR] = [
  { x: 0, y: 23 },
  { x: 24, y: 0 },
]

/** 이름을 누르면 고른 말이 되고, 지우거나 명령을 보내면 빈 줄로 돌아가는 줄. sent는 나간 명령의 이름이다. */
function renderLine({ touch = true } = {}) {
  const sent: string[] = []
  const send = (name: string) => () => void sent.push(name)
  const idleLine = {
    text: '',
    idle: true,
    suggestions: { items: [run('봐', '봐'), PIRATE], hint: null },
    picked: null,
  }
  const { update } = renderBar({
    ...idleLine,
    onFill: () =>
      update({
        text: '해적 ',
        idle: false,
        suggestions: { items: [run('공격', '해적 공격'), CAST], hint: null },
        picked: touch ? { text: '해적', onClear: () => update(idleLine) } : null,
      }),
    onRun: (text) => {
      sent.push(text)
      update(idleLine)
    },
    onCast: () => {
      sent.push('주문')
      return true
    },
    onFlee: send('도망'),
    onHide: send('숨어'),
    onTrain: send('수련'),
    onUpDmg: send('잠력격발'),
  })
  return { sent }
}

alignClocks(0)

describe('SuggestionBar에서 줄을 바꾼 자리의 연타', () => {
  it.each([
    ['이름', '공격', '해적 공격'],
    ['이름', '해적에게 주문', '주문'],
    ['고른 말', '봐', '봐'],
    ['고른 말', '숨어', '숨어'],
    ['고른 말', '수련', '수련'],
    ['고른 말', '잠력격발', '잠력격발'],
    ['공격', '숨어', '숨어'],
  ])(
    '%s을 누른 자리로 온 %s은(는) 700ms를 쉰 뒤에, 다른 자리의 것은 바로 보낸다',
    (first, name, command) => {
      /** 5초에 first를 누른 줄. */
      const pressed = () => {
        const { sent } = renderLine()
        tapAt(first === '이름' ? 5000 : 1000, '해적')
        if (first !== '이름') tapAt(5000, first === '고른 말' ? CLEAR : first)
        sent.length = 0
        return sent
      }
      const apart = pressed()
      tapAt(5100, name, 1, FAR)
      expect(apart).toEqual([command])
      cleanup()

      const sent = pressed()
      tapAt(5699, name, 1, NEAR)
      // 막힌 누름부터 다시 잰다.
      tapAt(5699 + 699, name, 1, NEAR)
      expect(sent).toEqual([])
      tapAt(5699 + 699 + 700, name, 1, NEAR)
      expect(sent).toEqual([command])
    },
  )

  it('방금 고른 말은 같은 자리에서 이어 눌러도 지우지 않고, 다른 자리에서는 바로 지운다', () => {
    renderLine()
    tapAt(1000, '해적')
    tapAt(1699, CLEAR)
    tapAt(1699 + 699, CLEAR)
    expect(button(CLEAR)).toBeInTheDocument()
    tapAt(1699 + 699 + 700, CLEAR)
    expect(button('숨어')).toBeInTheDocument()

    tapAt(9000, '해적')
    tapAt(9100, CLEAR, 1, FAR)
    expect(button('숨어')).toBeInTheDocument()
  })

  it.each([
    ['고른', () => tapAt(5000, '해적')],
    [
      '지운',
      () => {
        tapAt(1000, '해적')
        scrollBar(120)
        tapAt(5000, CLEAR)
      },
    ],
  ])('밀어 둔 줄에서 %s 자리로 돌아온 도망은 700ms부터 보낸다', (_name, press) => {
    const { sent } = renderLine()
    scrollBar(120)
    press()
    tapAt(5400, '도망')
    expect(sent).toEqual([])
    // 급한 버튼이라 막힌 누름부터 다시 재지는 않는다.
    tapAt(5700, '도망')
    expect(sent).toEqual(['도망'])
  })

  it('밀지 않은 줄의 도망은 자리가 바뀌지 않아 바로 보낸다', () => {
    const { sent } = renderLine()
    tapAt(1000, '해적')
    tapAt(1100, '도망')
    tapAt(5000, CLEAR)
    tapAt(5100, '도망')
    expect(sent).toEqual(['도망', '도망'])
  })

  it('키보드로 이어 누른 동작과, 고른 말을 보이지 않는 화면은 막지 않는다', async () => {
    const byKey = renderLine()
    await enterAt(1000, '해적')
    await enterAt(1200, '공격')
    expect(byKey.sent).toEqual(['해적 공격'])
    cleanup()

    const { sent } = renderLine({ touch: false })
    tapAt(3000, '해적')
    tapAt(3100, '공격')
    tapAt(3200, '숨어')
    expect(sent).toEqual(['해적 공격', '숨어'])
  })
})

describe('SuggestionBar에서 글을 쓴 뒤 방 사람이 바뀐 때', () => {
  const speech = [run('말', '타이 안녕 말', true), run('잡담', '타이 안녕 잡담', true)]
  const tell = (name: string): Suggestion => ({
    ...run(`${name}에게 이야기`, `${name} 안녕 이야기`),
    tell: true,
  })
  const renderSpeech = (touch: boolean) => {
    const sent: string[] = []
    const { updateAt } = renderBar({
      text: '타이 안녕',
      idle: false,
      suggestions: { items: [tell('타이'), ...speech], hint: null },
      picked: touch ? { text: '타이 안녕', onClear: () => {} } : null,
      onRun: (text) => void sent.push(text),
    })
    return { sent, updateAt }
  }

  it.each([
    ['말', speech, '타이 안녕 말'],
    ['타이손에게 이야기', [tell('타이손'), ...speech], '타이손 안녕 이야기'],
  ])('이야기 자리로 막 온 %s은(는) 700ms가 지나야 보낸다', (name, items, command) => {
    const { sent, updateAt } = renderSpeech(true)
    updateAt(5000, { suggestions: { items, hint: null } })
    tapAt(5699, name)
    expect(sent).toEqual([])
    tapAt(5699 + 700, name)
    expect(sent).toEqual([command])
  })

  it('고른 말을 보이지 않는 화면에서는 막지 않는다', () => {
    const { sent, updateAt } = renderSpeech(false)
    updateAt(5000, { suggestions: { items: speech, hint: null } })
    tapAt(5001, '말')
    expect(sent).toEqual(['타이 안녕 말'])
  })
})
