import type { CharacterRepository } from '../repo/characterRepository.js'
import type { Family, FamilyMembership, FamilyRepository } from '../repo/familyRepository.js'
import {
  CONFIRM_FLAG,
  parseCharacterName,
  parseFamilyId,
  parseFamilyName,
  parseSubsidy,
  reject,
  Rejection,
  USAGE,
} from './familyArgs.js'
import { readOpsEnv, runConnected, type OpsCliDeps, type OpsConnection } from './opsConnection.js'
import { EXIT_FAILURE, nameText } from './opsOutput.js'

/**
 * 패거리 운영 CLI `ops:family`의 본체(family-guild-membership 스펙 §3.8, D7·D8).
 *
 * 원본은 운영자가 `family_list`와 두목의 플래그를 손으로 고쳤다. 이 모듈이 그 일을 대신한다. 인자는
 * 연결하기 전에 본다(ops-check-before-connect 스펙 §3.2). 서버는 상태 판정에 표 캐시를 쓰지 않으므로
 * 서버가 떠 있는 동안 돌려도 된다. 캐릭터 문서는 이름으로 찾기만 하고 쓰지 않는다(D3).
 */
interface FamilyConnection extends OpsConnection {
  readonly repo: Pick<
    FamilyRepository,
    | 'init'
    | 'listFamilies'
    | 'getFamily'
    | 'findFamilyByName'
    | 'findMembership'
    | 'listMembershipsOf'
    | 'countMemberships'
    | 'putFamily'
    | 'setBoss'
    | 'setSubsidy'
    | 'dissolveFamily'
    | 'upsertBossMembership'
  >
  readonly characters: Pick<CharacterRepository, 'findActiveByName'>
}

interface FamilyCliDeps extends OpsCliDeps<FamilyConnection> {
  readonly now: () => Date
}

/** 연결한 뒤 하위 명령이 쓰는 것. */
type CommandDeps = Pick<FamilyConnection, 'repo' | 'characters'> &
  Pick<FamilyCliDeps, 'now' | 'out'>

/** 종료 코드 — 0 성공, 1 사용법·상태(미리 보기 포함), 2 env·DB(`EXIT_FAILURE`). */
export const EXIT_OK = 0
const EXIT_REJECTED = 1

/**
 * 해체한 번호를 다시 쓰기까지 기다리는 시간. 서버의 소속 점검이 60초마다 접속 중인 옛 소속원을 풀므로, 점검이
 * 몇 번 실패해도 새 패거리에 섞이지 않게 넉넉히 둔다(family-membership-hardening 스펙 §3.5).
 */
const REUSE_WAIT_MINUTES = 5

const STATUS_LABEL: Readonly<Record<FamilyMembership['status'], string>> = {
  member: '패거리원',
  applicant: '신청자',
}

// ── 상태 확인 ───────────────────────────────────────────────────────────

async function requireFamily(id: number, { repo }: CommandDeps): Promise<Family> {
  return (await repo.getFamily(id)) ?? reject(`${String(id)}번 패거리가 없습니다`)
}

async function requireActiveFamily(id: number, deps: CommandDeps): Promise<Family> {
  const family = await requireFamily(id, deps)
  if (family.dissolved) {
    reject(`${String(family.id)}번 패거리는 해체된 상태입니다: ${nameText(family.name)}`)
  }
  return family
}

/** 해체한 번호면 해체 시각(`updatedAt`)에서 정해진 시간이 지났는지 본다. 다시 해체하면 새로 기다린다. */
function requireReuseWait({ id, updatedAt }: Family, now: Date): void {
  const remainingMs = updatedAt.getTime() + REUSE_WAIT_MINUTES * 60_000 - now.getTime()
  if (remainingMs <= 0) return
  reject(
    `${String(id)}번은 해체한 지 ${String(REUSE_WAIT_MINUTES)}분이 지나야 다시 쓸 수 있습니다. ${String(Math.ceil(remainingMs / 1000))}초 뒤에 다시 하세요`,
  )
}

