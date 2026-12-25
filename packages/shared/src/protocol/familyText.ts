import { z } from 'zod'
import { legacyByteWidth } from '../naming/legacyByteWidth.js'
import { containsForbiddenNameChars } from './chatText.js'

/** 패거리 번호 범위. 0은 원본에서 무소속이라 쓰지 않는다(D6). */
export const FAMILY_ID_MIN = 1
export const FAMILY_ID_MAX = 15

/** 패거리 이름의 EUC-KR 바이트 상한 — 원본 15바이트 배열에서 끝 NUL을 뺀 값(`global.c:74-76`). */
export const FAMILY_NAME_MAX_BYTES = 14

/** 해체된 패거리의 두목 칸 표시(`command11.c:548`). */
export const FAMILY_DISSOLVED_BOSS = '*해체*'

/** 가입보조금 표 값 1의 냥 금액(`command11.c:629`). */
export const FAMILY_SUBSIDY_UNIT = 10_000

/** 탈퇴비 = 가입보조금 × 이 값(`command11.c:709`). */
export const FAMILY_LEAVE_FEE_MULTIPLIER = 2

/** 가입보조금 표 값 상한 — 운영 입력 실수 방지용이며 원본에는 없다(D8). */
export const FAMILY_SUBSIDY_UNITS_MAX = 10_000

/** 패거리공지 한 줄의 원본 바이트 폭 상한(`post.c:380` strncpy 79). */
export const FAMILY_NEWS_LINE_MAX_BYTES = 79

/** 한 번에 덧붙이는 공지 줄 수 상한 — 원본에는 없다(family-talk-news 스펙 D6). */
export const FAMILY_NEWS_WRITE_MAX_LINES = 40

/** 패거리 하나의 공지 전체 줄 수 상한 — 원본에는 없다(family-talk-news 스펙 D6). */
export const FAMILY_NEWS_MAX_LINES = 100

/**
 * 저장된 패거리 이름. 원본이 `%s`로 읽어 공백을 담을 수 없고, 해체 표시와 같은 이름은 쓰지 않는다.
 * 금지 문자는 보지 않는다 — 금지 집합이 넓어지기 전에 저장된 이름도 읽어야 한다.
 */
export const storedFamilyNameSchema = z
  .string()
  .min(1)
  .refine((name) => legacyByteWidth(name) <= FAMILY_NAME_MAX_BYTES, {
    message: `패거리 이름은 ${FAMILY_NAME_MAX_BYTES}바이트 이하여야 한다`,
  })
  .refine((name) => !/\s/u.test(name), { message: '패거리 이름에 공백을 쓸 수 없다' })
  .refine((name) => name !== FAMILY_DISSOLVED_BOSS, {
    message: '해체 표시는 패거리 이름으로 쓸 수 없다',
  })

/** 새로 저장하거나 주고받는 패거리 이름 — 저장된 이름의 규칙에 금지 문자 검사를 더한다. */
export const familyNameSchema = storedFamilyNameSchema.refine(
  (name) => !containsForbiddenNameChars(name),
  { message: '패거리 이름에 금지 문자를 쓸 수 없다' },
)

/**
 * 패거리 원문 문구(family-guild-membership 스펙 §1.1.2~§1.1.6, iconv -f euc-kr). 앞뒤 줄바꿈만 버리고
 * 띄어쓰기와 끝 공백은 원문 그대로 둔다. 줄바꿈과 `%-20s` 같은 칸 맞춤은 표시하는 쪽이 한다.
 *
 * 거부 문구는 서버가, 결과·통지 문구는 클라이언트가 이 표에서 가져온다(단일 출처).
 * 인자 이름: `n`은 캐릭터 이름, `f`는 패거리 이름이다.
 */
