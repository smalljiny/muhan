// 좁은 화면의 연결 상태. 플러그 아이콘 버튼 하나로 상태를 보이고 끊고 잇는다.
// - 끊겼을 때 누르면 다시 연결한다. 그 밖에는 HOLD_MS 동안 누르면 끊고, 짧게 누르면 안내 칸을 여닫는다.
// - 안내 칸의 `끊기`는 키보드와 스크린 리더로 끊는 길이다. 두 번 누르는 것으로 실수로 끊기지 않게 다른 자리에 둔다.
// - 상태가 바뀐 것은 화면에 보이지 않는 `연결 상태`가 알린다. 버튼은 같은 요소로 남아 초점을 잃지 않는다.
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react'

import type { ConnectionStatus as ConnectionStatusValue } from '../transport/wsClient'
import styles from './ConnectionPlug.module.css'
import { STATUS_TEXT } from './connectionStatusText'
import { swallowHeldEscape } from './heldEscape'
import { PlugIcon, type PlugShape } from './PlugIcon'
import { isPointerClick, isRepeatedClick, preventHeldEnter } from './pressOnce'
import { HOLD_MS, useHold } from './useHold'

const SHAPES: Readonly<Record<ConnectionStatusValue, PlugShape>> = {
  disconnected: 'unplugged',
  connecting: 'plugging',
  connected: 'plugging',
  negotiating: 'plugging',
  ready: 'plugged',
}
const HINT = '길게 누르면 끊깁니다'
const HOLD_STYLE = { '--hold-ms': `${HOLD_MS}ms` } as CSSProperties

/** 창이 초점을 잃은 blur인지. 그때는 초점이 있던 요소가 여전히 activeElement다. */
const isWindowBlur = (event: FocusEvent) => document.activeElement === event.target

/** 안내 칸의 여닫힘과 초점. shape가 바뀌면 닫는다. */
function useNotice(shape: PlugShape) {
  const groupRef = useRef<HTMLDivElement>(null)
  const plugRef = useRef<HTMLButtonElement>(null)
  const cutFocused = useRef(false)
  const [openShape, setOpenShape] = useState<PlugShape | null>(null)
  if (openShape !== null && openShape !== shape) setOpenShape(null)
  const open = openShape === shape
  const close = () => setOpenShape(null)

  // 칸 밖을 누르면 닫는다. 누름은 막지 않아 누른 자리에도 그대로 간다.
  useEffect(() => {
    if (!open) return
    const closeOutside = ({ target }: Event) => {
      if (!groupRef.current?.contains(target as Node)) setOpenShape(null)
    }
    document.addEventListener('pointerdown', closeOutside, true)
    return () => document.removeEventListener('pointerdown', closeOutside, true)
  }, [open])

  // React는 커밋 중의 blur를 알리지 않으므로, 사라진 `끊기`의 초점은 ref에 남아 있다.
  useLayoutEffect(() => {
    if (open || !cutFocused.current) return
    cutFocused.current = false
    plugRef.current?.focus()
  }, [open])

  const toggle = () => {
    if (open) return close()
    // Safari는 누른 버튼에 초점을 주지 않는다. 초점이 있어야 벗어난 것을 알고 닫는다.
    plugRef.current?.focus()
    setOpenShape(shape)
  }
  const onFocus = ({ target }: FocusEvent) => {
    cutFocused.current = target !== plugRef.current
  }
  const onBlur = (event: FocusEvent) => {
    if (isWindowBlur(event)) return
    cutFocused.current = false
    if (!event.currentTarget.contains(event.relatedTarget)) close()
  }
  const onKeyDown = (event: KeyboardEvent) => {
    preventHeldEnter(event)
    if (!open || event.key !== 'Escape') return
    // 아래에서 연 패널까지 함께 닫히지 않게 한다.
    event.stopPropagation()
    swallowHeldEscape()
    close()
  }
  return { groupRef, plugRef, open, toggle, close, groupHandlers: { onFocus, onBlur, onKeyDown } }
}

/**
 * 이만큼 누르고 있었으면 뗄 때 바로 누른 것으로 친다. 휴대폰의 브라우저는 길게 누르기로 본 터치에 click을 내지 않을 수
 * 있다. 화면이 바빠 누른 때를 늦게 알아도 놓치지 않게, 길게 누르기로 보는 시간(0.4초쯤부터)보다 넉넉히 짧게 둔다.
 */
const LONG_TOUCH_MS = 300

interface Press {
  /** 누르기 시작한 때의 모양. */
  readonly shape: PlugShape
  readonly startedAt: number
  /** 누르는 중, 떼거나 벗어나서 그만둠, 할 일을 이미 했거나 취소되어 뒤따르는 click을 버림. */
  readonly phase: 'down' | 'over' | 'done'
}

/** 누른 채로 버튼을 벗어나면 알 수 있게, 터치가 저절로 붙잡은 포인터를 놓는다. 붙잡은 것은 누른 자리의 요소다. */
function releaseCapture({ target, pointerId }: PointerEvent): void {
  try {
    ;(target as Element).releasePointerCapture(pointerId)
  } catch {
    // jsdom에는 이 함수가 없고, 이미 없는 포인터면 던진다. 놓을 것이 없으므로 그대로 둔다.
  }
}

