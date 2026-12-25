import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { containsForbiddenNameChars } from './chatText.js'
import {
  FAMILY_DISSOLVED_BOSS,
  FAMILY_ID_MAX,
  FAMILY_ID_MIN,
  FAMILY_LEAVE_FEE_MULTIPLIER,
  FAMILY_NAME_MAX_BYTES,
  FAMILY_SUBSIDY_UNIT,
  FAMILY_SUBSIDY_UNITS_MAX,
  FAMILY_TEXT,
  familyNameSchema,
  storedFamilyNameSchema,
} from './familyText.js'

/**
 * 패거리 원문 문구 표(family-guild-membership 스펙 §1.1.2~§1.1.6). 기대값은 원본(iconv -f euc-kr)을 그대로
 * 적는다. 앞뒤 줄바꿈만 버리고 띄어쓰기와 끝 공백은 남긴다.
 */

type TextKey = keyof typeof FAMILY_TEXT

const FIXED: readonly [source: string, key: TextKey, expected: string][] = [
  ['// command11.c:506', 'joinAlreadyMember', '당신은 이미 패거리에 가입이 되어있습니다.'],
  ['// command11.c:512', 'joinAlreadyApplied', '당신은 이미 가입신청을 해두고 있습니다.'],
  ['// command11.c:537·858', 'listHeader', '다음과 같은 패거리가 있습니다.'],
  ['// command11.c:538·859', 'nameColumn', '패거리이름'],
  ['// command11.c:538', 'joinBossColumn', '두목 이름'],
  ['// command11.c:542', 'joinAskWhich', '당신은 어떤 패거리에 가입을 원하십니까? '],
  ['// command11.c:543', 'joinAskName', '패거리의 이름을 입력해 주십시요.  '],
  ['// command11.c:549', 'joinDissolved', '해체된 패거리입니다.'],
  ['// command11.c:564', 'joinNoSuchFamily', '잘못된 선택입니다.'],
  ['// command11.c:569', 'joinDeclined', '가입 신청을 취소합니다.'],
  ['// command11.c:578', 'applied', '가입 신청을 하였습니다. '],
  ['// command11.c:579', 'appliedWait', '패거리 두목의 허가를 기다리십시요.'],
  ['// command11.c:603', 'approveNotBoss', '패거리의 두목만이 가능합니다.'],
  ['// command11.c:607', 'approveNoTarget', '누구의 가입을 허가 하시겠습니까?'],
  ['// command11.c:617·798', 'targetNotOnline', '현재 이용중이 아닙니다.'],
  ['// command11.c:623', 'approveNotApplicant', '당신의 패거리에 가입신청을 한 사람이 아닙니다.'],
  ['// command11.c:630', 'approveShortOfGold', '당신의 자금사정으로는 패거리원을 받을수 없습니다.'],
  ['// command11.c:644', 'joinApproved', '당신은 당신의 패거리로부터 가입축하금을 받았습니다.'],
  ['// command11.c:681', 'leaveBossCannot', '패거리의 두목은 탈퇴를 할수 없습니다.'],
  ['// command11.c:686', 'applicationCancelled', '패거리 가입신청을 취소합니다.'],
  ['// command11.c:693', 'leaveNotMember', '당신은 어떤 패거리에도 가입이 되어 있지 않습니다.'],
  [
    '// command11.c:700',
    'leaveConfirm',
    '당신은 지금 현재의 패거리를 탈퇴하실 생각입니까? (예/아니오) ',
  ],
  ['// command11.c:704·711', 'leaveDeclined', '패거리를 탈퇴하지 않았습니다.'],
  ['// command11.c:710', 'leaveShortOfGold', '당신이 가진 돈으로는 패거리탈퇴비를 낼수 없습니다.'],
  ['// command11.c:715', 'left', '당신은 패거리에서 탈퇴를 하였습니다.'],
  ['// command12.c:170', 'expelNotBoss', '패거리의 두목만이 사용가능한 명령입니다.'],
  ['// command12.c:174', 'expelNoTarget', '누구를 패거리에서 쫓아내시려고요?'],
  ['// command12.c:180', 'expelSelf', '자기 자신을 추방하려고요?'],
  ['// command12.c:185·190', 'expelNoSuchUser', '그런 사용자는 없습니다.'],
  ['// command12.c:204·226', 'expelNotMember', '그 사람은 당신의 패거리원이 아닙니다.'],
  ['// command12.c:222', 'expelled', '당신은 패거리에서 추방되었습니다.'],
  ['// command11.c:789', 'whoBlind', '당신은 눈이 멀어 있습니다!'],
  ['// command11.c:815', 'whoNone', '당신은 어떤 패거리에도 소속되어 있지 않습니다.'],
  ['// command12.c:312', 'rosterNotMember', '당신은 패거리에 가입되어 있지 않습니다.'],
  ['// command11.c:859', 'listBossColumn', '두목이름'],
  ['// command11.c:860', 'listDivider', '-'.repeat(44)],
  ['// command5.c:476', 'neutralTag', '[중립]'],
  ['포트 문구(C1)', 'busy', '패거리 일을 보고 있습니다. 잠시 후 다시 하세요.'],
  ['// command11.c:744', 'sayNotMember', '당신은 패거리에 속해있지 않습니다.'],
  ['// command11.c:748', 'saySilenced', '입이 막혀 말이 나오질 않습니다.'],
  ['// command11.c:756', 'sayEmpty', '패거리원들에게 무슨 말을 하시려고요?'],
  ['// post.c:316', 'newsAsk', '패거리 공지:'],
  ['// post.c:316·388', 'newsLinePrompt', '->'],
  ['// post.c:326', 'newsNotBoss', '삭제는 두목만 가능합니다.'],
  ['// post.c:330', 'newsDeleted', '공지 내용을 지웠습니다.'],
  ['// post.c:334', 'newsBadOption', '잘못된 옵션입니다.'],
  ['// post.c:343', 'newsNone', '패거리의 공지사항이 없습니다.'],
  ['// post.c:364', 'newsWritten', '공지를 남겼습니다.'],
  ['// post.c:371', 'newsHeader', '                      === 패거리 공지 ==='],
  ['// special1.c:193', 'warNotBoss', '당신은 선전 포고할 권리가 없습니다.'],
  ['// special1.c:197', 'warNoTarget', '어느 패거리와 전쟁을 하시려고요?'],
  ['// special1.c:213', 'warNoSuchFamily', '그런 패거리는 없습니다.'],
  ['// special1.c:217', 'warSelf', '자기 자신들과 싸우시려고요?'],
  ['// special1.c:253', 'warOngoing', '벌써 전쟁중입니다.'],
  ['// special1.c:236', 'warOtherApplied', '다른 패거리에서 전쟁을 신청해두고 있습니다.'],
  ['// special1.c:247', 'warOthersPreparing', '다른 패거리에서 먼저 전쟁을 준비중입니다.'],
  ['포트 문구(D7)', 'approveTargetGoldFull', '그 사람은 더 이상 돈을 받을 수 없습니다.'],
  ['포트 문구(D6)', 'newsFull', '패거리 공지가 가득 찼습니다. 두목이 지워야 더 쓸 수 있습니다.'],
  ['포트 문구(D6)', 'newsTooLong', '공지가 너무 깁니다. 줄 처음에 [.]을 치면 남깁니다.'],
]

