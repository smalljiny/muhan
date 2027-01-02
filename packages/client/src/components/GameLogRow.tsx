// 로그 한 줄 — 분류 이름과 문장. 문장은 받은 text나 describeEvent를 따르고, 없으면 줄을 그리지 않는다.
// - 줄은 메모한다. 새 이벤트가 덧붙어도 이미 그린 줄의 문장을 다시 계산하지 않는다.
// - 색은 분류(tone)의 클래스로 정한다. 체력 막대 줄(info:result status)만 예외로, 서버가 준 단계의 체력 색을
//   <li>의 인라인 글자색으로 건다. 원본(creature.c:910-940)은 막대 안만 칠하지만 문장 전체에 건다.
//   `hp-bar-<tier>` 클래스는 테스트가 단계를 확인하는 훅이라 모양을 정하지 않는다.
// - 이벤트 타입은 화면에 쓰지 않고 data-event-type에만 둔다. combat:attacked 줄에는 문장에 없는 대상의
//   instanceId를 data-target-instance-id로 단다.
// - chat:said의 문장은 ChatSaidLine으로 화자 이름을 본문과 다른 요소로 그린다. 본문의 머리말 흉내가 화자로
//   보이지 않게 한다.
// - 내 공격이 맞은 줄은 문장 뒤에 빈칸 하나를 두고 대상의 체력 막대(HealthBar)를 붙인다. 상태 줄은 줄 전체를
//   칠하지만 이 막대는 `=`만 칠한다. 줄의 색이 분류를 알리기 때문이다.
import { memo } from 'react'
import type { HpBarTier, ServerEvent } from 'shared/protocol'

import { ChatSaidLine } from './ChatSaidLine'
import { describeEvent } from './describeEvent'
import styles from './GameLog.module.css'
import { HealthBar } from './HealthBar'
import { HEALTH_TIER_COLOR } from './healthTier'
import { isEmphasized, logCategoryOf } from './logCategory'
import { targetHealthOf } from './targetHealth'

export interface GameLogRowProps {
  event: ServerEvent
  selfCharacterId: string | null
  /** 이벤트만으로는 알 수 없는 문장. 있으면 describeEvent의 문장 대신 쓴다. */
  text?: string
}

// 렌더마다 새 객체를 만들지 않게 모듈 상수로 둔다.
const PRESERVE_WHITESPACE = { whiteSpace: 'pre-wrap' } as const
// 개행·정렬 공백을 보존하는 줄의 이벤트 타입. 다른 줄은 공백을 접고, 줄이 바뀌면 이어진 줄을 들인다.
// 체력 막대가 있는 줄만 공백은 접되 들이지 않는다.
const MULTILINE_EVENT_TYPES: ReadonlySet<ServerEvent['type']> = new Set([
  'alias:table',
  'merchant:list',
  'info:result',
  'bank:result',
  'bank:list',
  'memo:delivered',
  // 가려진 방(obscured)의 실명·어둠 두 줄(describeEvent).
  'world:room',
  'finger:result',
  // 접속자 표(describeAdminEvent). 계정 제한의 결과는 한 줄이라 보존할 것이 없다.
  'admin:result',
  'vote:composing',
  // 여러 줄인 거부 문구(패거리 탈퇴 등).
  'error',
  // 대장을 바꾼 두 줄(describeGroupEvent).
  'group:followed',
  // 패거리 대화·결과·통지·목록의 여러 줄과 정렬 공백(describeFamilyEvent).
  'family:composing',
  'family:result',
  'family:listing',
  'family:notice',
  'family:newsShown',
  // 초대 명단은 한 줄에 한 명이다(describeHouseEvent).
  'house:inviteList',
  // 칭호·묘사 확인 줄 — 원본이 쓴 공백을 그대로 찍는다(alias.c:344·command12.c:496).
  'character:title',
  'character:described',
])
// 전 서버 공지는 한 줄이라 공백을 접는다. 패전 공지만 두 줄이다(describeSocialEvent).
function isMultiline(event: ServerEvent): boolean {
  if (event.type === 'chat:notice') return event.notice.kind === 'warLost'
  return MULTILINE_EVENT_TYPES.has(event.type)
}

// 단계별 인라인 style도 렌더마다 새로 만들지 않게 미리 만든다.
const HP_BAR_TIER_STYLE: Readonly<Record<HpBarTier, { readonly color: string }>> = {
  cyan: { color: HEALTH_TIER_COLOR.cyan },
  green: { color: HEALTH_TIER_COLOR.green },
  yellow: { color: HEALTH_TIER_COLOR.yellow },
  magenta: { color: HEALTH_TIER_COLOR.magenta },
  red: { color: HEALTH_TIER_COLOR.red },
}

// 체력 막대 줄의 색 단계. 그 밖의 줄은 undefined다.
function hpBarTierOf(event: ServerEvent): HpBarTier | undefined {
  return event.type === 'info:result' && event.action === 'status' ? event.tier : undefined
}

export const GameLogRow = memo(function GameLogRow({
  event,
  selfCharacterId,
  text: givenText,
}: GameLogRowProps) {
  const text = givenText ?? describeEvent(event, selfCharacterId)
  if (text === null) return null
  const category = logCategoryOf(event, selfCharacterId)
  const tier = hpBarTierOf(event)
  const rowClass = `${styles.row} ${styles[category.tone]}`
  const multiline = isMultiline(event)
  const targetHealth = targetHealthOf(event)
  // 여러 줄 문장과 막대가 있는 줄은 이어진 줄을 들이지 않는다.
  const flush = multiline || targetHealth !== null
  const textClass = flush ? `${styles.text} ${styles.flush}` : styles.text
  return (
    <li
      className={tier === undefined ? rowClass : `${rowClass} hp-bar-${tier}`}
      style={tier === undefined ? undefined : HP_BAR_TIER_STYLE[tier]}
      data-event-type={event.type}
      data-target-instance-id={
        event.type === 'combat:attacked' ? event.targetInstanceId : undefined
      }
    >
      <span className={styles.label}>{category.label}</span>{' '}
      <code
        className={isEmphasized(event, category) ? `${textClass} ${styles.strong}` : textClass}
        style={multiline ? PRESERVE_WHITESPACE : undefined}
      >
        {event.type === 'chat:said' ? <ChatSaidLine event={event} /> : text}
        {targetHealth !== null && (
          <>
            {' '}
            <HealthBar bar={targetHealth} />
          </>
        )}
      </code>
    </li>
  )
})
