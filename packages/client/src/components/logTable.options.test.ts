import { describe, expect, it } from 'vitest'

import type { OptionsState } from '../transport/optionsState'
import { optionsChangeText, optionsTable } from './logTable'

// 설정 표의 내용과 바뀐 설정의 한 줄(web-client-options-table 스펙 §3.2·§3.3).

const ON: OptionsState = {
  tells: true,
  broadcast: true,
  cheer: true,
  wimpy: 1_234_567,
  familyRecall: true,
}
const OFF: OptionsState = {
  tells: false,
  broadcast: false,
  cheer: false,
  wimpy: null,
  familyRecall: false,
}

describe('optionsTable', () => {
  it('제목과 덧붙이는 말', () => {
    expect(optionsTable(ON)).toMatchObject({ title: '현재 설정 상태', note: '눌러서 바꿉니다' })
  })

  it('켜진 설정은 이름, 설명, 값, 누르면 할 일이 순서대로 있고 도망수치에 쉼표가 없다', () => {
    expect(optionsTable(ON).rows).toEqual([
      {
        name: '이야기듣기',
        description: '다른 사람의 이야기를 받습니다',
        value: '설정',
        on: true,
        action: { kind: 'run', command: '이야기듣기 설정' },
      },
      {
        name: '잡담듣기',
        description: '모두에게 하는 말을 봅니다',
        value: '설정',
        on: true,
        action: { kind: 'run', command: '잡담듣기 설정' },
      },
      {
        name: '환호듣기',
        description: '환호를 봅니다',
        value: '설정',
        on: true,
        action: { kind: 'run', command: '환호듣기 설정' },
      },
      {
        name: '도망수치',
        description: '체력이 이보다 낮아지면 도망칩니다',
        value: '1234567',
        on: true,
        action: { kind: 'fill', callWord: '도망수치' },
      },
      {
        name: '패거리귀환',
        description: '귀환할 때 패거리 존으로 갑니다',
        value: '설정',
        on: true,
        action: { kind: 'run', command: '패거리귀환 해제' },
      },
    ])
  })

  it('꺼진 설정은 모두 미설정이고, 켜고 끄기를 번갈아 하는 셋은 명령이 같다', () => {
    const { rows } = optionsTable(OFF)
    expect(rows.map(({ value, on }) => [value, on])).toEqual(rows.map(() => ['미설정', false]))
    expect(rows.map(({ action }) => action)).toEqual([
      { kind: 'run', command: '이야기듣기 설정' },
      { kind: 'run', command: '잡담듣기 설정' },
      { kind: 'run', command: '환호듣기 설정' },
      { kind: 'fill', callWord: '도망수치' },
      { kind: 'run', command: '패거리귀환 설정' },
    ])
  })
})

describe('optionsChangeText', () => {
  it.each([
    [OFF, ['tells'], '이야기듣기: 미설정'],
    [ON, ['familyRecall'], '패거리귀환: 설정'],
    [{ ...ON, wimpy: 50 }, ['wimpy'], '도망수치: 50'],
    [ON, ['wimpy'], '도망수치: 1234567'],
    [OFF, ['wimpy'], '도망수치: 미설정'],
    [
      OFF,
      ['broadcast', 'cheer', 'wimpy'],
      '잡담듣기: 미설정 · 환호듣기: 미설정 · 도망수치: 미설정',
    ],
  ] as const)('바뀐 것만 잇는다 (%#)', (options, keys, text) => {
    expect(optionsChangeText(options, keys)).toBe(text)
  })
})
