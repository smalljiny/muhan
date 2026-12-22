import { describe, it, expect } from 'vitest'
import { parseOpsEnv } from './opsEnv.js'

const URI = 'mongodb://ops:s3cret@localhost:27017'

describe('parseOpsEnv', () => {
  it('WS_ALLOWED_ORIGINS 같은 게임 서버 전용 값 없이 통과하고 두 키만 돌려준다', () => {
    expect(
      parseOpsEnv({ MONGODB_URI: URI, MONGODB_DB_NAME: 'muhan_ops', PORT: '숫자 아님' }),
    ).toEqual({ ok: true, env: { MONGODB_URI: URI, MONGODB_DB_NAME: 'muhan_ops' } })
  })

  it('MONGODB_DB_NAME이 없으면 서버와 같은 기본값을 쓴다', () => {
    expect(parseOpsEnv({ MONGODB_URI: URI })).toEqual({
      ok: true,
      env: { MONGODB_URI: URI, MONGODB_DB_NAME: 'muhan_db_dev' },
    })
  })

  it.each([
    { name: '없음', env: {} },
    { name: '빈 문자열', env: { MONGODB_URI: '' } },
  ])('MONGODB_URI $name은 실패이고 필드 이름을 돌려준다', ({ env }) => {
    expect(parseOpsEnv(env)).toEqual({ ok: false, fields: ['MONGODB_URI'] })
  })

  it('실패 결과에 입력 값을 싣지 않는다', () => {
    const result = parseOpsEnv({ MONGODB_URI: URI, MONGODB_DB_NAME: '' })

    expect(result).toEqual({ ok: false, fields: ['MONGODB_DB_NAME'] })
    expect(JSON.stringify(result)).not.toContain('s3cret')
  })
})
