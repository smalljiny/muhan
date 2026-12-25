import { describe, it, expect } from 'vitest'
import { clientCommandSchema } from './commands.js'

/**
 * 끝·저장 명령(`session:quit`·`character:save`) 계약 테스트(account-environment-commands §3.2).
 * 두 명령 모두 인자가 없고 상관 키 `id`만 선택으로 받는다(strict). 대상 스키마는 `clientCommandSchema`다.
 */
describe.each(['session:quit', 'character:save'])('clientCommandSchema (%s)', (type) => {
  it('type만 있으면 통과한다', () => {
    expect(clientCommandSchema.parse({ type })).toEqual({ type })
  })

  it('id를 실으면 통과한다', () => {
    expect(clientCommandSchema.parse({ type, id: 'x' })).toEqual({ type, id: 'x' })
  })

  it('다른 필드를 거부한다 (strict)', () => {
    expect(clientCommandSchema.safeParse({ type, reason: 'x' }).success).toBe(false)
  })
})
