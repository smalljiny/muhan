import { z } from 'zod'

/**
 * 방 점유자 참조 필드 — world:room `occupants[]`와 world:presence `subject`가 같은 형태를 쓰도록
 * 한 곳에서 정의한다(입·퇴장 델타로 목록에 넣는 값과 스냅샷 값이 어긋나지 않게).
 */
export const occupantRefShape = {
  characterId: z.string().min(1),
  name: z.string().min(1),
}
