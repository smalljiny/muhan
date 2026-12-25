// 누구·사용자검색 결과 이벤트 info:result(who·whois)의 로그 한 행 문구를 만드는 순수 함수(info-who-list 스펙 §3.4).
// describeInfoEvent가 action으로 위임한다. 원문은 legacy/muhan/src/command5.c(c5)의 printf다.
//
// - 누구 압축(compact, c5:390-414): 머리줄 `%-14s    [레벨 직업]` 두 번, 구분선 `-`×60, 칸
//   `%-14s%s ` + `[%s%02d ` + ` %-4.4s]  `을 두 칸마다 한 줄로 묶는다.
// - 누구 상세(wide, c5:422-487): 머리줄 `%-13s     레벨  %-4s %-8s %-6s %-32s`, 구분선 `-`×70, 행
//   `%-13s%s ` + `[%s%02d ] ` + `%-4.4s ` + `%-8s ` + 패거리 + 칭호. 패거리는 이름 앞 4바이트를
//   `[%-4.4s] `로, 이름이 없으면 `[중립] `으로 그린다(family-guild-membership 스펙 D18).
// - 꼬리말(c5:486-487): 행 뒤 빈 줄 하나와 `총 %d명의 …` 또는 혼자 문구. 전쟁 중이면
//   다음 줄에 두 패거리를 보인다(c5:489-491).
// - 사용자검색(c5:527-536): 머리줄·구분선 `-`×76·행 한 줄. 칭호와 종족 사이에 나이(`%-4d`)를 두고 네 자리를
//   넘어도 자르지 않는다(play-time-display 스펙 §3.3).
//
// 열 폭은 EUC-KR 바이트(legacyPad)로 세고, `%-4.4s` 자르기는 truncateLegacyBytes가 맡는다. 원본 ANSI 색은
// 재현하지 않는다. 줄 배열을 `\n`으로 이어 한 행으로 만들고(계획 P7), 원본의 줄 끝 공백(`]  `·`%-32s` 채움)은
// 지우지 않는다.
import {
  classLabel,
  displayTitle,
  FAMILY_TEXT,
  raceLabel,
  truncateLegacyBytes,
} from 'shared/protocol'
import type { ServerEvent } from 'shared/protocol'

import { padLegacy } from './legacyPad'

type InfoResultEvent = Extract<ServerEvent, { type: 'info:result' }>
type WhoResult = Extract<InfoResultEvent, { action: 'who' }>
type WhoisResult = Extract<InfoResultEvent, { action: 'whois' }>
type WhoPlayer = WhoResult['players'][number]

const WIDE_RULE_WIDTH = 70
const COMPACT_RULE_WIDTH = 60
const WHOIS_RULE_WIDTH = 76
const COMPACT_CELLS_PER_LINE = 2
const MARK = '(*)'
const NO_MARK = '   '

// `%02d`
function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

// `%-N.Ns`
function fixedWidth(text: string, width: number): string {
  return padLegacy(truncateLegacyBytes(text, width), width)
}

// 레벨 100 미만이면 앞에 공백 하나(`%s%02d`, c5:405·445)
function levelField(level: number): string {
  return `${level >= 100 ? '' : ' '}${pad2(level)}`
}

function familyField({ familyName }: WhoPlayer): string {
  return familyName === null ? '[중립]' : `[${fixedWidth(familyName, 4)}]`
}

function markField(player: WhoPlayer): string {
  return player.marked ? MARK : NO_MARK
}

function wideRow(player: WhoPlayer): string {
  return (
    `${padLegacy(player.name, 13)}${markField(player)} ` +
    `[${levelField(player.level)} ] ` +
    `${fixedWidth(classLabel(player.class), 4)} ` +
    `${padLegacy(raceLabel(player.race), 8)} ` +
    `${familyField(player)} ` +
    displayTitle(player.title, player.class, player.level, true)
  )
}

function compactCell(player: WhoPlayer): string {
  return (
    `${padLegacy(player.name, 14)}${markField(player)} ` +
    `[${levelField(player.level)} ` +
    ` ${fixedWidth(classLabel(player.class), 4)}]  `
  )
}

function compactRows(players: readonly WhoPlayer[]): string[] {
  const rows: string[] = []
  for (let i = 0; i < players.length; i += COMPACT_CELLS_PER_LINE) {
    rows.push(
      players
        .slice(i, i + COMPACT_CELLS_PER_LINE)
        .map(compactCell)
        .join(''),
    )
  }
  return rows
}

function footer(total: number): string {
  return total === 1
    ? '당신 혼자서 외로이 무한대전을 이용하고 있습니다.'
    : `총 ${total}명의 사용자가 무한대전을 이용하고 있습니다.`
}

/** 누구 결과 한 행 — 머리줄·구분선·행·빈 줄·꼬리말, 전쟁 중이면 전쟁 줄. */
export function describeWho(event: WhoResult): string {
  const { players, war } = event
  const head =
    event.layout === 'compact'
      ? [
          `${padLegacy('사용자', 14)}    [레벨 직업]  ${padLegacy('사용자', 14)}    [레벨 직업]`,
          '-'.repeat(COMPACT_RULE_WIDTH),
        ]
      : [
          `${padLegacy('사용자', 13)}     레벨  ${padLegacy('직업', 4)} ${padLegacy('종족', 8)} ` +
            `${padLegacy('패거리', 6)} ${padLegacy('칭호', 32)}`,
          '-'.repeat(WIDE_RULE_WIDTH),
        ]
  const rows = event.layout === 'compact' ? compactRows(players) : players.map(wideRow)
  const warLine = war === undefined ? [] : [FAMILY_TEXT.whoWar(war.first, war.second)]
  return [...head, ...rows, '', footer(players.length), ...warLine].join('\n')
}

/** 사용자검색 결과 한 행 — 머리줄·구분선·행. */
export function describeWhois(event: WhoisResult): string {
  const header =
    `${padLegacy('사용자', 18)}  ${padLegacy('성별', 4)} [레벨] ${padLegacy('직업', 4)} ` +
    `${padLegacy('칭호', 20)}  ${padLegacy('나이', 4)}  ${padLegacy('종족', 10)}`
  const row =
    `${padLegacy(event.name, 18)}  ${padLegacy(event.gender === 'male' ? ' 남' : ' 여', 4)} ` +
    `[ ${pad2(event.level)} ] ${fixedWidth(classLabel(event.class), 4)} ` +
    `${padLegacy(displayTitle(event.title, event.class, event.level, false), 20)}  ` +
    `${padLegacy(String(event.age), 4)}  ${padLegacy(raceLabel(event.race), 10)}`
  return [header, '-'.repeat(WHOIS_RULE_WIDTH), row].join('\n')
}
