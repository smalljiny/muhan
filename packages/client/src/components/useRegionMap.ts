// 지역 지도의 여닫음과 초점. 지도의 내용과 답을 기다리는 중인지는 전송 계층의 스냅샷에서 받는다.
// - 청한 답이 와야 연다. 거부되거나 끊기면 열지 않고, 기다리는 동안 닫으면(Esc) 뒤에 온 답으로도 열지 않는다.
// - 닫은 뒤에 다시 열었는데 아직 청할 수 없으면(mapRequestWait), 앞의 답이 오거나 기다릴 시간이 지난 뒤에 청한다.
// - 연 채로 지역을 고르면, 고르기를 멈추고 앞의 답도 온 뒤에 마지막에 고른 것만 청한다. 거부되면 보던 지도를 그대로 둔다.
// - 연 사이 방이 바뀌면, 옮기기를 멈춘 뒤 보던 지역을 한 번 다시 청한다. 사람이 친 명령이 아니라 로그에 남기지 않는다.
// - Esc는 어디에 초점이 있든 문서의 캡처 단계에서 듣는다. 열린 지도만 닫고 멈춰, 입력줄의 글과 열린 방 패널을 남긴다.
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from 'react'

import {
  isMapOutdated,
  mapRefreshWait,
  mapRequestWait,
  type MapRequest,
  type MapState,
  type RegionMap,
} from '../transport/mapState'
import { swallowHeldEscape } from './heldEscape'
import { COMMAND_INPUT_ID, OPEN_LINE_ID } from './lineElements'
import { isComposingKey } from './pressOnce'
import { focusContainer } from './useFocusKeeper'
import { useNarrowViewport, useTouchLayout } from './useNarrowViewport'
import { ELEMENT_ID } from './usePanelSheet'

/** 지도를 청하고, 보냈으면 참을 돌려준다. */
type SendRequest = () => boolean

/**
 * 이만큼 다른 방으로 옮기거나 다른 지역을 고르지 않으면 멈춘 것으로 본다. 따라가거나 도망치면 1초에 여러 번 바뀌고,
 * 닫힌 선택 창에서 화살표 키를 누르고 있어도 그렇다(Windows, Linux). 모두 청하면 게임 명령과 함께 쓰는 속도 상한을 넘긴다.
 */
export const SETTLE_MS = 250

/** 청하기로 했지만 아직 보내지 않은 것. 보낸 것은 전송 계층의 mapState.request가 기억한다. */
interface Unsent {
  /** 지금 있는 지역이면 undefined다. */
  readonly regionId: number | undefined
  readonly send: SendRequest
  /** 이 시각(performance.now)이 되기 전에는 보내지 않는다. */
  readonly notBefore: number
}

interface View {
  /** opening은 청한 답을 기다리거나, 아직 청할 수 없어 unsent로 기다리는 때다. */
  readonly kind: 'closed' | 'opening' | 'open'
  readonly unsent: Unsent | null
}

const CLOSED: View = { kind: 'closed', unsent: null }
const OPENING: View = { kind: 'opening', unsent: null }
const OPEN: View = { kind: 'open', unsent: null }

interface RegionMapOptions {
  readonly mapState: MapState
  /** 거짓이면 닫고, 답을 기다리던 것도 그만둔다. 연결이 끊겼거나 게임 밖이거나 글쓰기 칸이 열린 때다. */
  readonly usable: boolean
  /** 지역을 청한다. 아래의 refreshMap과 함께, 보냈으면 참이다. */
  readonly viewMap: (regionId?: number) => boolean
  /** 보던 지역을 저절로 다시 청한다. */
  readonly refreshMap: (regionId: number) => boolean
}

/** 어디서 열었는지. 닫으면 버튼은 그때 보이는 `지도`나 `메뉴`로, 명령은 lineEntry로 초점이 돌아간다. */
type MapOpener = 'button' | 'command'

export interface ShownRegionMap {
  readonly map: RegionMap
  /** 선택 창에 보일 지역. 사람이 다른 지역을 청하고 기다리는 동안에는 그 지역이다. */
  readonly regionId: number
  /** 바뀌면 지금 있는 방으로 돌아간다(MapState.homeSeq). */
  readonly homeSeq: number
  /** 그림 대신 목록을 보이는지. */
  readonly listShown: boolean
}

export interface RegionMapView {
  /** 닫혀 있으면 null이다. */
  readonly shown: ShownRegionMap | null
  /** 열렸고 좁은 화면이라 화면 전체를 덮는지. 이때 뒤의 화면을 모두 막는다. */
  readonly fullScreen: boolean
  readonly frameRef: RefObject<HTMLElement | null>
  /** 지금 보이는 `지도` 버튼이나, 그것을 담은 `메뉴`에 건다. */
  readonly buttonRef: RefObject<HTMLButtonElement | null>
  /** 지도를 청한다. */
  readonly open: (send: SendRequest, opener: MapOpener) => void
  /** 연 채로 다른 지역을 바로 청한다. */
  readonly viewRegion: (regionId: number) => void
  /** 연 채로 선택 창에서 지역을 고른다. 잇달아 고르면 멈춘 뒤 마지막 것만 청한다. */
  readonly pickRegion: (regionId: number) => void
  /** 그림과 목록을 바꾼다. 고른 보기는 지역을 바꾸거나 닫았다가 다시 열어도 남고, 페이지를 새로 열면 그림이다. */
  readonly toggleList: () => void
  readonly close: () => void
}

