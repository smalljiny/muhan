import { z } from 'zod'
import { playerTitleTextSchema } from './titleDescriptionCommands.js'

/**
 * 칭호·묘사 결과 이벤트(title-description-commands 스펙 §3.3).
 *
 * 명령마다 행위자 본인에게만 이 가운데 1건이 가고, 칭호를 바꾼 명령은 그 뒤에 `character:stats`가 따라간다.
 * 원본에 방 통지가 없어 관찰자 이벤트도 없다(D12).
 * 상태 이벤트라 correlationId를 싣지 않는다 — 거부만 error가 상관 키를 반향한다.
 */

/** 칭호 보기·설정·삭제 결과 — title이 null이면 클라이언트가 직업·레벨 칭호를 그린다. */
export const titleEventSchema = z.strictObject({
  type: z.literal('character:title'),
  change: z.enum(['current', 'set', 'cleared']),
  name: z.string().min(1),
  class: z.int(),
  level: z.int().min(1),
  title: playerTitleTextSchema.nullable(),
})

/** 묘사 결과 — 저장값 그대로(끝 공백 포함)이고 `''`는 지워짐이다. 봐 결과와 같은 필드라 좁히지 않는다(D10). */
export const describedEventSchema = z.strictObject({
  type: z.literal('character:described'),
  description: z.string(),
})