/**
 * 이름이 완전히 같은 캐릭터의 id를 찾는다. `findActiveByName`은 대소문자 후보까지 찾으므로 다시 견준다.
 * 첫 글자만 대소문자가 다른 두 캐릭터가 있으면 대문자 쪽이 먼저 잡혀 소문자 쪽은 지정할 수 없다.
 * `missing`은 없을 때 이름 앞에 찍는 말이다.
 */
export async function requireCharacterId(
  name: string,
  characters: Pick<CharacterRepository, 'findActiveByName'>,
  missing: string,
): Promise<string> {
  const found = name === '' ? null : await characters.findActiveByName(name)
  if (found?.name === name) return found._id
  const similar = found === null ? '' : ` (대소문자만 다른 이름: ${nameText(found.name)})`
  return reject(`${missing}: ${nameText(name)}${similar}`)
}

/** 두목이 될 캐릭터의 id를 찾는다. 다른 패거리의 소속·신청 행이 있으면 거부한다. */
async function requireBossId(
  name: string,
  familyId: number,
  { repo, characters }: CommandDeps,
): Promise<string> {
  const bossId = await requireCharacterId(name, characters, '두목으로 지정할 캐릭터가 없습니다')
  const membership = await repo.findMembership(bossId)
  if (membership !== null && membership.familyId !== familyId) {
    const state = membership.status === 'member' ? '소속' : '신청'
    reject(
      `두목이 ${String(membership.familyId)}번 패거리에 ${state} 중입니다(${nameText(name)}). 그쪽을 먼저 정리하세요`,
    )
  }
  return bossId
}

/**
 * 두목의 패거리원 행을 넣는다. 확인한 뒤 서버에서 다른 패거리에 들어갔으면 거부한다. 찍는 이름은 바꿔 적은
 * 표기이거나 셸이 읽는 문자를 담을 수 있어, 안내하는 명령에는 자리 이름만 적는다.
 */
async function enrollBoss(
  bossId: string,
  bossName: string,
  familyId: number,
  now: Date,
  { repo }: CommandDeps,
): Promise<void> {
  if (await repo.upsertBossMembership(bossId, familyId, now)) return
  reject(
    `두목이 그 사이 다른 패거리에 들어가 소속을 넣지 못했습니다(${nameText(bossName)}). 정리한 뒤 같은 두목 이름으로 boss ${String(familyId)} <두목> ${CONFIRM_FLAG}를 실행하세요`,
  )
}

type FamilyCounts = Awaited<ReturnType<FamilyRepository['countMemberships']>>

// ── 출력 ────────────────────────────────────────────────────────────────

export function printLines(print: (line: string) => void, lines: readonly string[]): void {
  for (const line of lines) print(line)
}

export function preview(
  { out }: Pick<CommandDeps, 'out'>,
  lines: readonly string[],
  action: string,
): number {
  printLines(out, [...lines, `미리 보기 — ${CONFIRM_FLAG}를 붙이면 ${action}`])
  return EXIT_REJECTED
}

const familyTitle = ({ id, name }: Family): string => `${String(id)}. ${nameText(name)}`

const subsidyText = (units: number): string => `${String(units)}만 냥`

function familyLine(family: Family): string {
  const mark = family.dissolved ? ' (해체)' : ''
  return `${familyTitle(family)}${mark} — 두목 ${nameText(family.bossName)}, 보조금 ${subsidyText(family.subsidyUnits)}`
}

/**
 * 패거리 한 줄에 인원과 신청을 붙인다. 소속 행을 센 값이라 삭제된 캐릭터도 들어간다 — 게임 안
 * 패거리원 총원과 다를 수 있다.
 */
const countedLine = (family: Family, { members, applicants }: FamilyCounts): string =>
  `${familyLine(family)}, 인원 ${String(members)}명, 신청 ${String(applicants)}명`

// ── 하위 명령 ───────────────────────────────────────────────────────────

async function listFamilies(deps: CommandDeps): Promise<number> {
  const families = await deps.repo.listFamilies()
  const lines = await Promise.all(
    families.map(async (family) =>
      countedLine(family, await deps.repo.countMemberships(family.id)),
    ),
  )
  printLines(deps.out, lines.length === 0 ? ['패거리 없음'] : lines)
  return EXIT_OK
}

