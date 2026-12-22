import type { MarriageNotice } from 'shared'
import { isolateCall, safeLogError } from '../isolate.js'
import type { MarriageHandlerDeps } from '../marriageDeps.js'

/** 결혼·이혼 통지를 상대에게 보낸다. 상태를 확정한 뒤에 부르고, 송신 실패는 기록만 한다. */
export function notifyMarriage(
  deps: Pick<MarriageHandlerDeps, 'sendToCharacter' | 'logger'>,
  actorId: string,
  recipientId: string,
  notice: MarriageNotice,
): void {
  isolateCall(safeLogError(deps.logger), { actorId, recipientId }, '결혼 통지 송신 실패', () => {
    deps.sendToCharacter(recipientId, { type: 'marriage:notice', notice })
  })
}
