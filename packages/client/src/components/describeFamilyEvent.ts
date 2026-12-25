// 패거리 이벤트의 로그 문구를 만드는 순수 함수(family-guild-membership 스펙 §3.7). describeEvent는 위임만 한다.
// 원문은 legacy/muhan/src/command11.c(c11)·command12.c(c12)이고 문구는 shared `FAMILY_TEXT`가 단일 출처다.
// - 여러 줄은 `\n`으로 잇고 줄 끝 공백도 원문대로 둔다 — GameLog가 네 이벤트 행의 공백을 보존한다.
// - 사람이나 패거리가 있는 목록은 표로 그리므로 줄을 남기지 않는다(null). 표의 글은 peopleTable이 만들고, 여기서는
//   비어 있을 때의 머리와 합계만 쓴다. 열 머리의 칸 맞춤 `%-Ns`는 EUC-KR 바이트 폭(legacyPad)이다.
import {
  FAMILY_TEXT,
  type FamilyListingView,
  type FamilyNotice,
  type FamilyResult,
  type ServerEvent,
} from 'shared/protocol'

import { padLegacy } from './legacyPad'

const JOIN_COLUMN_WIDTH = 20
const LIST_COLUMN_WIDTH = 14

function joinLines(...lines: readonly string[]): string {
  return lines.join('\n')
}

/** 빈 가입 목록과 질문 두 줄(c11:537-543). 열 머리는 `%-20s  %-20s`다. */
function describeEmptyJoin(): string {
  const { listHeader, nameColumn, joinBossColumn, joinAskWhich, joinAskName } = FAMILY_TEXT
  const columns = [nameColumn, joinBossColumn].map((text) => padLegacy(text, JOIN_COLUMN_WIDTH))
  return joinLines(listHeader, '', columns.join('  '), '', '', joinAskWhich, joinAskName)
}

function describeComposing(
  event: Extract<ServerEvent, { type: 'family:composing' }>,
): string | null {
  switch (event.step) {
    case 'join':
      return event.families.length > 0 ? null : describeEmptyJoin()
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

/** 빈 모든패거리(c11:858-864). 열 머리는 `%-14s %-14s `다. */
function describeEmptyAll(): string {
  const { listHeader, nameColumn, listBossColumn, listDivider, listTotal } = FAMILY_TEXT
  const columns = [nameColumn, listBossColumn].map((text) => padLegacy(text, LIST_COLUMN_WIDTH))
  return joinLines(listHeader, `${columns.join(' ')} `, listDivider, '', listTotal(0))
}

/** 패거리누구의 머리줄. 소속인지 신청 중인지를 알린다. */
export function familyOnlineHeader({
  family,
  status,
}: Pick<Extract<FamilyListingView, { kind: 'online' }>, 'family' | 'status'>): string {
  return status === 'member'
    ? FAMILY_TEXT.whoMemberHeader(family)
    : FAMILY_TEXT.whoApplicantHeader(family)
}

function describeListing(view: FamilyListingView): string | null {
  switch (view.kind) {
    case 'online':
      if (view.people.length > 0) return null
      return joinLines(familyOnlineHeader(view), '', '', FAMILY_TEXT.whoTotal(0))
    case 'whois':
      return view.status === 'member'
        ? FAMILY_TEXT.whoisMember(view.name, view.family)
        : FAMILY_TEXT.whoisApplicant(view.name, view.family)
    case 'roster':
      if (view.members.length > 0) return null
      return joinLines(FAMILY_TEXT.rosterHeader(view.family), FAMILY_TEXT.rosterTotal(0))
    case 'all':
      return view.families.length > 0 ? null : describeEmptyAll()
  }
}

/** 패거리 이벤트면 표시 문구를, 표로 그리는 목록이면 null을, 그 밖이면 undefined를 돌려준다. */
export function describeFamilyEvent(event: ServerEvent): string | null | undefined {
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
