// 좁은 화면의 출구 줄 끝에 두는 `메뉴`와, 그 위에 뜨는 버튼 묶음. 가끔 쓰는 버튼을 한 번 더 눌러 여는 자리로 모은다.
// - 바깥을 누르거나, Esc를 누르거나, 초점이 벗어나거나, 막히면 닫는다. 넓어지거나 게임 화면이 사라지면 함께 사라진다.
// - 버튼을 고르면 초점을 먼저 `메뉴`로 옮기고, 닫고, 일을 한다. 초점이 묶음과 함께 사라지면 출구 줄이 되찾아, 방금 연
//   패널의 초점을 빼앗고 그 패널을 닫는다.
// - ARIA의 menu 역할은 쓰지 않는다. 화살표 키의 동작을 약속하게 된다.
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentPropsWithRef,
  type FocusEvent,
  type MouseEvent,
  type RefObject,
} from 'react'

import styles from './GameMenu.module.css'
import { swallowHeldEscape } from './heldEscape'
import { isComposingKey, isRepeatedClick, preventHeldEnter } from './pressOnce'
import type { SpellToggle } from './SuggestionBar'
import { isWindowBlur, useLostFocus } from './useFocusKeeper'
import type { PanelId } from './usePanelSheet'

const GROUP_ID = 'game-menu'
/** 묶음과 `메뉴`의 사이. */
const GAP_PX = 6

export interface GameMenuProps {
  /** `메뉴` 버튼. 늘 채운다. */
  buttonRef: RefObject<HTMLButtonElement | null>
  /** `메뉴`가 보이는 `지도` 버튼의 자리를 대신할 때 함께 채운다. */
  mapButtonRef: RefObject<HTMLButtonElement | null> | undefined
  /** 글쓰기 칸이나 화면 전체로 연 지도에 막혀 있는지. 막히면 닫는다. */
  blocked: boolean
  /** 미연결인지. */
  disabled: boolean
  onOpenMap: () => void
  onOpenPanel: (panel: PanelId) => void
  /** 주문 서랍의 여닫음. 한 줄 대화 중이라 못 쓰면 null이다. */
  spellToggle: SpellToggle | null
  /** 미연결이거나 글쓰기나 한 줄 대화 중이라 못 쓰면 null이다. */
  onHelp: (() => void) | null
  onFocus: () => void
  onBlur: (event: FocusEvent) => void
}

interface MenuItem {
  readonly label: string
  /** 묶음 안의 자리. DOM의 차례와 화면의 차례가 다르다. */
  readonly place: string | undefined
  readonly disabled: boolean
  /** 다른 것을 여닫는 버튼만 알린다. */
  readonly expanded?: boolean
  readonly run: () => void
}

type ItemOptions = Pick<
  GameMenuProps,
  'disabled' | 'onOpenMap' | 'onOpenPanel' | 'spellToggle' | 'onHelp'
>

/** Tab이 엄지에 가까운 것부터 가도록 놓는다. */
function menuItems(options: ItemOptions): readonly MenuItem[] {
  const { disabled, onOpenMap, onOpenPanel, spellToggle, onHelp } = options
  const opens = (panel: PanelId) => ({ disabled: false, run: () => onOpenPanel(panel) })
  return [
    { label: '지도', place: styles.map, disabled, run: onOpenMap },
    { label: '소지품', place: styles.self, ...opens('self') },
    { label: '방', place: styles.room, ...opens('room') },
    {
      label: '주문',
      place: styles.spell,
      disabled: spellToggle?.disabled ?? true,
      expanded: spellToggle?.open ?? false,
      run: () => spellToggle?.onPress(),
    },
    { label: '도움말', place: styles.help, disabled: onHelp === null, run: () => onHelp?.() },
    { label: '설정', place: styles.settings, ...opens('settings') },
  ]
}

/**
 * 묶음을 버튼의 바로 위에, 오른쪽 끝을 맞춰 놓는다. 화면의 위로 넘치면 높이를 묶고, 왼쪽으로 넘치면 오른쪽으로 민다.
 * 입력 영역은 스크롤하는 칸이라 그 안에 놓으면 잘리므로 화면을 기준으로 놓는다.
 */
function placeAbove(group: HTMLElement, button: HTMLElement): void {
  const { clientWidth, clientHeight } = document.documentElement
  const { top, right } = button.getBoundingClientRect()
  group.style.bottom = `${clientHeight - top + GAP_PX}px`
  group.style.maxHeight = `${Math.max(0, top - GAP_PX)}px`
  const inset = Math.min(clientWidth - right, clientWidth - group.offsetWidth)
  group.style.right = `${Math.max(0, inset)}px`
}

