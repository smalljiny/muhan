import { describe, it, expect } from 'vitest'
import { makeFamily } from '../family/fakeFamilyStore.testutil.js'
import { runFamilyCli } from './familyCli.js'

const ENV = { MONGODB_URI: 'mongodb://ops:s3cret@db.example', MONGODB_DB_NAME: 'muhan' }
const TARGET = 'muhan (db.example:27017)'
const TARGET_LINE = `대상 DB: ${TARGET}`
const USAGE_TITLE = '사용법: ops:family <하위 명령> [인자]'
const ID_LINE = '번호는 1~15 정수여야 합니다'
const SUBSIDY_LINE = '보조금은 0~10000 정수여야 합니다'
const NAME_LINE = '이름은 공백·금지 문자가 없는 14바이트 이하여야 하고 *해체*는 쓸 수 없습니다'

const CONNECTION_LINE = '이름 자리에 접속 문자열을 넣을 수 없습니다'

/** 두목으로 지정할 수 있는 유일한 캐릭터. */
const BOSS = { _id: 'c-boss', name: '나래' }

/** 실패시킬 단계. */
interface Failures {
  readonly env?: boolean
  readonly connect?: Error
  readonly init?: Error
  readonly command?: Error
  readonly close?: Error
}

/** 1번 낭인만 있는 표에서 명령을 한 번 돌리며 바깥과 닿는 단계를 부른 순서대로 적는다. */
async function run(argv: readonly string[], failures: Failures = {}) {
  const steps: string[] = []
  const out: string[] = []
  const err: string[] = []

  function step<T>(name: string, value: T, failure?: Error): Promise<T> {
    steps.push(name)
    return failure === undefined ? Promise.resolve(value) : Promise.reject(failure)
  }
  const { command } = failures
  const family = makeFamily()
  const repo = {
    init: () => step('init', undefined, failures.init),
    listFamilies: () => step('listFamilies', [family], command),
    getFamily: (id: number) => step('getFamily', id === family.id ? family : null, command),
    findFamilyByName: () => step('findFamilyByName', null, command),
    findMembership: () => step('findMembership', null, command),
    listMembershipsOf: () => step('listMembershipsOf', [], command),
    countMemberships: () => step('countMemberships', { members: 0, applicants: 0 }, command),
    putFamily: () => step('putFamily', undefined, command),
    setBoss: () => step('setBoss', true, command),
    setSubsidy: () => step('setSubsidy', true, command),
    dissolveFamily: () => step('dissolveFamily', 0, command),
    upsertBossMembership: () => step('upsertBossMembership', true, command),
  }
  const characters = {
    findActiveByName: (name: string) =>
      step('findActiveByName', name === BOSS.name ? BOSS : null, command),
  }

  const code = await runFamilyCli(argv, {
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
    now: () => new Date(Date.UTC(2026, 11, 23)),
    out: (line) => out.push(line),
    err: (line) => err.push(line),
  })
  return { code, out, err, steps }
}

const WRITE_NAMES = ['create', 'boss', 'subsidy', 'dissolve'] as const

/** 입력이 맞는 쓰기 명령. `--yes`는 붙이지 않는다. */
const WRITE_ARGV: Readonly<Record<(typeof WRITE_NAMES)[number], readonly string[]>> = {
  create: ['create', '2', '무영문', '나래', '3'],
  boss: ['boss', '1', '나래'],
  subsidy: ['subsidy', '1', '25'],
  dissolve: ['dissolve', '1'],
}