/**
 * 명령을 치러 돌아갈 자리. 입력란이나, 입력줄이 없으면 `입력`이다. 터치 화면에서 `메뉴`가 보이는 동안의 입력란은 한 줄
 * 대화의 것이고, 초점을 주면 화면 키보드가 뜨므로 `메뉴`에 둔다. 방 패널이 `메뉴`를 덮었으면 mapButton은 그 패널의
 * `지도`다. 버튼 상태의 규칙은 useTypingMode의 focusEntry와 같다.
 */
function lineEntry(touch: boolean, mapButton: HTMLElement | null): HTMLElement | null {
  const openLine = document.getElementById(OPEN_LINE_ID)
  if (openLine !== null) return openLine
  return (touch ? mapButton : null) ?? document.getElementById(COMMAND_INPUT_ID)
}

/** 스냅샷이 바뀐 뒤의 상태. 바뀔 것이 없으면 받은 것을 그대로 돌려준다. */
function settle(view: View, { mapState: { map, request }, usable }: RegionMapOptions): View {
  if (view.kind === 'closed') return view
  if (!usable) return CLOSED
  if (view.kind === 'open') return map === null ? CLOSED : view
  if (view.unsent !== null) return view
  if (request.phase === 'answered') return OPEN
  return request.phase === 'idle' ? CLOSED : view
}

/** 사람이 청해 답을 기다리는 것. 없으면 null이다. */
const awaitedByUser = (request: MapRequest): MapRequest | null =>
  request.phase === 'waiting' && !request.automatic ? request : null

/** 연 채로 지역을 청하면 바뀔 상태. delay(ms)가 0이면 바로 보낸다. */
function asked(
  view: View,
  { map, request }: MapState,
  { regionId, send }: Pick<Unsent, 'regionId' | 'send'>,
  delay: number,
): View {
  const awaited = awaitedByUser(request)
  // 버려졌을 수 있는 청도 답이 오면 지도를 바꾸므로, 그때는 보던 지역으로 되돌리는 것도 청한다.
  const mayChange = awaited !== null || (request.phase === 'released' && !request.automatic)
  const isSettled = mayChange
    ? awaited !== null && awaited.regionId === regionId
    : regionId === map?.region.id
  if (isSettled || (delay === 0 && send())) return { ...view, unsent: null }
  if (delay === 0 && request.phase !== 'waiting') return view
  return { ...view, unsent: { regionId, send, notBefore: performance.now() + delay } }
}

interface NextRequest {
  /** 보내기까지 기다릴 시간(ms). */
  readonly wait: number
  readonly run: () => void
}

/** 지금 상태에서 때가 되면 보낼 청. 없으면 null이다. */
function nextRequest(
  view: View,
  setView: Dispatch<SetStateAction<View>>,
  { mapState, viewMap, refreshMap }: RegionMapOptions,
): NextRequest | null {
  const { map, request } = mapState
  const now = performance.now()
  const { kind, unsent } = view
  if (unsent !== null) {
    const run = () => {
      const sent = unsent.send()
      if (kind === 'open') setView(OPEN)
      else setView(sent ? OPENING : CLOSED)
    }
    return { wait: Math.max(mapRequestWait(request, now), unsent.notBefore - now), run }
  }
  if (kind !== 'open' || map === null) return null
  // 답을 잃었으면 다시 보낸다. 명령은 이미 로그에 남아 있어 또 남기지 않는다.
  if (awaitedByUser(request) !== null)
    return { wait: mapRequestWait(request, now), run: () => void viewMap(request.regionId) }
  if (!isMapOutdated(mapState)) return null
  const wait = Math.max(SETTLE_MS, mapRefreshWait(request, now))
  return { wait, run: () => void refreshMap(map.region.id) }
}

/** 기다리던 청을 때가 되면 보낸다. 기다리는 사이 상태가 바뀌면 다시 정한다. */
function useScheduledRequest(
  view: View,
  setView: Dispatch<SetStateAction<View>>,
  options: RegionMapOptions,
): void {
  useEffect(() => {
    const next = nextRequest(view, setView, options)
    if (next === null) return
    if (next.wait <= 0) return next.run()
    const timer = setTimeout(next.run, Math.ceil(next.wait))
    return () => clearTimeout(timer)
    // 무엇을 언제 보낼지는 이 둘로만 정한다. 다른 렌더에 다시 정하면 멈추기를 기다리는 시간이 늘어난다.
  }, [view, options.mapState])
}

