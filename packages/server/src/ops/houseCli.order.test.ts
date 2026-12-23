import { containsForbiddenNameChars } from 'shared'
import { describe, expect, expectTypeOf, it } from 'vitest'
import type { HouseRoom } from './houseArgs.js'
import { runHouseCli } from './houseCli.js'

/**
 * `ops:house`의 실행 순서와 이름 표기. 저장소가 만들 수 없는 이름과 실패를 심으려고 가짜를 쓴다. 숨은
 * 문자는 이스케이프로만 적는다.
 */
const ENV = { MONGODB_URI: 'mongodb://ops:s3cret@db.example', MONGODB_DB_NAME: 'muhan' }
const TARGET = 'muhan (db.example:27017)'
const TARGET_LINE = `대상 DB: ${TARGET}`
const ID_LINE = '번호는 사유지 방이 쓰는 1 이상의 번호여야 합니다'
const CONNECTION_LINE = '이름 자리에 접속 문자열을 넣을 수 없습니다'
const PREVIEW_ASSIGN = '미리 보기 — --yes를 붙이면 번호를 줍니다'

const USAGE = [
  '사용법: ops:house <하위 명령> [인자]',
  '  list                           거주자를 번호 순서로 본다(번호·이름·받은 때)',
  '  show <번호>                    그 번호의 방, 거주자, 초대 명단을 본다',
  '  assign <번호> <이름> [--yes]   번호를 준다. 다른 번호가 있으면 바꾼다',
  '  release <이름> [--yes]         번호를 거둔다. 초대 명단은 번호에 남는다',
  '--yes가 없으면 미리 보기만 한다(종료 코드 1).',
]

type Repo = Awaited<ReturnType<Parameters<typeof runHouseCli>[1]['connect']>>['repo']

const SINCE = new Date(Date.UTC(2026, 11, 20))
const RESIDENT = { raw: '가\u200B\n람', shown: '가\\u200b\\u000a람' }
const NEWCOMER = { raw: '나\u2800\\래', shown: '나\\u2800\\\\래' }
const GUEST = { raw: '손\u001B님', shown: '손\\u001b님' }
const ROOM = { raw: '침\u200B실 하나', shown: '침\\u200b실 하나' }
const MISSING = { raw: '라\u2028온', shown: '라\\u2028온' }

const HOUSE_ROOMS: readonly HouseRoom[] = [{ houseId: 5, roomId: 3401, name: ROOM.raw }]

interface Failures {
  readonly world?: Error
  readonly env?: boolean
  readonly connect?: Error
  readonly command?: Error
  readonly close?: Error
  /** 확인한 뒤 번호가 사라졌다. */
  readonly raced?: boolean
}

async function run(argv: readonly string[], failures: Failures = {}) {
  const steps: string[] = []
  const out: string[] = []
  const err: string[] = []

  function step<T>(name: string, value: T, failure?: Error): Promise<T> {
    steps.push(name)
    return failure === undefined ? Promise.resolve(value) : Promise.reject(failure)
  }
  const { command } = failures
  const active = [
    { _id: 'c-resident', name: RESIDENT.raw, class: 1 },
    { _id: 'c-resident-2', name: 'Bob', class: 1 },
    { _id: 'c-new', name: NEWCOMER.raw, class: 1 },
  ]
  const residents = ['c-resident', 'c-resident-2', 'c-\u200Bdead'].map((characterId) => ({
    characterId,
    houseId: 5,
    since: SINCE,
  }))
  const repo: Repo = {
    listResidents: () => step('listResidents', residents, command),
    listInvites: () =>
      step('listInvites', [{ houseId: 5, names: [GUEST.raw], updatedAt: SINCE }], command),
    assignResident: () => step('assignResident', undefined, command),
    releaseResident: () => step('releaseResident', failures.raced !== true, command),
  }
  const characters = {
    findActiveByName: (name: string) =>
      step('findActiveByName', active.find((one) => one.name === name) ?? null, command),
    findActiveRosterEntries: (ids: readonly string[]) =>
      step(
        'findActiveRosterEntries',
        active.filter(({ _id }) => ids.includes(_id)),
        command,
      ),
  }

  const code = await runHouseCli(argv, {
    loadHouseRooms: () => {
      steps.push('world')
      if (failures.world !== undefined) throw failures.world
      return HOUSE_ROOMS
    },
    parseEnv: () => {
      steps.push('env')
      return failures.env === true
        ? { ok: false, fields: ['MONGODB_URI', 'MONGODB_DB_NAME'] }
        : { ok: true, env: ENV }
    },
    connect: () =>
      step(
        'connect',
        { repo, characters, target: TARGET, close: () => step('close', undefined, failures.close) },
        failures.connect,
      ),
    now: () => SINCE,
    out: (line) => out.push(line),
    err: (line) => err.push(line),
  })
  return { code, out, err, steps }
}

