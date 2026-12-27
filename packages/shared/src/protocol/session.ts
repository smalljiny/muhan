import { z } from 'zod'

/**
 * 세션 계열 계약 building block — 캐릭터 선택의 와이어 전용 단일 출처.
 *
 * systemEvents.ts가 session:characterList variant에서 재사용한다.
 * import 방향은 systemEvents → session 단방향이며(session은 systemEvents를 import하지 않는다) 순환이 없다.
 * 영속 스키마(schema/character.ts)와 독립한 와이어 전용 신설이다 — Pick/파생하지 않는다.
 */

/**
 * 캐릭터 요약 DTO — 캐릭터 선택 화면이 싣는 와이어 전용 요약.
 *
 * 영속 스키마의 _id 대신 와이어 이름 characterId를 쓰고, persistence엔 없는 level을 포함한다.
 * class·race는 정수 코드다.
 */
export const characterSummarySchema = z.strictObject({
  characterId: z.string().min(1),
  name: z.string().min(1),
  class: z.int(),
  race: z.int(),
  level: z.int(),
})

export type CharacterSummary = z.infer<typeof characterSummarySchema>
