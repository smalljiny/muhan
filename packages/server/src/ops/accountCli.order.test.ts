import { describe, expect, expectTypeOf, it } from 'vitest'
import { DocumentNotFoundError } from '../repo/types.js'
import { runAccountCli } from './accountCli.js'

/** `ops:account`의 실행 순서와 오류 출력. 저장소가 만들 수 없는 이름과 실패를 심으려고 가짜를 쓴다. */
const ENV = { MONGODB_URI: 'mongodb://ops:s3cret@db.example', MONGODB_DB_NAME: 'muhan' }
const TARGET = 'muhan (db.example:27017)'
const TARGET_LINE = `대상 DB: ${TARGET}`
const ROLE_LINE = '역할은 player, dm, admin 중 하나여야 합니다'
const CONNECTION_LINE = '이름 자리에 접속 문자열을 넣을 수 없습니다'

const USAGE = [
  '사용법: ops:account <하위 명령> [인자]',
  '  show <캐릭터>                             그 계정의 역할과 상태를 본다',
  '  role <캐릭터> <player|dm|admin> [--yes]   그 계정의 역할을 바꾼다',
  '--yes가 없으면 미리 보기만 한다(종료 코드 1).',
]

type Connection = Awaited<ReturnType<Parameters<typeof runAccountCli>[1]['connect']>>

const ACCOUNT_ID = 'uid-secret'
const EMAIL = 'secret@example.com'
const HERO = { raw: '가\u200B\n람', shown: '가\\u200b\\u000a람' }

interface Failures {
  readonly env?: boolean
  readonly connect?: Error
  readonly find?: Error
  readonly read?: Error
  readonly write?: Error
  readonly close?: Error
}

async function run(argv: readonly string[], failures: Failures = {}) {
  const steps: string[] = []
  const out: string[] = []
  const err: string[] = []

  function step<T>(name: string, value: T, failure?: Error): Promise<T> {
    steps.push(name)
    return failure === undefined ? Promise.resolve(value) : Promise.reject(failure)
  }
  const accounts: Connection['accounts'] = {
    findById: () =>
      step(
        'findById',
        {
          _id: ACCOUNT_ID,
          email: EMAIL,
          role: 'player',
          status: 'active',
          createdAt: new Date(0),
        },
        failures.read,
      ),
    updateRole: (id, role) => step(`updateRole ${id} ${role}`, undefined, failures.write),
  }
  const characters: Connection['characters'] = {
    findAccountRefByName: (name) =>
      step(
        'findAccountRefByName',
        name === HERO.raw ? { _id: 'c-hero', name, accountId: ACCOUNT_ID } : null,
        failures.find,
      ),
  }

  const code = await runAccountCli(argv, {
    parseEnv: () => {
      steps.push('env')
      return failures.env === true
        ? { ok: false, fields: ['MONGODB_URI', 'MONGODB_DB_NAME'] }
        : { ok: true, env: ENV }
    },
    connect: () =>
      step(
        'connect',
        {
          accounts,
          characters,
          target: TARGET,
          close: () => step('close', undefined, failures.close),
        },
        failures.connect,
      ),
    out: (line) => out.push(line),
    err: (line) => err.push(line),
  })
  const printed = [...out, ...err].join('\n')
  expect(printed).not.toContain(ACCOUNT_ID)
  expect(printed).not.toContain(EMAIL)
  return { code, out, err, steps }
}

