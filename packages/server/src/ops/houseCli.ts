import type { CharacterRepository } from '../repo/characterRepository.js'
import type { HouseRepository, HouseResident } from '../repo/houseRepository.js'
import { parseCharacterName, reject, Rejection } from './familyArgs.js'
import {
  EXIT_OK,
  preview,
  printLines,
  reportRejection,
  requireCharacterId,
  selectCommand,
} from './familyCli.js'
import { parseHouse, USAGE, type House, type HouseRoom } from './houseArgs.js'
import { readOpsEnv, runConnected, type OpsCliDeps, type OpsConnection } from './opsConnection.js'
import { EXIT_FAILURE, maskedMessage, nameText } from './opsOutput.js'

/**
 * 집 번호 운영 CLI `ops:house`의 본체(private-house-invite 스펙 §3.6).
 *
 * 거주자는 이 CLI만, 초대 명단은 서버만 쓴다(D2). 그래서 저장소 타입에 명단을 쓰는 메서드를 두지 않고,
 * 서버가 떠 있는 동안 돌려도 된다. 캐릭터 문서는 읽기만 한다(D1).
 */
interface HouseConnection extends OpsConnection {
  readonly repo: Pick<
    HouseRepository,
    'listResidents' | 'assignResident' | 'releaseResident' | 'listInvites'
  >
  readonly characters: Pick<CharacterRepository, 'findActiveByName' | 'findActiveRosterEntries'>
}

interface HouseCliDeps extends OpsCliDeps<HouseConnection> {
  /** 월드 파일에서 집 번호가 있는 사유지 방을 읽는다. 번호를 받는 명령만 부른다. */
  readonly loadHouseRooms: () => readonly HouseRoom[]
  readonly now: () => Date
}

/** 연결한 뒤 하위 명령이 쓰는 것. */
type CommandDeps = Pick<HouseConnection, 'repo' | 'characters'> & Pick<HouseCliDeps, 'now' | 'out'>

/** 서버가 거주자 표를 다시 읽는 간격(`houseDirectory.ts`)을 알린다. */
const REFLECTED_LINE = '서버가 떠 있으면 60초 안에 반영된다'

/** 명단은 번호에 남으므로 번호를 주거나 거둘 때 미리 보인다. */
const LEFT_INVITES = '남은 명단'

// ── 출력 ────────────────────────────────────────────────────────────────

/** 거주자마다 한 줄. 이름은 한 번에 읽고, 찾지 못한 캐릭터는 `(삭제됨)`과 id로 적는다. */
async function residentLines(
  residents: readonly HouseResident[],
  { characters }: CommandDeps,
): Promise<readonly { readonly houseId: number; readonly text: string }[]> {
  const entries = await characters.findActiveRosterEntries(
    residents.map(({ characterId }) => characterId),
  )
  const names = new Map(entries.map(({ _id, name }) => [_id, name]))
  return residents.map(({ characterId, houseId, since }) => {
    const name = names.get(characterId)
    const who = name === undefined ? `(삭제됨) ${nameText(characterId)}` : nameText(name)
    return { houseId, text: `${who} — 받은 때 ${since.toISOString()}` }
  })
}

const section = (title: string, unit: string, items: readonly string[]): readonly string[] =>
  items.length === 0
    ? [`${title} 없음`]
    : [`${title} ${String(items.length)}${unit}`, ...items.map((item) => `  ${item}`)]

/** 한 번호의 초대 명단. */
async function inviteLines(id: number, title: string, { repo }: CommandDeps) {
  const invites = (await repo.listInvites()).find(({ houseId }) => houseId === id)
  return section(title, '명', (invites?.names ?? []).map(nameText))
}

/** 한 번호의 방, 거주자, 명단. */
async function houseLines(
  { id, rooms }: House,
  residents: readonly HouseResident[],
  titles: { readonly residents: string; readonly invites: string },
  deps: CommandDeps,
): Promise<readonly string[]> {
  const living = await residentLines(
    residents.filter(({ houseId }) => houseId === id),
    deps,
  )
  const invites = await inviteLines(id, titles.invites, deps)
  return [
    ...section(
      '방',
      '개',
      rooms.map(({ roomId, name }) => `${String(roomId)}. ${nameText(name)}`),
    ),
    ...section(
      titles.residents,
      '명',
      living.map(({ text }) => text),
    ),
    ...invites,
  ]
}

const houseIdText = (id: number | undefined): string =>
  id === undefined ? '번호 없음' : `${String(id)}번`

const changeLine = (name: string, from: number | undefined, to: number | undefined): string =>
  `${nameText(name)}: ${houseIdText(from)} → ${houseIdText(to)}`

// ── 하위 명령 ───────────────────────────────────────────────────────────

async function listResidents(deps: CommandDeps): Promise<number> {
  const lines = await residentLines(await deps.repo.listResidents(), deps)
  printLines(
    deps.out,
    lines.length === 0
      ? ['거주자 없음']
      : lines.map(({ houseId, text }) => `${String(houseId)}. ${text}`),
  )
  return EXIT_OK
}

