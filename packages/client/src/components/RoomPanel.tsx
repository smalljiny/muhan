// 현재 방을 렌더하는 순수 컴포넌트 — 출구 버튼·몬스터(공격)·이야기 상대(대화)·사람·사물(주워). WsClient를
// 참조하지 않고 prop 주입만으로 동작한다. 방 이름은 머리글과 인접 지도가, 이름과 설명은 로그의 방 띠가 보인다.
//
// 행 조작 버튼은 이름이 아니라 instanceId로 지목한다 — 같은 이름 몬스터가 여럿이어도 누른 행이 곧 대상이다.
// 라벨은 오라클 동사(`공격`·`대화`·`주워`)를 그대로 쓴다. 사람 행에는 버튼을 두지 않는다(PvP 버튼은 Non-goal).
// 나와 싸우는 몬스터의 행에는 레벨 아래에 `교전 중`을 적는다. 이야기 상대에는 적지 않는다.
// e2e가 행·방을 집을 수 있도록 행 li에 data-instance-id, section에 data-room-id를 노출한다.
//
// guardsTaps가 참이면(터치 배치), 이어 두드리던 손가락이 그 자리로 온 다른 일의 버튼에 떨어진 누름을 버린다.
// 이름이 같은 출구, instanceId가 같은 `공격`이나 `대화`, 모든 `주워`는 같은 일이라 이어 눌러도 보낸다. 종류가 다르면
// 늘 다른 일이다. 키보드로 누른 것과 `지도`는 막지 않고 기억하지도 않는다.
//
// 표시 안전: 서버발 문자열(name·exits[]·exitPlaces[]·occupants[].name·items[].name·creatures[].name)은 전부 React 텍스트
// 노드로만 렌더한다. occupants[].name은 플레이어가 캐릭터 생성 시 정한 사용자 입력이라 신뢰 경계 밖이고,
// 나머지도 1993년 월드 데이터에서 온 문자열이라 같은 규칙을 적용한다(스펙 §3.3).
//
// 본인 제외는 클라 책임이다 — 서버는 방 단위 fan-out 캐시를 유지하려고 수신자와 무관한 같은 페이로드를
// 보내며 occupants에 본인을 포함시킨다(스펙 §4).
import type { MouseEvent, ReactNode } from 'react'

import type { CombatState } from '../transport/combatState'
import type { RoomState } from '../transport/roomState'
import { ExitMap } from './ExitMap'
import { MapButton, type MapButtonProps } from './MapButton'
import { obscuredRoomLines } from './obscuredRoomText'
import panel from './panel.module.css'
import { NO_EXIT } from './roomFallbackText'
import styles from './RoomPanel.module.css'
import { useStrayTapGuard } from './useStrayTapGuard'

export interface RoomPanelProps {
  room: RoomState
  /** 본인 캐릭터 id — 사람 목록에서 제외할 대상. 진입 전(null)이면 아무도 제외하지 않는다. */
  selfCharacterId: string | null
  /** 출구 이름을 가공 없이 그대로 받는다 — world:move.direction은 출구명과 정확히 일치하는 최종 문자열이다. */
  onMove: (direction: string) => void
  /** 몬스터 행 `공격` — 그 행의 instanceId를 가공 없이 넘긴다. */
  onAttack: (instanceId: string) => void
  /** 이야기 상대 행 `대화` — 그 행의 instanceId를 가공 없이 넘긴다. */
  onTalk: (instanceId: string) => void
  /** 사물 행 `주워` — 그 행의 instanceId를 가공 없이 넘긴다. */
  onGetItem: (instanceId: string) => void
  /** `지도` 버튼에 거는 값. */
  mapButton: Omit<MapButtonProps, 'disabled'>
  /** 미연결 시 조작 차단 — 참이면 출구·공격·대화·주워·지도 버튼을 모두 비활성화한다. */
  disabled?: boolean
  /** 누르던 자리로 온 다른 일의 누름을 버릴지. */
  guardsTaps?: boolean
  /** 나와 싸우는 몬스터의 instanceId. 싸움 상태를 모르면 주지 않는다. 방에 없는 id는 무시한다. */
  opponentIds?: CombatState['opponentIds'] | undefined
}

