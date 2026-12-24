// 옆으로 스크롤하는 줄에서 가려진 버튼이 있는 쪽을 `data-fade`(start, end, both)로 단다. 넘치지 않으면 속성이 없고,
// 흐리게 그리는 것은 줄의 CSS가 한다. 키보드로 옮겨 간 버튼은 흐린 자리 밖으로 민다.
import { useLayoutEffect, type RefObject } from 'react'

/** 소수점 폭 때문에 이만큼까지는 끝으로 친다. */
const EDGE_TOLERANCE_PX = 1

type Fade = 'start' | 'end' | 'both'

/** 가려진 버튼이 있는 쪽. 넘치지 않으면 null이다. */
function fadeOf(box: HTMLElement): Fade | null {
  const { scrollLeft, scrollWidth, clientWidth } = box
  const start = scrollLeft > EDGE_TOLERANCE_PX
  const end = scrollWidth - clientWidth - scrollLeft > EDGE_TOLERANCE_PX
  if (start && end) return 'both'
  if (start) return 'start'
  return end ? 'end' : null
}

/** 스크롤할 때마다 React가 다시 그리지 않게 속성을 DOM에 바로 쓴다. */
function markFade(box: HTMLElement): void {
  const fade = fadeOf(box)
  if (fade === null) delete box.dataset.fade
  else box.dataset.fade = fade
}

/**
 * 브라우저는 Tab으로 간 버튼이 조금이라도 보이면 스크롤하지 않아 흐린 자리에 둔다. 흐린 폭은 줄의 scroll-padding이
 * 정한다. 마우스나 손가락으로 누른 버튼은 누르는 동안 움직이면 click이 빗나가므로 그대로 둔다. 줄 자체의 초점이나
 * 넘치지 않은 줄에서는 밀 것이 없다. data-fade는 폭이 바뀐 직후에는 옛것일 수 있어 다시 잰다.
 */
function revealFocused(box: HTMLElement, target: EventTarget | null): void {
  if (!(target instanceof Element) || target === box) return
  if (!target.matches(':focus-visible') || fadeOf(box) === null) return
  // jsdom에는 scrollIntoView가 없다.
  target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
}

/**
 * content는 줄에 그리는 것을 나타내는 글이다. 바뀌면 다시 판정하고, 줄이 생기거나 사라진 것도 이것으로 안다.
 * ResizeObserver는 칸과 지금 있는 버튼의 크기만 보아, 버튼이 늘거나 빠진 것을 모른다.
 */
export function useOverflowFade(boxRef: RefObject<HTMLElement | null>, content: string): void {
  useLayoutEffect(() => {
    const box = boxRef.current
    if (box === null) return
    let live = true
    const mark = () => {
      if (live) markFade(box)
    }
    const reveal = ({ target }: FocusEvent) => revealFocused(box, target)
    mark()
    box.addEventListener('scroll', mark, { passive: true })
    box.addEventListener('focusin', reveal)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(mark)
    observer?.observe(box)
    // 글자 크기만 바뀌면 칸은 그대로이고 안의 버튼만 넓어지거나 좁아진다.
    for (const child of box.children) observer?.observe(child)
    // jsdom에는 document.fonts가 없다.
    const fonts = document.fonts as FontFaceSet | undefined
    void fonts?.ready.then(mark)
    return () => {
      live = false
      box.removeEventListener('scroll', mark)
      box.removeEventListener('focusin', reveal)
      observer?.disconnect()
    }
  }, [boxRef, content])
}
