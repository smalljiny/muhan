// 옆으로 스크롤하는 줄에서 가려진 버튼이 있는 쪽을 `data-fade`(start, end, both)로 단다. 넘치지 않으면 속성이 없고,
// 흐리게 그리는 것은 줄의 CSS가 한다. 키보드로 옮겨 간 버튼은 흐린 자리 밖으로 민다.
import { useLayoutEffect, type RefObject } from 'react'

/** 소수점 폭 때문에 이만큼까지는 끝으로 친다. */
const EDGE_TOLERANCE_PX = 1

/** 스크롤할 때마다 React가 다시 그리지 않게 속성을 DOM에 바로 쓴다. */
function markFade(box: HTMLElement): void {
  const { scrollLeft, scrollWidth, clientWidth } = box
  const start = scrollLeft > EDGE_TOLERANCE_PX
  const end = scrollWidth - clientWidth - scrollLeft > EDGE_TOLERANCE_PX
  if (start || end) box.dataset.fade = start && end ? 'both' : start ? 'start' : 'end'
  else delete box.dataset.fade
}

/**
 * 브라우저는 Tab으로 간 버튼이 조금이라도 보이면 스크롤하지 않아 흐린 자리에 둔다. 흐린 폭은 줄의 scroll-padding이
 * 정한다. 마우스나 손가락으로 누른 버튼은 누르는 동안 움직이면 click이 빗나가므로 그대로 둔다.
 */
function revealFocused({ target }: FocusEvent): void {
  if (!(target instanceof Element) || !target.matches(':focus-visible')) return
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
    mark()
    box.addEventListener('scroll', mark, { passive: true })
    box.addEventListener('focusin', revealFocused)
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
      box.removeEventListener('focusin', revealFocused)
      observer?.disconnect()
    }
  }, [boxRef, content])
}