const NO_OPPONENTS: CombatState['opponentIds'] = []

interface TapGuardProps {
  /** 버릴 누름이면 참이다. key가 같으면 같은 일로 본다. */
  isStrayTap: (event: MouseEvent, key: string) => boolean
}

interface RoomSectionProps {
  title: string
  children: ReactNode
}

function RoomSection({ title, children }: RoomSectionProps) {
  return (
    <div className={panel.section}>
      <h2 className={panel.title}>{title}</h2>
      {children}
    </div>
  )
}

interface RowActionProps extends TapGuardProps {
  label: string
  /** 같은 일을 가리는 키. */
  tapKey: string
  onClick: () => void
  disabled: boolean | undefined
}

function RowAction({ label, tapKey, isStrayTap, onClick, disabled }: RowActionProps) {
  return (
    <button
      type="button"
      className={panel.action}
      disabled={disabled}
      onClick={(event) => {
        if (!isStrayTap(event, tapKey)) onClick()
      }}
    >
      {label}
    </button>
  )
}

type CreaturesProps = Pick<RoomPanelProps, 'onAttack' | 'disabled'> &
  Pick<RoomState, 'creatures'> &
  Pick<CombatState, 'opponentIds'> &
  TapGuardProps

function Creatures({ creatures, opponentIds, onAttack, isStrayTap, disabled }: CreaturesProps) {
  if (creatures.length === 0) return null
  return (
    <RoomSection title="몬스터">
      <ul role="list" aria-label="몬스터" className={panel.list}>
        {creatures.map(({ instanceId, name, level }) => (
          <li key={instanceId} className={panel.row} data-instance-id={instanceId}>
            <span className={`${panel.name} ${panel.monster}`}>{name}</span>{' '}
            <span className={`${panel.note} ${styles.level}`}>
              <span>Lv.{level}</span>
              {opponentIds.includes(instanceId) && (
                <>
                  {' '}
                  <span className={styles.engaged}>교전 중</span>
                </>
              )}
            </span>{' '}
            <RowAction
              label="공격"
              tapKey={`attack:${instanceId}`}
              isStrayTap={isStrayTap}
              disabled={disabled}
              onClick={() => onAttack(instanceId)}
            />
          </li>
        ))}
      </ul>
    </RoomSection>
  )
}

type TalkPartnersProps = Pick<RoomPanelProps, 'onTalk' | 'disabled'> &
  TapGuardProps & {
    partners: RoomState['creatures']
  }

/** 해칠 수 없는 몬스터. 싸울 상대가 아니라 레벨을 적지 않고 몬스터 색도 쓰지 않는다. */
function TalkPartners({ partners, onTalk, isStrayTap, disabled }: TalkPartnersProps) {
  if (partners.length === 0) return null
  return (
    <RoomSection title="이야기 상대">
      <ul role="list" aria-label="이야기 상대" className={panel.list}>
        {partners.map(({ instanceId, name }) => (
          <li key={instanceId} className={panel.row} data-instance-id={instanceId}>
            <span className={panel.name}>{name}</span>{' '}
            <RowAction
              label="대화"
              tapKey={`talk:${instanceId}`}
              isStrayTap={isStrayTap}
              disabled={disabled}
              onClick={() => onTalk(instanceId)}
            />
          </li>
        ))}
      </ul>
    </RoomSection>
  )
}

function People({ people }: { people: RoomState['occupants'] }) {
  if (people.length === 0) return null
  return (
    <RoomSection title="사람">
      <ul role="list" aria-label="사람" className={panel.list}>
        {people.map(({ characterId, name }) => (
          <li key={characterId} className={panel.row}>
            <span className={`${panel.name} ${panel.person}`}>{name}</span>
          </li>
        ))}
      </ul>
    </RoomSection>
  )
}

type ItemsProps = Pick<RoomPanelProps, 'onGetItem' | 'disabled'> &
  Pick<RoomState, 'items'> &
  TapGuardProps