describe('runHouseCli의 순서', () => {
  it.each<{ name: string; argv: string[] }>([
    { name: '하위 명령 없음', argv: [] },
    { name: '모르는 하위 명령', argv: ['nope'] },
    { name: '객체 기본 속성 이름', argv: ['constructor'] },
    { name: 'list의 남는 인자', argv: ['list', '5'] },
    { name: 'show 번호 없음', argv: ['show'] },
    { name: 'assign 이름 없음', argv: ['assign', '5', '--yes'] },
    { name: 'release의 남는 인자', argv: ['release', '5', '가람', '--yes'] },
    { name: '모르는 옵션', argv: ['assign', '5', '--force', '--yes'] },
    { name: '--yes를 받지 않는 명령', argv: ['show', '5', '--yes'] },
  ])('사용법 오류($name)는 월드도 env도 읽지 않고 1이다', async ({ argv }) => {
    expect(await run(argv, { env: true })).toEqual({ code: 1, out: [], err: USAGE, steps: [] })
  })

  it.each(['0', '6', '128', '-5', '5a', '5.0', '', ENV.MONGODB_URI])(
    '사유지에 없는 번호(%j)는 연결하지 않고 값도 찍지 않고 1이다',
    async (id) => {
      const expected = { code: 1, out: [], err: [ID_LINE], steps: ['world'] }

      expect(await run(['show', id], { env: true })).toEqual(expected)
      expect(await run(['assign', id, NEWCOMER.raw], { env: true })).toEqual(expected)
      expect(await run(['assign', id, NEWCOMER.raw, '--yes'], { env: true })).toEqual(expected)
    },
  )

  it.each([
    'mongodb://opsuser:s3cret@db.example/muhan',
    'MONGODB+SRV://opsuser:s3cret@db.example/muhan',
    'URI=mongodb://opsuser:s3cret@db.example/muhan',
    // 스킴에 숨은 문자가 낀 값
    'mongo\u200bdb://opsuser:s3cret@db.example/muhan',
    'mongodb\ufeff://opsuser:s3cret@db.example/muhan',
    'mongodb+\u202esrv://opsuser:s3cret@db.example/muhan',
    'm\ufe0fongodb://opsuser:s3cret@db.example/muhan',
    'mongodb:/\u{e0001}/opsuser:s3cret@db.example/muhan',
    'mongodb:\n//opsuser:s3cret@db.example/muhan',
    'mongodb+srv\t://opsuser:s3cret@db.example/muhan',
  ])('이름 자리의 접속 문자열은 연결하지 않고 값을 찍지 않는다(%j)', async (value) => {
    for (const flags of [[], ['--yes']]) {
      const assigned = await run(['assign', '5', value, ...flags], { env: true })
      const released = await run(['release', value, ...flags], { env: true })

      expect(assigned).toEqual({ code: 1, out: [], err: [CONNECTION_LINE], steps: ['world'] })
      expect(released).toEqual({ code: 1, out: [], err: [CONNECTION_LINE], steps: [] })
    }
  })

  it('번호와 이름이 함께 틀리면 번호만 알린다', async () => {
    expect((await run(['assign', '0', ENV.MONGODB_URI])).err).toEqual([ID_LINE])
  })

  it.each([
    ['show', '5'],
    ['assign', '5', NEWCOMER.raw, '--yes'],
  ])('월드를 읽지 못하면 연결하지 않고 한 줄과 2다(%s)', async (...argv) => {
    expect(await run(argv, { world: new Error('깨진\n파일') })).toEqual({
      code: 2,
      out: [],
      err: ['월드 파일을 읽지 못했습니다: 깨진 파일'],
      steps: ['world'],
    })
  })

  it.each<{ argv: string[]; steps: string[] }>([
    { argv: ['list'], steps: ['env'] },
    { argv: ['show', '5'], steps: ['world', 'env'] },
    { argv: ['release', '가람', '--yes'], steps: ['env'] },
  ])('env가 틀리면 필드 이름만 찍고 연결하지 않고 2다($argv)', async ({ argv, steps }) => {
    expect(await run(argv, { env: true })).toEqual({
      code: 2,
      out: [],
      err: ['환경 변수가 없거나 잘못됐습니다: MONGODB_URI, MONGODB_DB_NAME'],
      steps,
    })
  })

  it.each<{ argv: string[]; before?: string[]; calls: string[]; code: number }>([
    { argv: ['list'], calls: ['listResidents', 'findActiveRosterEntries'], code: 0 },
    {
      argv: ['release', RESIDENT.raw],
      calls: ['findActiveByName', 'listResidents', 'listInvites'],
      code: 1,
    },
    {
      argv: ['release', RESIDENT.raw, '--yes'],
      calls: ['findActiveByName', 'listResidents', 'releaseResident'],
      code: 0,
    },
    {
      argv: ['assign', '5', NEWCOMER.raw, '--yes'],
      before: ['world'],
      calls: ['findActiveByName', 'listResidents', 'assignResident'],
      code: 0,
    },
  ])(
    '$argv은 연결한 뒤 정해진 순서로 부르고 한 번 닫는다',
    async ({ argv, before = [], calls, code }) => {
      const result = await run(argv)

      expect(result.steps).toEqual([...before, 'env', 'connect', ...calls, 'close'])
      expect(result.err).toEqual([TARGET_LINE])
      expect(result.code).toBe(code)
    },
  )

  it.each<{ name: string; argv: string[]; failures: Failures; line: string }>([
    {
      name: '연결',
      argv: ['list'],
      failures: { connect: new Error(`연결 실패 ${ENV.MONGODB_URI}`) },
      line: 'DB 오류: 연결 실패 <접속 문자열>',
    },
    {
      name: '명령과 닫기',
      argv: ['assign', '5', NEWCOMER.raw, '--yes'],
      failures: { command: new Error('끊김'), close: new Error('닫기 실패') },
      line: 'DB 오류: 끊김',
    },
  ])('$name이 던지면 DB 오류 한 줄과 2다', async ({ argv, failures, line }) => {
    const { code, out, err } = await run(argv, failures)

    expect({ code, out, last: err.at(-1) }).toEqual({ code: 2, out: [], last: line })
  })

  it('거두는 사이에 번호가 사라졌으면 거부한다', async () => {
    expect(await run(['release', RESIDENT.raw, '--yes'], { raced: true })).toMatchObject({
      code: 1,
      out: [],
      err: [TARGET_LINE, `번호가 없는 캐릭터입니다: ${RESIDENT.shown}`],
    })
  })

  it('저장소 타입에 명단을 쓰는 메서드가 없다', () => {
    expectTypeOf<keyof Repo>().toEqualTypeOf<
      'listResidents' | 'assignResident' | 'releaseResident' | 'listInvites'
    >()
  })
})

