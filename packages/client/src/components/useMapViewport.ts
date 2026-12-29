// 지역 지도에서 보는 자리와 배율. 계산은 regionMapGeometry가 하고, 여기서는 마우스, 손가락, 바퀴, 화살표 키를 받는다.
// 화면의 거리는 글자 크기를 따라 바뀌는 em으로 센다. 글자 크기를 바꾸면 그림도 함께 커진다.
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
  type SetStateAction,
} from 'react'

import {
  CELL,
  holdTopLeft,
  initialViewport,
  keepInSight,
  MAX_SCALE,
  MIN_SCALE,
  panBy,
  pinch,
  placesOf,
  wheelFactor,
  zoomAt,
  type MapPoint,
  type RegionMapPicture,
  type ScreenSize,
  type Viewport,
} from './regionMapGeometry'

/** 누른 자리에서 이만큼(px) 움직이기 전에는 끌기로 보지 않는다. 손가락은 누르는 동안에도 조금 움직인다. */
const DRAG_THRESHOLD_PX = 6
const ZOOM_STEP = 1.25
/** 놓이기 전의 자리. 처음 자리는 화면의 크기를 안 뒤에 정한다. */
const START: Viewport = { center: { x: 0, y: 0 }, scale: 1 }
/** 글자 크기를 읽지 못할 때 쓰는 --font-size-small의 `보통` 값. */
const DEFAULT_EM_PX = 14

/** 화살표 키마다 그림이 움직이는 쪽. 보는 자리는 누른 쪽으로 가므로 그림은 거꾸로 움직인다. */
const ARROW_PANS = new Map<string, MapPoint>([
  ['ArrowLeft', { x: CELL.x, y: 0 }],
  ['ArrowRight', { x: -CELL.x, y: 0 }],
  ['ArrowUp', { x: 0, y: CELL.y }],
  ['ArrowDown', { x: 0, y: -CELL.y }],
])

type Move = (change: (viewport: Viewport) => Viewport) => void
type ClientPoint = Pick<PointerEvent, 'clientX' | 'clientY'>

interface Screen {
  readonly size: ScreenSize
  /** 창의 자리를 그림의 가운데가 원점인 em으로 바꾼다. */
  readonly toPoint: (at: ClientPoint) => MapPoint
}

function screenOf(element: Element | null): Screen {
  if (element === null) return { size: { width: 0, height: 0 }, toPoint: () => ({ x: 0, y: 0 }) }
  const { left, top, width, height } = element.getBoundingClientRect()
  const em = parseFloat(getComputedStyle(element).fontSize) || DEFAULT_EM_PX
  return {
    size: { width: width / em, height: height / em },
    toPoint: ({ clientX, clientY }) => ({
      x: (clientX - left - width / 2) / em,
      y: (clientY - top - height / 2) / em,
    }),
  }
}

/** 한 손가락이 from에서 to로 간 만큼 옮긴다. 가만히 있는 다른 손가락(still)이 있으면 벌어진 만큼 키운다. */
function follow(
  { toPoint }: Screen,
  move: Move,
  from: ClientPoint,
  to: ClientPoint,
  still: ClientPoint | undefined,
): void {
  const [start, end] = [toPoint(from), toPoint(to)]
  if (still === undefined) {
    return move((it) => panBy(it, { x: end.x - start.x, y: end.y - start.y }))
  }
  const other = toPoint(still)
  move((it) => pinch(it, [start, other], [end, other]))
}

/** 끌기와 두 손가락. 셋째 손가락부터는 움직임을 보지 않는다. */
function useDrag(viewRef: RefObject<HTMLElement | null>, move: Move) {
  const pressed = useRef(new Map<number, ClientPoint>())
  const dragging = useRef(false)

  const startDragging = (view: Element) => {
    dragging.current = true
    // 그림 밖으로 나가도 따라가고, 뗀 뒤의 click이 방이 아니라 그림으로 가게 한다.
    for (const id of pressed.current.keys()) {
      try {
        view.setPointerCapture(id)
      } catch {
        // 이미 없는 포인터다. 뗀 것을 놓쳤으므로 잊는다.
        pressed.current.delete(id)
      }
    }
  }
  const release = ({ pointerId }: PointerEvent) => {
    pressed.current.delete(pointerId)
  }
  const press = (event: PointerEvent) => {
    if (event.button !== 0) return
    const { pointerId, clientX, clientY } = event
    if (pressed.current.size === 0) dragging.current = false
    pressed.current.set(pointerId, { clientX, clientY })
    if (pressed.current.size > 1) startDragging(event.currentTarget)
  }
  const drag = (event: PointerEvent) => {
    const { pointerId, clientX, clientY, buttons, currentTarget } = event
    const from = pressed.current.get(pointerId)
    if (from === undefined) return
    // 끌기로 보기 전에 그림 밖에서 떼면 뗀 것을 알 수 없다.
    if (buttons === 0) return release(event)
    const to = { clientX, clientY }
    if (!dragging.current) {
      if (Math.hypot(clientX - from.clientX, clientY - from.clientY) < DRAG_THRESHOLD_PX) return
      startDragging(currentTarget)
    }
    const others = [...pressed.current].filter(([id]) => id !== pointerId)
    pressed.current.set(pointerId, to)
    if (others.length < 2) follow(screenOf(viewRef.current), move, from, to, others[0]?.[1])
  }

  return {
    handlers: {
      onPointerDown: press,
      onPointerMove: drag,
      onPointerUp: release,
      onPointerCancel: release,
      // 누른 방이 잡고 있던 것을 그림이 넘겨받을 때도 나므로, 그림이 잃은 것만 본다.
      onLostPointerCapture: (event: PointerEvent) => {
        if (event.target === event.currentTarget) release(event)
      },
    },
    /** 방금 난 click이 끌고 뗀 것인지. */
    wasDragged: () => dragging.current,
  }
}

