// 전당포와 수리점에서 소지품의 값을 묻는 줄의 상태. 줄은 패널에 하나만 있다.
import { useState } from 'react'

import type { Appraisal } from '../transport/appraisalState'
import type { RoomState } from '../transport/roomState'
import type { TradeAction } from '../transport/wsClient'

/** 소지품의 값을 묻는 시설. pawn은 전당포, repair는 수리점이다. */
export type TradeFacility = Appraisal['kind']

/** 물건 하나의 값을 묻거나 팔거나 고친다. 보냈으면 참이다. */
export type TradeItem = (action: TradeAction, objectId: string) => boolean

/** 값을 본 뒤에 하는 일. */
export const SETTLE_ACTIONS = { pawn: 'sell', repair: 'repair' } as const

/** 연 줄. 물건과 시설은 줄을 열 때의 것이다. */
interface AskedItem {
  readonly objectId: string
  readonly facility: TradeFacility
}

export interface ItemTradeState {
  /** 줄이 열린 물건. 닫혀 있으면 null이다. */
  readonly openId: string | null
  /** 값을 묻고 그 물건의 줄을 연다. 보내지 못했으면 지금 줄을 그대로 둔다. */
  readonly ask: (objectId: string) => void
  /** 연 물건을 팔거나 고치고 줄을 닫는다. 보내지 못했으면 줄을 두고 거짓을 돌려준다. */
  readonly settle: () => boolean
  readonly close: () => void
}

/** 방에서 소지품의 값을 묻는 시설. 둘 다 있으면 서버의 `가치`처럼 전당포로 본다. */
export function tradeFacilityOf(services: RoomState['services']): TradeFacility | null {
  if (services.includes('pawn')) return 'pawn'
  return services.includes('repair') ? 'repair' : null
}

/**
 * 연 줄 하나를 든다. objectIds는 지금 `가치`가 있는 행들의 첫 물건이다. 연 물건이 거기에 없거나 시설이 바뀌면 줄을 버린다.
 * 가리기만 하면 물건이나 시설이 되돌아왔을 때 누르지 않은 줄이 다시 나온다.
 */
export function useItemTrade(
  facility: TradeFacility | null,
  objectIds: readonly string[],
  onTradeItem: TradeItem | undefined,
): ItemTradeState {
  const [asked, setAsked] = useState<AskedItem | null>(null)
  const open =
    asked !== null && asked.facility === facility && objectIds.includes(asked.objectId)
      ? asked
      : null
  if (asked !== open) setAsked(open)

  return {
    openId: open?.objectId ?? null,
    ask: (objectId: string) => {
      if (facility !== null && onTradeItem?.('value', objectId) === true) {
        setAsked({ objectId, facility })
      }
    },
    settle: () => {
      if (open === null || onTradeItem?.(SETTLE_ACTIONS[open.facility], open.objectId) !== true) {
        return false
      }
      setAsked(null)
      return true
    },
    close: () => setAsked(null),
  }
}