const FORMATTED: readonly [source: string, key: TextKey, actual: string, expected: string][] = [
  [
    '// command11.c:555',
    'joinBossOffline',
    FAMILY_TEXT.joinBossOffline('가람'),
    '패거리의 두목인 가람님이 현재 이용중이 아닙니다.',
  ],
  [
    '// command11.c:560',
    'joinConfirm',
    FAMILY_TEXT.joinConfirm('사악파'),
    '사악파에 가입을 하시겠습니까? (예/아니오) ',
  ],
  [
    '// command11.c:576',
    'applicationReceived',
    FAMILY_TEXT.applicationReceived('가람'),
    '>>> 가람님이 당신의 패거리에 가입하기를 원합니다.',
  ],
  [
    '// command11.c:640',
    'approved',
    FAMILY_TEXT.approved('가람'),
    '가람님의 패거리 가입을 허가하였습니다.',
  ],
  [
    '// command11.c:641',
    'approvedGift',
    FAMILY_TEXT.approvedGift('가람'),
    '가람님에게 가입축하금을 지급하였습니다.',
  ],
  [
    '// command11.c:642',
    'joinedNotice',
    FAMILY_TEXT.joinedNotice('가람', '사악파'),
    '### 가람님이 사악파에 가입을 하였습니다.',
  ],
  [
    '// command11.c:645·719',
    'goldNow',
    FAMILY_TEXT.goldNow(123456),
    '당신은 이제 123456냥을 갖고 있습니다.',
  ],
  [
    '// command11.c:716',
    'leftNotice',
    FAMILY_TEXT.leftNotice('가람', '사악파'),
    '### 가람님이 사악파에서 탈퇴를 하였습니다.',
  ],
  [
    '// command12.c:197·221',
    'expelledMember',
    FAMILY_TEXT.expelledMember('가람'),
    '가람님을 패거리에서 추방하였습니다.',
  ],
  [
    '// command11.c:802',
    'whoisNone',
    FAMILY_TEXT.whoisNone('가람'),
    '가람님은 어떤 패거리에도 소속되어 있지 않습니다.',
  ],
  [
    '// command11.c:807',
    'whoisApplicant',
    FAMILY_TEXT.whoisApplicant('가람', '사악파'),
    '가람님은 [사악파] 패거리에 가입을 신청중입니다.',
  ],
  [
    '// command11.c:810',
    'whoisMember',
    FAMILY_TEXT.whoisMember('가람', '사악파'),
    '가람님은 [사악파] 패거리에 속해있습니다.',
  ],
  [
    '// command11.c:820',
    'whoApplicantHeader',
    FAMILY_TEXT.whoApplicantHeader('사악파'),
    '당신은 [사악파] 패거리에 가입을 신청중입니다.',
  ],
  [
    '// command11.c:823',
    'whoMemberHeader',
    FAMILY_TEXT.whoMemberHeader('사악파'),
    '당신은 [사악파] 패거리에 소속되어 있습니다.',
  ],
  [
    '// command11.c:843',
    'whoTotal',
    FAMILY_TEXT.whoTotal(3),
    '총 3명의 패거리원들이 이용중입니다.',
  ],
  [
    '// command12.c:326',
    'rosterHeader',
    FAMILY_TEXT.rosterHeader('사악파'),
    '당신은 [사악파] 패거리에 가입되어 있습니다.',
  ],
  [
    '// command12.c:333',
    'rosterTotal',
    FAMILY_TEXT.rosterTotal(3),
    '총 3명의 사람들이 가입되어 있습니다.',
  ],
  [
    '// command11.c:864',
    'listTotal',
    FAMILY_TEXT.listTotal(3),
    '총 3 개의 패거리가 활동중에 있습니다.',
  ],
  ['// command11.c:764', 'said', FAMILY_TEXT.said('가람', '안녕'), '가람>>> 안녕'],
  [
    '// special1.c:205',
    'warBossOffline',
    FAMILY_TEXT.warBossOffline('가람'),
    '상대편의 두목인 가람님이 이용중이 아닙니다.',
  ],
  [
    '// special1.c:223',
    'warDeclaredNotice',
    FAMILY_TEXT.warDeclaredNotice('사악파', '낭인'),
    '### 사악파 패거리가 낭인에게 선전포고를 합니다.',
  ],
  [
    '// special1.c:230',
    'warCancelledNotice',
    FAMILY_TEXT.warCancelledNotice('사악파'),
    '### 사악파 패거리에서 선전포고를 취소합니다.',
  ],
  [
    '// special1.c:240',
    'warAcceptedNotice',
    FAMILY_TEXT.warAcceptedNotice('사악파'),
    '### 사악파 패거리에서 선전포고를 받아들였습니다.',
  ],
  [
    '// creature.c:511',
    'warBossDiedNotice',
    FAMILY_TEXT.warBossDiedNotice('사악파'),
    '### [사악파] 패거리의 문주가 죽었습니다.',
  ],
  [
    '// creature.c:513',
    'warLostNotice',
    FAMILY_TEXT.warLostNotice('사악파'),
    '### [사악파] 패거리는 전쟁에서 패했습니다.',
  ],
  [
    '// command5.c:490',
    'whoWar',
    FAMILY_TEXT.whoWar('사악파', '낭인'),
    '사악파 패거리와 낭인 패거리가 전쟁중입니다.',
  ],
]

