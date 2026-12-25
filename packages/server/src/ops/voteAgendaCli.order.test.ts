import { describe, it, expect } from 'vitest'
import type { VoteAgenda } from '../repo/voteRepository.js'
import { runVoteAgendaCli } from './voteAgendaCli.js'

const ENV = { MONGODB_URI: 'mongodb://ops:s3cret@db.example', MONGODB_DB_NAME: 'muhan' }
const TARGET = 'muhan (db.example:27017)'
const TARGET_LINE = `대상 DB: ${TARGET}`
const USAGE_TITLE = '사용법: ops:vote <하위 명령> [인자]'

const AGENDA: VoteAgenda = { revision: 1, open: true, questions: ['하나'] }

const FILES: Readonly<Record<string, string>> = {
  'issue.txt': '1\n하나\n',
  'bad.txt': '문항 수 없음\n하나\n',
}

/** 실패시킬 단계. */
interface Failures {
  readonly env?: boolean
  readonly readFile?: Error
  readonly connect?: Error
  readonly init?: Error
  readonly command?: Error
  readonly close?: Error
}

/** 바깥과 닿는 단계를 부른 순서대로 적으며 명령을 한 번 돌린다. */
async function run(
  argv: readonly string[],
  failures: Failures = {},
  agenda: VoteAgenda | null = AGENDA,
) {
  const steps: string[] = []
  const out: string[] = []
  const err: string[] = []

  function step<T>(name: string, value: T, failure?: Error): Promise<T> {
    steps.push(name)
    return failure === undefined ? Promise.resolve(value) : Promise.reject(failure)
  }
  const { command } = failures
  const repo = {
    init: () => step('init', undefined, failures.init),
    readAgenda: () => step('readAgenda', agenda, command),
    replaceAgenda: () => step('replaceAgenda', { revision: 2, removedBallots: 0 }, command),
    setAgendaOpen: (open: boolean) =>
      step('setAgendaOpen', agenda === null ? null : { ...agenda, open }, command),
    removeAgenda: () => step('removeAgenda', { removed: true, removedBallots: 0 }, command),
    listBallots: () => step('listBallots', [], command),
    countBallots: () => step('countBallots', 0, command),
  }

  const code = await runVoteAgendaCli(argv, {
    parseEnv: () => {
      steps.push('env')
      return failures.env === true
        ? { ok: false, fields: ['MONGODB_URI', 'MONGODB_DB_NAME'] }
        : { ok: true, env: ENV }
    },
    connect: () =>
      step(
        'connect',
        { repo, target: TARGET, close: () => step('close', undefined, failures.close) },
        failures.connect,
      ),
    readFile: (path) => {
      const text = FILES[path]
      const missing = text === undefined ? new Error('ENOENT') : undefined
      return step('readFile', text ?? '', failures.readFile ?? missing)
    },
    out: (line) => out.push(line),
    err: (line) => err.push(line),
  })
  return { code, out, err, steps }
}

