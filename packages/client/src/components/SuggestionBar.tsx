// 입력줄 위의 버튼 줄(web-client-suggestions 스펙 §3.3). 어떤 말을 보일지는 부르는 쪽이 정하고, 여기서는 그리고
// 누른 것을 알린다.
// - `도망`은 급할 때 누르므로 늘 맨 앞에 있고 자리가 바뀌지 않는다. 교전 중인지는 서버만 알아 늘 쓸 수 있게 두고,
//   거부는 오류 배너에 보인다. `숨어`, `수련`, `잠력격발`의 자격과 대기도 서버가 가린다.
// - 주문 서랍을 여닫는 `주문`은 그 바로 뒤에 있다. 서랍은 부르는 쪽이 그린다.
// - 글자를 칠 때마다 바뀌므로 라이브 영역으로 알리지 않는다.
import { useLayoutEffect, useRef, type MouseEvent } from 'react'

import type { Suggestion, Suggestions } from '../commandLine/suggestions'
import type { CastTarget } from '../transport/wsClient'
import { isPointerClick, isRepeatedClick, preventHeldEnter } from './pressOnce'
import styles from './SuggestionBar.module.css'

export interface SpellToggle {
  open: boolean
  /** 배운 주문의 목록을 아직 모른다. 보내는 버튼이 아니라 미연결이어도 막지 않는다. */
  disabled: boolean
  onPress: () => void
}

export interface SuggestionBarProps {
  suggestions: Suggestions
  /** 입력줄이 비어 있는지. 이때만 `숨어`, `수련`, `잠력격발`을 보인다. */
  idle: boolean
  /** 주문 서랍을 여닫는 버튼. null이면 그리지 않는다. */
  spellToggle: SpellToggle | null
  /** 입력줄을 이 글로 바꾼다. */
  onFill: (text: string) => void
  /** 이 글을 친 것처럼 보낸다. byPointer는 키보드가 아니라 마우스나 손가락으로 눌렀는지다. */
  onRun: (text: string, byPointer: boolean) => void
  /** 이 대상에게 주문을 건다. 입력줄과 초점은 그대로 둔다. */
  onCast: (spell: string, target: CastTarget) => void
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

type PressHandlers = Pick<SuggestionBarProps, 'onFill' | 'onRun' | 'onCast'>

/** 추천을 누른 것을 종류에 맞는 콜백으로 넘긴다. */
function useSuggestionPress({ onFill, onRun, onCast }: PressHandlers) {
  const lastPressed = useRef<string | null>(null)

  return (suggestion: Suggestion, event: MouseEvent): void => {
    // 이어서 누른 click은 이름을 두 번 누를 때 그 자리로 온 동작에 떨어질 수 있어 보내지 않는다. 주문은 거듭
    // 걸므로 같은 버튼을 이어 누른 것은 보낸다.
    const key = keyOf(suggestion)
    const repeated = isRepeatedClick(event)
    if (!repeated) lastPressed.current = key
    if (suggestion.kind === 'fill') onFill(suggestion.text)
    else if (suggestion.kind === 'cast') {
      if (lastPressed.current === key) onCast(suggestion.spell, suggestion.target)
    } else if (!repeated) onRun(suggestion.text, isPointerClick(event))
  }
}

function SpellToggleButton({ open, disabled, onPress }: SpellToggle) {
  return (
    <button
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

export function SuggestionBar({
  suggestions: { items, hint },
  idle,
  spellToggle,
  onFlee,
  onHide,
  onTrain,
  onUpDmg,
  disabled,
  ...handlers
}: SuggestionBarProps) {
  const barRef = useRef<HTMLDivElement>(null)
  const press = useSuggestionPress(handlers)
  // 방 정보가 올 때마다 새 객체가 오므로 내용으로 견준다.
  const content = JSON.stringify([idle, items, hint])
  useLayoutEffect(() => {
    if (barRef.current !== null) barRef.current.scrollLeft = 0
  }, [content])

  const fixed = (label: string, onPress: () => void) => (
    <button
      key={label}
      type="button"
      className={`${styles.button} ${styles.action}`}
      disabled={disabled}
      onClick={() => onPress()}
    >
      {label}
    </button>
  )

  return (
    <div ref={barRef} role="group" aria-label="이어 쓸 말" className={styles.bar}>
      {fixed('도망', onFlee)}
      {spellToggle !== null && <SpellToggleButton {...spellToggle} />}
      {items.map((suggestion) => (
        <button
          key={keyOf(suggestion)}
          type="button"
          className={`${styles.button} ${toneOf(suggestion)}`}
          disabled={disabled && suggestion.kind !== 'fill'}
          // 주문은 입력줄에 둔 초점을 버튼이 가져가지 않게 한다.
          onMouseDown={suggestion.kind === 'cast' ? (event) => event.preventDefault() : undefined}
          // 누른 뒤에도 남는 버튼이라 Enter를 누르고 있으면 거듭 걸린다.
          onKeyDown={suggestion.kind === 'cast' ? preventHeldEnter : undefined}
          onClick={(event) => press(suggestion, event)}
        >
          {suggestion.label}
        </button>
      ))}
      {hint !== null && <span className={styles.hint}>{hint}</span>}
      {idle && [fixed('숨어', onHide), fixed('수련', onTrain), fixed('잠력격발', onUpDmg)]}
    </div>
  )
}
