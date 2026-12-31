// 입력줄 위의 버튼 줄(web-client-suggestions 스펙 §3.3). 어떤 말을 보일지는 부르는 쪽이 정하고, 여기서는 그리고
// 누른 것을 알린다.
// - `도망`은 급할 때 누르므로 늘 맨 앞에 있고 자리가 바뀌지 않는다. 교전 중인지는 서버만 알아 늘 쓸 수 있게 두고,
//   거부는 로그에 보인다. `숨어`는 입력줄이 비면 늘 있다.
// - 터치 화면에서는 그 바로 뒤에 고른 말이 있다. 누르면 물리고, 그 자리를 이어 두드린 명령은 보내지 않는다.
// - 주문 서랍을 여닫는 `주문`은 그 뒤에 있다. 좁은 화면에서는 `메뉴`에 있어 여기 없다. 서랍은 부르는 쪽이 그린다.
// - `수련`과 `잠력격발`은 부르는 쪽이 직업과 방으로 정한 때만 있다. 경험치, 돈, 대기는 보지 않고 서버가 거부한다.
//   누르던 자리로 막 옮겨 온 때의 누름은 보내지 않는다.
// - 글자를 칠 때마다 바뀌므로 라이브 영역으로 알리지 않는다.
import {
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
  type Ref,
  type RefObject,
} from 'react'

import type { Suggestion, Suggestions } from '../commandLine/suggestions'
import type { CastTarget } from '../transport/wsClient'
import { PickedWordButton } from './PickedWordButton'
import { isPointerClick, isRepeatedClick, preventHeldEnter, RAPID_PRESS_MS } from './pressOnce'
import styles from './SuggestionBar.module.css'
import type { FocusHandlers } from './useFocusKeeper'
import { useOverflowFade } from './useOverflowFade'
import { useTapGuard } from './useTapGuard'

/** 주문 서랍을 여닫는 버튼. 넓은 화면은 이 줄에, 좁은 화면은 `메뉴`에 있다. */
export interface SpellToggle {
  open: boolean
  /** 배운 주문의 목록을 아직 모르거나, 좁은 화면에서 비었다. 보내는 버튼이 아니라 미연결이어도 막지 않는다. */
  disabled: boolean
  onPress: () => void
}

/** 폭이 바뀔 때 `주문`의 초점을 옮기려고 거는 것. */
interface SpellToggleFocus extends FocusHandlers {
  ref: Ref<HTMLButtonElement>
}

/** 터치 화면에서 입력줄 대신 보이는 고른 말. */
interface PickedWord {
  /** 앞뒤 공백을 뗀 글. 비어 있지 않다. */
  text: string
  onClear: () => void
  focusHandlers?: FocusHandlers
}

export interface SuggestionBarProps {
  suggestions: Suggestions
  /** 입력줄의 글. 바뀌면 앞서 보낸 주문을 잊고, 새로 나온 버튼도 막 온 것으로 보지 않는다. */
  text: string
  /** 입력줄이 비어 있는지. 이때만 `숨어`를 보이고, `수련`과 `잠력격발`도 보일 수 있다. */
  idle: boolean
  /** 입력줄이 비었을 때 `수련`을 보일지. */
  canTrain: boolean
  /** 입력줄이 비었을 때 `잠력격발`을 보일지. */
  canUpDmg: boolean
  /** null이면 그리지 않는다. 물리는 버튼이라 미연결이어도 막지 않는다. */
  picked?: PickedWord | null
  /** null이면 그리지 않는다. */
  spellToggle: SpellToggle | null
  spellToggleFocus?: SpellToggleFocus
  /**
   * 누르지 않았는데 줄이 저절로 나타났는지. 그 직후에는 손가락이 누른 고른 말과 명령을 막는다. 이름과 `도망`은 막지
   * 않는다.
   */
  arriving?: boolean
  /**
   * 마우스나 손가락으로 누른 때를 받아, 대화와 함께 줄이 막 바뀌어 명령을 보내지 않을 것이면 참이다. `도망`은 급할 때
   * 누르므로 묻지 않는다.
   */
  blocksPress?: (at: number) => boolean
  /** 입력줄을 이 글로 바꾼다. at은 처리한 때가 아니라 누른 때(이벤트의 timeStamp)이고, 아래의 둘도 같다. */
  onFill: (text: string, at: number) => void
  /** 이 글을 친 것처럼 보낸다. byPointer는 키보드가 아니라 마우스나 손가락으로 눌렀는지다. */
  onRun: (text: string, byPointer: boolean, at: number) => void
  /**
   * 이 대상에게 주문을 건다. 입력줄과 초점은 그대로 둔다. 연타로 보고 걸지 않았으면 false이고, 그 대상은 마지막으로 건
   * 대상이 되지 않는다. 끊긴 소켓으로 보내지 못한 것은 사람이 고른 것이므로 true다.
   */
  onCast: (spell: string, target: CastTarget, at: number) => boolean
  onFlee: () => void
  onHide: () => void
  onTrain: () => void
  onUpDmg: () => void
  /** 미연결 시 송신 차단. 채우기만 하는 이름 버튼은 막지 않는다. */
  disabled?: boolean
}

