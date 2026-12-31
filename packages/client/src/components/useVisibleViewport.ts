// 화면 키보드 위의 보이는 자리. iOS처럼 키보드가 열려도 레이아웃을 줄이지 않는 브라우저에서만 맞출 것이 있다.
// index.html의 resizes-content가 듣는 브라우저는 레이아웃의 높이도 함께 줄어 차이가 없다.
import { useEffect, useRef, useState } from 'react'

/** 보이는 높이가 레이아웃보다 이만큼(px) 이상 작아야 키보드로 본다. 주소창이 여닫히는 것은 이보다 작다. */
const KEYBOARD_MIN_HEIGHT = 120
/** 이 밖의 배율은 두 손가락으로 확대한 것이다. 확대도 보이는 높이를 줄인다. */
const UNZOOMED = { min: 0.99, max: 1.01 }

interface VisibleViewport {
  /** `.app`을 맞출 자리. 맞출 것이 없으면 null이다. */
  readonly fit: { readonly top: number; readonly height: number } | null
}

export function visibleViewportOf(
  viewport: Pick<VisualViewport, 'height' | 'offsetTop' | 'scale'> | null,
  layoutHeight: number,
  inTextField: boolean,
): VisibleViewport {
  if (viewport === null || !inTextField) return { fit: null }
  const { height, offsetTop, scale } = viewport
  // iOS 26에서는 키보드가 내려간 뒤에도 offsetTop이 남을 수 있어 높이로만 가린다.
  const covered = layoutHeight - height >= KEYBOARD_MIN_HEIGHT
  const zoomed = scale < UNZOOMED.min || scale > UNZOOMED.max
  return { fit: covered && !zoomed ? { top: offsetTop, height } : null }
}

/** 글자를 칠 수 있는 요소인지. 이 앱의 input은 글자 칸이거나 체크박스, 라디오다. */
function isTextField(element: Element | null): boolean {
  if (element instanceof HTMLTextAreaElement) return true
  return (
    element instanceof HTMLInputElement && element.type !== 'checkbox' && element.type !== 'radio'
  )
}

/** visualViewport가 없는 브라우저도 있다. */
const currentViewport = (): VisualViewport | null => window.visualViewport ?? null

const measure = () =>
  visibleViewportOf(currentViewport(), window.innerHeight, isTextField(document.activeElement))

const isSame = ({ fit: a }: VisibleViewport, { fit: b }: VisibleViewport) =>
  a?.top === b?.top && a?.height === b?.height

/**
 * 보이는 자리가 바뀔 때만 다시 잰다. 초점이 바뀐 것만으로 재면 버튼을 누르는 도중에 높이가 바뀌어 누르던 자리가 어긋난다.
 * 키보드가 실제로 내려가면 resize가 온다.
 */
export function useVisibleViewport(): VisibleViewport {
  const [visible, setVisible] = useState(measure)
  // 값이 같을 때 상태를 건드리지 않아야 한 번도 다시 그리지 않는다.
  const last = useRef(visible)

  useEffect(() => {
    const viewport = currentViewport()
    if (viewport === null) return
    const update = () => {
      const next = measure()
      if (isSame(last.current, next)) return
      last.current = next
      setVisible(next)
    }
    viewport.addEventListener('resize', update)
    viewport.addEventListener('scroll', update)
    // 처음 그린 뒤 여기까지 오는 사이에 바뀐 것을 놓치지 않는다.
    update()
    return () => {
      viewport.removeEventListener('resize', update)
      viewport.removeEventListener('scroll', update)
    }
  }, [])

  return visible
}