/** 길게 누르다 상태가 그대로인 채로 그 자리에서 뗐는지. */
const isLateLift = (press: Press | null, shape: PlugShape) =>
  press?.phase === 'down' &&
  press.shape === shape &&
  performance.now() - press.startedAt >= LONG_TOUCH_MS

/** 이 누름의 click을 버릴지. 버리지 않으면, 다 차서 끊긴 뒤 손을 떼는 순간 다시 연결된다. */
const isSpent = (press: Press | null, shape: PlugShape) =>
  press !== null && (press.phase === 'done' || press.shape !== shape)

/** 버튼이 받는 누름. 누르기 시작한 때와 상태가 다르거나 이미 할 일을 한 누름의 click은 버린다. */
function usePlugPress(shape: PlugShape, onTap: () => void, onHeld: () => void) {
  const pressed = useRef<Press | null>(null)
  const setPhase = (phase: Press['phase']) => {
    if (pressed.current !== null) pressed.current = { ...pressed.current, phase }
  }
  const hold = useHold({
    resetKey: shape,
    onHeld: () => {
      setPhase('done')
      onHeld()
    },
  })

  // 창이 초점을 잃거나 문서가 가려지면 누름을 취소한다. 돌아와서 손을 떼도 아무 일도 하지 않는다. 고리가 돌지 않는
  // 끊긴 상태의 누름도 취소해야 하므로 useHold가 아니라 여기서 듣는다.
  const { cancel } = hold
  useEffect(() => {
    const interrupt = () => {
      if (pressed.current?.phase !== 'down') return
      pressed.current = { ...pressed.current, phase: 'done' }
      cancel()
    }
    window.addEventListener('blur', interrupt)
    document.addEventListener('visibilitychange', interrupt)
    return () => {
      window.removeEventListener('blur', interrupt)
      document.removeEventListener('visibilitychange', interrupt)
    }
  }, [cancel])

  const onPointerDown = (event: PointerEvent) => {
    if (!event.isPrimary || event.button !== 0) return
    releaseCapture(event)
    pressed.current = { shape, startedAt: performance.now(), phase: 'down' }
    if (shape !== 'unplugged') hold.start()
  }
  /** 벗어나거나 취소됐다. */
  const abandon = (event: PointerEvent) => {
    if (!event.isPrimary) return
    hold.cancel()
    if (pressed.current?.phase === 'down') setPhase('over')
  }
  const leaving = { onPointerLeave: abandon, onPointerCancel: abandon }
  const onPointerUp = (event: PointerEvent) => {
    const late = event.isPrimary && isLateLift(pressed.current, shape)
    abandon(event)
    if (!late) return
    setPhase('done')
    onTap()
  }
  const onClick = (event: MouseEvent) => {
    const spent = isSpent(pressed.current, shape)
    pressed.current = null
    if (isRepeatedClick(event) || (isPointerClick(event) && spent)) return
    onTap()
  }
  const onContextMenu = (event: MouseEvent) => {
    if (pressed.current?.phase === 'down') event.preventDefault()
  }
  return {
    holding: hold.holding,
    handlers: { onPointerDown, onPointerUp, onClick, onContextMenu, ...leaving },
  }
}

interface ConnectionPlugProps {
  status: ConnectionStatusValue
  onReconnect: () => void
  onDisconnect: () => void
}

export function ConnectionPlug({ status, onReconnect, onDisconnect }: ConnectionPlugProps) {
  const shape = SHAPES[status]
  const text = STATUS_TEXT[status]
  const notice = useNotice(shape)
  const press = usePlugPress(
    shape,
    shape === 'unplugged' ? onReconnect : notice.toggle,
    onDisconnect,
  )
  const cut = () => {
    notice.close()
    onDisconnect()
  }
  return (
    <div
      ref={notice.groupRef}
      className={styles.group}
      {...notice.groupHandlers}
      // 막지 않으면 Safari에서 누르는 순간 초점이 빠져, `끊기`의 click보다 칸이 먼저 닫힌다.
      onMouseDown={(event) => event.preventDefault()}
    >
      <button
        ref={notice.plugRef}
        type="button"
        className={styles.plug}
        data-shape={shape}
        style={HOLD_STYLE}
        aria-label={`${text}, ${shape === 'unplugged' ? '눌러서 다시 연결' : '길게 눌러 끊기'}`}
        {...press.handlers}
      >
        <PlugIcon shape={shape} holding={press.holding} />
      </button>
      <span role="status" aria-label="연결 상태" className="visually-hidden" data-status={status}>
        {text}
      </span>
      <div className={styles.notice} data-open={notice.open}>
        {/* 새로 생긴 라이브 영역은 읽히지 않을 수 있어 늘 두고, 닫혀 있으면 비운다. */}
        <p role="status">
          {notice.open && (shape === 'plugging' ? `연결하는 중입니다. ${HINT}` : HINT)}
        </p>
        {notice.open && (
          <button type="button" onClick={cut}>
            끊기
          </button>
        )}
      </div>
    </div>
  )
}
