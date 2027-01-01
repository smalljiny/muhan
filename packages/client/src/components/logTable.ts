// 로그에 표로 그리는 이벤트(품목·글 목록·글·편지·설정·그룹원·패거리)의 내용을 만드는 순수 함수. 그룹원과 패거리의
// 내용은 peopleTable이 만든다.
// 표의 모양과 누르기는 그리는 쪽이 맡고, 여기서는 글과 칠 명령만 정한다.
// - 수는 세 자리마다 쉼표를 넣는다. 글 번호와 도망수치는 명령에 치는 글이라 넣지 않는다.
// - 빈 목록도 줄 없는 표로 만든다. 그때 한 줄 문구를 쓰는 일은 부르는 쪽이 가른다.
import type { FamilyListingView, ServerEvent } from 'shared/protocol'

import { mailCommandText, type ProductCall } from '../commandLine/commandText'
import {
  OPTION_STATE_KEYS,
  type OptionsState,
  type OptionStateKey,
} from '../transport/optionsState'
import type { LoggedEvent } from '../transport/wsClient'

import { ITEM_KIND_NAMES } from './describeAppraise'
import { seoulDate } from './seoulDate'

export type ShopListEvent = Extract<ServerEvent, { type: 'shop:list' }>
export type BoardListingEvent = Extract<ServerEvent, { type: 'board:listing' }>
export type BoardArticleEvent = Extract<ServerEvent, { type: 'board:article' }>
export type CharacterOptionsEvent = Extract<ServerEvent, { type: 'character:options' }>
export type MailLettersEvent = Extract<ServerEvent, { type: 'mail:letters' }>
export type GroupMembersEvent = Extract<ServerEvent, { type: 'group:members' }>
export type FamilyListingEvent = Extract<ServerEvent, { type: 'family:listing' }>
/** 표로 그리는 패거리 목록. 한 사람의 소속(whois)은 글이다. */
export interface FamilyTableListingEvent extends FamilyListingEvent {
  readonly view: Exclude<FamilyListingView, { kind: 'whois' }>
}
export type FamilyJoinEvent = Extract<ServerEvent, { type: 'family:composing'; step: 'join' }>
/** 읽기만 하는 표로 그리는 이벤트. */
export type PeopleTableEvent = GroupMembersEvent | FamilyTableListingEvent | FamilyJoinEvent
/** 로그에 표로 그리는 이벤트. */
export type LogTableEvent =
  | ShopListEvent
  | BoardListingEvent
  | BoardArticleEvent
  | MailLettersEvent
  | CharacterOptionsEvent
  | PeopleTableEvent

type BoardEntry = BoardListingEvent['entries'][number]

export interface ShopTableRow {
  readonly name: string
  /** `감정`과 같은 말로 적은 종류. 알려 줄 종류가 없으면 null이다. */
  readonly kind: string | null
  readonly price: string
  /** 가진 돈으로 살 수 있는지. 가진 돈을 모르면 참이다. */
  readonly affordable: boolean
}

export interface ShopTable {
  readonly title: string
  /** 가진 돈. 능력치를 아직 받지 않았으면 null이다. */
  readonly note: string | null
  /** 받은 순서 그대로다. 이름이 같은 상품이 여럿일 수 있다. */
  readonly rows: readonly ShopTableRow[]
}

/** 품목 표에서 고른 상품. 누를 때마다 새 객체라 같은 줄을 다시 누른 것도 가린다. */
export interface PickedProduct extends ProductCall {
  /** 고른 표의 번호와, 그 표의 몇째 줄인지. */
  readonly seq: number
  readonly index: number
}

interface BoardListingRow {
  readonly name: string
  readonly meta: string
  /** 빈 글일 수 있다. */
  readonly author: string
  readonly deleted: boolean
  /** 줄을 누르면 보낼 명령. */
  readonly command: string
}

export interface BoardListingTable {
  readonly title: string
  readonly note: string
  readonly rows: readonly BoardListingRow[]
  /** 할 일 버튼의 글이자 보낼 명령. */
  readonly actions: readonly string[]
}

export interface BoardArticleTable {
  readonly title: string
  readonly note: string
  readonly lines: readonly string[]
  /** 할 일 버튼의 글이자 보낼 명령. */
  readonly actions: readonly string[]
}

