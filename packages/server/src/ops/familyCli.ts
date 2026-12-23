import {
  FAMILY_DISSOLVED_BOSS,
  FAMILY_ID_MAX,
  FAMILY_ID_MIN,
  FAMILY_NAME_MAX_BYTES,
  FAMILY_SUBSIDY_UNITS_MAX,
  familyNameSchema,
} from 'shared'
import type { CharacterRepository } from '../repo/characterRepository.js'
import type { Family, FamilyMembership, FamilyRepository } from '../repo/familyRepository.js'
import { dbErrorLine, EXIT_FAILURE } from './opsOutput.js'

/**
 * 패거리 운영 CLI `ops:family`의 본체(family-guild-membership 스펙 §3.8, D7·D8).
 *
 * 원본은 운영자가 `family_list`와 두목의 플래그를 손으로 고쳤다. 이 모듈이 그 일을 대신한다. 진입점
 * (`familyMain.ts`)은 연결만 한다. 서버는 상태 판정에 표 캐시를 쓰지 않으므로 서버가 떠 있는 동안
 * 돌려도 된다. 캐릭터 문서는 이름으로 찾기만 하고 쓰지 않는다(D3).
 */
interface FamilyCliDeps {
  readonly repo: Pick<
    FamilyRepository,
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
  readonly now: () => Date
  readonly out: (line: string) => void
  readonly err: (line: string) => void
}

/** 종료 코드 — 0 성공, 1 사용법·상태(미리 보기 포함), 2 env·DB(`EXIT_FAILURE`). */
const EXIT_OK = 0
const EXIT_REJECTED = 1

const CONFIRM_FLAG = '--yes'

/**
 * 해체한 번호를 다시 쓰기까지 기다리는 시간. 서버의 소속 점검이 60초마다 접속 중인 옛 소속원을 풀므로, 점검이
 * 몇 번 실패해도 새 패거리에 섞이지 않게 넉넉히 둔다(family-membership-hardening 스펙 §3.5).
 */
const REUSE_WAIT_MINUTES = 5

const USAGE = [
  '사용법: ops:family <하위 명령> [인자]',
  '  list                                          패거리 표를 본다(번호·이름·두목·보조금·해체·인원·신청)',
  '  show <번호>                                   한 패거리와 명부·신청자를 본다',
  '  create <번호> <이름> <두목> <보조금> [--yes]   패거리를 만든다. 보조금은 만 냥 단위(원본 표와 같다)',
  '  boss <번호> <두목> [--yes]                     두목을 바꾼다. 옛 두목은 패거리원으로 남는다',
  '  subsidy <번호> <보조금> [--yes]                가입보조금을 바꾼다',
  '  dissolve <번호> [--yes]                        해체한다. 소속·신청 행을 모두 지운다',
  '--yes가 없으면 미리 보기만 한다(종료 코드 1).',
] as const

const STATUS_LABEL: Readonly<Record<FamilyMembership['status'], string>> = {
  member: '패거리원',
  applicant: '신청자',
}

/** 입력이나 현재 상태 때문에 명령을 거부한다. `runFamilyCli`가 줄을 stderr에 찍고 1로 끝낸다. */
class Rejection extends Error {
  constructor(readonly lines: readonly string[]) {
    super(lines.join('\n'))
  }
}

function reject(...lines: readonly string[]): never {
  throw new Rejection(lines)
}

// ── 입력 검증 ───────────────────────────────────────────────────────────

function parseInteger(raw: string, subject: string, min: number, max: number): number {
  const value = /^\d+$/.test(raw) ? Number(raw) : NaN
  if (value >= min && value <= max) return value
  return reject(`${subject} ${String(min)}~${String(max)} 정수여야 합니다`)
}

const parseFamilyId = (raw: string): number =>
  parseInteger(raw, '번호는', FAMILY_ID_MIN, FAMILY_ID_MAX)

const parseSubsidy = (raw: string): number =>
  parseInteger(raw, '보조금은', 0, FAMILY_SUBSIDY_UNITS_MAX)

function parseFamilyName(raw: string): string {
  if (familyNameSchema.safeParse(raw).success) return raw
  return reject(
    `이름은 공백·금지 문자가 없는 ${String(FAMILY_NAME_MAX_BYTES)}바이트 이하여야 하고 ${FAMILY_DISSOLVED_BOSS}는 쓸 수 없습니다`,
  )
}

// ── 상태 확인 ───────────────────────────────────────────────────────────

async function requireFamily(rawId: string, { repo }: FamilyCliDeps): Promise<Family> {
  const id = parseFamilyId(rawId)
  return (await repo.getFamily(id)) ?? reject(`${String(id)}번 패거리가 없습니다`)
}

