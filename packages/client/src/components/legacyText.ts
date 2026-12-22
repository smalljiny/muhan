// 원본 글(몬스터 이름·대사, 물건 이름)을 웹 화면에 옮기는 순수 함수(monster-keyword-talk 스펙 §3.8).
// 서버는 원문을 그대로 보낸다. 원본 글에는 터미널 제어 문자가 섞여 있어 표시할 때 푼다.
import { stripForbiddenChatChars } from 'shared/protocol'
import { legacyWidth } from './legacyPad'

const ESC = '\u001B'
const BACKSPACE = '\b'
/** ANSI 제어열(CSI) — 색(`m`)과 원본 이름에 섞인 커서 저장·복원(`s`·`u`). */
const CSI_RE = new RegExp(`${ESC}\\[[0-9;]*[A-Za-z]`, 'g')

/**
 * 백스페이스를 원본 터미널처럼 푼다 — 커서만 한 칸 왼쪽으로 가고 뒤 글자가 앞 글자를 덮어쓴다. 원본 글은 이
 * 방법으로 오타를 가렸다(`엇\b\b없지` → `없지`). 한글은 2칸이고, 반쪽만 덮인 글자의 나머지 칸은 공백이 된다.
 */
function applyBackspaces(text: string): string {
  if (!text.includes(BACKSPACE)) return text
  // 칸마다 글자 하나. 2칸 글자의 오른쪽 칸은 빈 문자열이다.
  const cells: string[] = []
  let column = 0
  for (const char of text) {
    if (char === BACKSPACE) {
      column = Math.max(0, column - 1)
      continue
    }
    const end = column + legacyWidth(char)
    if (cells[column] === '') cells[column - 1] = ' '
    if (cells[end] === '') cells[end] = ' '
    cells[column] = char
    if (end - column === 2) cells[column + 1] = ''
    column = end
  }
  return cells.join('')
}

/**
 * 원본 글을 한 행에 보일 글로 바꾼다. 제어열을 통째로 지우고(순서를 바꾸면 `[31m` 찌꺼기가 남는다),
 * 백스페이스 밖의 제어·서식 문자를 지운 뒤, 백스페이스를 푼다.
 */
export function cleanLegacyText(text: string): string {
  const segments = text.replace(CSI_RE, '').split(BACKSPACE)
  return applyBackspaces(segments.map(stripForbiddenChatChars).join(BACKSPACE))
}
