// 지역 지도의 여닫음과 초점. 지도의 내용과 답을 기다리는 중인지는 전송 계층의 스냅샷에서 받는다.
// - 청한 답이 와야 연다. 거부되거나 끊기면 열지 않고, 기다리는 동안 닫으면(Esc) 뒤에 온 답으로도 열지 않는다.
// - 닫은 뒤에 다시 열었는데 아직 청할 수 없으면(mapRequestWait), 앞의 답이 오거나 기다릴 시간이 지난 뒤에 청한다.
// - Esc는 어디에 초점이 있든 문서의 캡처 단계에서 듣는다. 열린 지도만 닫고 멈춰, 입력줄의 글과 열린 방 패널을 남긴다.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'

import { mapRequestWait, type MapState, type RegionMap } from '../transport/mapState'
import { swallowHeldEscape } from './heldEscape'
import { isComposingKey } from './pressOnce'
import { focusContainer } from './useFocusKeeper'

/** 지도를 청하고, 보냈으면 참을 돌려준다. */
type SendRequest = () => boolean

type View =
  | { readonly kind: 'closed' }
  /** 아직 청할 수 없어, 청할 수 있을 때 보내려고 기다린다. */
  | { readonly kind: 'queued'; readonly send: SendRequest }
  /** 청한 답을 기다린다. */
  | { readonly kind: 'opening' }
  | { readonly kind: 'open' }

const CLOSED: View = { kind: 'closed' }
const OPENING: View = { kind: 'opening' }
const OPEN: View = { kind: 'open' }

interface RegionMapOptions extends MapState {
  /** 거짓이면 닫고, 답을 기다리던 것도 그만둔다. 연결이 끊겼거나 게임 밖이거나 글쓰기 칸이 열린 때다. */
  readonly usable: boolean
}

export interface RegionMapView {
  /** 열려 있으면 그 지도, 닫혀 있으면 null이다. */
  readonly map: RegionMap | null
  readonly frameRef: RefObject<HTMLElement | null>
  /** 지도를 청한다. opener는 닫을 때 초점이 돌아갈 요소이고, null이면 입력줄이다. */
  readonly open: (send: SendRequest, opener: HTMLElement | null) => void
  readonly close: () => void
  /** 초점을 옮기지 않고 닫는다. */
  readonly dismiss: () => void
}

const commandInput = () => document.getElementById('command-input')

/** 스냅샷이 바뀐 뒤의 상태. 바뀔 것이 없으면 받은 것을 그대로 돌려준다. */
function settle(view: View, { map, mapRequest, usable }: RegionMapOptions): View {
  if (!usable) return view.kind === 'closed' ? view : CLOSED
  if (view.kind === 'opening') {
    if (mapRequest.phase === 'answered') return OPEN
    return mapRequest.phase === 'idle' ? CLOSED : view
  }
  return view.kind === 'open' && map === null ? CLOSED : view
}

/** 지도가 덮은 자리나, 지도가 열려 감춘 패널에 있는지. */
const isCovered = (element: Element | null, frame: HTMLElement): boolean =>
  element !== null &&
  (frame.parentElement?.contains(element) === true || element.closest('[hidden]') !== null)

/** 기다리는 사이 다른 곳으로 옮기거나 글을 쓰기 시작한 사람의 초점은, 지도에 가려지지 않았으면 가져가지 않는다. */
function mayTakeFocus(opener: HTMLElement | null, frame: HTMLElement): boolean {
  const { activeElement } = document
  if (isCovered(activeElement, frame)) return true
  if (activeElement instanceof HTMLInputElement && activeElement.value !== '') return false
  return activeElement === document.body || activeElement === (opener ?? commandInput())
}

/** 사라졌거나 못 쓰게 된 요소는 초점을 받지 않으므로, 받지 않았으면 입력줄로 옮긴다. */
function returnFocus(opener: HTMLElement | null): void {
  opener?.focus()
  if (opener === null || document.activeElement !== opener) commandInput()?.focus()
}

/** 열리면 지도로, 닫히면 연 요소로 초점을 옮긴다. 저절로 닫혔으면 초점이 지도와 함께 사라졌을 때만 옮긴다. */
function useMapFocus(isOpen: boolean) {
  const frameRef = useRef<HTMLElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const closedByUser = useRef(false)
  const wasOpen = useRef(false)

  useLayoutEffect(() => {
    if (isOpen === wasOpen.current) return
    wasOpen.current = isOpen
    if (isOpen) {
      closedByUser.current = false
      const frame = frameRef.current
      if (frame !== null && mayTakeFocus(opener.current, frame)) focusContainer(frame)
    } else if (closedByUser.current || document.activeElement === document.body) {
      returnFocus(opener.current)
    }
  }, [isOpen])

  return { frameRef, opener, closedByUser }
}

export function useRegionMap(options: RegionMapOptions): RegionMapView {
  const { map, mapRequest } = options
  const [stored, setView] = useState<View>(CLOSED)
  const view = settle(stored, options)
  if (view !== stored) setView(view)

  const isOpen = view.kind === 'open'
  const isActive = view.kind !== 'closed'
  const { frameRef, opener, closedByUser } = useMapFocus(isOpen)

  const request = (send: SendRequest): void => {
    if (send()) setView(isOpen ? OPEN : OPENING)
    else if (!isActive && mapRequest.phase === 'waiting') setView({ kind: 'queued', send })
  }

  useEffect(() => {
    if (view.kind !== 'queued') return
    const sendQueued = () => setView(view.send() ? OPENING : CLOSED)
    const wait = mapRequestWait(mapRequest, performance.now())
    if (wait === 0) return sendQueued()
    const timer = setTimeout(sendQueued, Math.ceil(wait))
    return () => clearTimeout(timer)
  }, [view, mapRequest])

  const close = useCallback((): void => {
    closedByUser.current = true
    setView(CLOSED)
  }, [closedByUser])

  const dismiss = useCallback(() => setView(CLOSED), [])

  useEffect(() => {
    if (!isActive) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || isComposingKey(event)) return
      // 아직 열리지 않았으면 보이는 것이 없으므로, 기다림만 그만두고 Esc가 하던 일을 그대로 하게 둔다.
      if (isOpen) {
        event.stopPropagation()
        swallowHeldEscape()
      }
      close()
    }
    document.addEventListener('keydown', closeOnEscape, true)
    return () => document.removeEventListener('keydown', closeOnEscape, true)
  }, [isActive, isOpen, close])

  return {
    map: isOpen ? map : null,
    frameRef,
    open: (send, from) => {
      opener.current = from
      request(send)
    },
    close,
    dismiss,
  }
}
