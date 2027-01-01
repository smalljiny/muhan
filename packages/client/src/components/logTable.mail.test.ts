import { describe, expect, it } from 'vitest'

import { letterTable, type MailLettersEvent } from './logTable'

// 받은 편지 한 통의 표 내용(web-client-letter-table 스펙 §3.1·§3.2).

type Letter = MailLettersEvent['letters'][number]

// 2026-12-22T12:40:00Z — 서울 21시 40분
const DEC_22_2140 = Date.UTC(2026, 11, 22, 12, 40)

const letter = (overrides: Partial<Letter> = {}): Letter => ({
  id: 'l1',
  sender: '나래',
  sentAt: DEC_22_2140,
  lines: ['안녕'],
  ...overrides,
})

describe('letterTable', () => {
  it('보낸 사람, 시각, 받은 줄 그대로의 본문과 답장을 적는다', () => {
    const lines = ['안녕', '', '  들여쓰기', '']
    expect(letterTable(letter({ lines }))).toEqual({
      title: '나래에게서 온 편지',
      note: '2026년 12월 22일 21시 40분',
      lines,
      reply: { command: '나래 편지보내기', label: '나래에게 답장 쓰기' },
    })
  })

  it.each([
    ['자정', Date.UTC(2026, 11, 21, 15, 0), '2026년 12월 22일 0시 0분'],
    ['자정 직전', Date.UTC(2026, 11, 21, 14, 59, 59), '2026년 12월 21일 23시 59분'],
    ['해 넘김', Date.UTC(2026, 11, 31, 15, 5), '2027년 1월 1일 0시 5분'],
  ])('시각은 서울 시각이다: %s', (_name, sentAt, note) => {
    expect(letterTable(letter({ sentAt })).note).toBe(note)
  })

  it('대소문자만 달라지는 이름은 받은 이름 그대로 답장한다', () => {
    expect(letterTable(letter({ sender: 'Narae' })).reply).toEqual({
      command: 'Narae 편지보내기',
      label: 'Narae에게 답장 쓰기',
    })
  })

  it.each(['검은 나래', '30', '!나래'])('%s에게는 답장을 두지 않는다', (sender) => {
    expect(letterTable(letter({ sender }))).toMatchObject({
      title: `${sender}에게서 온 편지`,
      reply: null,
    })
  })
})
