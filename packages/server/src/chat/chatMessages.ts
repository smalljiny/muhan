/**
 * chat/chatMessages — 채팅 거부 원문 상수(스펙 §1.1.1).
 *
 * 문구는 원본 C 소스의 출력 문자열을 그대로 옮긴다. 각 상수 주석에 원본 줄을 적는다.
 */

/** 방 채팅(말·외쳐·표현·감정표현)의 빈 본문·침묵 거부 원문. */
export const ROOM_CHAT_MESSAGES = {
  /** 말 빈 본문 — `say` command2.c:663-666. */
  sayEmpty: '뭘 말하고 싶으세요?',
  /** 말 침묵(PSILNC) — `say` command2.c:667-670. */
  saySilenced: '말을 해 보았지만 이 방 밖의 사람들은 들리지 않는듯 하군요.',
  /** 외쳐 빈 본문 — `yell` command6.c:33-45. */
  yellEmpty: '무슨말을 외치려구요?',
  /** 외쳐 침묵(PSILNC) — `yell` command6.c:46-49. */
  yellSilenced: '당신의 목소리가 너무 약해서 외칠수 없습니다.',
  /** 표현 빈 본문 — `emote` command11.c:40-55. */
  poseEmpty: '무슨말을 표현하시려구요?',
  /** 표현 침묵(PSILNC) — `emote` command11.c:56-59. */
  poseSilenced: '당신은 지금당장 그것을 할 수 없습니다.',
  /** 감정표현 침묵(PSILNC) — `action` action.c:60-63(은신 해제 :58 뒤). */
  emoteSilenced: '한마디도 할수 없습니다!',
} as const

/**
 * 잡담·환호의 거부 원문 — `broadsend`·`broadsend2`(command4.c:507-546·570-609).
 * 일일한도 문구(c4:518·581)는 판정하지 않으므로 두지 않는다(D4).
 */
export const GLOBAL_CHAT_MESSAGES = {
  /** 빈 본문 — c4:511·574(잡담·환호 공통). */
  empty: '무슨 말을 하시려구요?',
  broadcast: {
    /** 침묵(PSILNC, class < SUB_DM) — c4:526. */
    silenced: '당신의 목소리가 너무 작아 잡담을 할 수 없습니다.',
    /** 레벨 < 20(class < CARETAKER) — c4:531. */
    lowLevel: '당신의 레벨로는 잡담을 할 수 없습니다.',
    /** hp ≤ 비용(class < SUB_DM) — c4:544. */
    lowHp: '당신의 목숨이 위태로워 잡담을 할 수 없습니다.',
  },
  cheer: {
    /** 침묵(PSILNC, class < SUB_DM) — c4:589. */
    silenced: '당신의 목소리가 너무 작아 환호를 할 수 없습니다.',
    /** 레벨 < 20(class < CARETAKER) — c4:594. */
    lowLevel: '당신의 레벨로는 환호를 할 수 없습니다.',
    /** hp ≤ 비용(class < SUB_DM) — c4:607. */
    lowHp: '당신의 목숨이 위태로워 환호를 할 수 없습니다.',
  },
} as const

/**
 * 이야기·대답의 거부 원문 — `sendman`(command4.c:393-480)·`resend`(command12.c:500-558).
 * 거부 목록 문구는 이야기·대답 모두 대답의 한글 원문(c12:528)을 쓴다(D17).
 */
export const TELL_MESSAGES = {
  /** 대상 없음·투명 대상 — c4:405·422·426, c12:513·517. */
  noTarget: '누구에게 말을 전하시려구요?',
  /** 대상 이야기듣기 거부(PIGNOR, class < DM) — c4:430, c12:521. */
  refusing: (name: string) => `${name}님은 이야기 듣기 거부 상태입니다.`,
  /** 대상의 듣기거부 목록에 발신자 — c12:528(D17). */
  ignoring: (name: string) => `${name}님은 이야기 거부중입니다.`,
  /** 빈 본문 — c4:450, c12:537. */
  empty: '무슨 말을 전하시려구요?',
  /** 침묵(PSILNC) — c4:457, c12:542. */
  silenced: '당신은 말을 할 수 없습니다.',
} as const

/** 듣기거부의 거부 원문 — `ignore`(command9.c:566-640). */
export const IGNORE_MESSAGES = {
  /** 미접속·DM 투명 대상 — c9:637. */
  notConnected: '그 사용자는 접속중이 아닙니다.',
} as const