/** 받은 편지 한 통. */
export interface LetterTable {
  readonly title: string
  readonly note: string
  readonly lines: readonly string[]
  /** 답장 버튼이 보낼 명령과 접근 이름. 그 명령으로 보낸 사람을 부를 수 없으면 null이다. */
  readonly reply: { readonly command: string; readonly label: string } | null
}

/** 설정의 줄을 누르면 할 일. run은 친 것처럼 보내고, fill은 입력줄에 부름말을 채운다. */
type OptionAction =
  | { readonly kind: 'run'; readonly command: string }
  | { readonly kind: 'fill'; readonly callWord: string }

export interface OptionsTableRow {
  readonly name: string
  readonly description: string
  readonly value: string
  readonly on: boolean
  readonly action: OptionAction
}

export interface OptionsTable {
  readonly title: string
  readonly note: string
  readonly rows: readonly OptionsTableRow[]
}

const OPTION_TEXT: Readonly<
  Record<OptionStateKey, { readonly name: string; readonly description: string }>
> = {
  tells: { name: '이야기듣기', description: '다른 사람의 이야기를 받습니다' },
  broadcast: { name: '잡담듣기', description: '모두에게 하는 말을 봅니다' },
  cheer: { name: '환호듣기', description: '환호를 봅니다' },
  wimpy: { name: '도망수치', description: '체력이 이보다 낮아지면 도망칩니다' },
  familyRecall: { name: '패거리귀환', description: '귀환할 때 패거리 존으로 갑니다' },
}

/** 천 단위 쉼표. 브라우저 언어와 무관하게 같은 모양으로 쓴다. */
const NUMBER = new Intl.NumberFormat('ko-KR')

/** 세 자리마다 쉼표를 넣은 수. */
export const numberText = (value: number): string => NUMBER.format(value)

const twoDigits = (value: number): string => String(value).padStart(2, '0')

/** 오래 남는 글이라 해까지 적는다. */
function dateTimeText(epochMs: number): string {
  const { year, month, day, hour, minute } = seoulDate(epochMs)
  return `${year}년 ${month}월 ${day}일 ${hour}시 ${minute}분`
}

/** 빈 값은 구분 기호까지 뺀다. */
const joinMeta = (...parts: readonly string[]): string =>
  parts.filter((part) => part !== '').join(' · ')

const readCommand = (number: number): string => `${number} 읽어`

/** 조회가 음수면 지운 글이다(운영자에게만 온다). */
const isDeleted = (entry: Pick<BoardEntry, 'readnum'>): boolean => entry.readnum < 0

const readCountText = (entry: Pick<BoardEntry, 'readnum'>): string =>
  isDeleted(entry) ? '삭제됨' : `조회 ${numberText(entry.readnum)}`

const lineCountText = (entry: Pick<BoardEntry, 'lineCount'>): string =>
  `${numberText(entry.lineCount)}줄`

/** 번호와 제목. 제목이 비면 번호만 쓴다. */
const numberedTitle = ({ number, title }: Pick<BoardEntry, 'number' | 'title'>): string =>
  title === '' ? String(number) : `${number}  ${title}`

/** 품목 표. gold는 지금 가진 돈이고, 능력치를 아직 받지 않았으면 null이다. */
export function shopTable(event: ShopListEvent, gold: number | null): ShopTable {
  return {
    title: '상품들',
    note: gold === null ? null : `가진 돈 ${numberText(gold)}냥`,
    rows: event.items.map(({ name, price, kind }) => ({
      name,
      kind: kind === null ? null : ITEM_KIND_NAMES[kind],
      price: `${numberText(price)}냥`,
      affordable: gold === null || price <= gold,
    })),
  }
}

function boardListingRow(entry: BoardEntry): BoardListingRow {
  const { month, day } = seoulDate(entry.postedAt)
  return {
    name: numberedTitle(entry),
    meta: joinMeta(
      `${twoDigits(month)}/${twoDigits(day)}`,
      lineCountText(entry),
      readCountText(entry),
    ),
    author: entry.author,
    deleted: isDeleted(entry),
    command: readCommand(entry.number),
  }
}