async function showFamily(deps: CommandDeps, id: number): Promise<number> {
  const family = await requireFamily(id, deps)
  const memberships = await deps.repo.listMembershipsOf(family.id)
  const members = memberships.filter(({ status }) => status === 'member').length
  printLines(deps.out, [
    countedLine(family, { members, applicants: memberships.length - members }),
    `만든 시각 ${family.createdAt.toISOString()}, 고친 시각 ${family.updatedAt.toISOString()}`,
    ...memberships.map(
      ({ characterId, status, since }) =>
        `  ${characterId}  ${STATUS_LABEL[status]}  ${since.toISOString()}`,
    ),
  ])
  return EXIT_OK
}

async function createFamily(
  deps: CommandDeps,
  yes: boolean,
  input: Pick<Family, 'id' | 'name' | 'bossName' | 'subsidyUnits'>,
): Promise<number> {
  const { repo } = deps
  const now = deps.now()
  const family: Family = {
    ...input,
    dissolved: false,
    createdAt: now,
    updatedAt: now,
  }
  const previous = await repo.getFamily(family.id)
  if (previous?.dissolved === false) {
    reject(`${String(family.id)}번은 쓰는 중인 번호입니다: ${nameText(previous.name)}`)
  }
  if (previous !== null) requireReuseWait(previous, now)
  const sameName = await repo.findFamilyByName(family.name)
  if (sameName !== null && sameName.id !== family.id) {
    reject(`${String(sameName.id)}번 패거리가 이미 쓰는 이름입니다: ${nameText(family.name)}`)
  }
  const bossId = await requireBossId(family.bossName, family.id, deps)

  const overwrite = previous === null ? [] : ['해체된 패거리를 덮어씁니다']
  if (!yes) return preview(deps, [familyLine(family), ...overwrite], '만듭니다')

  // 해체와 겹쳐 뒤늦게 들어온 행이 새 패거리 소속이 되지 않게 남은 행부터 지운다.
  if (previous !== null) await repo.dissolveFamily(family.id, now)
  // 여기서 DB 오류로 끊기면 두목 행 없이 패거리만 남는다. `boss <번호> <두목> --yes`로 채운다.
  await repo.putFamily(family)
  await enrollBoss(bossId, family.bossName, family.id, now, deps)
  printLines(deps.out, [familyLine(family), '만들었습니다'])
  return EXIT_OK
}

async function changeBoss(
  deps: CommandDeps,
  yes: boolean,
  id: number,
  bossName: string,
): Promise<number> {
  const family = await requireActiveFamily(id, deps)
  const bossId = await requireBossId(bossName, family.id, deps)
  const change = `${familyTitle(family)}: 두목 ${nameText(family.bossName)} → ${nameText(bossName)}`
  if (!yes) return preview(deps, [change], '바꿉니다')

  const now = deps.now()
  // 소속 행을 먼저 넣는다 — 넣지 못하면 두목을 바꾸지 않는다.
  await enrollBoss(bossId, bossName, family.id, now, deps)
  await deps.repo.setBoss(family.id, bossName, now)
  // 그 사이 게임 안 탈퇴·추방·허가 되돌리기가 행을 바꿨을 수 있어 한 번 더 넣는다.
  await enrollBoss(bossId, bossName, family.id, now, deps)
  printLines(deps.out, [change, '바꿨습니다'])
  return EXIT_OK
}

async function changeSubsidy(
  deps: CommandDeps,
  yes: boolean,
  id: number,
  units: number,
): Promise<number> {
  const family = await requireActiveFamily(id, deps)
  const change = `${familyTitle(family)}: 보조금 ${subsidyText(family.subsidyUnits)} → ${subsidyText(units)}`
  if (!yes) return preview(deps, [change], '바꿉니다')

  await deps.repo.setSubsidy(family.id, units, deps.now())
  printLines(deps.out, [change, '바꿨습니다'])
  return EXIT_OK
}

