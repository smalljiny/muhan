import { z } from 'zod'
import { doorActionSchema } from './commands.js'
import { occupantRefShape } from './occupantRef.js'

/**
 * 문 명령(열어·닫아·잠궈·풀어·따) 결과·관찰 이벤트(#272 스펙 §3.4 D4·D10, v31). events.ts가 상한에 가까워
 * itemUseEvents.ts 선례대로 따로 둔다. action 목록은 commands.ts의 doorActionSchema가 단일 출처다.
 *
 * - 본인 결과 → `world:doorResult` — **행위자 본인에게만** 핸들러 반환으로 1건. succeeded:false는 따기 굴림
 *   실패("실패하였습니다!")뿐이다. 그 밖의 거부(인자 없음·미해석·잠김·열쇠 불일치·대기 등)는 이 이벤트가 아니라
 *   error{rule_rejected, 오라클 문구}다. useOutput은 풀어 성공 때 열쇠의 use_output 문구이고, 비어 있으면
 *   싣지 않아 클라이언트가 "## 찰칵 ##"을 보인다(공백 한 칸 문구는 비어 있지 않은 문구로 싣는다).
 * - 관찰자 통지 → `world:doorObserved` — 같은 방의 **본인을 뺀** 점유자 전원에게 1건씩(world:hideObserved
 *   선례). 행위자가 투명(PINVIS)이고 관찰자가 그를 보지 못하면(isInvisibleTo) 그 관찰자에게는 보내지 않는다
 *   (D10, #259 관찰자 생략 선례). 그래서 actor는 항상 occupantRef이다(null 마스킹 없음). 따는 굴림 전 시도
 *   통지(phase attempt, 항상)와 성공 통지(phase success)를 따로 보내므로 pick에서만 phase가 필수다.
 *
 * 상태 이벤트라 correlationId를 싣지 않는다 — 거부만 error가 상관 키를 반향한다.
 */

// 본인 결과 — exit는 해석된 출구 이름(ExitEdge.name)이다.
export const doorResultEventSchema = z
  .strictObject({
    type: z.literal('world:doorResult'),
    action: doorActionSchema,
    exit: z.string().min(1),
    succeeded: z.boolean(),
    useOutput: z.string().min(1).optional(),
  })
  .refine((event) => event.useOutput === undefined || event.action === 'unlock', {
    message: 'useOutput은 unlock에서만 허용한다',
  })
  .refine((event) => event.succeeded || event.action === 'pick', {
    message: 'succeeded:false는 pick(따기 실패)에서만 허용한다 — 그 밖의 거부는 error다',
  })

// 관찰자 통지 — phase는 pick에서만 필수이고 그 밖의 action에서는 불허한다.
export const doorObservedEventSchema = z
  .strictObject({
    type: z.literal('world:doorObserved'),
    action: doorActionSchema,
    actor: z.strictObject(occupantRefShape),
    exit: z.string().min(1),
    phase: z.enum(['attempt', 'success']).optional(),
  })
  .refine((event) => (event.action === 'pick') === (event.phase !== undefined), {
    message: 'phase는 pick에서만 필수이고 그 밖의 action에서는 허용하지 않는다',
  })
