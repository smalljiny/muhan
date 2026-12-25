// 향상 성공 이벤트의 로그 한 행 문구(stat-upgrade-purchase 스펙 §3.7). describeEvent는 위임만 한다.
// 원문은 command11.c:1104이고 문구는 shared `STAT_UPGRADE_TEXT`가 단일 출처다.
import { STAT_UPGRADE_TEXT, type ServerEvent } from 'shared/protocol'

/** 향상 이벤트면 표시 문구를, 아니면 undefined를 돌려준다. */
export function describeStatUpgradeEvent(event: ServerEvent): string | undefined {
  return event.type === 'progress:statUpgraded' ? STAT_UPGRADE_TEXT.congrats : undefined
}
