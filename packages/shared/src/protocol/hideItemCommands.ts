import { z } from 'zod'
import {
  commandIdSchema,
  correlationIdFieldSchema,
  hasExactlyOneRoomTarget,
  hasOrdinalOnlyWithTarget,
  targetOrdinalPayloadSchema,
} from './payloads.js'

/**
 * 물건 숨기기 명령(`world:hideItem`, hide-room-object 스펙 §3.1). commands.ts가 상한에 가까워 따로 두고
 * clientCommandSchema에는 union 등록만 더한다(searchTrackCommands.ts 선례). 원본은 command5.c hide의 물건
 * 갈래(:798-834)이고, 인자 없는 자기 은신은 world:hide다.
 *
 * 지목 규칙 — 방 바닥 물건을 이름(`target`, 선택 `ordinal`)과 개체 id(`instanceId`) 중 정확히 하나로 지목한다.
 * 필드의 형태·상한은 줍기 명령(item:get)과 같은 스키마를, 지목 규칙은 payloads.ts의 공용 술어를 쓴다. 원본이 한
 * 번에 하나만 숨겨 `all` 형태는 없다.
 *
 * 응답 경계 — id는 상관 키(선택)다. 결과는 상관 키 없는 상태 이벤트(world:itemHid)로 오고, 굴림 전 거부만
 * error{rule_rejected, 원문}이 이 id를 correlationId로 반향한다.
 */

export const worldHideItemCommandSchema = z
  .strictObject({
    type: z.literal('world:hideItem'),
    target: targetOrdinalPayloadSchema.shape.target.optional(),
    ordinal: targetOrdinalPayloadSchema.shape.ordinal,
    instanceId: commandIdSchema.optional(),
    id: correlationIdFieldSchema,
  })
  .refine((command) => hasExactlyOneRoomTarget(command) && hasOrdinalOnlyWithTarget(command), {
    message: 'target·instanceId 중 정확히 하나가 필요하고, ordinal은 이름 지목일 때만 허용한다',
  })

export type WorldHideItemCommand = z.infer<typeof worldHideItemCommandSchema>