describe('ops:house가 찍는 이름', () => {
  const at = '받은 때 2026-12-20T00:00:00.000Z'
  const residentLines = [
    `${RESIDENT.shown} — ${at}`,
    `Bob — ${at}`,
    `(삭제됨) c-\\u200bdead — ${at}`,
  ]
  const indented = residentLines.map((line) => `  ${line}`)
  const roomLines = ['방 1개', `  3401. ${ROOM.shown}`]

  it.each<{ argv: string[]; code: number; out: string[] }>([
    { argv: ['list'], code: 0, out: residentLines.map((line) => `5. ${line}`) },
    {
      argv: ['show', '5'],
      code: 0,
      out: ['5번 집', ...roomLines, '거주자 3명', ...indented, '초대 명단 1명', `  ${GUEST.shown}`],
    },
    {
      argv: ['assign', '5', NEWCOMER.raw],
      code: 1,
      out: [
        `${NEWCOMER.shown}: 번호 없음 → 5번`,
        ...roomLines,
        '지금 거주자 3명',
        ...indented,
        '남은 명단 1명',
        `  ${GUEST.shown}`,
        PREVIEW_ASSIGN,
      ],
    },
  ])('$argv의 숨은 문자를 드러낸다', async ({ argv, code, out }) => {
    const printed = await run(argv)

    expect({ code: printed.code, out: printed.out }).toEqual({ code, out })
    expect(printed.out.some((line) => containsForbiddenNameChars(line))).toBe(false)
  })

  it.each([
    { argv: ['assign', '5', MISSING.raw], line: `캐릭터가 없습니다: ${MISSING.shown}` },
    { argv: ['release', MISSING.raw], line: `캐릭터가 없습니다: ${MISSING.shown}` },
    {
      argv: ['assign', '5', RESIDENT.raw],
      line: `이미 5번을 가진 캐릭터입니다: ${RESIDENT.shown}`,
    },
    { argv: ['release', NEWCOMER.raw], line: `번호가 없는 캐릭터입니다: ${NEWCOMER.shown}` },
  ])('거부 문구의 숨은 문자를 드러낸다($line)', async ({ argv, line }) => {
    expect(await run(argv)).toMatchObject({ code: 1, out: [], err: [TARGET_LINE, line] })
  })
})
