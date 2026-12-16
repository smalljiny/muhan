import { describe, it, expect, expectTypeOf } from 'vitest'
import {
  wireBuffNoticeSchema,
  wireDebuffNoticeSchema,
  wireSupportNoticeSchema,
  type WireBuffNotice,
  type WireDebuffNotice,
  type WireSupportNotice,
} from 'shared'
import type { BuffNotice } from './buffSpells.js'
import type { DebuffNotice } from './debuffSpells.js'
import type { SupportNotice } from './supportSpells.js'

/**
 * 실행기 통지 키 ↔ 와이어 notice 대응(#205 OQ1) — magic:cast의 notice는 서버 통지 키에서 `cast`(생략)를 뺀 값이다.
 * 서버 키가 늘거나 줄면 이 타입 테스트가 type-check에서 깨져 와이어 열거를 함께 고치게 한다. 실행기가 notice를
 * 이벤트에 싣는 배선은 명령 Story(8~10) 몫이다.
 */
describe('통지 키 와이어 대응', () => {
  it('지원·버프·디버프 통지 키에서 cast를 빼면 와이어 notice 타입과 같다', () => {
    expectTypeOf<Exclude<SupportNotice, 'cast'>>().toEqualTypeOf<WireSupportNotice>()
    expectTypeOf<Exclude<BuffNotice, 'cast'>>().toEqualTypeOf<WireBuffNotice>()
    expectTypeOf<Exclude<DebuffNotice, 'cast'>>().toEqualTypeOf<WireDebuffNotice>()
  })

  it('와이어 notice 열거는 cast를 받지 않는다(생략이 cast다)', () => {
    expect(wireSupportNoticeSchema.safeParse('cast').success).toBe(false)
    expect(wireBuffNoticeSchema.safeParse('cast').success).toBe(false)
    expect(wireDebuffNoticeSchema.safeParse('cast').success).toBe(false)
  })
})