function Items({ items, onGetItem, isStrayTap, disabled }: ItemsProps) {
  if (items.length === 0) return null
  return (
    <RoomSection title="사물">
      <ul role="list" aria-label="사물" className={panel.list}>
        {items.map(({ instanceId, name }) => (
          <li key={instanceId} className={panel.row} data-instance-id={instanceId}>
            <span className={panel.name}>{name}</span>{' '}
            <RowAction
              label="주워"
              tapKey="get"
              isStrayTap={isStrayTap}
              disabled={disabled}
              onClick={() => onGetItem(instanceId)}
            />
          </li>
        ))}
      </ul>
    </RoomSection>
  )
}

type HeadProps = Pick<RoomPanelProps, 'room' | 'mapButton' | 'disabled'>

/**
 * 출구의 제목과 `지도` 버튼. 가려진 방에서는 제목 자리에 원문 문구를 둔다. 방이 바뀌거나 가려져도 버튼은 같은 요소라
 * 초점이 남는다.
 */
function Head({ room, mapButton, disabled }: HeadProps) {
  return (
    <div className={styles.head}>
      {room.obscured === undefined ? (
        <h2 className={panel.title}>출구</h2>
      ) : (
        <div>
          {obscuredRoomLines(room.obscured).map((line) => (
            <p key={line} className={styles.obscured}>
              {line}
            </p>
          ))}
        </div>
      )}
      <MapButton {...mapButton} disabled={disabled} className={styles.map} />
    </div>
  )
}

type ExitsProps = Pick<RoomPanelProps, 'room' | 'onMove' | 'disabled'> & TapGuardProps

function Exits({ room, onMove, isStrayTap, disabled }: ExitsProps) {
  if (room.exits.length === 0) return <p className={panel.empty}>{NO_EXIT}</p>
  return (
    <ExitMap
      roomName={room.name}
      exits={room.exits}
      exitPlaces={room.exitPlaces}
      onMove={onMove}
      isStrayTap={(event, direction) => isStrayTap(event, `exit:${direction}`)}
      disabled={disabled}
    />
  )
}

export function RoomPanel({
  room,
  selfCharacterId,
  onMove,
  onAttack,
  onTalk,
  onGetItem,
  mapButton,
  disabled,
  guardsTaps = false,
  opponentIds = NO_OPPONENTS,
}: RoomPanelProps) {
  // 기억이 패널 전체에서 하나라, 출구를 누른 자리로 온 `공격`도 막고 가려진 방을 거쳐도 남는다.
  const isStrayTap = useStrayTapGuard(guardsTaps)
  // 가려진 방(obscured, 스펙 §3.5·D10) — 원문 문구 줄과 `지도`만 그리고 나머지는 건너뛴다.
  // 가려진 동안 presence가 고친 occupants도 그리지 않는다(다음 world:room이 목록을 바꾼다).
  const visible = room.obscured === undefined
  // 필터 결과의 길이로 분기한다 — 원본 occupants 길이로 판정하면 본인만 있던 방에서 빈 목록이 남는다.
  const others = room.occupants.filter((occupant) => occupant.characterId !== selfCharacterId)
  const monsters = room.creatures.filter(({ unkillable }) => !unkillable)
  const talkPartners = room.creatures.filter(({ unkillable }) => unkillable)

  return (
    <section aria-label="방" className={styles.room} data-room-id={room.roomId}>
      <div className={panel.section}>
        <Head room={room} mapButton={mapButton} disabled={disabled} />
        {visible && (
          <Exits room={room} onMove={onMove} isStrayTap={isStrayTap} disabled={disabled} />
        )}
      </div>
      {visible && (
        <>
          <Creatures
            creatures={monsters}
            opponentIds={opponentIds}
            onAttack={onAttack}
            isStrayTap={isStrayTap}
            disabled={disabled}
          />
          <TalkPartners
            partners={talkPartners}
            onTalk={onTalk}
            isStrayTap={isStrayTap}
            disabled={disabled}
          />
          <People people={others} />
          <Items
            items={room.items}
            onGetItem={onGetItem}
            isStrayTap={isStrayTap}
            disabled={disabled}
          />
        </>
      )}
    </section>
  )
}
