// 연결 아이콘의 그림. 왼쪽의 채운 것이 플러그, 오른쪽의 빈 것이 콘센트이고, 색을 빼도 둘의 사이와 점으로 상태를 구분한다.
import styles from './ConnectionPlug.module.css'

/** 꽂힘, 꽂히기 직전, 떨어짐. */
export type PlugShape = 'plugged' | 'plugging' | 'unplugged'

const PLUG = 'M0 -6h-3a4 4 0 0 0 -4 4v4a4 4 0 0 0 4 4h3z'
const SOCKET = 'M0 -6h3a4 4 0 0 1 4 4v4a4 4 0 0 1 -4 4h-3z'
const PRONGS = 'M0 -3h4M0 3h4'

/** 모양마다 플러그의 오른쪽 끝과 콘센트의 왼쪽 끝이 놓이는 x. 가운데는 22다. */
const ENDS: Readonly<Record<PlugShape, readonly [plug: number, socket: number]>> = {
  plugged: [21.5, 22.5],
  plugging: [18, 25],
  unplugged: [15, 29],
}

function Ring({ holding }: { holding: boolean }) {
  const circle = { cx: 22, cy: 22, r: 19, pathLength: 1 }
  return (
    <>
      <circle className={styles.track} {...circle} />
      {holding && <circle data-hold-ring className={styles.ring} {...circle} />}
    </>
  )
}

/** holding이면 둘레의 고리가 찬다. */
export function PlugIcon({ shape, holding }: { shape: PlugShape; holding: boolean }) {
  const [plug, socket] = ENDS[shape]
  // 꽂히면 가운데로 모이므로 줄을 길게 그려 하나로 이어진 것을 보인다.
  const cord = shape === 'plugged' ? 6 : 3
  return (
    <svg className={styles.icon} viewBox="0 0 44 44" data-shape={shape} aria-hidden="true">
      <Ring holding={holding} />
      <g transform={`translate(${plug} 22)`}>
        <path className={styles.solid} d={PLUG} />
        <path d={`M-7 0h-${cord}`} />
        {shape !== 'plugged' && <path d={PRONGS} />}
      </g>
      <g transform={`translate(${socket} 22)`}>
        <path d={SOCKET} />
        <path d={`M7 0h${cord}`} />
      </g>
      {shape === 'plugging' &&
        [16, 22, 28].map((x) => <circle key={x} className={styles.dot} cx={x} cy={33} r={1.5} />)}
    </svg>
  )
}