async function requireActiveFamily(rawId: string, deps: FamilyCliDeps): Promise<Family> {
  const family = await requireFamily(rawId, deps)
  if (family.dissolved) {
    reject(`${String(family.id)}번 패거리는 해체된 상태입니다: ${family.name}`)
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
 * 두목이 될 캐릭터의 id를 찾는다. `findActiveByName`은 대소문자 후보까지 찾으므로 이름이 완전히 같을
 * 때만 받는다. 다른 패거리의 소속·신청 행이 있으면 거부한다. 첫 글자만 대소문자가 다른 두 캐릭터가
 * 있으면 대문자 쪽이 먼저 잡혀 소문자 쪽은 지정할 수 없다.
 */
async function requireBossId(
  name: string,
  familyId: number,
  { repo, characters }: FamilyCliDeps,
): Promise<string> {
  const found = name === '' ? null : await characters.findActiveByName(name)
  if (found?.name !== name) {
    const similar = found === null ? '' : ` (대소문자만 다른 이름: ${found.name})`
    return reject(`두목으로 지정할 캐릭터가 없습니다: ${name}${similar}`)
  }
  const membership = await repo.findMembership(found._id)
  if (membership !== null && membership.familyId !== familyId) {
    const state = membership.status === 'member' ? '소속' : '신청'
    reject(
      `두목이 ${String(membership.familyId)}번 패거리에 ${state} 중입니다(${name}). 그쪽을 먼저 정리하세요`,
    )
  }
  return found._id
}

/** 두목의 패거리원 행을 넣는다. 확인한 뒤 서버에서 다른 패거리에 들어갔으면 거부한다. */
async function enrollBoss(
  bossId: string,
  bossName: string,
  familyId: number,
  now: Date,
  { repo }: FamilyCliDeps,
): Promise<void> {
  if (await repo.upsertBossMembership(bossId, familyId, now)) return
  reject(
    `두목이 그 사이 다른 패거리에 들어가 소속을 넣지 못했습니다(${bossName}). 정리한 뒤 boss ${String(familyId)} ${bossName} ${CONFIRM_FLAG}를 실행하세요`,
  )
}

type FamilyCounts = Awaited<ReturnType<FamilyRepository['countMemberships']>>

// ── 출력 ────────────────────────────────────────────────────────────────

function printLines(print: (line: string) => void, lines: readonly string[]): void {
  for (const line of lines) print(line)
}

function preview({ out }: FamilyCliDeps, lines: readonly string[], action: string): number {
  printLines(out, [...lines, `미리 보기 — ${CONFIRM_FLAG}를 붙이면 ${action}`])
  return EXIT_REJECTED
}

const familyTitle = ({ id, name }: Family): string => `${String(id)}. ${name}`

const subsidyText = (units: number): string => `${String(units)}만 냥`

function familyLine(family: Family): string {
  const mark = family.dissolved ? ' (해체)' : ''
  return `${familyTitle(family)}${mark} — 두목 ${family.bossName}, 보조금 ${subsidyText(family.subsidyUnits)}`
}

/**
 * 패거리 한 줄에 인원과 신청을 붙인다. 소속 행을 센 값이라 삭제된 캐릭터도 들어간다 — 게임 안
 * 패거리원 총원과 다를 수 있다.
 */
const countedLine = (family: Family, { members, applicants }: FamilyCounts): string =>
  `${familyLine(family)}, 인원 ${String(members)}명, 신청 ${String(applicants)}명`

// ── 하위 명령 ───────────────────────────────────────────────────────────

async function listFamilies(deps: FamilyCliDeps): Promise<number> {
  const families = await deps.repo.listFamilies()
  const lines = await Promise.all(
    families.map(async (family) =>
      countedLine(family, await deps.repo.countMemberships(family.id)),
    ),
  )
  printLines(deps.out, lines.length === 0 ? ['패거리 없음'] : lines)
  return EXIT_OK
}

async function showFamily(deps: FamilyCliDeps, rawId: string): Promise<number> {
  const family = await requireFamily(rawId, deps)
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
  deps: FamilyCliDeps,
  yes: boolean,
  rawId: string,
  rawName: string,
  bossName: string,
  rawSubsidy: string,
): Promise<number> {
  const { repo } = deps
  const now = deps.now()
  const family: Family = {
    id: parseFamilyId(rawId),
    name: parseFamilyName(rawName),
    bossName,
    subsidyUnits: parseSubsidy(rawSubsidy),
    dissolved: false,
    createdAt: now,
    updatedAt: now,
  }
  const previous = await repo.getFamily(family.id)
  if (previous?.dissolved === false) {
    reject(`${String(family.id)}번은 쓰는 중인 번호입니다: ${previous.name}`)
  }
  if (previous !== null) requireReuseWait(previous, now)
  const sameName = await repo.findFamilyByName(family.name)
  if (sameName !== null && sameName.id !== family.id) {
    reject(`${String(sameName.id)}번 패거리가 이미 쓰는 이름입니다: ${family.name}`)
  }
  const bossId = await requireBossId(bossName, family.id, deps)

  const overwrite = previous === null ? [] : ['해체된 패거리를 덮어씁니다']
  if (!yes) return preview(deps, [familyLine(family), ...overwrite], '만듭니다')

  // 해체와 겹쳐 뒤늦게 들어온 행이 새 패거리 소속이 되지 않게 남은 행부터 지운다.
  if (previous !== null) await repo.dissolveFamily(family.id, now)
  // 여기서 DB 오류로 끊기면 두목 행 없이 패거리만 남는다. `boss <번호> <두목> --yes`로 채운다.
  await repo.putFamily(family)
  await enrollBoss(bossId, bossName, family.id, now, deps)
  printLines(deps.out, [familyLine(family), '만들었습니다'])
  return EXIT_OK
}

async function changeBoss(
  deps: FamilyCliDeps,
  yes: boolean,
  rawId: string,
  bossName: string,
): Promise<number> {
  const family = await requireActiveFamily(rawId, deps)
  const bossId = await requireBossId(bossName, family.id, deps)
  const change = `${familyTitle(family)}: 두목 ${family.bossName} → ${bossName}`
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
  deps: FamilyCliDeps,
  yes: boolean,
  rawId: string,
  rawSubsidy: string,
): Promise<number> {
  const units = parseSubsidy(rawSubsidy)
  const family = await requireActiveFamily(rawId, deps)
  const change = `${familyTitle(family)}: 보조금 ${subsidyText(family.subsidyUnits)} → ${subsidyText(units)}`
  if (!yes) return preview(deps, [change], '바꿉니다')

  await deps.repo.setSubsidy(family.id, units, deps.now())
  printLines(deps.out, [change, '바꿨습니다'])
  return EXIT_OK
}

/** 해체한다. 이미 해체한 번호도 받는다 — 해체와 겹쳐 남은 행을 다시 돌려 지울 수 있다. */
async function dissolveFamily(deps: FamilyCliDeps, yes: boolean, rawId: string): Promise<number> {
  const family = await requireFamily(rawId, deps)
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

interface Command {
  /** `--yes`를 뺀 인자 수. */
  readonly operands: number
  /** 쓰는 명령만 `--yes`를 받는다. */
  readonly writes: boolean
  readonly run: (deps: FamilyCliDeps, yes: boolean, operands: readonly string[]) => Promise<number>
}

const COMMANDS: ReadonlyMap<string, Command> = new Map<string, Command>([
  ['list', { operands: 0, writes: false, run: (deps) => listFamilies(deps) }],
  ['show', { operands: 1, writes: false, run: (deps, _yes, [id = '']) => showFamily(deps, id) }],
  [
    'create',
    {
      operands: 4,
      writes: true,
      run: (deps, yes, [id = '', name = '', boss = '', subsidy = '']) =>
        createFamily(deps, yes, id, name, boss, subsidy),
    },
  ],
  [
    'boss',
    {
      operands: 2,
      writes: true,
      run: (deps, yes, [id = '', boss = '']) => changeBoss(deps, yes, id, boss),
    },
  ],
  [
    'subsidy',
    {
      operands: 2,
      writes: true,
      run: (deps, yes, [id = '', subsidy = '']) => changeSubsidy(deps, yes, id, subsidy),
    },
  ],
  [
    'dissolve',
    { operands: 1, writes: true, run: (deps, yes, [id = '']) => dissolveFamily(deps, yes, id) },
  ],
])

async function dispatch(argv: readonly string[], deps: FamilyCliDeps): Promise<number> {
  const [name = '', ...args] = argv
  const command = COMMANDS.get(name)
  const yes = args.includes(CONFIRM_FLAG)
  const operands = args.filter((arg) => arg !== CONFIRM_FLAG)
  // 모르는 명령·옵션과 남는 인자는 오타일 수 있어 실행하지 않는다.
  if (
    command?.operands !== operands.length ||
    operands.some((arg) => arg.startsWith('--')) ||
    (yes && !command.writes)
  ) {
    return reject(...USAGE)
  }
  return command.run(deps, yes, operands)
}

/** 하위 명령 하나를 실행하고 종료 코드를 돌려준다. 던지지 않는다 — 저장소 오류는 stderr 한 줄과 2다. */
export async function runFamilyCli(argv: readonly string[], deps: FamilyCliDeps): Promise<number> {
  try {
    return await dispatch(argv, deps)
  } catch (error) {
    if (error instanceof Rejection) {
      printLines(deps.err, error.lines)
      return EXIT_REJECTED
    }
    deps.err(dbErrorLine(error))
    return EXIT_FAILURE
  }
}