async function showHouse(deps: CommandDeps, house: House): Promise<number> {
  const titles = { residents: '거주자', invites: '초대 명단' }
  const lines = await houseLines(house, await deps.repo.listResidents(), titles, deps)
  printLines(deps.out, [`${String(house.id)}번 집`, ...lines])
  return EXIT_OK
}

/** 이름으로 찾은 캐릭터와 지금 번호, 그리고 모든 거주자. */
async function findResident(name: string, { repo, characters }: CommandDeps) {
  const characterId = await requireCharacterId(name, characters, '캐릭터가 없습니다')
  const residents = await repo.listResidents()
  const current = residents.find((resident) => resident.characterId === characterId)?.houseId
  return { characterId, residents, current }
}

async function assignHouse(
  deps: CommandDeps,
  yes: boolean,
  house: House,
  name: string,
): Promise<number> {
  const { characterId, residents, current } = await findResident(name, deps)
  // 다시 쓰면 받은 때가 바뀐다.
  if (current === house.id) {
    reject(`이미 ${houseIdText(current)}을 가진 캐릭터입니다: ${nameText(name)}`)
  }
  const change = changeLine(name, current, house.id)
  if (!yes) {
    // 새 거주자가 앞 사람의 명단을 이어받으므로 남은 명단도 보인다.
    const titles = { residents: '지금 거주자', invites: LEFT_INVITES }
    const lines = await houseLines(house, residents, titles, deps)
    return preview(deps, [change, ...lines], '번호를 줍니다')
  }
  await deps.repo.assignResident(characterId, house.id, deps.now())
  printLines(deps.out, [change, '번호를 주었습니다', REFLECTED_LINE])
  return EXIT_OK
}

async function releaseHouse(deps: CommandDeps, yes: boolean, name: string): Promise<number> {
  const { characterId, current } = await findResident(name, deps)
  const rejectUnhoused = (): never => reject(`번호가 없는 캐릭터입니다: ${nameText(name)}`)
  if (current === undefined) return rejectUnhoused()
  const change = changeLine(name, current, undefined)
  if (!yes) {
    // 명단에 남은 사람은 번호를 거둔 뒤에도 들어온다. 거둔 사람 자신일 수도 있다.
    const invites = await inviteLines(current, LEFT_INVITES, deps)
    return preview(deps, [change, ...invites], '번호를 거둡니다')
  }

  if (!(await deps.repo.releaseResident(characterId))) return rejectUnhoused()
  printLines(deps.out, [change, '번호를 거두었습니다', REFLECTED_LINE])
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
  readonly parse: (
    operands: readonly string[],
    yes: boolean,
    loadHouseRooms: HouseCliDeps['loadHouseRooms'],
  ) => Execute
}

const COMMANDS: ReadonlyMap<string, Command> = new Map<string, Command>([
  ['list', { operands: 0, writes: false, parse: () => listResidents }],
  [
    'show',
    {
      operands: 1,
      writes: false,
      parse: ([rawId = ''], _yes, loadHouseRooms) => {
        const house = parseHouse(rawId, loadHouseRooms())
        return (deps) => showHouse(deps, house)
      },
    },
  ],
  [
    'assign',
    {
      operands: 2,
      writes: true,
      parse: ([rawId = '', rawName = ''], yes, loadHouseRooms) => {
        const house = parseHouse(rawId, loadHouseRooms())
        const name = parseCharacterName(rawName)
        return (deps) => assignHouse(deps, yes, house, name)
      },
    },
  ],
  [
    'release',
    {
      operands: 1,
      writes: true,
      parse: ([rawName = ''], yes) => {
        const name = parseCharacterName(rawName)
        return (deps) => releaseHouse(deps, yes, name)
      },
    },
  ],
])

/**
 * 하위 명령 하나를 실행하고 종료 코드를 돌려준다. 던지지 않는다 — 월드 파일이나 DB 오류는 stderr 한 줄과 2다.
 *
 * 사용법 → 번호 → 이름 → env → 연결 순서다. 앞에서 틀리면 뒤로 가지 않는다.
 */
export async function runHouseCli(argv: readonly string[], deps: HouseCliDeps): Promise<number> {
  const { loadHouseRooms, now, out, err } = deps
  let execute: Execute
  try {
    const { command, operands, yes } = selectCommand(argv, COMMANDS, USAGE)
    execute = command.parse(operands, yes, loadHouseRooms)
  } catch (error) {
    if (error instanceof Rejection) return reportRejection(error, err)
    // 연결하기 전에 거부 말고 던지는 것은 월드 읽기뿐이다.
    err(`월드 파일을 읽지 못했습니다: ${maskedMessage(error)}`)
    return EXIT_FAILURE
  }
  const env = readOpsEnv(deps)
  if (env === null) return EXIT_FAILURE
  return runConnected(env, deps, async ({ repo, characters }) => {
    try {
      return await execute({ repo, characters, now, out })
    } catch (error) {
      // runConnected는 던진 것을 모두 DB 오류로 알리므로 거부는 여기서 종료 코드로 바꾼다.
      return reportRejection(error, err)
    }
  })
}
