import { describe, it, expect } from 'vitest'
import { runNameCheckCli } from './nameCheckCli.js'

const USAGE_TITLE = '사용법: ops:names check'
const ENV = { MONGODB_URI: 'mongodb://ops:s3cret@db.example', MONGODB_DB_NAME: 'muhan' }

/** env가 틀린 채로 명령을 한 번 돌리며 바깥과 닿는 단계를 부른 순서대로 적는다. */
async function runWithBadEnv(argv: readonly string[]) {
  const steps: string[] = []
  const out: string[] = []
  const err: string[] = []

  const code = await runNameCheckCli(argv, {
    parseEnv: () => {
      steps.push('env')
      return { ok: false, fields: ['MONGODB_URI', 'MONGODB_DB_NAME'] }
    },
    connect: () => {
      steps.push('connect')
      return Promise.reject(new Error('연결하면 안 된다'))
    },
    out: (line) => out.push(line),
    err: (line) => err.push(line),
  })
  return { code, out, err, steps }
}

describe('runNameCheckCli의 순서', () => {
  it.each<{ name: string; argv: string[] }>([
    { name: '하위 명령 없음', argv: [] },
    { name: '모르는 하위 명령', argv: ['fix'] },
    { name: '남는 인자', argv: ['check', 'Kim'] },
    { name: '모르는 옵션', argv: ['check', '--yes'] },
  ])('사용법 오류($name)는 env를 읽지도 연결하지도 않고 1이다', async ({ argv }) => {
    const { code, out, err, steps } = await runWithBadEnv(argv)

    expect(steps).toEqual([])
    expect(code).toBe(1)
    expect(out).toEqual([])
    expect(err[0]).toBe(USAGE_TITLE)
  })

  it('env가 틀리면 필드 이름만 찍고 연결하지 않고 2다', async () => {
    expect(await runWithBadEnv(['check'])).toEqual({
      code: 2,
      out: [],
      err: ['환경 변수가 없거나 잘못됐습니다: MONGODB_URI, MONGODB_DB_NAME'],
      steps: ['env'],
    })
  })

  it('읽은 env로 연결해 대상 DB를 알리고 조회한 뒤 한 번 닫는다', async () => {
    const steps: string[] = []

    const code = await runNameCheckCli(['check'], {
      parseEnv: () => ({ ok: true, env: ENV }),
      connect: (env) => {
        expect(env).toBe(ENV)
        steps.push('connect')
        return Promise.resolve({
          characters: {
            listNameOverlaps: () => {
              steps.push('listNameOverlaps')
              return Promise.resolve([])
            },
          },
          target: 'muhan (db.example:27017)',
          close: () => {
            steps.push('close')
            return Promise.resolve()
          },
        })
      },
      out: (line) => steps.push(line),
      err: (line) => steps.push(line),
    })

    expect(code).toBe(0)
    expect(steps).toEqual([
      'connect',
      '대상 DB: muhan (db.example:27017)',
      'listNameOverlaps',
      '겹치는 이름이 없습니다.',
      'close',
    ])
  })
})