describe('FAMILY_TEXT', () => {
  it('스펙 표의 키만 정확히 갖는다', () => {
    const covered = [...FIXED, ...FORMATTED].map(([, key]) => key)
    expect(Object.keys(FAMILY_TEXT).sort()).toEqual([...covered].sort())
  })

  it.each(FIXED)('%s %s 고정 문구가 원문과 같다', (_source, key, expected) => {
    expect(FAMILY_TEXT[key]).toBe(expected)
  })

  it.each(FORMATTED)('%s %s 보간 문구가 원문과 같다', (_source, _key, actual, expected) => {
    expect(actual).toBe(expected)
  })
})

describe('패거리 상수', () => {
  it('번호 범위·이름 폭·해체 표시·금액 단위가 스펙 §3.1과 같다', () => {
    expect({
      FAMILY_ID_MIN,
      FAMILY_ID_MAX,
      FAMILY_NAME_MAX_BYTES,
      FAMILY_DISSOLVED_BOSS,
      FAMILY_SUBSIDY_UNIT,
      FAMILY_LEAVE_FEE_MULTIPLIER,
      FAMILY_SUBSIDY_UNITS_MAX,
    }).toEqual({
      FAMILY_ID_MIN: 1,
      FAMILY_ID_MAX: 15,
      FAMILY_NAME_MAX_BYTES: 14,
      FAMILY_DISSOLVED_BOSS: '*해체*',
      FAMILY_SUBSIDY_UNIT: 10_000,
      FAMILY_LEAVE_FEE_MULTIPLIER: 2,
      FAMILY_SUBSIDY_UNITS_MAX: 10_000,
    })
  })
})