function toneOf(suggestion: Suggestion): string | undefined {
  if (suggestion.kind === 'fill') return styles.name
  if (suggestion.kind === 'cast') return styles.cast
  return suggestion.chat ? styles.chat : styles.action
}

/**
 * 버튼을 가르는 값. 이름이 같고 글이 다르거나, 채울 글이 같고 이름이 다른 버튼이 함께 올 수 있다. 주문은 대상으로
 * 가려, 앞의 몬스터가 떠나 번호가 바뀌어도 같은 버튼이고 그 자리로 온 다른 대상과는 다른 버튼이다.
 */
function keyOf(suggestion: Suggestion): string {
  const { kind } = suggestion
  return JSON.stringify(
    kind === 'cast'
      ? [kind, suggestion.spell, suggestion.target]
      : [kind, suggestion.text, suggestion.label],
  )
}

/** 입력줄이 비었을 때 줄 끝에 두는 버튼. */
interface IdleButton {
  label: string
  onPress: () => void
  /** 막 옮겨 온 자리의 누름을 막을지. */
  guarded: boolean
}

type IdleButtonProps = Pick<
  SuggestionBarProps,
  'idle' | 'canTrain' | 'canUpDmg' | 'onHide' | 'onTrain' | 'onUpDmg'
>

/**
 * `숨어`는 뒤의 둘이 나타나고 사라져도 앞에서 밀리지 않아 막지 않는다. 줄 끝까지 밀어 두어 브라우저가 스크롤을 줄인
 * 때는 화면에서 옮겨지지만, 그때도 막지 않는다.
 */
function idleButtonsOf(props: IdleButtonProps): readonly IdleButton[] {
  const { idle, canTrain, canUpDmg, onHide, onTrain, onUpDmg } = props
  if (!idle) return []
  return [
    { label: '숨어', onPress: onHide, guarded: false },
    ...(canTrain ? [{ label: '수련', onPress: onTrain, guarded: true }] : []),
    ...(canUpDmg ? [{ label: '잠력격발', onPress: onUpDmg, guarded: true }] : []),
  ]
}

/** 연속 탭의 둘째 탭이 첫 탭에서 이만큼(px)은 벗어나지 않는다. */
const SAME_SPOT_PX = 24

/** 추천의 키(`keyOf`)는 종류로 시작하므로 겹치지 않는다. */
const fixedKeyOf = (label: string): string => JSON.stringify(['fixed', label])
const PICKED_KEY = fixedKeyOf('지우기')

