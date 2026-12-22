import { describe, it, expect } from 'vitest'
import { clientCommandSchema, MARRIAGE_TEXT, serverEventSchema } from '../index.js'

/**
 * 결혼·이혼·사랑말의 와이어 등록(marriage-commands 스펙 §3.5). 개별 스키마 규칙은
 * marriageCommands.test.ts·marriageEvents.test.ts가 맡고, 여기서는 판별 유니온이 새 type·kind·키를
 * 알아보고 이웃 이벤트가 유니온에 남아 있는지만 본다.
 */

const parsesCommand = (command: unknown) => clientCommandSchema.safeParse(command).success
const parsesEvent = (event: unknown) => serverEventSchema.safeParse(event).success

const LOOK_CREATURE = {
  type: 'info:result',
  action: 'look',
  kind: 'creature',
  subject: 'player',
  name: '가람',
  mirror: false,
  male: true,
  description: '',
  glow: null,
  wound: null,
  angry: false,
  fighting: null,
  consider: null,
  equipment: [],
}

const BOARD_ENTRY = {
  number: 2,
  author: '가람',
  postedAt: 0,
  lineCount: 1,
  readnum: 0,
  title: '제목',
}

describe('clientCommandSchema — 결혼 명령', () => {
  it.each([
    { type: 'marriage:marry', target: '', id: 'm1' },
    { type: 'marriage:divorce' },
    { type: 'marriage:say', text: '' },
  ])('$type 명령을 통과시킨다', (command) => {
    expect(parsesCommand(command)).toBe(true)
  })

  it.each([
    { type: 'marriage:marry' },
    { type: 'marriage:divorce', target: '가람' },
    { type: 'marriage:say' },
  ])('형식이 어긋난 $type 명령을 거부한다', (command) => {
    expect(parsesCommand(command)).toBe(false)
  })
})

describe('serverEventSchema — 결혼 이벤트', () => {
  it.each([
    { type: 'marriage:result', result: { kind: 'proposed', name: '가람' } },
    { type: 'marriage:notice', notice: { kind: 'proposalReceived', name: '가람' } },
    { type: 'marriage:said', direction: 'received', name: null, text: '사랑해' },
  ])('$type 이벤트를 통과시킨다', (event) => {
    expect(parsesEvent(event)).toBe(true)
  })

  it.each([
    { type: 'marriage:result', result: { kind: 'spouseGone', name: '가람' } },
    { type: 'marriage:notice', notice: { kind: 'unknown', name: '가람' } },
    { type: 'marriage:said', direction: 'sent', name: '가람', text: '' },
  ])('형식이 어긋난 $type 이벤트를 거부한다', (event) => {
    expect(parsesEvent(event)).toBe(false)
  })
})

describe('chat:notice — married·divorced', () => {
  const notice = (kind: string, over: object = {}) => ({
    type: 'chat:notice',
    notice: { kind, first: '가람', second: '나래', ...over },
  })

  it.each(['married', 'divorced'])('%s 공지는 두 이름을 싣는다', (kind) => {
    expect(serverEventSchema.parse(notice(kind))).toEqual(notice(kind))
  })

  it.each(['married', 'divorced'])('형식이 어긋난 %s 공지를 거부한다', (kind) => {
    expect(parsesEvent(notice(kind, { second: undefined }))).toBe(false)
    expect(parsesEvent(notice(kind, { first: null }))).toBe(false)
    expect(parsesEvent(notice(kind, { first: '' }))).toBe(false)
    expect(parsesEvent(notice(kind, { second: '나\u202e래' }))).toBe(false)
    expect(parsesEvent(notice(kind, { name: '가람' }))).toBe(false)
  })
})

describe('info:result look — spouse 선택 키', () => {
  it('spouse가 없는 생물 결과를 그대로 통과시킨다', () => {
    const parsed = serverEventSchema.parse(LOOK_CREATURE)
    expect(parsed).toEqual(LOOK_CREATURE)
    expect(parsed).not.toHaveProperty('spouse')
  })

  it('spouse가 있는 생물 결과를 통과시킨다', () => {
    const event = { ...LOOK_CREATURE, spouse: '나래' }
    expect(serverEventSchema.parse(event)).toEqual(event)
  })

  it.each([
    ['빈 이름', ''],
    ['null', null],
    ['금지 문자', '나\u202e래'],
  ])('spouse가 %s이면 거부한다', (_name, spouse) => {
    expect(parsesEvent({ ...LOOK_CREATURE, spouse })).toBe(false)
  })
})

describe('serverEventSchema — 우편·게시판 구성원 보존', () => {
  it.each([
    { type: 'mail:composing', recipient: '가람' },
    { type: 'mail:sent' },
    { type: 'mail:letters', letters: [{ sender: '가람', sentAt: 0, lines: ['안녕'] }] },
    { type: 'mail:deleted' },
    { type: 'mail:waiting' },
    { type: 'board:listing', entries: [BOARD_ENTRY] },
    { type: 'board:composing' },
    { type: 'board:posted' },
    { type: 'board:article', ...BOARD_ENTRY, lines: ['안녕'] },
    { type: 'board:deleted', restored: false },
    { type: 'board:observed', actor: '가람', action: 'read' },
  ])('$type이 유니온에 남아 있다', (event) => {
    expect(parsesEvent(event)).toBe(true)
  })
})

describe('공개 export', () => {
  it('서버·클라이언트가 함께 쓰는 문구 표를 내보낸다', () => {
    expect(MARRIAGE_TEXT.notWeddingHall).toBe('이곳은 결혼식장이 아닙니다.')
  })
})
