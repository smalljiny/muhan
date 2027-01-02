// 전당포와 수리점의 소지품 행에 두는 `가치`와, 누르면 행 아래에 열리는 묻는 줄.
// - `팔아`와 `수리`는 되돌릴 수 없으므로, 바로 이 물건에 이 시설이 매긴 값을 받은 줄에만 둔다.
// - 줄을 닫는 버튼은 사라지므로, 닫으면서 이 행의 `가치`로 초점을 옮긴다. 그 버튼을 누른 Enter를 떼지 않아도 `가치`가
//   거듭 눌리지 않게 막는다.
import { useRef, type MouseEvent } from 'react'

import { SHOP_VERBS } from '../commandLine/commandText'
import type { Appraisal } from '../transport/appraisalState'
import panel from './panel.module.css'
import { preventHeldEnter } from './pressOnce'
import { SETTLE_ACTIONS, type ItemTradeState, type TradeFacility } from './useItemTrade'

const WAITING = '값을 묻는 중…'

interface ItemTradeProps {
  /** 행의 물건. id는 묶음 첫 물건의 것이고, 이름에는 개수를 붙이지 않는다. */
  readonly item: { readonly id: string; readonly name: string; readonly count: number }
  readonly facility: TradeFacility
  /** 마지막으로 받은 값. 다른 물건이나 다른 시설의 것일 수 있다. */
  readonly appraisal: Appraisal | null
  readonly trade: ItemTradeState
  /** 버릴 누름이면 참이다. 누름을 기억하므로 한 번 누를 때 한 번만 부른다. */
  readonly isStrayTap: (event: MouseEvent, key: string) => boolean
  readonly disabled: boolean | undefined
}

interface AskLineProps extends Omit<ItemTradeProps, 'trade'> {
  readonly onSettle: () => void
  readonly onCancel: () => void
}

/** 값을 받은 줄의 글. 묶음에서는 하나만 판다. */
function offerText(facility: TradeFacility, amount: number, count: number): string {
  if (facility === 'repair') {
    return `수리비는 ${String(amount)}냥입니다. 고치다 부서질 수 있습니다.`
  }
  return `${count > 1 ? '하나를 ' : ''}${String(amount)}냥에 팔까요?`
}

/** 행 아래의 묻는 줄. */
function AskLine({
  item,
  facility,
  appraisal,
  onSettle,
  onCancel,
  isStrayTap,
  disabled,
}: AskLineProps) {
  const offer =
    appraisal !== null && appraisal.objectId === item.id && appraisal.kind === facility
      ? appraisal
      : null
  const action = SETTLE_ACTIONS[facility]
  return (
    <div role="group" aria-label={item.name} className={panel.ask}>
      <span className={panel.askText}>
        {offer === null ? WAITING : offerText(facility, offer.amount, item.count)}
      </span>{' '}
      {offer !== null && (
        <button
          type="button"
          className={panel.action}
          disabled={disabled}
          onClick={(event) => {
            if (!isStrayTap(event, `${action}:${item.name}`)) onSettle()
          }}
        >
          {SHOP_VERBS[action]}
        </button>
      )}{' '}
      <button
        type="button"
        className={panel.action}
        onClick={(event) => {
          if (!isStrayTap(event, `cancel:${item.name}`)) onCancel()
        }}
      >
        그만두기
      </button>
    </div>
  )
}

export function ItemTrade({ trade, ...line }: ItemTradeProps) {
  const valueRef = useRef<HTMLButtonElement>(null)
  const { item, isStrayTap, disabled } = line
  const open = trade.openId === item.id
  const focusValue = () => valueRef.current?.focus()
  return (
    <>
      {' '}
      <button
        ref={valueRef}
        type="button"
        className={`${panel.action} ${panel.value}`}
        aria-expanded={open}
        disabled={disabled}
        onKeyDown={preventHeldEnter}
        onClick={(event) => {
          if (!isStrayTap(event, `value:${item.name}`)) trade.ask(item.id)
        }}
      >
        {SHOP_VERBS.value}
      </button>
      {open && (
        <AskLine
          {...line}
          onSettle={() => {
            if (trade.settle()) focusValue()
          }}
          onCancel={() => {
            trade.close()
            focusValue()
          }}
        />
      )}
    </>
  )
}
