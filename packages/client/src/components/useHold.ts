// 버튼을 정한 시간 동안 누르고 있는지 센다. 떼기, 버튼을 벗어남, 창이 초점을 잃음 같은 취소는 부르는
// 쪽이 cancel로 알린다.
import { useCallback, useLayoutEffect, useRef, useState } from 'react'

/** 다 찰 때까지 누르는 시간. */
export const HOLD_MS = 1000

interface HoldOptions {
  /** 바뀌면 누르기를 취소한다. */
  resetKey: string
  /** 다 찼을 때 한 번 부른다. */
  onHeld: () => void
}

/** 누르기 시작하면 start를, 그만두면 cancel을 부른다. */
export function useHold({ resetKey, onHeld }: HoldOptions) {
  const [holding, setHolding] = useState(false)
  const stopRef = useRef<(() => void) | null>(null)
  const onHeldRef = useRef(onHeld)
  useLayoutEffect(() => {
    onHeldRef.current = onHeld
  })

  const cancel = useCallback(() => {
    stopRef.current?.()
    stopRef.current = null
    setHolding(false)
  }, [])

  const start = () => {
    cancel()
    const timer = setTimeout(() => {
      cancel()
      onHeldRef.current()
    }, HOLD_MS)
    stopRef.current = () => clearTimeout(timer)
    setHolding(true)
  }

  // resetKey가 바뀔 때와 사라질 때 타이머를 치운다.
  useLayoutEffect(() => cancel, [resetKey, cancel])

  return { holding, start, cancel }
}
