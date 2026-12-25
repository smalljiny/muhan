import { describe, it, expect } from 'vitest'
import { readOpsEnv, runConnected } from './opsConnection.js'

const ENV = { MONGODB_URI: 'mongodb://ops:s3cret@db.example', MONGODB_DB_NAME: 'muhan' }
const TARGET = 'muhan (db.example:27017)'
const TARGET_LINE = `대상 DB: ${TARGET}`

/** 명령이 돌려주는 종료 코드. 공용 절차가 정하는 0·2와 겹치지 않는 값이다. */
const COMMAND_CODE = 7

/** 실패시킬 단계. */
interface Failures {
  readonly command?: Error
  readonly close?: Error
}

/** env를 읽고 연결해 명령을 돌린다. 단계와 stderr 줄을 일어난 순서대로 한 목록에 적는다. */
async function run(fields: readonly string[], failures: Failures = {}, target = TARGET) {
  const log: string[] = []

  function step<T>(name: string, value: T, failure?: Error): Promise<T> {
    log.push(name)
    return failure === undefined ? Promise.resolve(value) : Promise.reject(failure)
  }
  const deps = {
    parseEnv: () =>
      fields.length > 0 ? { ok: false as const, fields } : { ok: true as const, env: ENV },
    connect: ({ MONGODB_DB_NAME }: typeof ENV) =>
      step(`connect ${MONGODB_DB_NAME}`, {
        repo: '저장소',
        target,
        close: () => step('close', undefined, failures.close),
      }),
    err: (line: string) => void log.push(line),
  }

  const env = readOpsEnv(deps)
  if (env === null) return { code: null, log }
  const code = await runConnected(env, deps, ({ repo }) =>
    step(`execute ${repo}`, COMMAND_CODE, failures.command),
  )
  return { code, log }
}

describe('opsConnection', () => {
  it('env가 틀리면 필드 이름 한 줄만 찍고 연결하지 않는다', async () => {
    expect(await run(['MONGODB_URI', 'MONGODB_DB_NAME'])).toEqual({
      code: null,
      log: ['환경 변수가 없거나 잘못됐습니다: MONGODB_URI, MONGODB_DB_NAME'],
    })
  })

  it('대상 DB를 알린 다음 실행하고 한 번 닫은 뒤 명령의 종료 코드를 준다', async () => {
    expect(await run([])).toEqual({
      code: COMMAND_CODE,
      log: ['connect muhan', TARGET_LINE, 'execute 저장소', 'close'],
    })
  })

  it.each([
    { name: 'mongodb', dbName: 'mongodb://ops:s3cret@localhost:27017/muhan' },
    { name: '비밀번호에 공백이 든 mongodb+srv', dbName: 'mongodb+srv://ops:my s3cret@localhost' },
  ])(
    '대상 DB 줄은 DB 이름 자리의 $name 접속 문자열을 가리고 호스트를 남긴다',
    async ({ dbName }) => {
      const { code, log } = await run([], {}, `${dbName} (db.example:27017)`)

      expect(log.join('\n')).not.toMatch(/ops|s3cret/)
      expect(log).toEqual([
        'connect muhan',
        '대상 DB: <접속 문자열> (db.example:27017)',
        'execute 저장소',
        'close',
      ])
      expect(code).toBe(COMMAND_CODE)
    },
  )

  it('대상 DB 줄은 평범한 대상을 글자까지 그대로 찍는다', async () => {
    const target = 'muhan-운영_1 (a.example:27017, b.example:27018)'

    expect((await run([], {}, target)).log).toContain(`대상 DB: ${target}`)
  })

  it('대상 DB 줄은 ESC를 코드 표기로 드러낸다', async () => {
    const { log } = await run([], {}, 'mu\u001b[31mhan (db.example:27017)')

    expect(log).toContain('대상 DB: mu\\u001b[31mhan (db.example:27017)')
  })

  it.each<{ name: string; failures: Failures; line: string }>([
    {
      name: '명령이',
      failures: { command: new Error(`끊김 ${ENV.MONGODB_URI}`) },
      line: 'DB 오류: 끊김 <접속 문자열>',
    },
    {
      name: '명령과 닫기가 함께',
      failures: { command: new Error('끊김'), close: new Error('닫기 실패') },
      line: 'DB 오류: 끊김',
    },
    {
      name: '닫기만',
      failures: { close: new Error('닫기 실패') },
      line: 'DB 오류: 닫기 실패',
    },
  ])('$name 던지면 한 번 닫고 먼저 난 오류 한 줄과 2다', async ({ failures, line }) => {
    expect(await run([], failures)).toEqual({
      code: 2,
      log: ['connect muhan', TARGET_LINE, 'execute 저장소', 'close', line],
    })
  })
})