describe('familyNameSchema', () => {
  it.each([
    ['한 글자', '낭'],
    ['한글 7자(14바이트)', '회용사의회의실'],
    ['ASCII 14자', 'a'.repeat(14)],
    ['한글·ASCII 혼합 14바이트', '가나다라마바ab'],
    ['해체 표시를 일부로 담은 이름', '*해체*파'],
  ])('%s 이름은 통과한다', (_label, name) => {
    expect(familyNameSchema.parse(name)).toBe(name)
  })

  it.each([
    ['빈 문자열', ''],
    ['한글 8자(16바이트)', '가'.repeat(8)],
    ['ASCII 15자', 'a'.repeat(15)],
    ['혼합 15바이트', '가나다라마바사a'],
    ['가운데 공백', '사악 파'],
    ['끝 공백', '사악파 '],
    ['전각 공백', '사악\u3000파'],
    ['줄바꿈', '사악\n파'],
    ['제어문자', '사악\u0007'],
    ['폭 0 문자', '사악\u200B'],
    ['해체 표시', '*해체*'],
  ])('%s 이름은 거부한다', (_label, name) => {
    expect(familyNameSchema.safeParse(name).success).toBe(false)
  })

  it('문자열이 아니면 거부한다', () => {
    expect(familyNameSchema.safeParse(null).success).toBe(false)
    expect(familyNameSchema.safeParse({ $ne: '' }).success).toBe(false)
  })
})

describe('storedFamilyNameSchema', () => {
  const accepts = (name: unknown) => ({
    stored: storedFamilyNameSchema.safeParse(name).success,
    writable: familyNameSchema.safeParse(name).success,
  })

  it.each([
    ['폭 0 문자', '사악\u200B'],
    ['제어문자', '사악\u0007'],
    ['한글 채움 문자', '\u3164'],
    ['지우면 해체 표시가 되는 이름', '*해\u200B체*'],
  ])('금지 문자(%s)가 든 이름은 저장된 이름으로만 통과한다', (_label, name) => {
    expect(accepts(name)).toEqual({ stored: true, writable: false })
    expect(storedFamilyNameSchema.parse(name)).toBe(name)
  })

  it.each([
    ['빈 문자열', ''],
    ['혼합 15바이트', '가나다라마바사a'],
    ['가운데 공백', '사악 파'],
    ['전각 공백', '사악\u3000파'],
    ['줄바꿈', '사악\n파'],
    ['해체 표시', '*해체*'],
    ['문자열이 아님', null],
  ])('두 스키마가 모두 거부한다 — %s', (_label, name) => {
    expect(accepts(name)).toEqual({ stored: false, writable: false })
  })

  it('두 스키마의 차이는 금지 문자 하나뿐이다', () => {
    const unit = fc.constantFrom('낭', 'a', ' ', '\n', '\u3000', '\u200B', '\u0007', '*해체*', '😀')
    fc.assert(
      fc.property(fc.array(unit, { maxLength: 9 }), (units) => {
        const name = units.join('')
        const { stored, writable } = accepts(name)
        expect(writable).toBe(stored && !containsForbiddenNameChars(name))
      }),
    )
  })
})
