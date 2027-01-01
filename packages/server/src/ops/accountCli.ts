import type { Account } from 'shared'
import type { AccountRepository } from '../repo/accountRepository.js'
import type { CharacterRepository } from '../repo/characterRepository.js'
import { parseRole, USAGE, type GrantableRole } from './accountArgs.js'
import {
  EXIT_OK,
  parseCharacterName,
  preview,
  printLines,
  reject,
  reportRejection,
  requireExactCharacter,
  selectCommand,
} from './opsCommand.js'
import { readOpsEnv, runConnected, type OpsCliDeps, type OpsConnection } from './opsConnection.js'
import { EXIT_FAILURE, nameText } from './opsOutput.js'

/**
 * 계정 역할 운영 CLI `ops:account`의 본체(essential-admin-commands 스펙 §3.6).
 *
 * 관리 명령을 쓸 사람은 이 CLI로만 정한다. 계정은 캐릭터 이름으로 찾고, 계정 id와 이메일은 오류에도 찍지
 * 않는다. 서버는 관리 명령마다 역할을 다시 읽으므로 서버가 떠 있는 동안 돌려도 된다.
 */
interface AccountConnection extends OpsConnection {
  readonly accounts: Pick<AccountRepository, 'findById' | 'updateRole'>
  readonly characters: Pick<CharacterRepository, 'findAccountRefByName'>
}

/** 연결한 뒤 하위 명령이 쓰는 것. */
type CommandDeps = Pick<AccountConnection, 'accounts' | 'characters'> & {
  readonly out: (line: string) => void
}

const REFLECTED_LINE = '서버가 떠 있으면 다음 관리 명령부터 적용된다'

const STATUS_LABEL: Readonly<Record<Account['status'], string>> = {
  active: '정상',
  banned: '제한됨',
}

/**
 * 계정 저장소를 부른다. 오류 문구에 계정 id가 들 수 있어(`DocumentNotFoundError`) 문구를 버리고 오류의
 * 이름만 남긴다.
 */
async function withoutAccountDetail<T>(failed: string, call: () => Promise<T>): Promise<T> {
  try {
    return await call()
  } catch (error) {
    const kind = error instanceof Error ? error.name : '알 수 없는 오류'
    throw new Error(`${failed}(${kind})`)
  }
}

/** 이름이 완전히 같은 캐릭터의 계정을 찾는다. */
async function requireAccount(
  name: string,
  { accounts, characters }: CommandDeps,
): Promise<Account> {
  const { accountId } = await requireExactCharacter(
    name,
    (wanted) => characters.findAccountRefByName(wanted),
    '캐릭터가 없습니다',
  )
  const account = await withoutAccountDetail('계정을 읽지 못했습니다', () =>
    accounts.findById(accountId),
  )
  return account ?? reject(`캐릭터의 계정이 없습니다: ${nameText(name)}`)
}

// ── 하위 명령 ───────────────────────────────────────────────────────────

async function showAccount(deps: CommandDeps, name: string): Promise<number> {
  const { role, status } = await requireAccount(name, deps)
  deps.out(`${nameText(name)}: 역할 ${role}, 상태 ${STATUS_LABEL[status]}`)
  return EXIT_OK
}

async function changeRole(
  deps: CommandDeps,
  yes: boolean,
  name: string,
  role: GrantableRole,
): Promise<number> {
  const account = await requireAccount(name, deps)
  if (account.role === role) reject(`이미 ${role} 역할입니다: ${nameText(name)}`)
  const change = `${nameText(name)}: 역할 ${account.role} → ${role}`
  if (!yes) return preview(deps, [change], '바꿉니다')

  await withoutAccountDetail('역할을 바꾸지 못했습니다', () =>
    deps.accounts.updateRole(account._id, role),
  )
  printLines(deps.out, [change, '바꿨습니다', REFLECTED_LINE])
  return EXIT_OK
}

/** 연결한 뒤 실행할 일. */
type Execute = (deps: CommandDeps) => Promise<number>

interface Command {
  /** `--yes`를 뺀 인자 수. */
  readonly operands: number
  /** 쓰는 명령만 `--yes`를 받는다. */
  readonly writes: boolean
  /** 연결하기 전에 인자를 보고 실행할 일을 돌려준다. 인자가 틀리면 `Rejection`을 던진다. */
  readonly parse: (operands: readonly string[], yes: boolean) => Execute
}

const COMMANDS: ReadonlyMap<string, Command> = new Map<string, Command>([
  [
    'show',
    {
      operands: 1,
      writes: false,
      parse: ([rawName = '']) => {
        const name = parseCharacterName(rawName)
        return (deps) => showAccount(deps, name)
      },
    },
  ],
  [
    'role',
    {
      operands: 2,
      writes: true,
      parse: ([rawName = '', rawRole = ''], yes) => {
        const name = parseCharacterName(rawName)
        const role = parseRole(rawRole)
        return (deps) => changeRole(deps, yes, name, role)
      },
    },
  ],
])

/**
 * 하위 명령 하나를 실행하고 종료 코드를 돌려준다. 던지지 않는다 — DB 오류는 stderr 한 줄과 2다.
 *
 * 인자 → env → 연결 순서다. 앞에서 틀리면 뒤로 가지 않는다.
 */
export async function runAccountCli(
  argv: readonly string[],
  deps: OpsCliDeps<AccountConnection>,
): Promise<number> {
  const { out, err } = deps
  let execute: Execute
  try {
    const { command, operands, yes } = selectCommand(argv, COMMANDS, USAGE)
    execute = command.parse(operands, yes)
  } catch (error) {
    return reportRejection(error, err)
  }
  const env = readOpsEnv(deps)
  if (env === null) return EXIT_FAILURE
  return runConnected(env, deps, async ({ accounts, characters }) => {
    try {
      return await execute({ accounts, characters, out })
    } catch (error) {
      // runConnected는 던진 것을 모두 DB 오류로 알리므로 거부는 여기서 종료 코드로 바꾼다.
      return reportRejection(error, err)
    }
  })
}
