// 화면 키보드 위의 보이는 자리와 크기. iOS처럼 키보드가 열려도 레이아웃을 줄이지 않는 브라우저에서만 맞출 것이 있다.
// index.html의 resizes-content가 듣는 브라우저는 레이아웃의 높이도 함께 줄어 차이가 없다. 크기는 두 브라우저에서 모두
// 키보드만큼 줄고 늘어, 키보드가 내려간 것을 아는 데 쓴다(useTypingMode).
import { useEffect, useRef, useState } from 'react'

/** 보이는 높이가 이만큼(px) 이상 달라져야 키보드로 본다. 주소창이 여닫히는 것은 이보다 작다. */
export const KEYBOARD_MIN_HEIGHT = 120
/** 이 밖의 배율은 두 손가락으로 확대한 것이다. 확대도 보이는 높이를 줄인다. */
const UNZOOMED = { min: 0.99, max: 1.01 }

export interface VisibleSize {
  readonly width: number
  readonly height: number
}

interface VisibleViewport {
  /** `.app`을 맞출 자리. 맞출 것이 없으면 null이다. */
  readonly fit: { readonly top: number; readonly height: number } | null
  /** 확대하지 않은 화면에서 보이는 크기. 확대 중이거나 visualViewport가 없으면 null이다. */
  readonly size: VisibleSize | null
}

export function visibleViewportOf(
  viewport: Pick<VisualViewport, 'width' | 'height' | 'offsetTop' | 'scale'> | null,
  layoutHeight: number,
  inTextField: boolean,
): VisibleViewport {
  if (viewport === null) return { fit: null, size: null }
  const { width, height, offsetTop, scale } = viewport
  if (scale < UNZOOMED.min || scale > UNZOOMED.max) return { fit: null, size: null }
  // iOS 26에서는 키보드가 내려간 뒤에도 offsetTop이 남을 수 있어 높이로만 가린다.
  const covered = layoutHeight - height >= KEYBOARD_MIN_HEIGHT
  return {
    fit: covered && inTextField ? { top: offsetTop, height } : null,
    // 허용하는 배율 안에서 폭이 흔들리면 화면을 돌린 것으로 보인다.
    size: { width: Math.round(width * scale), height },
  }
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

function measure(withSize: boolean): VisibleViewport {
  const focused = isTextField(document.activeElement)
  const { fit, size } = visibleViewportOf(currentViewport(), window.innerHeight, focused)
  return { fit, size: withSize ? size : null }
}

const isSame = (a: VisibleViewport, b: VisibleViewport) =>
  a.fit?.top === b.fit?.top &&
  a.fit?.height === b.fit?.height &&
  a.size?.width === b.size?.width &&
  a.size?.height === b.size?.height

/**
 * 보이는 자리가 바뀔 때만 다시 잰다. 초점이 바뀐 것만으로 재면 버튼을 누르는 도중에 높이가 바뀌어 누르던 자리가 어긋난다.
 * 키보드가 실제로 내려가면 resize가 온다. withSize가 거짓이면 크기를 재지 않아, 창의 크기를 끌어 바꾸는 동안 그때마다
 * 다시 그리지 않는다.
 */
export function useVisibleViewport(withSize: boolean): VisibleViewport {
  const [visible, setVisible] = useState(() => measure(withSize))
  // 값이 같을 때 상태를 건드리지 않아야 한 번도 다시 그리지 않는다.
  const last = useRef(visible)

  useEffect(() => {
    const viewport = currentViewport()
    if (viewport === null) return
    const update = () => {
      const next = measure(withSize)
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
  }, [withSize])

  return visible
}
