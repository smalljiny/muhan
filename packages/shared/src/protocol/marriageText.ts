import { withJosa } from '../naming/josa.js'

/**
 * 결혼·이혼·사랑말 원문 문구(marriage-commands 스펙 §3.6, iconv -f euc-kr). 앞뒤 줄바꿈과 색만 버리고,
 * 원문의 띄어쓰기(`그사람은`, `결혼신청`, `준비중`)는 그대로 둔다.
 *
 * 거부 문구는 서버가, 결과·통지·공지 문구는 클라이언트가 이 표에서 가져온다(단일 출처).
 * 인자 이름: `n`·`a`·`b`는 이름, `m`은 `%M`(호출자가 `이름님` 또는 `누군가`로 만든 표시 이름),
 * `t`는 본문, `p`는 대명사(`그`/`그녀`)다.
 */
export const MARRIAGE_TEXT = {
  // command11.c:1130
  notWeddingHall: '이곳은 결혼식장이 아닙니다.',
  // command11.c:1135
  tooYoung: '당신은 결혼할 수 있는 나이가 아닙니다.',
  // command11.c:1139 (:1290 같은 문구)
  proposalCancelled: '결혼 신청을 취소합니다.',
  // command11.c:1144
  alreadyMarried: '당신은 이미 결혼했잖아요!',
  // command11.c:1149
  noTarget: '누구와 결혼을 하시려고요?',
  // command11.c:1156
  notFound: '그런 사람을 찾을 수가 없군요.',
  // command11.c:1161
  bothMale: '남자끼리 결혼하시려고요?',
  // command11.c:1165
  bothFemale: '여자끼리 결혼하시려고요?',
  // command11.c:1170
  targetTooYoung: '그사람은 아직 결혼할 나이가 되지 않았습니다.',
  // command11.c:1174
  targetMarried: '그사람은 이미 결혼한 사람입니다.',
  // command11.c:1179
  proposed: (n: string) => `당신은 ${n}님에게 결혼을 신청하였습니다.`,
  // command11.c:1188-1189
  proposalReceived: (n: string) => `${n}님이 당신에게 결혼을 신청합니다.`,
  // command11.c:1204
  accepted: (n: string) => `당신은 ${n}님의 결혼신청을 받아들입니다.`,
  // command11.c:1205-1206
  proposalAccepted: (n: string) => `${n}님이 당신의 결혼신청을 받아들였습니다.`,
  // command11.c:1214
  marriedNotice: (a: string, b: string) => `### ${a}님과 ${b}님이 결혼을 하였습니다.`,
  // command11.c:1223
  targetEngaged: '그사람은 다른 사람과 결혼을 준비중입니다.',
  // command11.c:1247 (:1295 같은 문구)
  notMarried: '당신은 결혼하지 않았습니다.',
  // command11.c:1254
  spouseAway: '당신의 배우자는 지금 이용중이 아닙니다.',
  // command11.c:1261
  sayEmpty: '무슨 말을 전하시려고요?',
  // command11.c:1265
  saidSent: (m: string, t: string) => `당신은 ${m}에게 "${t}"라고 이야기합니다.`,
  // command11.c:1271 — `%j`("1")는 이야기 수신 문구처럼 이름의 받침으로 고른다
  saidReceived: (m: string, t: string) =>
    `${withJosa(m, '이/가')} 당신에게 "${t}"라고 이야기합니다.`,
  // command11.c:1299
  divorceCancelled: '이혼 신청을 취소합니다.',
  // command11.c:1309
  spouseGone: '당신의 배우자는 존재하지 않습니다.',
  // command11.c:1314
  spouseOffline: '당신의 배우자가 현재 접속중이지 않습니다.',
  // command11.c:1319
  divorceRequested: '당신은 당신의 배우자에게 이혼신청을 하였습니다.',
  // command11.c:1321-1322
  divorceReceived: (n: string) => `${n}님이 당신에게 이혼신청을 하였습니다.`,
  // command11.c:1326
  divorced: (n: string) => `당신은 ${n}님의 이혼신청을 받아들입니다.`,
  // command11.c:1327-1328
  divorceAccepted: (n: string) => `${n}님이 당신의 이혼신청을 받아들였습니다.`,
  // command11.c:1335-1336
  divorcedNotice: (a: string, b: string) => `### ${a}님과 ${b}님이 이혼을 하였습니다.`,
  // command2.c:179 (:241 같은 문구)
  spouseLine: (p: string, n: string) => `${p}는 ${n}님과 결혼한 기혼자입니다.`,
} as const
