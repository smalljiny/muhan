// 모르는 명령의 판정과, 모르는 명령을 고쳐 쓴 글(web-client-unknown-command 스펙 §3.1·§3.2).
// 이 게임은 명령을 줄의 끝에 쓴다. 명령을 앞에 쓴 줄은 순서를, 명령을 잘못 친 줄은 글자를 고친다.
// 고친 글은 입력줄에 채우기만 하므로 대상이 빠져 거부될 글도 둔다.
import { isAdminRun } from './interpretAdminCommand.js'
import { interpretCommandLine } from './interpretCommandLine.js'
import { ORACLE_VERB_TABLE } from './oracleVerbTable.js'
import { resolveVerb } from './resolveVerb.js'
import { tokenizeCommandLine } from './tokenizeCommandLine.js'

const MAX_CORRECTIONS = 3
/** 친 동사의 자모가 이보다 많으면 두 군데까지, 아니면 한 군데만 틀린 것으로 본다. */
const SHORT_VERB_JAMO = 6
const MIN_VERB_LENGTH = 2
/** 원본의 사용자 정의 글자를 옮긴 자리. 화면에 깨져 보여 권하지 않는다. */
const PRIVATE_USE = /\p{Co}/u

/** 한글을 초성·중성·종성으로 푼다. 겹모음과 겹받침은 한 자모다. */
const jamoOf = (text: string): readonly string[] => [...text.normalize('NFD')]

/** 자모를 풀어 친 글도 글자 수로 센다. */
const isLongEnough = (verb: string): boolean => [...verb.normalize('NFC')].length >= MIN_VERB_LENGTH

const SPELLING_CANDIDATES = ORACLE_VERB_TABLE.filter(
  ({ verb, handler }) => handler !== 'action' && isLongEnough(verb) && !PRIVATE_USE.test(verb),
).map(({ verb }) => ({ verb, jamo: jamoOf(verb) }))

/** 모르는 명령이면 그 동사, 아니면 null. 옮기지 않은 명령과 `!`로 시작하는 줄은 모르는 명령이 아니다. */
export function unknownVerbOf(line: string): string | null {
  if (line.startsWith('!') || interpretCommandLine(line).kind !== 'passthrough') return null
  const { verb } = tokenizeCommandLine(line)
  return verb === '' || resolveVerb(verb) !== null ? null : verb
}

/** 두 자모 배열의 편집 거리(넣기·빼기·바꾸기). */
function editDistance(from: readonly string[], to: readonly string[]): number {
  const lastRow = from.reduce<readonly number[]>(
    (above, left, row) =>
      to.reduce<readonly number[]>(
        (current, top, column) => [
          ...current,
          Math.min(
            (above[column + 1] ?? 0) + 1,
            (current[column] ?? 0) + 1,
            (above[column] ?? 0) + (left === top ? 0 : 1),
          ),
        ],
        [row + 1],
      ),
    [0, ...to.map((_, column) => column + 1)],
  )
  return lastRow[to.length] ?? 0
}

/** 첫 낱말이 명령표의 동사이면 줄의 끝으로 옮긴 글. 명령을 풀 때처럼 동사의 대소문자는 가리지 않는다. */
function reordered(line: string): readonly string[] {
  const [, first = '', rest = ''] = /^ *([^ ]+) +(.+)$/s.exec(line) ?? []
  const typedVerb = first.toLowerCase()
  const isVerb = ORACLE_VERB_TABLE.some(({ verb }) => verb === typedVerb)
  return isVerb ? [`${rest} ${typedVerb}`] : []
}

/** 마지막 낱말을 비슷한 동사로 바꾼 글. 가까운 것이 먼저이고 같으면 명령표의 순서다. */
function respelled(line: string, typedVerb: string): readonly string[] {
  if (!isLongEnough(typedVerb)) return []
  const typed = jamoOf(typedVerb)
  const limit = typed.length <= SHORT_VERB_JAMO ? 1 : 2
  const head = line.slice(0, line.lastIndexOf(' ') + 1)
  // 자모 수의 차이는 편집 거리보다 클 수 없다. 긴 줄에서 거리를 다 재지 않게 먼저 거른다.
  return SPELLING_CANDIDATES.filter(({ jamo }) => Math.abs(jamo.length - typed.length) <= limit)
    .map(({ verb, jamo }) => ({ text: `${head}${verb}`, distance: editDistance(typed, jamo) }))
    .filter(({ distance }) => distance <= limit)
    .sort((a, b) => a.distance - b.distance)
    .map(({ text }) => text)
}

/**
 * 명령으로 풀리고 방 말하기가 아닌 글. 말하기 줄(공백·문장부호로 끝나는 글)도 say로 풀린다.
 * 클라이언트는 역할을 모르므로 관리 명령을 권하면 권한이 없는 사람에게 명령이 있다는 것이 드러난다.
 */
function isUsable(text: string): boolean {
  const result = interpretCommandLine(text)
  return (
    result.kind !== 'passthrough' &&
    !isAdminRun(result) &&
    resolveVerb(tokenizeCommandLine(text).verb) !== 'say'
  )
}

/** 모르는 명령을 고쳐 쓴 글, 최대 셋. 모르는 명령이 아니면 비어 있다. 던지지 않는다. */
export function commandCorrections(line: string): readonly string[] {
  const verb = unknownVerbOf(line)
  if (verb === null) return []
  const texts = new Set([...reordered(line), ...respelled(line, verb)])
  return [...texts].filter((text) => text !== line && isUsable(text)).slice(0, MAX_CORRECTIONS)
}