describe('runVoteAgendaCli의 순서', () => {
  it.each<{ name: string; argv: string[] }>([
    { name: '하위 명령 없음', argv: [] },
    { name: '모르는 하위 명령', argv: ['nope'] },
    { name: 'set 파일 없음', argv: ['set', '--yes'] },
    { name: '모르는 옵션', argv: ['set', 'issue.txt', '--force'] },
    { name: '파일 자리의 옵션', argv: ['set', '--force'] },
    { name: 'remove의 남는 인자', argv: ['remove', 'issue.txt'] },
    { name: '--yes를 받지 않는 명령', argv: ['show', '--yes'] },
  ])('사용법 오류($name)는 env도 보지 않고 1이다', async ({ argv }) => {
    const { code, out, err, steps } = await run(argv, { env: true })

    expect(steps).toEqual([])
    expect(code).toBe(1)
    expect(out).toEqual([])
    expect(err[0]).toBe(USAGE_TITLE)
  })

  it.each([['show'], ['set', 'none.txt', '--yes']])(
    'env가 틀리면 필드 이름만 찍고 파일도 읽지 않고 2다(%s)',
    async (...argv) => {
      expect(await run(argv, { env: true })).toEqual({
        code: 2,
        out: [],
        err: ['환경 변수가 없거나 잘못됐습니다: MONGODB_URI, MONGODB_DB_NAME'],
        steps: ['env'],
      })
    },
  )

  it.each([
    { path: 'none.txt', line: '파일을 읽을 수 없습니다: ENOENT' },
    { path: 'bad.txt', line: '안건 파일 오류: 첫 줄에 문항 수가 없습니다' },
  ])('안건 파일이 틀리면($path) 연결하지 않고 1이다', async ({ path, line }) => {
    for (const argv of [
      ['set', path],
      ['set', path, '--yes'],
    ]) {
      expect(await run(argv)).toEqual({
        code: 1,
        out: [],
        err: [line],
        steps: ['env', 'readFile'],
      })
    }
  })

  it.each([
    {
      name: '접속 문자열인 경로는 가린다',
      path: 'mongodb://ops:s3cret@db.example/muhan',
      shown: "'<접속 문자열>",
    },
    {
      name: '평범한 경로는 그대로 둔다',
      path: '/srv/muhan/안건-1.txt',
      shown: "'/srv/muhan/안건-1.txt'",
    },
    {
      name: 'ESC가 든 경로는 코드 표기로 드러낸다',
      path: '/srv/\u001b[31m안건.txt',
      shown: "'/srv/\\u001b[31m안건.txt'",
    },
  ])('파일 읽기 오류 줄에서 $name', async ({ path, shown }) => {
    const readFile = new Error(`ENOENT: no such file or directory, open '${path}'`)
    const result = await run(['set', path], { readFile })

    expect(result.err.join('\n')).not.toMatch(/ops|s3cret/)
    expect(result).toEqual({
      code: 1,
      out: [],
      err: [`파일을 읽을 수 없습니다: ENOENT: no such file or directory, open ${shown}`],
      steps: ['env', 'readFile'],
    })
  })

  it('set --yes만 등록하기 전에 인덱스를 한 번 보장한다', async () => {
    const { code, err, steps } = await run(['set', 'issue.txt', '--yes'])

    expect(steps).toEqual(['env', 'readFile', 'connect', 'init', 'replaceAgenda', 'close'])
    expect(err).toEqual([TARGET_LINE])
    expect(code).toBe(0)
  })

  it.each<{ argv: string[]; calls: string[]; code: number }>([
    { argv: ['set', 'issue.txt'], calls: ['countBallots'], code: 1 },
    { argv: ['show'], calls: ['readAgenda'], code: 0 },
    { argv: ['close'], calls: ['setAgendaOpen'], code: 0 },
    { argv: ['open'], calls: ['setAgendaOpen'], code: 0 },
    { argv: ['tally'], calls: ['readAgenda', 'listBallots'], code: 0 },
    { argv: ['remove'], calls: ['readAgenda', 'countBallots'], code: 1 },
    { argv: ['remove', '--yes'], calls: ['removeAgenda'], code: 0 },
  ])('$argv은 인덱스를 만들지 않고 한 번 닫는다', async ({ argv, calls, code }) => {
    const result = await run(argv)

    expect(result.steps.filter((name) => name !== 'readFile')).toEqual([
      'env',
      'connect',
      ...calls,
      'close',
    ])
    expect(result.err).toEqual([TARGET_LINE])
    expect(result.code).toBe(code)
  })

  it.each(['close', 'open'])('%s는 안건이 없으면 읽지 않고 안건 없음과 1이다', async (command) => {
    expect(await run([command], {}, null)).toEqual({
      code: 1,
      out: ['안건 없음'],
      err: [TARGET_LINE],
      steps: ['env', 'connect', 'setAgendaOpen', 'close'],
    })
  })

  it('연결하지 못하면 접속 문자열을 가린 한 줄을 찍고 2다', async () => {
    const connect = new Error(`연결 실패 ${ENV.MONGODB_URI}`)

    expect(await run(['show'], { connect })).toEqual({
      code: 2,
      out: [],
      err: ['DB 오류: 연결 실패 <접속 문자열>'],
      steps: ['env', 'connect'],
    })
  })

  it.each<{ name: string; failures: Failures; steps: string[] }>([
    {
      name: 'init',
      failures: { init: new Error('끊김') },
      steps: ['env', 'readFile', 'connect', 'init', 'close'],
    },
    {
      name: '명령',
      failures: { command: new Error('끊김') },
      steps: ['env', 'readFile', 'connect', 'init', 'replaceAgenda', 'close'],
    },
    {
      name: '명령과 닫기',
      failures: { command: new Error('끊김'), close: new Error('닫기 실패') },
      steps: ['env', 'readFile', 'connect', 'init', 'replaceAgenda', 'close'],
    },
  ])('$name이 던지면 닫고 먼저 난 오류 한 줄과 2다', async ({ failures, steps }) => {
    expect(await run(['set', 'issue.txt', '--yes'], failures)).toEqual({
      code: 2,
      out: [],
      err: [TARGET_LINE, 'DB 오류: 끊김'],
      steps,
    })
  })

  it('닫기만 실패해도 던지지 않고 2다', async () => {
    const { code, err, steps } = await run(['show'], { close: new Error('닫기 실패') })

    expect(steps).toEqual(['env', 'connect', 'readAgenda', 'close'])
    expect(err).toEqual([TARGET_LINE, 'DB 오류: 닫기 실패'])
    expect(code).toBe(2)
  })
})