/** `도망` 뒤에 그린 것을 차례대로 적은 키. 폭이 달라지면 뒤의 버튼이 밀리는 고른 말, `주문` 버튼, 안내도 넣는다. */
function drawnKeys(
  hasPicked: boolean,
  hasSpellToggle: boolean,
  { items, hint }: Suggestions,
  idleButtons: readonly IdleButton[],
): readonly string[] {
  return [
    ...(hasPicked ? [PICKED_KEY] : []),
    ...(hasSpellToggle ? [fixedKeyOf('주문')] : []),
    ...items.map(keyOf),
    ...(hint === null ? [] : [JSON.stringify(['hint', hint])]),
    ...idleButtons.map(({ label }) => fixedKeyOf(label)),
  ]
}

/** 버튼 줄에 지금 그린 것. */
interface DrawnLine {
  /** 그린 것의 키를 차례대로 한 줄에 하나씩 적은 글. JSON에는 줄바꿈이 그대로 들어가지 않는다. */
  line: string
  text: string
  /** 바뀌면 줄의 스크롤이 처음으로 돌아가는 글. */
  content: string
  barRef: RefObject<HTMLElement | null>
  /** 마지막으로 안 스크롤 거리. 스크롤 이벤트가 알리거나, 그린 뒤에 읽는다. */
  scrolled: RefObject<number>
}

/**
 * 글은 그대로인데 화면의 자리에 막 온 버튼을 가린다. 앞의 버튼이 바뀌면 폭이 달라져 뒤의 버튼이 모두 밀리고, 밀어 둔
 * 줄이 처음으로 돌아가거나 짧아져 스크롤이 줄면 모든 버튼이 옮겨진다. 빈자리나 못 쓰는 버튼의 누름은 줄이 받지
 * 못하므로 누름이 아니라 온 때로 잰다. 마지막으로 건 주문 버튼(`lastSent`)은 줄에 남아 자리만 옮겼으면 막 온 것이
 * 아니다. 떠났다가 돌아왔으면 막 온 것이다.
 */
function useArrivals(
  { line, text, content, barRef, scrolled }: DrawnLine,
  lastSent: RefObject<string | null>,
) {
  const drawn = useRef<{ text: string; content: string; keys: readonly string[] } | null>(null)
  const arrivedAt = useRef<ReadonlyMap<string, number>>(new Map())

  useLayoutEffect(() => {
    const before = drawn.current
    const keys = line.split('\n')
    drawn.current = { text, content, keys }
    // 스크롤 이벤트는 다음 프레임에 오고, 줄이 짧아지면 브라우저가 지금 값을 먼저 줄인다. 그래서 둘 다 본다.
    const known = scrolled.current
    const current = barRef.current?.scrollLeft ?? 0
    // 같은 줄어듦을 다음 그림에서 다시 세지 않는다.
    scrolled.current = current
    const now = performance.now()
    if (before === null || before.text !== text) {
      arrivedAt.current = new Map()
      return
    }
    const rewound = before.content !== content && Math.max(known, current) > 0
    const shifted = rewound || current < known
    const firstChanged = keys.findIndex((key, index) => before.keys[index] !== key)
    const arrivals = arrivedAt.current
    arrivedAt.current = new Map(
      keys.flatMap((key, index) => {
        const moved = shifted || (firstChanged !== -1 && index >= firstChanged)
        const exempt = key === lastSent.current && before.keys.includes(key)
        const since = moved && !exempt ? now : arrivals.get(key)
        return since === undefined ? [] : [[key, since] as const]
      }),
    )
  }, [line, text, content, barRef, scrolled, lastSent])

  /** 막 온 버튼을 눌렀는지. 그러면 온 때를 누른 때로 미뤄, 쉬지 않고 두드리는 동안에는 계속 막 온 것으로 둔다. */
  const pressArrival = (key: string, at: number): boolean => {
    const since = arrivedAt.current.get(key)
    if (since === undefined || at - since >= RAPID_PRESS_MS) return false
    // 그리기 전에 일어난 누름이 온 때를 앞당기지 않게 한다.
    arrivedAt.current = new Map(arrivedAt.current).set(key, Math.max(since, at))
    return true
  }

  return pressArrival
}

interface CastPress {
  /** 앞의 누름에서 얼마 지나지 않았다. */
  rapid: boolean
  /** 막 온 버튼을 눌렀다. */
  arrived: boolean
}

