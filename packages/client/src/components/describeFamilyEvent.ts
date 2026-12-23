// 패거리 이벤트의 로그 문구를 만드는 순수 함수(family-guild-membership 스펙 §3.7). describeEvent는 위임만 한다.
// 원문은 legacy/muhan/src/command11.c(c11)·command12.c(c12)이고 문구는 shared `FAMILY_TEXT`가 단일 출처다.
// - 여러 줄은 `\n`으로 잇고 줄 끝 공백도 원문대로 둔다 — GameLog가 네 이벤트 행의 공백을 보존한다.
// - 칸 맞춤 `%-Ns`는 EUC-KR 바이트 폭(legacyPad)이고 넘쳐도 자르지 않는다. 직업 `%-4.4s`만 자른다.
import {
  classLabel,
  FAMILY_DISSOLVED_BOSS,
  FAMILY_TEXT,
  type FamilyJoinEntry,
  type FamilyListingView,
  type FamilyNotice,
  type FamilyResult,
  type ServerEvent,
  truncateLegacyBytes,
} from 'shared/protocol'

import { padLegacy } from './legacyPad'

type ListingOf<K extends FamilyListingView['kind']> = Extract<FamilyListingView, { kind: K }>

const JOIN_COLUMN_WIDTH = 20
const LIST_COLUMN_WIDTH = 14
const ONLINE_NAME_WIDTH = 14
const ROSTER_NAME_WIDTH = 15
const CLASS_WIDTH = 4
const NAMES_PER_LINE = 3

function joinLines(...lines: readonly string[]): string {
  return lines.join('\n')
}

/** 이름 칸을 세 개씩 한 줄로 묶는다(c11:838-839, c12:330). */
function nameRows(cells: readonly string[]): string[] {
  const rowCount = Math.ceil(cells.length / NAMES_PER_LINE)
  return Array.from({ length: rowCount }, (_, row) =>
    cells.slice(row * NAMES_PER_LINE, (row + 1) * NAMES_PER_LINE).join(''),
  )
}

/** 가입 목록 한 줄 `%-20s  %-20s`(c11:538·540). */
function joinRow(name: string, boss: string): string {
  return `${padLegacy(name, JOIN_COLUMN_WIDTH)}  ${padLegacy(boss, JOIN_COLUMN_WIDTH)}`
}

/** 모든패거리 한 줄 `%-14s %-14s `(c11:859·862). */
function listRow(name: string, boss: string): string {
  return `${padLegacy(name, LIST_COLUMN_WIDTH)} ${padLegacy(boss, LIST_COLUMN_WIDTH)} `
}

/** 가입할 패거리 목록과 질문 두 줄(c11:537-543). */
function describeJoin(families: readonly FamilyJoinEntry[]): string {
  return joinLines(
    FAMILY_TEXT.listHeader,
    '',
    joinRow(FAMILY_TEXT.nameColumn, FAMILY_TEXT.joinBossColumn),
    '',
    ...families.map(({ name, boss }) => joinRow(name, boss ?? FAMILY_DISSOLVED_BOSS)),
    '',
    FAMILY_TEXT.joinAskWhich,
    FAMILY_TEXT.joinAskName,
  )
}

function describeComposing(event: Extract<ServerEvent, { type: 'family:composing' }>): string {
  switch (event.step) {
    case 'join':
      return describeJoin(event.families)
    case 'leave':
      return FAMILY_TEXT.leaveConfirm
    case 'news':
      return FAMILY_TEXT.newsAsk
  }
}

function describeResult(result: FamilyResult): string {
  switch (result.kind) {
    case 'applied':
      return joinLines(FAMILY_TEXT.applied, FAMILY_TEXT.appliedWait)
    case 'applicationCancelled':
      return FAMILY_TEXT.applicationCancelled
    case 'approved':
      return joinLines(FAMILY_TEXT.approved(result.name), FAMILY_TEXT.approvedGift(result.name))
    case 'left':
      return joinLines(FAMILY_TEXT.left, FAMILY_TEXT.goldNow(result.gold))
    case 'expelled':
      return FAMILY_TEXT.expelledMember(result.name)
    case 'newsWritten':
      return FAMILY_TEXT.newsWritten
    case 'newsDeleted':
      return FAMILY_TEXT.newsDeleted
  }
}

function describeNotice(notice: FamilyNotice): string {
  switch (notice.kind) {
    case 'applicationReceived':
      return FAMILY_TEXT.applicationReceived(notice.name)
    case 'joinApproved':
      return joinLines(FAMILY_TEXT.joinApproved, FAMILY_TEXT.goldNow(notice.gold))
    case 'expelled':
      return FAMILY_TEXT.expelled
  }
}

/** 접속 중인 패거리원과 신청자(c11:818-843). */
function describeOnline({ family, status, people }: ListingOf<'online'>): string {
  const header =
    status === 'member'
      ? FAMILY_TEXT.whoMemberHeader(family)
      : FAMILY_TEXT.whoApplicantHeader(family)
  const cells = people.map(({ name, applicant }) => {
    const prefix = applicant ? FAMILY_TEXT.whoApplicantPrefix : FAMILY_TEXT.whoMemberPrefix
    return prefix + padLegacy(name, ONLINE_NAME_WIDTH)
  })
  return joinLines(header, '', ...nameRows(cells), '', FAMILY_TEXT.whoTotal(people.length))
}

/** 오프라인을 포함한 명부 `[%-4.4s]  %-15s  `(c12:326-333). */
function describeRoster({ family, members }: ListingOf<'roster'>): string {
  const cells = members.map((member) => {
    const label = padLegacy(truncateLegacyBytes(classLabel(member.class), CLASS_WIDTH), CLASS_WIDTH)
    return `[${label}]  ${padLegacy(member.name, ROSTER_NAME_WIDTH)}  `
  })
  return joinLines(
    FAMILY_TEXT.rosterHeader(family),
    ...nameRows(cells),
    FAMILY_TEXT.rosterTotal(members.length),
  )
}

/** 해체한 패거리를 포함한 전체 목록(c11:858-864). */
function describeAll({ families }: ListingOf<'all'>): string {
  return joinLines(
    FAMILY_TEXT.listHeader,
    listRow(FAMILY_TEXT.nameColumn, FAMILY_TEXT.listBossColumn),
    FAMILY_TEXT.listDivider,
    ...families.map(({ name, boss }) => listRow(name, boss ?? FAMILY_DISSOLVED_BOSS)),
    '',
    FAMILY_TEXT.listTotal(families.length),
  )
}

function describeListing(view: FamilyListingView): string {
  switch (view.kind) {
    case 'online':
      return describeOnline(view)
    case 'whois':
      return view.status === 'member'
        ? FAMILY_TEXT.whoisMember(view.name, view.family)
        : FAMILY_TEXT.whoisApplicant(view.name, view.family)
    case 'roster':
      return describeRoster(view)
    case 'all':
      return describeAll(view)
  }
}

/** 패거리 이벤트면 표시 문구를, 아니면 undefined를 돌려준다. */
export function describeFamilyEvent(event: ServerEvent): string | undefined {
  switch (event.type) {
    case 'family:composing':
      return describeComposing(event)
    case 'family:result':
      return describeResult(event.result)
    case 'family:notice':
      return describeNotice(event.notice)
    case 'family:listing':
      return describeListing(event.view)
    case 'family:said':
      return FAMILY_TEXT.said(event.speakerName, event.text)
    case 'family:newsShown':
      return joinLines(FAMILY_TEXT.newsHeader, '', ...event.lines)
    default:
      return undefined
  }
}
