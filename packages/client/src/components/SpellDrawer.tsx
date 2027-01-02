// 배운 주문을 고르는 서랍(web-client-spell-drawer 스펙 §3.3). 주문을 누르면 입력줄에 이름을 채우고, 대상은 추천 버튼이
// 맡는다. 고른 주문은 따로 들지 않고 입력줄의 글로 정하므로 이름을 직접 쳐도 고른 것이다.
// 좁은 화면에서는 여는 버튼이 메뉴 안에 있어, 서랍에 스크롤해도 남는 `닫기`를 둔다.
// 서버가 받지 않을 주문만 막는다. 보내는 버튼이 아니라 연결이 끊긴 동안에도 고를 수 있다.
import { useId } from 'react'

import { longestCalled } from '../commandLine/suggestions'
import type { KnownSpells } from '../transport/knownSpellsState'
import { isPointerClick, isRepeatedClick, swallowRepeatedPress } from './pressOnce'
import styles from './SpellDrawer.module.css'
import type { FocusHandlers } from './useFocusKeeper'

type KnownSpell = KnownSpells[number]

export interface SpellDrawerProps {
  spells: KnownSpells
  /** 지금 도력. 모르면 null이고 아무것도 막지 않는다. */
  mana: number | null
  /** 입력줄의 글. */
  text: string
  /** 입력줄을 이 글로 바꾼다. 고른 주문을 다시 누르면 빈 글이다. byPointer는 마우스나 손가락으로 눌렀는지다. */
  onFill: (text: string, byPointer: boolean) => void
  /** 있을 때만 `닫기`를 그린다. */
  onClose?: (() => void) | undefined
  /** `닫기`에 건다. */
  closeFocusHandlers?: FocusHandlers
}

const GROUPS = [
  { group: 'attack', label: '공격' },
  { group: 'heal', label: '회복' },
  { group: 'aid', label: '보조' },
] as const satisfies readonly { group: KnownSpell['group']; label: string }[]

/**
 * 입력줄이 고른 주문의 이름. 주문 이름만 놓고 글의 앞에 온 가장 긴 것을 고른다. 글 전체가 이름인 다른 대상(`천리안 막대`)이
 * 있으면 추천은 그쪽을 따른다.
 */
function pickedSpell(spells: KnownSpells, text: string): string | null {
  return longestCalled(
    spells.map(({ name }) => name),
    text.trimStart(),
  )
}

interface SpellGroupProps {
  label: string
  spells: KnownSpells
  mana: number | null
  picked: string | null
  onFill: SpellDrawerProps['onFill']
}

function SpellGroup({ label, spells, mana, picked, onFill }: SpellGroupProps) {
  const labelId = useId()
  return (
    <div role="group" aria-labelledby={labelId} className={styles.group}>
      <span id={labelId} className={styles.label}>
        {label}
      </span>
      {spells.map(({ name, manaCost }) => {
        const pressed = name === picked
        return (
          <button
            key={name}
            type="button"
            className={styles.spell}
            aria-pressed={pressed}
            // 고른 뒤에 도력이 모자라게 되어도 비울 수 있어야 한다.
            disabled={!pressed && mana !== null && mana < manaCost}
            // 더블클릭의 둘째 click이 방금 고른 주문을 도로 비우지 않게 한다.
            onClick={(event) => {
              if (!isRepeatedClick(event)) onFill(pressed ? '' : `${name} `, isPointerClick(event))
            }}
          >
            {name} <span className={styles.cost}>{manaCost}</span>
          </button>
        )
      })}
    </div>
  )
}

export function SpellDrawer({
  spells,
  mana,
  text,
  onFill,
  onClose,
  closeFocusHandlers,
}: SpellDrawerProps) {
  const picked = pickedSpell(spells, text)
  const groups = GROUPS.map(({ group, label }) => ({
    label,
    spells: spells.filter((spell) => spell.group === group),
  })).filter((it) => it.spells.length > 0)
  return (
    <div role="group" aria-label="주문 고르기" className={styles.drawer}>
      {onClose !== undefined && (
        <button
          {...closeFocusHandlers}
          type="button"
          className={styles.close}
          // 메뉴의 `주문`을 이어 누른 둘째 click이 방금 연 서랍을 도로 닫지 않게 한다.
          onClick={(event) => {
            if (isRepeatedClick(event)) return
            // 서랍이 닫히면 그 자리로 로그가 내려온다.
            swallowRepeatedPress()
            onClose()
          }}
        >
          닫기
        </button>
      )}
      {groups.map((it) => (
        <SpellGroup key={it.label} {...it} mana={mana} picked={picked} onFill={onFill} />
      ))}
      {groups.length === 0 && <p>배운 주문이 없습니다</p>}
      <p className={styles.note}>숫자는 쓰는 도력입니다. 도력이 모자란 주문은 고를 수 없습니다.</p>
    </div>
  )
}