/** 글 목록 표. */
export function boardListingTable(event: BoardListingEvent): BoardListingTable {
  return {
    title: '게시판',
    note: `글 ${numberText(event.entries.length)}개`,
    rows: event.entries.map(boardListingRow),
    actions: ['써'],
  }
}

/** 글 표. nextNumber는 `nextArticleNumber`가 찾은 다음 글의 번호다. */
export function boardArticleTable(
  event: BoardArticleEvent,
  nextNumber: number | null,
): BoardArticleTable {
  return {
    title: numberedTitle(event),
    note: joinMeta(
      event.author,
      dateTimeText(event.postedAt),
      lineCountText(event),
      readCountText(event),
    ),
    lines: event.lines,
    actions: [...(nextNumber === null ? [] : [readCommand(nextNumber)]), '게시판'],
  }
}

/** 편지 한 통의 표. */
export function letterTable({
  sender,
  sentAt,
  lines,
}: MailLettersEvent['letters'][number]): LetterTable {
  const command = mailCommandText(sender)
  return {
    title: `${sender}에게서 온 편지`,
    note: dateTimeText(sentAt),
    lines,
    reply: command === null ? null : { command, label: `${sender}에게 답장 쓰기` },
  }
}

/** 꺼진 도망수치는 null이다. */
const isOn = (value: OptionsState[OptionStateKey]): boolean => value !== null && value !== false

function optionValueText(value: OptionsState[OptionStateKey]): string {
  if (typeof value === 'number') return String(value)
  return isOn(value) ? '설정' : '미설정'
}

/** 도망수치는 값을 골라야 해 이름만 채운다. 수신 셋은 `설정`이 켜고 끄기를 번갈아 하고, 패거리귀환만 끄는 명령이 따로 있다. */
function optionAction(key: OptionStateKey, on: boolean): OptionAction {
  const { name } = OPTION_TEXT[key]
  if (key === 'wimpy') return { kind: 'fill', callWord: name }
  return { kind: 'run', command: `${name} ${key === 'familyRecall' && on ? '해제' : '설정'}` }
}

/** 설정 표. */
export function optionsTable(options: OptionsState): OptionsTable {
  return {
    title: '현재 설정 상태',
    note: '눌러서 바꿉니다',
    rows: OPTION_STATE_KEYS.map((key) => {
      const on = isOn(options[key])
      return {
        ...OPTION_TEXT[key],
        value: optionValueText(options[key]),
        on,
        action: optionAction(key, on),
      }
    }),
  }
}

/** 바뀐 설정만 적은 한 줄. */
export function optionsChangeText(options: OptionsState, keys: readonly OptionStateKey[]): string {
  return joinMeta(
    ...keys.map((key) => `${OPTION_TEXT[key].name}: ${optionValueText(options[key])}`),
  )
}

/** seq보다 앞서 받은 글 목록 중 가장 최근 것. */
function latestListingBefore(
  events: readonly LoggedEvent[],
  seq: number,
): { readonly seq: number; readonly entries: BoardListingEvent['entries'] } | undefined {
  for (let i = events.length - 1; i >= 0; i--) {
    const logged = events[i]
    if (logged !== undefined && logged.seq < seq && logged.event.type === 'board:listing') {
      return { seq: logged.seq, entries: logged.event.entries }
    }
  }
  return undefined
}

/**
 * 다음 글의 번호. 이 글(articleSeq)보다 앞서 받은 가장 최근 목록에서 이 글 아래의 지우지 않은 첫 글이다.
 * 그 목록에 이 글이 없거나 그 목록을 이 글과 다른 방에서 받았으면 더 앞선 목록을 보지 않고 null이다. 다른 방의
 * 목록은 다른 게시판의 것이다. roomIds는 이벤트의 seq마다 받은 방의 번호다.
 */
export function nextArticleNumber(
  events: readonly LoggedEvent[],
  articleSeq: number,
  number: number,
  roomIds: ReadonlyMap<number, number | undefined>,
): number | null {
  const listing = latestListingBefore(events, articleSeq)
  if (listing === undefined || roomIds.get(listing.seq) !== roomIds.get(articleSeq)) return null
  const { entries } = listing
  const index = entries.findIndex((entry) => entry.number === number)
  if (index === -1) return null
  return entries.slice(index + 1).find((entry) => !isDeleted(entry))?.number ?? null
}