/**
 * 읽지 않은 이름의 대상에게 주문이 걸리는 것을 막는다. 막 온 버튼의 누름과, 연타하는 중에 대상이 떠나 그 자리로 온
 * 다른 대상의 누름이다. 휴대폰의 연속 탭은 탭마다 detail이 1이라 이어 누른 click으로 가릴 수 없다.
 */
function useCastTapGuard(items: readonly Suggestion[], drawnLine: DrawnLine) {
  const { text } = drawnLine
  const lastSent = useRef<string | null>(null)
  const lastPressedAt = useRef(-Infinity)
  const lineChanged = useRef(false)
  const pressArrival = useArrivals(drawnLine, lastSent)

  // 이름표는 견주지 않는다. 앞의 몬스터가 떠나 번호만 바뀔 수 있다.
  const line = JSON.stringify(items.filter(({ kind }) => kind === 'cast').map(keyOf))
  useLayoutEffect(() => {
    lineChanged.current = true
  }, [line])

  // 글은 사람만 바꾸므로 그 뒤의 누름은 연타가 아니다.
  useLayoutEffect(() => {
    lastSent.current = null
  }, [text])

  /** 막은 누름도 세어, 쉬지 않고 두드리는 동안에는 새 대상에게 넘어가지 않게 한다. */
  const notePress = (key: string, at: number): CastPress => {
    const rapid = at - lastPressedAt.current < RAPID_PRESS_MS
    lastPressedAt.current = at
    return { rapid, arrived: pressArrival(key, at) }
  }

  /** 누른 주문 버튼이 주문을 걸어도 되는지. */
  const admits = (key: string, { rapid, arrived }: CastPress): boolean => {
    const moved = lastSent.current !== null && lastSent.current !== key && lineChanged.current
    return !arrived && !(rapid && moved)
  }

  /** 실제로 건 뒤에만 부른다. 걸지 않은 대상이 막 온 대상의 예외를 받지 않게 한다. */
  const noteSent = (key: string): void => {
    lastSent.current = key
    lineChanged.current = false
  }

  return { admits, notePress, noteSent, pressArrival }
}

/** 줄이 저절로 나타난 때부터, 다른 것을 두드리던 손가락이 떨어진 것인지 가린다. */
function useReturnGuard(arriving: boolean): (at: number) => boolean {
  const wasArriving = useRef(false)
  const { note, blocks } = useTapGuard()
  useLayoutEffect(() => {
    if (arriving && !wasArriving.current) note(performance.now())
    wasArriving.current = arriving
  })
  return blocks
}

/** 줄을 바꾼 누름. */
interface LinePress {
  readonly x: number
  readonly y: number
  readonly at: number
  /** 그때 고른 말이 있었다. */
  readonly picked: boolean
  /** 그때 줄을 옆으로 밀어 두었다. */
  readonly scrolled: boolean
}

/**
 * 고른 말이 있는 화면에서, 줄을 바꾼 누름(이름, 고른 말, 보낸 동작)의 자리를 이어 두드려 그 자리로 온 것이 눌리는 것을
 * 가린다. 이름 뒤에는 동작을 이어 누르므로 다른 자리의 누름은 막지 않는다.
 */