describe('runAccountCli의 순서', () => {
  it.each<{ name: string; argv: string[] }>([
    { name: '하위 명령 없음', argv: [] },
    { name: '모르는 하위 명령', argv: ['nope'] },
    { name: '객체 기본 속성 이름', argv: ['constructor'] },
    { name: 'show 이름 없음', argv: ['show'] },
    { name: 'show의 남는 인자', argv: ['show', '가람', '나래'] },
    { name: '--yes를 받지 않는 명령', argv: ['show', '가람', '--yes'] },
    { name: 'role 인자 없음', argv: ['role', '--yes'] },
    { name: 'role 역할 없음', argv: ['role', '가람', '--yes'] },
    { name: 'role의 남는 인자', argv: ['role', '가람', 'dm', 'admin', '--yes'] },
    { name: '모르는 옵션', argv: ['role', '가람', '--force', '--yes'] },
  ])('사용법 오류($name)는 env도 읽지 않고 1이다', async ({ argv }) => {
    expect(await run(argv, { env: true })).toEqual({ code: 1, out: [], err: USAGE, steps: [] })
  })

  it.each(['builder', 'DM', 'owner', 'constructor', '', ENV.MONGODB_URI])(
    '받지 않는 역할(%j)은 연결하지 않고 값도 찍지 않고 1이다',
    async (role) => {
      for (const flags of [[], ['--yes']]) {
        expect(await run(['role', '가람', role, ...flags], { env: true })).toEqual({
          code: 1,
          out: [],
          err: [ROLE_LINE],
          steps: [],
        })
      }
    },
  )

  it.each([ENV.MONGODB_URI, 'mongo\u200bdb://opsuser:s3cret@db.example/muhan'])(
    '이름 자리의 접속 문자열은 연결하지 않고 값을 찍지 않는다(%j)',
    async (value) => {
      const expected = { code: 1, out: [], err: [CONNECTION_LINE], steps: [] }

      expect(await run(['show', value], { env: true })).toEqual(expected)
      expect(await run(['role', value, 'dm', '--yes'], { env: true })).toEqual(expected)
    },
  )

  it('env가 틀리면 필드 이름만 찍고 연결하지 않고 2다', async () => {
    expect(await run(['show', HERO.raw], { env: true })).toEqual({
      code: 2,
      out: [],
      err: ['환경 변수가 없거나 잘못됐습니다: MONGODB_URI, MONGODB_DB_NAME'],
      steps: ['env'],
    })
  })

  it.each<{ argv: string[]; writes: string[]; code: number; out: string[] }>([
    {
      argv: ['show', HERO.raw],
      writes: [],
      code: 0,
      out: [`${HERO.shown}: 역할 player, 상태 정상`],
    },
    {
      argv: ['role', HERO.raw, 'dm'],
      writes: [],
      code: 1,
      out: [`${HERO.shown}: 역할 player → dm`, '미리 보기 — --yes를 붙이면 바꿉니다'],
    },
    {
      argv: ['role', HERO.raw, 'dm', '--yes'],
      writes: [`updateRole ${ACCOUNT_ID} dm`],
      code: 0,
      out: [
        `${HERO.shown}: 역할 player → dm`,
        '바꿨습니다',
        '서버가 떠 있으면 다음 관리 명령부터 적용된다',
      ],
    },
  ])(
    '$argv은 정해진 순서로 부르고 숨은 문자를 드러내고 한 번 닫는다',
    async ({ argv, writes, code, out }) => {
      expect(await run(argv)).toEqual({
        code,
        out,
        err: [TARGET_LINE],
        steps: ['env', 'connect', 'findAccountRefByName', 'findById', ...writes, 'close'],
      })
    },
  )

  it('저장소 타입에 역할 말고 쓰는 메서드가 없다', () => {
    expectTypeOf<keyof Connection['accounts']>().toEqualTypeOf<'findById' | 'updateRole'>()
    expectTypeOf<keyof Connection['characters']>().toEqualTypeOf<'findAccountRefByName'>()
  })
})

describe('ops:account의 오류', () => {
  const leaky = new TypeError(`끊김 ${ACCOUNT_ID} ${EMAIL}`)

  it.each<{ name: string; failures: Failures; line: string }>([
    {
      name: '연결',
      failures: { connect: new Error(`연결 실패 ${ENV.MONGODB_URI}`) },
      line: 'DB 오류: 연결 실패 <접속 문자열>',
    },
    { name: '캐릭터 찾기', failures: { find: new Error('끊김') }, line: 'DB 오류: 끊김' },
    {
      name: '계정 읽기',
      failures: { read: leaky, close: new Error('닫기 실패') },
      line: 'DB 오류: 계정을 읽지 못했습니다(TypeError)',
    },
    {
      name: '역할 쓰기',
      failures: { write: leaky },
      line: 'DB 오류: 역할을 바꾸지 못했습니다(TypeError)',
    },
    {
      name: 'Error가 아닌 값',
      failures: { write: `${ACCOUNT_ID} ${EMAIL}` as unknown as Error },
      line: 'DB 오류: 역할을 바꾸지 못했습니다(알 수 없는 오류)',
    },
    {
      name: '확인한 뒤 사라진 계정',
      failures: { write: new DocumentNotFoundError('accounts', ACCOUNT_ID) },
      line: 'DB 오류: 역할을 바꾸지 못했습니다(DocumentNotFoundError)',
    },
  ])('$name이 던지면 계정 id와 이메일 없이 한 줄과 2다', async ({ failures, line }) => {
    const { code, out, err } = await run(['role', HERO.raw, 'dm', '--yes'], failures)

    expect({ code, out, last: err.at(-1) }).toEqual({ code: 2, out: [], last: line })
  })
})
