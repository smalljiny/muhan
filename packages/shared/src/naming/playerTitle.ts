import { levelTitle } from './characterLabels.js'
import { legacyByteWidth } from './legacyByteWidth.js'

/**
 * 칭호 그리기(title-description-commands 스펙 §3.4) — 원본 `ansi_title`(alias.c:391-440)을 색 설정 꺼짐으로
 * 옮긴다. 저장·와이어 값은 색 표지가 든 원문이고, 화면에 낼 때만 이 함수로 그린다(D8).
 */

/** 잘라내기 자리에서 내는 최대 바이트(`alias.c:426-429`). */
export const TITLE_CUT_BYTES = 35

/** `{` 바로 뒤에 오면 색 표지가 되는 글자(`alias.c:377`). */
export const TITLE_COLOR_MARKS: readonly string[] = Object.freeze([
  '빨',
  '노',
  '파',
  '하',
  '보',
  '녹',
  '흰',
])

/**
 * 색 표지와 `}`를 지운 칭호. 색 표지가 아닌 `{`는 그대로 내고 폭에 세지 않는다. cut이면 35바이트에서
 * 멈추고, 2바이트 글자를 반쪽으로 내지 않는다.
 */
export function renderPlayerTitle(raw: string, cut: boolean): string {
  const chars = [...raw]
  let out = ''
  let counted = 0
  for (let i = 0; i < chars.length; i++) {
    const char = chars[i]!
    if (char === '{') {
      if (TITLE_COLOR_MARKS.includes(chars[i + 1] ?? '')) i++
      else out += char
      continue
    }
    if (char === '}') continue
    const width = legacyByteWidth(char)
    if (cut && counted + width > TITLE_CUT_BYTES) break
    out += char
    counted += width
  }
  return out
}

/** 고른 칭호가 있으면 직업과 무관하게 그것을 그리고, 없으면 직업·레벨 칭호를 자르지 않고 쓴다(`player.c:954-961`). */
export function displayTitle(
  title: string | null | undefined,
  classCode: number,
  level: number,
  cut: boolean,
): string {
  return title ? renderPlayerTitle(title, cut) : levelTitle(classCode, level)
}