function useLinePressGuard(
  hasPicked: boolean,
  barRef: RefObject<HTMLElement | null>,
  blocksPress: (at: number) => boolean,
) {
  const last = useRef<LinePress | null>(null)
  const repeated = (event: MouseEvent): LinePress | null => {
    const press = last.current
    if (press === null || !isPointerClick(event) || !(press.picked || hasPicked)) return null
    const near = Math.hypot(event.clientX - press.x, event.clientY - press.y) < SAME_SPOT_PX
    return near && event.timeStamp - press.at < RAPID_PRESS_MS ? press : null
  }

  return {
    note: (event: MouseEvent): void => {
      const { clientX: x, clientY: y, timeStamp: at } = event
      const scrolled = (barRef.current?.scrollLeft ?? 0) > 0
      last.current = isPointerClick(event) ? { x, y, at, picked: hasPicked, scrolled } : null
    },
    /** 이어 두드린 것이거나 부르는 쪽이 막으면 참. 막은 누름부터 다시 재어, 쉬지 않고 두드리는 동안에는 계속 막는다. */
    blocks: (event: MouseEvent): boolean => {
      if (isPointerClick(event) && blocksPress(event.timeStamp)) return true
      const press = repeated(event)
      if (press === null) return false
      last.current = { ...press, at: event.timeStamp }
      return true
    },
    /** `도망`은 밀어 둔 줄이 돌아올 때만 자리를 옮긴다. 급할 때 누르므로 막은 누름부터 다시 재지 않는다. */
    blocksFlee: (event: MouseEvent): boolean => repeated(event)?.scrolled === true,
  }
}

type PressHandlers = Pick<SuggestionBarProps, 'onFill' | 'onRun' | 'onCast'>

/** 추천을 누른 것을 종류에 맞는 콜백으로 넘긴다. 막 온 버튼의 누름은 고정 버튼도 가리게 함께 돌려준다. */
function useSuggestionPress(
  items: readonly Suggestion[],
  drawnLine: DrawnLine,
  hasPicked: boolean,
  linePresses: ReturnType<typeof useLinePressGuard>,
  { onFill, onRun, onCast }: PressHandlers,
) {
  const lastPressed = useRef<string | null>(null)
  const guard = useCastTapGuard(items, drawnLine)

  const press = (suggestion: Suggestion, event: MouseEvent): void => {
    // 이어서 누른 click은 이름을 두 번 누를 때 그 자리로 온 동작에 떨어질 수 있어 보내지 않는다. 주문은 거듭
    // 걸므로 같은 버튼을 이어 누른 것은 보낸다.
    const key = keyOf(suggestion)
    const repeated = isRepeatedClick(event)
    if (!repeated) lastPressed.current = key
    if (suggestion.kind === 'fill') {
      linePresses.note(event)
      onFill(suggestion.text, event.timeStamp)
      return
    }
    if (linePresses.blocks(event)) return
    if (suggestion.kind === 'cast') {
      // 화면이 밀려 늦게 처리되어도 누른 간격이 그대로이게 이벤트의 시각을 쓴다.
      const pressed = guard.notePress(key, event.timeStamp)
      if (lastPressed.current !== key || !guard.admits(key, pressed)) return
      if (onCast(suggestion.spell, suggestion.target, event.timeStamp)) guard.noteSent(key)
      return
    }
    // 쓰던 상대가 나가 이야기 자리로 온 말이나 다른 사람에게, 읽기 전에 귓속말을 보내지 않게 한다.
    const speech = suggestion.chat || suggestion.tell === true
    if (repeated || (hasPicked && speech && guard.pressArrival(key, event.timeStamp))) return
    linePresses.note(event)
    onRun(suggestion.text, isPointerClick(event), event.timeStamp)
  }

  /** 주문은 누른 뒤에도 남는 버튼이라 Enter를 누르고 있으면 거듭 걸린다. */
  const castKeyDown = (suggestion: Suggestion, event: KeyboardEvent): void => {
    preventHeldEnter(event)
    if (event.isDefaultPrevented()) guard.notePress(keyOf(suggestion), event.timeStamp)
  }

  return { press, castKeyDown, pressArrival: guard.pressArrival }
}

function SpellToggleButton({
  open,
  disabled,
  onPress,
  ...focus
}: SpellToggle & Partial<SpellToggleFocus>) {
  return (
    <button
      {...focus}
      type="button"
      className={`${styles.button} ${styles.toggle}`}
      aria-expanded={open}
      disabled={disabled}
      onClick={() => onPress()}
    >
      주문
    </button>
  )
}

interface FixedButtonProps {
  label: string
  disabled: boolean | undefined
  onPress: (event: MouseEvent) => void
}

