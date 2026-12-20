/**
 * 봐 명령 거부 문구 — 오라클 print 인자 원문(끝 `\n`만 뺀다).
 *
 * 키마다 원문 파일·줄 번호를 단다. 원문 대조:
 * `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command2.c | sed -n '34,273p'`.
 * 기존 정보 명령 문구(`messages.ts`)와 파일을 나눠 병렬 토픽과 충돌하지 않게 한다(계획 P6).
 */
export const LOOK_MESSAGES = {
  // ── 봐 look(command2.c:34) ──
  blind: '당신은 눈이 멀어 있습니다!', // command2.c:57
  exitClosed: '그 출구는 닫혀 있습니다.', // command2.c:67
  noMap: '지도가 없습니다.', // command2.c:72·77
  roomUnseeable: '그 방은 볼 수가 없습니다.', // command2.c:81
  notFound: '그런 건 보이지 않습니다.', // command2.c:270
} as const
