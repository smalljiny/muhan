// 터치 화면에서 대화와 함께 줄이 바뀔 때, 두드리던 손가락이 그 자리로 온 버튼에 떨어지는 것을 막는다. 대화가 열리고
// 끝나거나 대화 중에 입력줄을 여닫으면 `보내기`의 자리에 다른 버튼이 오고, `닫기`의 자리에 `보내기`가 온다. 대화에서는
// 빈 줄도 답이고, 끝난 순간의 답은 명령이나 말하기로 나갈 수 있다. `보내기`, 고른 말, 추천 줄의 명령과 `더 보기`만 묻는다.
// `도망`, 이름, 출구, `입력`은 막지 않는다.
import { useLayoutEffect, useRef } from 'react'

import { useTapGuard } from './useTapGuard'

interface DrawnLines {
  readonly touch: boolean
  readonly typing: boolean
  /** 한 줄 대화나 글쓰기 칸이 열렸는지. */
  readonly composing: boolean
}

/** 돌려받은 함수는 누른 때(이벤트의 timeStamp)를 받아, 막아야 하면 참이다. */
export function useDialogTapGuard({
  touch,
  typing,
  composing,
}: DrawnLines): (at: number) => boolean {
  const drawn = useRef({ typing, composing })
  const { note, blocks } = useTapGuard()

  useLayoutEffect(() => {
    const before = drawn.current
    drawn.current = { typing, composing }
    const changed = before.composing !== composing || (composing && before.typing !== typing)
    if (touch && changed) note(performance.now())
  })

  return (at) => touch && blocks(at)
}
