// 캐릭터 스탯을 렌더하는 순수 컴포넌트 — 이름, 레벨, 직업과 칭호, 체력·도력(20칸 막대 + 현재/최대), 경험치·돈, 능력치 5개.
// WsClient를 참조하지 않고 prop 주입만으로 동작한다(RoomPanel 관례). 출처는 `character:stats` 스냅샷 하나다.
//
// 맨 위 제목이 이름이고 그 아래에 레벨과 직업, 칭호가 온다. 고른 칭호가 없으면 직업과 레벨의 칭호를 그린다.
// 체력·도력은 진행률이 아니라 범위 안의 측정값이라 `<meter>`를 쓰고, 색만으로 값을 전하지 않도록 숫자
// 텍스트를 함께 둔다. 최대치가 0이면 meter가 의미 없는 범위가 되므로 그리지 않고 텍스트만 보인다.
// 패널은 라이브 영역이 아니다 — 매 라운드 바뀌는 수치를 스크린 리더가 낭독하면 넘친다(스펙 D7).
import { classLabel, displayTitle } from 'shared/protocol'

import type { StatsState } from '../transport/wsClient'
import { HEALTH_TIER_COLOR, healthTierOf } from './healthTier'
import { Meter20 } from './Meter20'
import styles from './StatsPanel.module.css'

/** 아직 `character:stats`를 받지 못한 구간(진입 직후)의 대체 문구. */
const WAITING = '스탯 정보를 기다리는 중…'

/**
 * 능력치 표시 이름 — 원작 점수 화면(`legacy/muhan/src/command4.c:278-280`) 문구.
 * 튜플 순서(strength·dexterity·constitution·intelligence·piety)와 인덱스로 짝짓는다.
 */
export const ABILITY_LABELS = ['힘', '민첩', '맷집', '지식', '신앙심'] as const

export interface StatsPanelProps {
  /** 최신 스탯 스냅샷. 진입 직후 첫 `character:stats` 전에는 null이다. */
  stats: StatsState | null
}

/** 천 단위 쉼표. 브라우저 언어와 무관하게 같은 모양으로 쓴다. */
const NUMBER = new Intl.NumberFormat('ko-KR')

interface ResourceRowProps {
  label: string
  current: number
  max: number
  color: string
}

function ResourceRow({ label, current, max, color }: ResourceRowProps) {
  return (
    <div className={styles.resource}>
      <dt>{label}</dt>
      <dd>
        <span>{`${current}/${max}`}</span>
        {max > 0 && <Meter20 label={label} current={current} max={max} color={color} />}
      </dd>
    </div>
  )
}

/** 직업과 칭호. 칭호는 35바이트에서 자르고, 비었거나 직업과 같으면 적지 않는다. */
function classWithTitle({ class: classCode, level, title }: StatsState): string {
  const label = classLabel(classCode)
  const shown = displayTitle(title, classCode, level, true).trim()
  return shown === '' || shown === label ? label : `${label} · ${shown}`
}

function StatsBody({ stats }: { stats: StatsState }) {
  const { hpCurrent, hpMax, mpCurrent, mpMax } = stats
  const hpColor = HEALTH_TIER_COLOR[healthTierOf(hpCurrent, hpMax)]
  return (
    <>
      <div>
        <h2 className={styles.name}>{stats.name}</h2>
        <p className={styles.rank}>
          <span className={styles.level}>{`레벨 ${stats.level}`}</span>{' '}
          <span className={styles.classTitle}>{classWithTitle(stats)}</span>
        </p>
      </div>
      <dl aria-label="상태" className={styles.status}>
        <ResourceRow label="체력" current={hpCurrent} max={hpMax} color={hpColor} />
        <ResourceRow label="도력" current={mpCurrent} max={mpMax} color="var(--color-magic)" />
        <div className={styles.pair}>
          <dt>경험치</dt>
          <dd>{NUMBER.format(stats.experience)}</dd>
        </div>
        <div className={styles.pair}>
          <dt>돈</dt>
          <dd className={styles.gold}>{`${NUMBER.format(stats.gold)}냥`}</dd>
        </div>
      </dl>
      <dl aria-label="능력치" className={styles.abilities}>
        {ABILITY_LABELS.map((label, index) => (
          <div key={label} className={styles.ability}>
            <dt>{label}</dt>
            <dd>{stats.stats[index]}</dd>
          </div>
        ))}
      </dl>
    </>
  )
}

export function StatsPanel({ stats }: StatsPanelProps) {
  return (
    <section aria-label="스탯" className={styles.stats}>
      {stats === null ? <p className={styles.waiting}>{WAITING}</p> : <StatsBody stats={stats} />}
    </section>
  )
}