/** 기다리는 사이 다른 곳으로 옮기거나 글을 쓰기 시작한 사람의 초점은, 지도에 가려지지 않았으면 가져가지 않는다. */
function mayTakeFocus(opener: HTMLElement | null, frame: HTMLElement): boolean {
  const { activeElement } = document
  if (frame.parentElement?.contains(activeElement) === true) return true
  if (activeElement instanceof HTMLInputElement && activeElement.value !== '') return false
  return activeElement === document.body || activeElement === opener
}

/**
 * 사라졌거나 못 쓰게 된 요소는 초점을 받지 않으므로, 받지 않았으면 entry로 옮긴다. 방 패널의 `지도`가 끊겨 둘 다 받지
 * 못하면 그 패널에 둔다.
 */
function returnFocus(opener: HTMLElement | null, entry: HTMLElement | null): void {
  opener?.focus()
  if (document.activeElement !== opener) entry?.focus()
  const roomPanel = document.getElementById(ELEMENT_ID.room)
  if (document.activeElement === document.body && roomPanel !== null) focusContainer(roomPanel)
}

/**
 * 열리면 지도로, 닫히면 연 곳으로 초점을 옮긴다. 저절로 닫혔으면 초점이 지도와 함께 사라졌을 때만 옮긴다. 화면 전체로 열리거나
 * 연 채로 좁아지면 지도 밖의 모든 것이 막히므로, 초점이 어디에 있었든 지도로 옮긴다.
 */
function useMapFocus(isOpen: boolean, fullScreen: boolean, touch: boolean) {
  const frameRef = useRef<HTMLElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const opener = useRef<MapOpener>('command')
  const closedByUser = useRef(false)
  const wasOpen = useRef(false)

  useLayoutEffect(() => {
    const frame = frameRef.current
    const entry = lineEntry(touch, buttonRef.current)
    const from = opener.current === 'button' ? buttonRef.current : entry
    const changed = isOpen !== wasOpen.current
    wasOpen.current = isOpen
    if (isOpen) {
      closedByUser.current = false
      if (frame === null || frame.contains(document.activeElement)) return
      if (fullScreen || (changed && mayTakeFocus(from, frame))) focusContainer(frame)
    } else if (changed && (closedByUser.current || document.activeElement === document.body)) {
      returnFocus(from, entry)
    }
  }, [isOpen, fullScreen, touch])

  return { frameRef, buttonRef, opener, closedByUser }
}

/** 열린 지도에서는 Esc를 가로채고, 답을 기다리는 동안에는 기다림만 그만두고 Esc가 하던 일을 그대로 하게 둔다. */
function useCloseOnEscape(isActive: boolean, isOpen: boolean, close: () => void): void {
  useEffect(() => {
    if (!isActive) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || isComposingKey(event)) return
      if (isOpen) {
        event.stopPropagation()
        swallowHeldEscape()
      }
      close()
    }
    document.addEventListener('keydown', closeOnEscape, true)
    return () => document.removeEventListener('keydown', closeOnEscape, true)
    // close는 렌더마다 새로 만들어도 하는 일이 같다.
  }, [isActive, isOpen])
}

export function useRegionMap(options: RegionMapOptions): RegionMapView {
  const { mapState, viewMap } = options
  const { map, request, homeSeq } = mapState
  const [stored, setView] = useState<View>(CLOSED)
  const [listShown, setListShown] = useState(false)
  const view = settle(stored, options)
  if (view !== stored) setView(view)

  const isOpen = view.kind === 'open'
  const isActive = view.kind !== 'closed'
  const fullScreen = useNarrowViewport() && isOpen
  const { frameRef, buttonRef, opener, closedByUser } = useMapFocus(
    isOpen,
    fullScreen,
    useTouchLayout(),
  )
  useScheduledRequest(view, setView, options)

  const ask = (regionId: number, delay: number) =>
    setView(asked(view, mapState, { regionId, send: () => viewMap(regionId) }, delay))
  const open = (send: SendRequest, from: MapOpener): void => {
    opener.current = from
    if (isOpen) return setView(asked(view, mapState, { regionId: undefined, send }, 0))
    if (send()) setView(OPENING)
    else if (!isActive && request.phase === 'waiting')
      setView({ kind: 'opening', unsent: { regionId: undefined, send, notBefore: 0 } })
  }
  const close = (): void => {
    closedByUser.current = true
    setView(CLOSED)
  }
  useCloseOnEscape(isActive, isOpen, close)

  const target = view.unsent ?? awaitedByUser(request)
  return {
    shown:
      isOpen && map !== null
        ? { map, regionId: target?.regionId ?? map.region.id, homeSeq, listShown }
        : null,
    fullScreen,
    frameRef,
    buttonRef,
    open,
    viewRegion: (regionId) => ask(regionId, 0),
    pickRegion: (regionId) => ask(regionId, SETTLE_MS),
    toggleList: () => setListShown((it) => !it),
    close,
  }
}
