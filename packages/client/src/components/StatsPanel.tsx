// 캐릭터 스탯을 렌더하는 순수 컴포넌트 — 체력·도력(meter + 현재/최대), 레벨·경험치·돈, 능력치 5개.
// WsClient를 참조하지 않고 prop 주입만으로 동작한다(RoomPanel 관례). 출처는 `character:stats` 스냅샷 하나다.
//
// 체력·도력은 진행률이 아니라 범위 안의 측정값이라 `<meter>`를 쓰고, 색만으로 값을 전하지 않도록 숫자
// 텍스트를 함께 둔다. 최대치가 0이면 meter가 의미 없는 범위가 되므로 그리지 않고 텍스트만 보인다.
// 패널은 라이브 영역이 아니다 — 매 라운드 바뀌는 수치를 스크린 리더가 낭독하면 넘친다(스펙 D7).
import { Fragment } from 'react'

import type { StatsState } from '../transport/wsClient'

/** 아직 `character:stats`를 받지 못한 구간(진입 직후)의 대체 문구. */
const WAITING = '스탯 정보를 기다리는 중…'

/**
 * 능력치 표시 이름 — 원작 점수 화면(`legacy/muhan/src/command4.c:278-280`) 문구.
 * 튜플 순서(strength·dexterity·constitution·intelligence·piety)와 인덱스로 짝짓는다.
 */
const ABILITY_LABELS = ['힘', '민첩', '맷집', '지식', '신앙심'] as const

export interface StatsPanelProps {
  /** 최신 스탯 스냅샷. 진입 직후 첫 `character:stats` 전에는 null이다. */
  stats: StatsState | null
}

interface ResourceRowProps {
  label: string
  current: number
  max: number
}

function ResourceRow({ label, current, max }: ResourceRowProps) {
  return (
    <>
      <dt>{label}</dt>
      <dd>
        {max > 0 && <meter min={0} max={max} value={current} aria-label={label} />}{' '}
        <span>{`${current}/${max}`}</span>
      </dd>
    </>
  )
}

export function StatsPanel({ stats }: StatsPanelProps) {
  return (
    <section aria-label="스탯">
      {stats === null ? (
        <p>{WAITING}</p>
      ) : (
        <>
          <dl aria-label="상태">
            <ResourceRow label="체력" current={stats.hpCurrent} max={stats.hpMax} />
            <ResourceRow label="도력" current={stats.mpCurrent} max={stats.mpMax} />
            <dt>레벨</dt>
            <dd>{stats.level}</dd>
            <dt>경험치</dt>
            <dd>{stats.experience}</dd>
            <dt>돈</dt>
            <dd>{`${stats.gold}냥`}</dd>
          </dl>
          <dl aria-label="능력치">
            {ABILITY_LABELS.map((label, index) => (
              <Fragment key={label}>
                <dt>{label}</dt>
                <dd>{stats.stats[index]}</dd>
              </Fragment>
            ))}
          </dl>
        </>
      )}
    </section>
  )
}
