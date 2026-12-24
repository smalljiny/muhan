// 주문 시전 폼 — `[주문명 입력][대상 선택][주문]`. WsClient를 참조하지 않고 onCast 콜백 주입만으로 동작한다
// (RoomPanel 관례).
//
// 대상 목록: `자신`(기본값) → 방 몬스터(`이름 Lv.N`) → 본인을 뺀 방 사람(`이름`). 같은 이름 몬스터가 2개 이상이면
// 그 이름의 모든 항목에 도착 순서(creatures 배열 순서) 번호를 붙여 `고블린 (1) Lv.3`처럼 구분한다(D12). 번호는
// 선택지 구분용 표시일 뿐이고 송신은 instanceId·characterId로 한다.
//
// select value는 `self`·`creature:<id>`·`player:<id>`로 만들되 문자열을 다시 쪼개 kind를 가르지 않는다 — 렌더마다
// 만든 value→CastTarget 맵에서 조회하므로 id에 구분자(`64:c0`)가 있어도 안전하다. 접두가 kind별로 달라 몬스터 id와
// 사람 id가 같은 문자열이어도 value가 겹치지 않는다.
//
// 대상 재선택: 고른 몬스터·사람이 다음 props 목록에서 사라지면 선택을 "다시 고르기 필요"(null)로 바꾸고
// `대상을 다시 고르세요`를 보이며 제출을 막는다. 사용자가 (자신 포함) 다시 고를 때만 풀린다 — 같은 id가 다시
// 나타나도 자동으로 되살리지 않는다(사라졌다 돌아온 대상을 사용자가 의도했는지 알 수 없다).
//
// 입력 상한은 shared/protocol의 COMMAND_TARGET_MAX(progress:cast.spell 상한)를 maxLength로 건다(D15). 빈 주문명은
// min(1) 위반이므로 UI에서 막는다. onCast가 false면 `보내지 못했습니다.`를 보이고 다음 성공 송신에서 지운다.
// 주문명은 성공·실패와 무관하게 유지한다(같은 주문을 거듭 거는 흐름). 입력 초안·실패 표시·재선택 상태는 모두
// 로컬 상태다(D11). disabled는 제출 버튼과 submit 처리만 막는다.
//
// 표시 안전: 서버발 문자열(creatures[].name·occupants[].name)은 option의 텍스트 노드로만 렌더한다.
import { useState, type FormEvent } from 'react'
import { COMMAND_TARGET_MAX } from 'shared/protocol'

import type { CastTarget } from '../transport/wsClient'
import type { RoomState } from '../transport/roomState'
import styles from './forms.module.css'

export interface CastFormProps {
  /** 방 몬스터 — 배열 순서가 곧 도착 순서(D12 번호 기준)다. */
  creatures: RoomState['creatures']
  /** 방 사람 — 본인을 포함할 수 있다(제외는 이 컴포넌트 책임). */
  occupants: RoomState['occupants']
  /** 본인 캐릭터 id — 사람 목록에서 제외할 대상. null이면 아무도 제외하지 않는다. */
  selfCharacterId: string | null
  /** 시전 송신 콜백. 송신에 성공하면 true, 실패하면 false를 돌려준다. */
  onCast: (spell: string, target: CastTarget) => boolean
  /** 미연결 시 조작 차단 — 참이면 제출 버튼과 submit 처리를 막는다. */
  disabled?: boolean
}

interface TargetOption {
  readonly value: string
  readonly label: string
  readonly target: CastTarget
}

const SELF_VALUE = 'self'
const SEND_FAILED_TEXT = '보내지 못했습니다.'
const RESELECT_TEXT = '대상을 다시 고르세요'

/** 몬스터 선택지 라벨 — 같은 이름이 2개 이상인 이름에만 도착 순서 번호를 붙인다(D12). */
function creatureOptions(creatures: RoomState['creatures']): TargetOption[] {
  const totals = creatures.reduce(
    (counts, creature) => counts.set(creature.name, (counts.get(creature.name) ?? 0) + 1),
    new Map<string, number>(),
  )
  const seen = new Map<string, number>()
  return creatures.map((creature) => {
    const ordinal = (seen.get(creature.name) ?? 0) + 1
    seen.set(creature.name, ordinal)
    const duplicated = (totals.get(creature.name) ?? 0) > 1
    const name = duplicated ? `${creature.name} (${ordinal})` : creature.name
    return {
      value: `creature:${creature.instanceId}`,
      label: `${name} Lv.${creature.level}`,
      target: { kind: 'creature', instanceId: creature.instanceId },
    }
  })
}

function playerOptions(
  occupants: RoomState['occupants'],
  selfCharacterId: string | null,
): TargetOption[] {
  return occupants
    .filter((occupant) => occupant.characterId !== selfCharacterId)
    .map((occupant) => ({
      value: `player:${occupant.characterId}`,
      label: occupant.name,
      target: { kind: 'player', characterId: occupant.characterId },
    }))
}

export function CastForm({
  creatures,
  occupants,
  selfCharacterId,
  onCast,
  disabled,
}: CastFormProps) {
  const [spell, setSpell] = useState('')
  const [failed, setFailed] = useState(false)
  // null = 고른 대상이 사라져 사용자가 다시 골라야 하는 상태.
  const [selected, setSelected] = useState<string | null>(SELF_VALUE)

  const options: TargetOption[] = [
    { value: SELF_VALUE, label: '자신', target: { kind: 'self' } },
    ...creatureOptions(creatures),
    ...playerOptions(occupants, selfCharacterId),
  ]
  const targetByValue = new Map(options.map((option) => [option.value, option.target]))
  const selectedTarget = selected === null ? undefined : targetByValue.get(selected)

  // 렌더 중 상태 보정(props 변화에 따른 파생 상태 조정) — 고른 대상이 목록에서 사라졌으면 재선택 상태로 전환한다.
  // 한 번 null이 되면 같은 id가 돌아와도 이 분기를 다시 타지 않으므로 사용자가 고르기 전에는 풀리지 않는다.
  if (selected !== null && selectedTarget === undefined) {
    setSelected(null)
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    if (disabled || spell === '' || selectedTarget === undefined) return
    setFailed(!onCast(spell, selectedTarget))
  }

  return (
    <form className={styles.form} onSubmit={handleSubmit}>
      <label htmlFor="cast-spell" className={styles.lead}>
        주문명
      </label>
      <input
        id="cast-spell"
        className={styles.field}
        value={spell}
        maxLength={COMMAND_TARGET_MAX}
        onChange={(event) => setSpell(event.target.value)}
      />
      <label htmlFor="cast-target">대상</label>
      <select
        id="cast-target"
        className={styles.field}
        value={selected ?? ''}
        onChange={(event) => setSelected(event.target.value)}
      >
        {/* 재선택 상태에서만 보이는 빈 자리 — 사라진 대상 대신 아무것도 고르지 않은 상태를 보인다. */}
        {selected === null && <option value="" disabled hidden />}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {/* 재선택 상태에서는 제출이 막히므로 버튼도 비활성으로 보인다(handleSubmit 가드와 같은 조건). */}
      <button type="submit" disabled={disabled || selected === null}>
        주문
      </button>
      {selected === null && (
        <p role="status" className={styles.guide}>
          {RESELECT_TEXT}
        </p>
      )}
      {failed && (
        <p role="alert" className={styles.error}>
          {SEND_FAILED_TEXT}
        </p>
      )}
    </form>
  )
}
