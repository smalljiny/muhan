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