describe('runFamilyCli의 순서', () => {
  it.each<{ name: string; argv: string[] }>([
    { name: '하위 명령 없음', argv: [] },
    { name: '모르는 하위 명령', argv: ['nope'] },
    { name: 'list의 남는 인자', argv: ['list', '1'] },
    { name: 'create 인자 부족', argv: ['create', '1', '낭인', '나래', '--yes'] },
    { name: '모르는 옵션', argv: ['subsidy', '1', '--force', '--yes'] },
    { name: '--yes를 받지 않는 명령', argv: ['show', '1', '--yes'] },
    { name: '번호까지 틀림', argv: ['show', '0', '--yes'] },
  ])('사용법 오류($name)는 env를 읽지도 연결하지도 않고 1이다', async ({ argv }) => {
    const { code, out, err, steps } = await run(argv, { env: true })

    expect(steps).toEqual([])
    expect(code).toBe(1)
    expect(out).toEqual([])
    expect(err[0]).toBe(USAGE_TITLE)
  })

  it.each<{ name: string; argv: string[]; line: string }>([
    { name: 'show 번호', argv: ['show', '0'], line: ID_LINE },
    { name: 'create 번호', argv: ['create', '16', '무영문', '나래', '3'], line: ID_LINE },
    { name: 'create 이름', argv: ['create', '2', '무 영문', '나래', '3'], line: NAME_LINE },
    {
      name: 'create 보조금',
      argv: ['create', '2', '무영문', '나래', '10001'],
      line: SUBSIDY_LINE,
    },
    { name: 'boss 번호', argv: ['boss', '1a', '나래'], line: ID_LINE },
    { name: 'subsidy 번호', argv: ['subsidy', '0', '25'], line: ID_LINE },
    { name: 'subsidy 보조금', argv: ['subsidy', '1', '-1'], line: SUBSIDY_LINE },
    { name: 'dissolve 번호', argv: ['dissolve', '0'], line: ID_LINE },
    // 틀린 것이 둘 이상이면 먼저 보는 것 하나만 알린다.
    {
      name: 'create 번호·이름·보조금',
      argv: ['create', '0', '무 영문', '없음', '10001'],
      line: ID_LINE,
    },
    {
      name: 'create 이름·보조금과 쓰는 번호',
      argv: ['create', '1', '무 영문', '없음', '10001'],
      line: NAME_LINE,
    },
    {
      name: 'create 보조금과 쓰는 번호·없는 두목',
      argv: ['create', '1', '무영문', '없음', '10001'],
      line: SUBSIDY_LINE,
    },
    { name: 'boss 번호와 없는 두목', argv: ['boss', '0', '없음'], line: ID_LINE },
    { name: 'subsidy 보조금·번호', argv: ['subsidy', '0', '10001'], line: SUBSIDY_LINE },
    {
      name: 'subsidy 보조금과 없는 패거리',
      argv: ['subsidy', '3', '10001'],
      line: SUBSIDY_LINE,
    },
  ])('입력이 틀리면($name) env를 읽지도 연결하지도 않고 1이다', async ({ argv, line }) => {
    const rejected = { code: 1, out: [], err: [line], steps: [] }

    expect(await run(argv, { env: true })).toEqual(rejected)
    if (argv[0] !== 'show') {
      expect(await run([...argv, '--yes'], { env: true })).toEqual(rejected)
    }
  })

  describe.each<{ slot: string; argvOf: (value: string) => string[] }>([
    { slot: 'create의 패거리 이름', argvOf: (value) => ['create', '2', value, '나래', '3'] },
    { slot: 'create의 두목', argvOf: (value) => ['create', '2', '무영문', value, '3'] },
    { slot: 'boss의 두목', argvOf: (value) => ['boss', '1', value] },
  ])('$slot 자리의 접속 문자열', ({ argvOf }) => {
    it.each([
      { name: 'mongodb', value: 'mongodb://opsuser:s3cret@db.example/muhan' },
      { name: 'mongodb+srv', value: 'mongodb+srv://opsuser:s3cret@db.example/muhan' },
      { name: '대문자 mongodb', value: 'MONGODB://opsuser:s3cret@db.example/muhan' },
      { name: '대문자 mongodb+srv', value: 'MONGODB+SRV://opsuser:s3cret@db.example/muhan' },
      { name: '값 중간의 스킴', value: 'URI=mongodb://opsuser:s3cret@db.example/muhan' },
      // 14바이트 이하라 패거리 이름의 형식 검사를 지난다.
      { name: '짧은 값', value: 'mongodb://db' },
      { name: 'U+200B가 낀 스킴', value: 'mongo\u200bdb://opsuser:s3cret@db.example/muhan' },
      { name: 'U+FEFF가 낀 스킴', value: 'mongodb\ufeff://opsuser:s3cret@db.example/muhan' },
      { name: 'U+202E가 낀 스킴', value: 'mongodb+\u202esrv://opsuser:s3cret@db.example/muhan' },
      { name: 'U+FE0F가 낀 스킴', value: 'm\ufe0fongodb://opsuser:s3cret@db.example/muhan' },
      { name: 'U+E0001가 낀 스킴', value: 'mongodb:/\u{e0001}/opsuser:s3cret@db.example/muhan' },
      { name: '줄바꿈이 낀 스킴', value: 'mongodb:\n//opsuser:s3cret@db.example/muhan' },
      { name: '탭이 낀 스킴', value: 'mongodb+srv\t://opsuser:s3cret@db.example/muhan' },
    ])('$name은 env를 읽지도 연결하지도 않고 되비추지 않는다', async ({ value }) => {
      for (const flags of [[], ['--yes']]) {
        const result = await run([...argvOf(value), ...flags], { env: true })
        const printed = [...result.out, ...result.err].join('\n')

        for (const piece of ['opsuser', 's3cret', 'db.example', value]) {
          expect(printed).not.toContain(piece)
        }
        expect(result).toEqual({ code: 1, out: [], err: [CONNECTION_LINE], steps: [] })
      }
    })
  })

  const URI = 'mongodb://opsuser:s3cret@db.example/muhan'
  it.each<{ name: string; argv: string[]; line: string }>([
    { name: 'create 번호가 먼저', argv: ['create', '0', URI, URI, '3'], line: ID_LINE },
    { name: 'boss 번호가 먼저', argv: ['boss', '0', URI], line: ID_LINE },
    {
      name: 'create 이름 형식이 두목보다 먼저',
      argv: ['create', '2', '무 영문', URI, '3'],
      line: NAME_LINE,
    },
    {
      name: 'create 두목이 보조금보다 먼저',
      argv: ['create', '2', '무영문', URI, '10001'],
      line: CONNECTION_LINE,
    },
  ])('접속 문자열과 다른 잘못이 겹치면 하나만 알린다($name)', async ({ argv, line }) => {
    expect(await run(argv, { env: true })).toEqual({ code: 1, out: [], err: [line], steps: [] })
  })

  it.each([['list'], ['show', '1'], [...WRITE_ARGV.subsidy, '--yes']])(
    'env가 틀리면 필드 이름만 찍고 연결하지 않고 2다(%s)',
    async (...argv) => {
      expect(await run(argv, { env: true })).toEqual({
        code: 2,
        out: [],
        err: ['환경 변수가 없거나 잘못됐습니다: MONGODB_URI, MONGODB_DB_NAME'],
        steps: ['env'],
      })
    },
  )

  it.each<{ argv: readonly string[]; calls: string[]; code: number }>([
    { argv: ['list'], calls: ['listFamilies', 'countMemberships'], code: 0 },
    { argv: ['show', '1'], calls: ['getFamily', 'listMembershipsOf'], code: 0 },
    {
      argv: WRITE_ARGV.create,
      calls: ['getFamily', 'findFamilyByName', 'findActiveByName', 'findMembership'],
      code: 1,
    },
    {
      argv: WRITE_ARGV.boss,
      calls: ['getFamily', 'findActiveByName', 'findMembership'],
      code: 1,
    },
    { argv: WRITE_ARGV.subsidy, calls: ['getFamily'], code: 1 },
    { argv: WRITE_ARGV.dissolve, calls: ['getFamily', 'countMemberships'], code: 1 },
  ])('$argv은 인덱스를 만들지도 쓰지도 않고 한 번 닫는다', async ({ argv, calls, code }) => {
    const result = await run(argv)

    expect(result.steps).toEqual(['env', 'connect', ...calls, 'close'])
    expect(result.err).toEqual([TARGET_LINE])
    expect(result.code).toBe(code)
  })

  it.each<{ argv: readonly string[]; calls: string[] }>([
    {
      argv: WRITE_ARGV.create,
      calls: [
        'getFamily',
        'findFamilyByName',
        'findActiveByName',
        'findMembership',
        'putFamily',
        'upsertBossMembership',
      ],
    },
    {
      argv: WRITE_ARGV.boss,
      calls: [
        'getFamily',
        'findActiveByName',
        'findMembership',
        'upsertBossMembership',
        'setBoss',
        'upsertBossMembership',
      ],
    },
    { argv: WRITE_ARGV.subsidy, calls: ['getFamily', 'setSubsidy'] },
    { argv: WRITE_ARGV.dissolve, calls: ['getFamily', 'dissolveFamily'] },
  ])('$argv에 --yes가 붙으면 먼저 인덱스를 한 번 만든다', async ({ argv, calls }) => {
    const result = await run([...argv, '--yes'])

    expect(result.steps).toEqual(['env', 'connect', 'init', ...calls, 'close'])
    expect(result.err).toEqual([TARGET_LINE])
    expect(result.code).toBe(0)
  })

  it.each(WRITE_NAMES)('%s --yes는 인덱스를 만들지 못하면 쓰지 않고 닫고 2다', async (name) => {
    expect(await run([...WRITE_ARGV[name], '--yes'], { init: new Error('끊김') })).toEqual({
      code: 2,
      out: [],
      err: [TARGET_LINE, 'DB 오류: 끊김'],
      steps: ['env', 'connect', 'init', 'close'],
    })
  })

  it.each<{ name: string; argv: string[]; line: string; calls: string[] }>([
    { name: '없는 번호', argv: ['show', '3'], line: '3번 패거리가 없습니다', calls: ['getFamily'] },
    {
      name: '없는 두목',
      argv: ['boss', '1', '없음', '--yes'],
      line: '두목으로 지정할 캐릭터가 없습니다: 없음',
      calls: ['init', 'getFamily', 'findActiveByName'],
    },
  ])('연결한 뒤의 거부($name)는 DB 오류가 아니라 1이고 한 번 닫는다', async (scenario) => {
    expect(await run(scenario.argv)).toEqual({
      code: 1,
      out: [],
      err: [TARGET_LINE, scenario.line],
      steps: ['env', 'connect', ...scenario.calls, 'close'],
    })
  })

  it.each<{ name: string; failures: Failures; line: string; steps: string[] }>([
    {
      name: '연결',
      failures: { connect: new Error(`연결 실패 ${ENV.MONGODB_URI}`) },
      line: 'DB 오류: 연결 실패 <접속 문자열>',
      steps: ['env', 'connect'],
    },
    {
      name: '명령과 닫기',
      failures: { command: new Error('끊김'), close: new Error('닫기 실패') },
      line: 'DB 오류: 끊김',
      steps: ['env', 'connect', 'getFamily', 'close'],
    },
  ])('$name이 던지면 먼저 난 오류 한 줄과 2다', async ({ failures, line, steps }) => {
    const result = await run(['show', '1'], failures)

    expect(result.code).toBe(2)
    expect(result.err.at(-1)).toBe(line)
    expect(result.steps).toEqual(steps)
  })
})