function usePlacement(open: boolean, buttonRef: GameMenuProps['buttonRef']) {
  const groupRef = useRef<HTMLDivElement>(null)

  // 연 채로 방이 바뀌면 `메뉴`가 옮겨 갈 수 있어 커밋마다 맞춘다.
  const place = useCallback(() => {
    if (groupRef.current && buttonRef.current) placeAbove(groupRef.current, buttonRef.current)
  }, [buttonRef])
  useLayoutEffect(place)

  useLayoutEffect(() => {
    if (!open) return
    // 넘치면 엄지에 가까운 아래쪽 끝부터 보인다. 높이를 묶은 뒤라야 스크롤된다.
    if (groupRef.current) groupRef.current.scrollTop = groupRef.current.scrollHeight
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [open, place])

  return groupRef
}

/** 열린 동안 바깥을 누르거나 Esc를 누르면 닫는다. 누름은 막지 않아 누른 자리에도 그대로 간다. */
function useCloseFromOutside(
  open: boolean,
  rootRef: RefObject<HTMLElement | null>,
  buttonRef: GameMenuProps['buttonRef'],
  close: () => void,
): void {
  useEffect(() => {
    if (!open) return
    const closeOutside = ({ target }: Event) => {
      if (!rootRef.current?.contains(target as Node)) close()
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || isComposingKey(event)) return
      // 기다리는 지도나 입력줄의 글까지 건드리지 않게, 문서보다 먼저 받아 멈춘다.
      event.stopPropagation()
      swallowHeldEscape()
      if (rootRef.current?.contains(document.activeElement)) buttonRef.current?.focus()
      close()
    }
    document.addEventListener('pointerdown', closeOutside, true)
    window.addEventListener('keydown', closeOnEscape, true)
    return () => {
      document.removeEventListener('pointerdown', closeOutside, true)
      window.removeEventListener('keydown', closeOnEscape, true)
    }
  }, [open, rootRef, buttonRef, close])
}

/** 여닫음과 초점. toggle은 `메뉴`에, pick은 묶음의 버튼에 건다. */
function useMenu({ buttonRef, blocked, onFocus, onBlur }: GameMenuProps) {
  const [open, setOpen] = useState(false)
  if (blocked && open) setOpen(false)
  const close = useCallback(() => setOpen(false), [])
  const rootRef = useRef<HTMLDivElement>(null)
  const groupRef = usePlacement(open, buttonRef)
  // 묶음의 버튼이 사라지거나 못 쓰게 되면 `메뉴`로 옮긴다. 자식의 효과라 출구 줄이 초점을 되찾기 전에 돈다.
  const itemFocus = useLostFocus(() => {
    // 막혀 있으면 막은 쪽이 초점을 가져간다.
    if (!blocked) buttonRef.current?.focus()
  })
  useCloseFromOutside(open, rootRef, buttonRef, close)

  // Safari는 누른 버튼에 초점을 주지 않는다. 초점이 있어야 벗어난 것을 알고 닫는다.
  const toggle = () => {
    if (blocked) return
    buttonRef.current?.focus()
    setOpen(!open)
  }
  const pick = (run: () => void) => () => {
    buttonRef.current?.focus()
    close()
    run()
  }
  const rootHandlers = {
    onFocus: (event: FocusEvent) => {
      itemFocus.onFocus(event)
      onFocus()
    },
    onBlur: (event: FocusEvent) => {
      itemFocus.onBlur(event)
      onBlur(event)
      if (isWindowBlur(event)) return
      if (!event.currentTarget.contains(event.relatedTarget)) close()
    },
    // 막지 않으면 Safari에서 누르는 순간 초점이 빠져, 묶음의 click보다 먼저 닫힌다.
    onMouseDown: (event: MouseEvent) => event.preventDefault(),
  }
  return { open, rootRef, groupRef, rootHandlers, toggle, pick }
}

export function GameMenu(props: GameMenuProps) {
  const { buttonRef, mapButtonRef } = props
  const { open, rootRef, groupRef, rootHandlers, toggle, pick } = useMenu(props)
  const attachButton = useCallback(
    (element: HTMLButtonElement | null) => {
      buttonRef.current = element
      if (mapButtonRef !== undefined) mapButtonRef.current = element
    },
    [buttonRef, mapButtonRef],
  )
  return (
    <div ref={rootRef} className={styles.root} {...rootHandlers}>
      <MenuButton
        ref={attachButton}
        aria-expanded={open}
        // 닫힌 동안에는 가리킬 묶음이 없다.
        aria-controls={open ? GROUP_ID : undefined}
        onPress={toggle}
      >
        {open ? '닫기' : '메뉴'}
      </MenuButton>
      {open && (
        <div ref={groupRef} id={GROUP_ID} role="group" aria-label="메뉴" className={styles.group}>
          {menuItems(props).map(({ label, place, disabled, expanded, run }) => (
            <MenuButton
              key={label}
              className={place}
              disabled={disabled}
              aria-expanded={expanded}
              onPress={pick(run)}
            >
              {label}
            </MenuButton>
          ))}
        </div>
      )}
    </div>
  )
}

/** 이어 누른 클릭과, 누르고 있는 Enter가 거듭 내는 클릭을 세지 않는 버튼. */
function MenuButton({
  onPress,
  ...props
}: Omit<ComponentPropsWithRef<'button'>, 'onClick'> & { onPress: () => void }) {
  return (
    <button
      type="button"
      {...props}
      onKeyDown={preventHeldEnter}
      onClick={(event) => {
        if (!isRepeatedClick(event)) onPress()
      }}
    />
  )
}
