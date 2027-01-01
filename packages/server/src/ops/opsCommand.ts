import type { CharacterRepository } from '../repo/characterRepository.js'
import { containsConnectionScheme, nameText } from './opsOutput.js'

/** 운영 CLI(`ops:*`) 공용 명령 처리 — 종료 코드, 거부, 하위 명령 고르기, 미리 보기, 캐릭터 찾기. */

/** 종료 코드 — 0 성공, 1 사용법·상태(미리 보기 포함), 2 env·DB(`EXIT_FAILURE`). */
export const EXIT_OK = 0
export const EXIT_REJECTED = 1

export const CONFIRM_FLAG = '--yes'

/** 입력이나 현재 상태 때문에 명령을 거부한다. `reportRejection`이 줄을 stderr에 찍고 1로 끝낸다. */
export class Rejection extends Error {
  constructor(readonly lines: readonly string[]) {
    super(lines.join('\n'))
  }
}

export function reject(...lines: readonly string[]): never {
  throw new Rejection(lines)
}

/** 이름 자리에 잘못 넣은 접속 문자열을 거부한다. 비밀번호가 들어 있을 수 있어 넣은 값을 찍지 않는다. */
export function rejectConnectionString(raw: string): void {
  if (containsConnectionScheme(raw)) reject('이름 자리에 접속 문자열을 넣을 수 없습니다')
}

/** 접속 문자열인지만 본다. 그런 캐릭터가 있는지는 연결한 뒤에 본다. */
export function parseCharacterName(raw: string): string {
  rejectConnectionString(raw)
  return raw
}

/** `selectCommand`가 하위 명령에서 보는 것. */
interface CommandShape {
  /** `--yes`를 뺀 인자 수. */
  readonly operands: number
  /** 쓰는 명령만 `--yes`를 받는다. */
  readonly writes: boolean
}

/** 하위 명령을 고르고 인자를 `--yes`와 나눈다. 모양이 틀리면 사용법을 담은 `Rejection`을 던진다. */
export function selectCommand<Selected extends CommandShape>(
  argv: readonly string[],
  commands: ReadonlyMap<string, Selected>,
  usage: readonly string[],
): { command: Selected; operands: readonly string[]; yes: boolean } {
  const [name = '', ...args] = argv
  const command = commands.get(name)
  const yes = args.includes(CONFIRM_FLAG)
  const operands = args.filter((arg) => arg !== CONFIRM_FLAG)
  // 모르는 명령·옵션과 남는 인자는 오타일 수 있어 실행하지 않는다.
  if (
    command?.operands !== operands.length ||
    operands.some((arg) => arg.startsWith('--')) ||
    (yes && !command.writes)
  ) {
    return reject(...usage)
  }
  return { command, operands, yes }
}

export function printLines(print: (line: string) => void, lines: readonly string[]): void {
  for (const line of lines) print(line)
}

export function preview(
  { out }: { readonly out: (line: string) => void },
  lines: readonly string[],
  action: string,
): number {
  printLines(out, [...lines, `미리 보기 — ${CONFIRM_FLAG}를 붙이면 ${action}`])
  return EXIT_REJECTED
}

/** 거부면 줄을 찍고 1을 돌려준다. 다른 오류는 그대로 던진다. */
export function reportRejection(error: unknown, err: (line: string) => void): number {
  if (!(error instanceof Rejection)) throw error
  printLines(err, error.lines)
  return EXIT_REJECTED
}

/**
 * `find`가 찾은 캐릭터의 이름이 완전히 같을 때만 돌려준다. 저장소의 이름 조회는 대소문자 후보까지 찾으므로
 * 다시 견준다. 첫 글자만 대소문자가 다른 두 캐릭터가 있으면 대문자 쪽이 먼저 잡혀 소문자 쪽은 지정할 수 없다.
 * `missing`은 없을 때 이름 앞에 찍는 말이다.
 */
export async function requireExactCharacter<Found extends { readonly name: string }>(
  name: string,
  find: (name: string) => Promise<Found | null>,
  missing: string,
): Promise<Found> {
  const found = name === '' ? null : await find(name)
  if (found?.name === name) return found
  const similar = found === null ? '' : ` (대소문자만 다른 이름: ${nameText(found.name)})`
  return reject(`${missing}: ${nameText(name)}${similar}`)
}

/** 이름이 완전히 같은 캐릭터의 id를 찾는다. */
export async function requireCharacterId(
  name: string,
  characters: Pick<CharacterRepository, 'findActiveByName'>,
  missing: string,
): Promise<string> {
  const find = (wanted: string) => characters.findActiveByName(wanted)
  return (await requireExactCharacter(name, find, missing))._id
}