function FixedButton({ label, disabled, onPress }: FixedButtonProps) {
  return (
    <button
      type="button"
      className={`${styles.button} ${styles.action}`}
      disabled={disabled}
      onClick={onPress}
    >
      {label}
    </button>
  )
}

export function SuggestionBar({
  suggestions,
  text,
  idle,
  canTrain,
  canUpDmg,
  picked = null,
  spellToggle,
  spellToggleFocus,
  arriving = false,
  blocksPress,
  onFlee,
  onHide,
  onTrain,
  onUpDmg,
  disabled,
  ...handlers
}: SuggestionBarProps) {
  const { items, hint } = suggestions
  const barRef = useRef<HTMLDivElement>(null)
  const scrolled = useRef(0)
  const idleButtons = idleButtonsOf({ idle, canTrain, canUpDmg, onHide, onTrain, onUpDmg })
  // 방 정보가 올 때마다 새 객체가 오므로 내용으로 견준다. `수련`과 `잠력격발`만 바뀐 때는 앞의 버튼이 밀리지 않게
  // 스크롤을 두므로 content에 넣지 않는다.
  const content = JSON.stringify([picked?.text, idle, items, hint])
  const line = drawnKeys(picked !== null, spellToggle !== null, suggestions, idleButtons).join('\n')
  const blocksReturned = useReturnGuard(arriving)
  const linePresses = useLinePressGuard(
    picked !== null,
    barRef,
    (at) => blocksPress?.(at) === true || blocksReturned(at),
  )
  // 되돌리기 전의 스크롤을 보게 아래의 effect보다 먼저 부른다.
  const { press, castKeyDown, pressArrival } = useSuggestionPress(
    items,
    { line, text, content, barRef, scrolled },
    picked !== null,
    linePresses,
    handlers,
  )
  useLayoutEffect(() => {
    if (barRef.current !== null) barRef.current.scrollLeft = 0
    scrolled.current = 0
  }, [content])
  // 스크롤을 되돌린 뒤의 자리로 판정하게 위의 effect 다음에 부른다.
  useOverflowFade(barRef, JSON.stringify([content, line]))

  return (
    <div
      ref={barRef}
      role="group"
      aria-label="이어 쓸 말"
      className={styles.bar}
      onScroll={({ currentTarget }) => {
        scrolled.current = currentTarget.scrollLeft
      }}
    >
      <FixedButton
        label="도망"
        disabled={disabled}
        onPress={(event) => {
          if (!linePresses.blocksFlee(event)) onFlee()
        }}
      />
      {picked !== null && (
        <PickedWordButton
          text={picked.text}
          focusHandlers={picked.focusHandlers}
          onPress={(event) => {
            if (linePresses.blocks(event)) return
            linePresses.note(event)
            picked.onClear()
          }}
        />
      )}
      {spellToggle !== null && <SpellToggleButton {...spellToggle} {...spellToggleFocus} />}
      {items.map((suggestion) => (
        <button
          key={keyOf(suggestion)}
          type="button"
          className={`${styles.button} ${toneOf(suggestion)}`}
          disabled={disabled && suggestion.kind !== 'fill'}
          // 주문은 입력줄에 둔 초점을 버튼이 가져가지 않게 한다.
          onMouseDown={suggestion.kind === 'cast' ? (event) => event.preventDefault() : undefined}
          onKeyDown={
            suggestion.kind === 'cast' ? (event) => castKeyDown(suggestion, event) : undefined
          }
          onClick={(event) => press(suggestion, event)}
        >
          {suggestion.label}
        </button>
      ))}
      {hint !== null && <span className={styles.hint}>{hint}</span>}
      {idleButtons.map(({ label, onPress, guarded }) => (
        <FixedButton
          key={label}
          label={label}
          disabled={disabled}
          onPress={(event) => {
            if (linePresses.blocks(event)) return
            if (!guarded || !pressArrival(fixedKeyOf(label), event.timeStamp)) onPress()
          }}
        />
      ))}
    </div>
  )
}