/** React의 onWheel은 스크롤을 막지 못해(passive) 직접 듣는다. */
function useWheelZoom(viewRef: RefObject<HTMLElement | null>, move: Move) {
  useEffect(() => {
    const view = viewRef.current
    if (view === null) return
    const zoom = (event: WheelEvent) => {
      event.preventDefault()
      const [factor, point] = [wheelFactor(event), screenOf(view).toPoint(event)]
      move((it) => zoomAt(it, factor, point))
    }
    view.addEventListener('wheel', zoom, { passive: false })
    return () => view.removeEventListener('wheel', zoom)
  }, [viewRef, move])
}

/**
 * 그림의 크기가 바뀌면(방 정보, 창, 화면의 방향) 보이던 것을 제자리에 두고, 모두 밀려났으면 하나는 보이게 되돌린다. 아직 옮기거나
 * 방을 고르지 않았으면(untouched) 처음 자리를 다시 잡는다. 휴대폰에서 명령으로 열면 화면 키보드가 내려가며 그림이 커진다.
 * 방 정보처럼 React가 바꾼 크기는 그리기 전에 바로잡고, 나머지는 ResizeObserver로 안다.
 */
function useSteadySize(
  viewRef: RefObject<HTMLElement | null>,
  setViewport: Dispatch<SetStateAction<Viewport>>,
  picture: RegionMapPicture,
  places: readonly MapPoint[],
  untouched: RefObject<boolean>,
): void {
  const lastSize = useRef<ScreenSize | null>(null)
  const steady = () => {
    const [before, after] = [lastSize.current, screenOf(viewRef.current).size]
    lastSize.current = after
    if (before === null) return
    if (before.width === after.width && before.height === after.height) return
    if (untouched.current) return setViewport(initialViewport(picture, after))
    setViewport((it) => keepInSight(holdTopLeft(it, before, after), places, after))
  }
  // 어느 렌더가 크기를 바꿨는지 알 수 없어 커밋마다 본다.
  useLayoutEffect(steady)
  const latest = useRef(steady)
  useLayoutEffect(() => {
    latest.current = steady
  })
  useEffect(() => {
    const view = viewRef.current
    if (view === null || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => latest.current())
    observer.observe(view)
    return () => observer.disconnect()
  }, [viewRef])
}

/** 그림에 초점이 있을 때의 화살표 키. */
function panByArrow(event: KeyboardEvent, move: Move): void {
  const pan = ARROW_PANS.get(event.key)
  const { ctrlKey, altKey, metaKey, shiftKey } = event
  if (pan === undefined || ctrlKey || altKey || metaKey || shiftKey) return
  event.preventDefault()
  move((it) => panBy(it, pan))
}

/**
 * entry가 바뀌면 처음 자리로 돌아간다. 같은 동안에는 picture가 바뀌어도 보던 자리와 배율을 지킨다.
 * focused는 고른 방의 자리다.
 */
export function useMapViewport(
  picture: RegionMapPicture,
  entry: string,
  focused: MapPoint | undefined,
) {
  const viewRef = useRef<HTMLDivElement>(null)
  const [viewport, setViewport] = useState(START)
  const places = useMemo(() => placesOf(picture), [picture])
  const untouched = useRef(true)

  const move = useCallback<Move>(
    (change) => {
      untouched.current = false
      const { size } = screenOf(viewRef.current)
      setViewport((it) => keepInSight(change(it), places, size))
    },
    [places],
  )
  const drag = useDrag(viewRef, move)
  useWheelZoom(viewRef, move)

  const [x, y] = [focused?.x, focused?.y]
  // 아래 넷은 차례가 있다. 크기를 맞춘 뒤에 처음 자리로 가거나 고른 방을 보인다. 모두 그리기 전이라 깜박이지 않는다.
  useLayoutEffect(() => {
    if (x !== undefined) untouched.current = false
  }, [x])
  useSteadySize(viewRef, setViewport, picture, places, untouched)
  // picture만 바뀐 때에는 보던 자리를 지켜야 하므로 entry만 본다.
  useLayoutEffect(() => {
    untouched.current = true
    setViewport(initialViewport(picture, screenOf(viewRef.current).size))
  }, [entry])
  useLayoutEffect(() => {
    if (x === undefined || y === undefined) return
    const { width, height } = screenOf(viewRef.current).size
    // 고른 방의 테두리까지 보이게 사방으로 0.5em을 비운다.
    const inner = { width: width - 1, height: height - 1 }
    setViewport((it) => keepInSight(it, [{ x, y }], inner))
  }, [x, y])

  return {
    viewRef,
    viewport,
    handlers: {
      ...drag.handlers,
      onKeyDown: (event: KeyboardEvent) => panByArrow(event, move),
    },
    wasDragged: drag.wasDragged,
    canZoomIn: viewport.scale < MAX_SCALE,
    canZoomOut: viewport.scale > MIN_SCALE,
    zoomIn: () => move((it) => zoomAt(it, ZOOM_STEP, { x: 0, y: 0 })),
    zoomOut: () => move((it) => zoomAt(it, 1 / ZOOM_STEP, { x: 0, y: 0 })),
  }
}

export type MapViewportControls = ReturnType<typeof useMapViewport>