/** 해체한다. 이미 해체한 번호도 받는다 — 해체와 겹쳐 남은 행을 다시 돌려 지울 수 있다. */
async function dissolveFamily(deps: CommandDeps, yes: boolean, id: number): Promise<number> {
  const family = await requireFamily(id, deps)
  if (!yes) {
    const counts = await deps.repo.countMemberships(family.id)
    const lines = [
      countedLine(family, counts),
      `지워질 소속·신청 ${String(counts.members + counts.applicants)}건`,
      '접속 중인 소속원은 1분 안에 풀린다',
    ]
    return preview(deps, lines, '해체합니다')
  }
  const removed = await deps.repo.dissolveFamily(family.id, deps.now())
  deps.out(`${familyTitle(family)} 해체 — 지운 소속·신청 ${String(removed)}건`)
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
  ['list', { operands: 0, writes: false, parse: () => listFamilies }],
  [
    'show',
    {
      operands: 1,
      writes: false,
      parse: ([rawId = '']) => {
        const id = parseFamilyId(rawId)
        return (deps) => showFamily(deps, id)
      },
    },
  ],
  [
    'create',
    {
      operands: 4,
      writes: true,
      parse: ([rawId = '', rawName = '', rawBossName = '', rawSubsidy = ''], yes) => {
        const id = parseFamilyId(rawId)
        const name = parseFamilyName(rawName)
        const bossName = parseCharacterName(rawBossName)
        const subsidyUnits = parseSubsidy(rawSubsidy)
        return (deps) => createFamily(deps, yes, { id, name, bossName, subsidyUnits })
      },
    },
  ],
  [
    'boss',
    {
      operands: 2,
      writes: true,
      parse: ([rawId = '', rawBossName = ''], yes) => {
        const id = parseFamilyId(rawId)
        const bossName = parseCharacterName(rawBossName)
        return (deps) => changeBoss(deps, yes, id, bossName)
      },
    },
  ],
  [
    'subsidy',
    {
      operands: 2,
      writes: true,
      parse: ([rawId = '', rawSubsidy = ''], yes) => {
        const units = parseSubsidy(rawSubsidy)
        const id = parseFamilyId(rawId)
        return (deps) => changeSubsidy(deps, yes, id, units)
      },
    },
  ],
  [
    'dissolve',
    {
      operands: 1,
      writes: true,
      parse: ([rawId = ''], yes) => {
        const id = parseFamilyId(rawId)
        return (deps) => dissolveFamily(deps, yes, id)
      },
    },
  ],
])

/** 하위 명령을 고르고 인자를 `--yes`와 나눈다. 모양이 틀리면 사용법을 담은 `Rejection`을 던진다. */
export function selectCommand<Selected extends Pick<Command, 'operands' | 'writes'>>(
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

/** 사용법과 인자를 보고 실행할 일을 돌려준다. 틀리면 `Rejection`을 던진다. */
function parseCommand(argv: readonly string[]): { execute: Execute; yes: boolean } {
  const { command, operands, yes } = selectCommand(argv, COMMANDS, USAGE)
  return { execute: command.parse(operands, yes), yes }
}

/** 거부면 줄을 찍고 1을 돌려준다. 다른 오류는 그대로 던진다. */
export function reportRejection(error: unknown, err: FamilyCliDeps['err']): number {
  if (!(error instanceof Rejection)) throw error
  printLines(err, error.lines)
  return EXIT_REJECTED
}

/**
 * 하위 명령 하나를 실행하고 종료 코드를 돌려준다. 던지지 않는다 — DB 오류는 stderr 한 줄과 2다.
 *
 * 인자 → env → 연결 순서다. 앞에서 틀리면 뒤로 가지 않는다. 인덱스는 `--yes`를 붙인 명령만 만든다.
 */
export async function runFamilyCli(argv: readonly string[], deps: FamilyCliDeps): Promise<number> {
  const { now, out, err } = deps
  let command: ReturnType<typeof parseCommand>
  try {
    command = parseCommand(argv)
  } catch (error) {
    return reportRejection(error, err)
  }
  const env = readOpsEnv(deps)
  if (env === null) return EXIT_FAILURE
  return runConnected(env, deps, async ({ repo, characters }) => {
    if (command.yes) await repo.init()
    try {
      return await command.execute({ repo, characters, now, out })
    } catch (error) {
      // runConnected는 던진 것을 모두 DB 오류로 알리므로 거부는 여기서 종료 코드로 바꾼다.
      return reportRejection(error, err)
    }
  })
}
