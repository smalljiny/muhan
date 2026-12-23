/**
 * 앞말의 받침으로 조사를 고르는 순수 함수(스펙 natural-name-particles §3.1·§3.2).
 *
 * 원본은 `%j` 자리에서 직전 이름의 받침으로 조사를 고른다(io.c:604 `Josa` 표, io.c:672-684 `print`).
 * 받침 판정은 command1.c:711-729 `under_han`이고, `)`로 끝나면 `(` 앞 글자를 본다(:719).
 * 원본과 다른 점은 둘이다 — ㄹ 받침 뒤에는 `로`를 쓰고(D1), 끝의 문장부호·공백은 건너뛴다(D3).
 */

/** 고를 수 있는 조사 쌍. `받침 있음/받침 없음` 순서로 적는다. */
export type JosaPair = '은/는' | '이/가' | '을/를' | '과/와' | '으로/로' | '이라면/라면'

/** 앞말 끝소리의 갈래. ㄹ 받침은 `으로/로`에서만 다르게 쓰인다. */
type Ending = 'final' | 'rieul' | 'open'

const JOSA: Readonly<Record<JosaPair, Readonly<Record<Ending, string>>>> = {
  '은/는': { final: '은', rieul: '은', open: '는' },
  '이/가': { final: '이', rieul: '이', open: '가' },
  '을/를': { final: '을', rieul: '을', open: '를' },
  '과/와': { final: '과', rieul: '과', open: '와' },
  '으로/로': { final: '으로', rieul: '로', open: '로' },
  '이라면/라면': { final: '이라면', rieul: '이라면', open: '라면' },
}

const LETTER_OR_NUMBER = /[\p{L}\p{N}]/u
const HANGUL_SYLLABLE = /[가-힣]/
const HANGUL_BASE = 0xac00
const FINALS_PER_VOWEL = 28
const RIEUL_FINAL = 8

/** 각 `)` 자리에 짝 `(`의 위치를 적는다. 짝은 앞부분에만 달려 있어 끝을 잘라도 그대로다. */
function matchOpenParens(chars: readonly string[]): ReadonlyMap<number, number> {
  const open: number[] = []
  const starts = new Map<number, number>()
  for (const [at, char] of chars.entries()) {
    if (char === '(') open.push(at)
    if (char !== ')') continue
    const start = open.pop()
    if (start !== undefined) starts.set(at, start)
  }
  return starts
}

/** 받침을 볼 글자(§3.2). 끝에서 앞으로만 움직여 전체가 O(n)이다. 없으면 undefined. */
function decidingChar(word: string): string | undefined {
  const chars = [...word]
  const firstWordAt = chars.findIndex((char) => LETTER_OR_NUMBER.test(char))
  if (firstWordAt === -1) return undefined

  const openParens = matchOpenParens(chars)
  let last = chars.length - 1
  while (last > firstWordAt && !LETTER_OR_NUMBER.test(chars[last] ?? '')) {
    const start = openParens.get(last)
    // 짝 `(` 앞에 글자가 있으면 괄호 묶음을 통째로, 아니면 이 글자 하나만 뗀다.
    last = start !== undefined && start > firstWordAt ? start - 1 : last - 1
  }
  return chars[last]
}

function endingOf(word: string): Ending {
  const char = decidingChar(word)
  if (char === undefined || !HANGUL_SYLLABLE.test(char)) return 'open'
  const final = (char.charCodeAt(0) - HANGUL_BASE) % FINALS_PER_VOWEL
  if (final === 0) return 'open'
  return final === RIEUL_FINAL ? 'rieul' : 'final'
}

/** 앞말에 맞는 조사만 준다. 이름과 조사를 따로 치환하는 틀 문구가 쓴다. */
export function josaFor(word: string, pair: JosaPair): string {
  return JOSA[pair][endingOf(word)]
}

/** 앞말을 그대로 두고 맞는 조사를 붙인다. */
export function withJosa(word: string, pair: JosaPair): string {
  return `${word}${josaFor(word, pair)}`
}
