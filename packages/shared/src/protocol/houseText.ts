/**
 * 초대 문구(private-house-invite 스펙 §3.4, iconv -f euc-kr). 앞뒤 줄바꿈만 버린다.
 * 거부 문구는 서버와 입력란이, 명단·변경 문구는 클라이언트가 이 표에서 가져온다.
 */
export const HOUSE_TEXT = {
  // command12.c:349
  noHouse: '당신은 사용할 권한이 없습니다.',
  // command12.c:353
  notHome: '당신의 집에서만 가능합니다.',
  // command12.c:359
  listEmpty: '초대한 사람이 없습니다.',
  // command12.c:363 — 줄 끝 공백도 원문이다
  listHeader: '당신이 초대한 사람들 : ',
  // command12.c:374
  badName: '사람의 이름은 한글로 적어야 합니다.',
  // command12.c:410
  removed: '초대 대상에서 삭제하였습니다.',
  // 원본에 없는 포트 문구 — 원본은 열한 번째도 넣었다고 답하지만 읽지 않는다
  full: '초대 대상은 10명까지입니다.',
  // command12.c:383
  first: '초대 대상에 추가했습니다.',
  // command12.c:424
  added: '초대 대상에 추가하였습니다.',
  // 원본에 없는 포트 문구 — 같은 집의 앞 명령을 기다리는 사람이 너무 많을 때
  busy: '초대 명단을 고치고 있습니다. 잠시 후 다시 하세요.',
} as const
