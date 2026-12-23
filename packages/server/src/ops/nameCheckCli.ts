import type { CharacterRepository } from '../repo/characterRepository.js'
import { readOpsEnv, runConnected, type OpsCliDeps, type OpsConnection } from './opsConnection.js'
import { EXIT_FAILURE } from './opsOutput.js'

/**
 * 이름 점검 CLI `ops:names`의 본체(character-name-case-uniqueness 스펙 §3.5, D5).
 *
 * 영문 대소문자만 다른 기존 캐릭터를 보여 주기만 한다. 배우자·두목 기록이 이름 문자열을 가리켜 이름을
 * 일괄로 고칠 수 없으므로 고치는 하위 명령은 두지 않는다. 읽기만 하므로 서버가 떠 있어도 돌릴 수 있다.
 */
interface NameCheckConnection extends OpsConnection {
  readonly characters: Pick<CharacterRepository, 'listNameOverlaps'>
}

/** 종료 코드 — 0 점검을 마침(겹침 유무와 무관), 1 사용법, 2 env·DB(`EXIT_FAILURE`). */
const EXIT_OK = 0
const EXIT_USAGE = 1

const USAGE = [
  '사용법: ops:names check',
  '  check  영문 대소문자만 다른 캐릭터 이름을 묶어 본다(삭제된 캐릭터 포함). DB에 쓰지 않는다',
] as const

/** `JSON.stringify`가 그대로 두는 DEL·C1 제어 문자, 줄·문단 구분자, 보이지 않는 서식 문자. */
const UNESCAPED_INVISIBLES = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu

const escapeCodeUnits = (text: string): string =>
  text
    .split('')
    .map((unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`)
    .join('')

const quoteName = (name: string): string =>
  JSON.stringify(name).replace(UNESCAPED_INVISIBLES, escapeCodeUnits)

async function checkNames(
  { characters }: NameCheckConnection,
  out: (line: string) => void,
): Promise<number> {
  const overlaps = await characters.listNameOverlaps()
  if (overlaps.length === 0) {
    out('겹치는 이름이 없습니다.')
    return EXIT_OK
  }
  for (const overlap of overlaps) {
    out(quoteName(overlap.folded))
    for (const { _id, name, status } of overlap.characters) {
      out(`  ${quoteName(name)}  ${_id}${status === 'deleted' ? '  (삭제)' : ''}`)
    }
  }
  const total = overlaps.reduce((sum, overlap) => sum + overlap.characters.length, 0)
  out(`겹치는 이름 ${String(overlaps.length)}묶음, 캐릭터 ${String(total)}명`)
  return EXIT_OK
}

/**
 * 하위 명령을 실행하고 종료 코드를 돌려준다. 던지지 않는다 — DB 오류는 stderr 한 줄과 2다.
 *
 * 인자 → env → 연결 순서다. 앞에서 틀리면 뒤로 가지 않는다.
 */
export async function runNameCheckCli(
  argv: readonly string[],
  deps: OpsCliDeps<NameCheckConnection>,
): Promise<number> {
  if (argv.length !== 1 || argv[0] !== 'check') {
    for (const line of USAGE) deps.err(line)
    return EXIT_USAGE
  }
  const env = readOpsEnv(deps)
  if (env === null) return EXIT_FAILURE
  return runConnected(env, deps, (connection) => checkNames(connection, deps.out))
}