export const FAMILY_TEXT = {
  // command11.c:506 (J1)
  joinAlreadyMember: '당신은 이미 패거리에 가입이 되어있습니다.',
  // command11.c:512 (J2)
  joinAlreadyApplied: '당신은 이미 가입신청을 해두고 있습니다.',
  // command11.c:537 (J3), :858 (F1) 같은 문구
  listHeader: '다음과 같은 패거리가 있습니다.',
  // command11.c:538 (J3), :859 (F1) 같은 열 머리
  nameColumn: '패거리이름',
  // command11.c:538 (J3) — 모든패거리의 `두목이름`과 띄어쓰기가 다르다
  joinBossColumn: '두목 이름',
  // command11.c:542 (J3)
  joinAskWhich: '당신은 어떤 패거리에 가입을 원하십니까? ',
  // command11.c:543 (J3)
  joinAskName: '패거리의 이름을 입력해 주십시요.  ',
  // command11.c:549 (J4)
  joinDissolved: '해체된 패거리입니다.',
  // command11.c:555 (J5)
  joinBossOffline: (n: string) => `패거리의 두목인 ${n}님이 현재 이용중이 아닙니다.`,
  // command11.c:560 (J6)
  joinConfirm: (f: string) => `${f}에 가입을 하시겠습니까? (예/아니오) `,
  // command11.c:564 (J7)
  joinNoSuchFamily: '잘못된 선택입니다.',
  // command11.c:569 (J8)
  joinDeclined: '가입 신청을 취소합니다.',
  // command11.c:576 (J9, 두목)
  applicationReceived: (n: string) => `>>> ${n}님이 당신의 패거리에 가입하기를 원합니다.`,
  // command11.c:578 (J9, 본인 첫 줄)
  applied: '가입 신청을 하였습니다. ',
  // command11.c:579 (J9, 본인 둘째 줄)
  appliedWait: '패거리 두목의 허가를 기다리십시요.',

  // command11.c:603 (A1)
  approveNotBoss: '패거리의 두목만이 가능합니다.',
  // command11.c:607 (A2)
  approveNoTarget: '누구의 가입을 허가 하시겠습니까?',
  // command11.c:617 (A3), :798 (W2) 같은 문구
  targetNotOnline: '현재 이용중이 아닙니다.',
  // command11.c:623 (A4)
  approveNotApplicant: '당신의 패거리에 가입신청을 한 사람이 아닙니다.',
  // command11.c:630 (A5)
  approveShortOfGold: '당신의 자금사정으로는 패거리원을 받을수 없습니다.',
  // 원문 아님(포트 문구, family-membership-hardening 스펙 D7) — 받는 쪽 소지금의 저장 상한
  approveTargetGoldFull: '그 사람은 더 이상 돈을 받을 수 없습니다.',
  // command11.c:640 (A6, 두목 첫 줄)
  approved: (n: string) => `${n}님의 패거리 가입을 허가하였습니다.`,
  // command11.c:641 (A6, 두목 둘째 줄)
  approvedGift: (n: string) => `${n}님에게 가입축하금을 지급하였습니다.`,
  // command11.c:642 (A6, 전체)
  joinedNotice: (n: string, f: string) => `### ${n}님이 ${f}에 가입을 하였습니다.`,
  // command11.c:644 (A6, 대상 첫 줄)
  joinApproved: '당신은 당신의 패거리로부터 가입축하금을 받았습니다.',
  // command11.c:645 (A6, 대상 둘째 줄), :719 (L7 본인 둘째 줄) 같은 문구
  goldNow: (gold: number) => `당신은 이제 ${gold}냥을 갖고 있습니다.`,

  // command11.c:681 (L1)
  leaveBossCannot: '패거리의 두목은 탈퇴를 할수 없습니다.',
  // command11.c:686 (L2)
  applicationCancelled: '패거리 가입신청을 취소합니다.',
  // command11.c:693 (L3)
  leaveNotMember: '당신은 어떤 패거리에도 가입이 되어 있지 않습니다.',
  // command11.c:700 (L4)
  leaveConfirm: '당신은 지금 현재의 패거리를 탈퇴하실 생각입니까? (예/아니오) ',
  // command11.c:704 (L5), :711 (L6 둘째 줄) 같은 문구
  leaveDeclined: '패거리를 탈퇴하지 않았습니다.',
  // command11.c:710 (L6 첫 줄)
  leaveShortOfGold: '당신이 가진 돈으로는 패거리탈퇴비를 낼수 없습니다.',
  // command11.c:715 (L7, 본인 첫 줄)
  left: '당신은 패거리에서 탈퇴를 하였습니다.',
  // command11.c:716 (L7, 전체)
  leftNotice: (n: string, f: string) => `### ${n}님이 ${f}에서 탈퇴를 하였습니다.`,

  // command12.c:170 (X1)
  expelNotBoss: '패거리의 두목만이 사용가능한 명령입니다.',
  // command12.c:174 (X2)
  expelNoTarget: '누구를 패거리에서 쫓아내시려고요?',
  // command12.c:180 (X3)
  expelSelf: '자기 자신을 추방하려고요?',
  // command12.c:185 (X4, :190 같은 문구)
  expelNoSuchUser: '그런 사용자는 없습니다.',
  // command12.c:204 (X5, :210), :226 (X6, :231) 같은 문구
  expelNotMember: '그 사람은 당신의 패거리원이 아닙니다.',
  // command12.c:197 (X5), :221 (X6) 두목 — 같은 문구
  expelledMember: (n: string) => `${n}님을 패거리에서 추방하였습니다.`,
  // command12.c:222 (X6, 대상)
  expelled: '당신은 패거리에서 추방되었습니다.',

  // command11.c:789 (W1)
  whoBlind: '당신은 눈이 멀어 있습니다!',
  // command11.c:802 (W2)
  whoisNone: (n: string) => `${n}님은 어떤 패거리에도 소속되어 있지 않습니다.`,
  // command11.c:807 (W2)
  whoisApplicant: (n: string, f: string) => `${n}님은 [${f}] 패거리에 가입을 신청중입니다.`,
  // command11.c:810 (W2)
  whoisMember: (n: string, f: string) => `${n}님은 [${f}] 패거리에 속해있습니다.`,
  // command11.c:815 (W3)
  whoNone: '당신은 어떤 패거리에도 소속되어 있지 않습니다.',
  // command11.c:820 (W4) — 뒤에 빈 줄이 온다
  whoApplicantHeader: (f: string) => `당신은 [${f}] 패거리에 가입을 신청중입니다.`,
  // command11.c:823 (W4) — 뒤에 빈 줄이 온다
  whoMemberHeader: (f: string) => `당신은 [${f}] 패거리에 소속되어 있습니다.`,
  // command11.c:843 (W5)
  whoTotal: (count: number) => `총 ${count}명의 패거리원들이 이용중입니다.`,

  // command12.c:312 (M1)
  rosterNotMember: '당신은 패거리에 가입되어 있지 않습니다.',
  // command12.c:326 (M2)
  rosterHeader: (f: string) => `당신은 [${f}] 패거리에 가입되어 있습니다.`,
  // command12.c:333 (M2)
  rosterTotal: (count: number) => `총 ${count}명의 사람들이 가입되어 있습니다.`,

  // command11.c:859 (F1)
  listBossColumn: '두목이름',
  // command11.c:860 (F1)
  listDivider: '--------------------------------------------',
  // command11.c:864 (F1) — 해체한 패거리도 센다
  listTotal: (count: number) => `총 ${count} 개의 패거리가 활동중에 있습니다.`,

  // command5.c:476 (WH) — 누구 목록 패거리 열. 원문의 끝 공백은 열 구분이라 표시하는 쪽이 넣는다
  neutralTag: '[중립]',

  // 원문 아님(포트 문구, C1) — 패거리 레인이 가득 찼을 때
  busy: '패거리 일을 보고 있습니다. 잠시 후 다시 하세요.',

  // command11.c:744 (패거리말 W1)
  sayNotMember: '당신은 패거리에 속해있지 않습니다.',
  // command11.c:748 (W2)
  saySilenced: '입이 막혀 말이 나오질 않습니다.',
  // command11.c:756 (W3)
  sayEmpty: '패거리원들에게 무슨 말을 하시려고요?',
  // command11.c:764 (W4) — `t`는 본문이다
  said: (n: string, t: string) => `${n}>>> ${t}`,

  // post.c:316 (패거리공지 N2)
  newsAsk: '패거리 공지:',
  // post.c:316 (N2), :388 (N9) 같은 문구
  newsLinePrompt: '->',
  // post.c:326 (N3)
  newsNotBoss: '삭제는 두목만 가능합니다.',
  // post.c:330 (N4)
  newsDeleted: '공지 내용을 지웠습니다.',
  // post.c:334 (N5)
  newsBadOption: '잘못된 옵션입니다.',
  // post.c:343 (N7)
  newsNone: '패거리의 공지사항이 없습니다.',
  // post.c:364 (N8)
  newsWritten: '공지를 남겼습니다.',
  // post.c:371 — 뒤에 빈 줄이 온다. 저장하지 않고 표시할 때 그린다
  newsHeader: '                      === 패거리 공지 ===',
  // 원문 아님(포트 문구, D6) — 전체 줄 수 상한
  newsFull: '패거리 공지가 가득 찼습니다. 두목이 지워야 더 쓸 수 있습니다.',
  // 원문 아님(포트 문구, D6) — 한 번에 쓰는 줄 수 상한
  newsTooLong: '공지가 너무 깁니다. 줄 처음에 [.]을 치면 남깁니다.',

  // 선전포고와 전쟁(family-war 스펙 §3.2~§3.4)
  // special1.c:193 (선전포고 W1)
  warNotBoss: '당신은 선전 포고할 권리가 없습니다.',
  // special1.c:197 (W2)
  warNoTarget: '어느 패거리와 전쟁을 하시려고요?',
  // special1.c:213 (W3)
  warNoSuchFamily: '그런 패거리는 없습니다.',
  // special1.c:205 (W4)
  warBossOffline: (n: string) => `상대편의 두목인 ${n}님이 이용중이 아닙니다.`,
  // special1.c:217 (W5)
  warSelf: '자기 자신들과 싸우시려고요?',
  // special1.c:253 (W6)
  warOngoing: '벌써 전쟁중입니다.',
  // special1.c:223 (W7, 전체) — `t`는 상대 패거리다
  warDeclaredNotice: (f: string, t: string) => `### ${f} 패거리가 ${t}에게 선전포고를 합니다.`,
  // special1.c:230 (W8, 전체)
  warCancelledNotice: (f: string) => `### ${f} 패거리에서 선전포고를 취소합니다.`,
  // special1.c:240 (W9, 전체)
  warAcceptedNotice: (f: string) => `### ${f} 패거리에서 선전포고를 받아들였습니다.`,
  // special1.c:236 (W10)
  warOtherApplied: '다른 패거리에서 전쟁을 신청해두고 있습니다.',
  // special1.c:247 (W11)
  warOthersPreparing: '다른 패거리에서 먼저 전쟁을 준비중입니다.',
  // creature.c:511 (패전 첫 줄)
  warBossDiedNotice: (f: string) => `### [${f}] 패거리의 문주가 죽었습니다.`,
  // creature.c:513 (패전 둘째 줄)
  warLostNotice: (f: string) => `### [${f}] 패거리는 전쟁에서 패했습니다.`,
  // command5.c:490 (WH) — `first`는 선전포고를 받아들인 패거리다
  whoWar: (first: string, second: string) => `${first} 패거리와 ${second} 패거리가 전쟁중입니다.`,
} as const
