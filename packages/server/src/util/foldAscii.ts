/** ASCII A-Z만 소문자로 접는다(P4). `toLowerCase`는 ASCII 밖 문자도 바꾸므로 쓰지 않는다. */
export function foldAscii(text: string): string {
  return text.replace(/[A-Z]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 32))
}
