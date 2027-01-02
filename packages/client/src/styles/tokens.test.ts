import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

// vitest는 CSS를 빈 글로 바꾸므로 파일을 직접 읽는다.
const tokens = readFileSync(join(import.meta.dirname, 'tokens.css'), 'utf8')

/** 토큰의 색(#rrggbb). */
function colorOf(name: string): string {
  const color = new RegExp(`--color-${name}: (#[0-9a-f]{6});`).exec(tokens)?.[1]
  if (color === undefined) throw new Error(`--color-${name}이 없다`)
  return color
}

/** WCAG의 상대 휘도. */
function luminanceOf(color: string): number {
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((start) => {
    const value = parseInt(color.slice(start, start + 2), 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

function contrast(first: string, second: string): number {
  const [dark = 0, light = 0] = [first, second].map(luminanceOf).sort((a, b) => a - b)
  return (light + 0.05) / (dark + 0.05)
}

describe('--color-exit-border', () => {
  // 화면(지역 지도), 옆 패널(인접 지도와 출구 줄), 모르는 출구의 바탕, 아는 출구와 방의 바탕
  it.each(['bg', 'surface', 'item', 'active'])(
    '점선과 잇는 선을 알아보게 --color-%s에서 대비가 3 : 1을 넘는다',
    (background) => {
      expect(contrast(colorOf('exit-border'), colorOf(background))).toBeGreaterThanOrEqual(3)
    },
  )
})
