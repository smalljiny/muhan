/**
 * 정보 명령 거부 문구 — 오라클 print 인자 원문(끝 `\n`만 뺀다).
 *
 * 키마다 원문 파일·줄 번호를 단다. 원문 대조:
 * `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command12.c | sed -n '28,80p'`,
 * `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command8.c | sed -n '1349,1375p'`.
 */
export const INFO_MESSAGES = {
  // ── 비교 obj_compare(command12.c:20) ──
  compareNoArg: '무엇을 비교하시려고요?', // command12.c:31
  compareNotCarried: '당신은 그런 것을 갖고 있지 않습니다.', // command12.c:38
  compareNotWeaponOrArmor: '무기나 방어구만 가능합니다.', // command12.c:78
  // ── 상태 enemy_status(command8.c:1339) ──
  statusBlind: '아무것도 보이지 않습니다!', // command8.c:1353
  statusNoArg: '누구의 상태를 보시겠습니까?', // command8.c:1359
  statusNotFound: '그런것은 여기에 없습니다.', // command8.c:1368
  // ── 누구 who(command5.c:367) ──
  whoBlind: '당신은 눈이 멀어 있습니다!', // command5.c:380
  // ── 사용자검색 whois(command5.c:503) ──
  whoisMissingTarget: '누구를 검색하시려구요?', // command5.c:513
  whoisNotFound: '현재 이용중이 아닙니다.', // command5.c:522
} as const
