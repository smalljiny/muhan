import { isIPv4, isIPv6 } from 'node:net'

/** IP가 아닌 값이 함께 쓰는 열쇠. */
const UNKNOWN_KEY = 'unknown'

/** IPv6 주소를 앞의 0을 뗀 소문자 여덟 묶음으로 펼친다. */
function ipv6Groups(ip: string): string[] {
  // URL이 대소문자, 줄여 쓴 꼴, 끝의 IPv4 표기를 한 꼴로 맞춘다. 영역 이름(%)은 받지 않는다.
  const [address = ''] = ip.split('%')
  const normalized = new URL(`http://[${address}]/`).hostname.slice(1, -1)
  const [head = '', tail = ''] = normalized.split('::')
  const front = head === '' ? [] : head.split(':')
  const back = tail === '' ? [] : tail.split(':')
  const zeros = Array<string>(8 - front.length - back.length).fill('0')
  return [...front, ...zeros, ...back]
}

/** `::ffff:a.b.c.d`이면 안의 IPv4를, 아니면 undefined를 돌려준다. */
function embeddedIpv4(groups: readonly string[]): string | undefined {
  if (groups.slice(0, 6).join(':') !== '0:0:0:0:0:ffff') return undefined
  return groups
    .slice(6)
    .map((group) => parseInt(group, 16))
    .flatMap((value) => [value >> 8, value & 0xff])
    .join('.')
}

/**
 * 접속한 쪽의 주소를 요청을 세는 열쇠로 바꾼다.
 *
 * IPv6는 앞 64비트로 묶는다. 한 회선이 보통 이 단위로 받으므로 주소를 바꿔 가며 피하지 못하게 한다.
 */
export function clientKey(ip: string | undefined): string {
  if (ip === undefined) return UNKNOWN_KEY
  if (isIPv4(ip)) return ip
  if (!isIPv6(ip)) return UNKNOWN_KEY
  const groups = ipv6Groups(ip)
  return embeddedIpv4(groups) ?? `${groups.slice(0, 4).join(':')}::/64`
}
