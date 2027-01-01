import { describe, expect, it } from 'vitest'
import { clientKey } from './clientKey.js'

const SAME_64 = ['2001:db8::1', '2001:0DB8:0:0:ffff::9', '2001:db8:0:0:1:2:3:4']
const NOT_IP = [undefined, '', 'unknown', '1.2.3.4:5678']

describe('clientKey', () => {
  it('IPv4는 그대로 쓴다', () => {
    expect(clientKey('1.2.3.4')).toBe('1.2.3.4')
  })

  it.each(['::ffff:1.2.3.4', '::ffff:102:304', '0:0:0:0:0:FFFF:1.2.3.4'])(
    'IPv4를 담은 %s는 안의 IPv4다',
    (ip) => {
      expect(clientKey(ip)).toBe('1.2.3.4')
    },
  )

  it('앞 64비트가 같은 IPv6는 꼴이 달라도 같은 열쇠다', () => {
    expect(new Set(SAME_64.map(clientKey)).size).toBe(1)
  })

  it('앞 64비트가 다르면 다른 열쇠다', () => {
    expect(clientKey('2001:db8:0:1::1')).not.toBe(clientKey('2001:db8::1'))
  })

  it('::1도 열쇠가 나오고 IPv4와 다르다', () => {
    expect(clientKey('::1')).not.toBe('')
    expect(clientKey('::1')).not.toBe(clientKey('127.0.0.1'))
    expect(clientKey('::1')).not.toBe(clientKey('0.0.0.1'))
  })

  it('영역 이름(%)은 떼고 본다', () => {
    expect(clientKey('fe80::1%en0')).toBe(clientKey('fe80::1'))
  })

  it('IP가 아닌 값은 모두 열쇠 하나로 묶고 어느 IP와도 겹치지 않는다', () => {
    const keys = new Set(NOT_IP.map(clientKey))
    expect(keys.size).toBe(1)

    const ipKeys = ['1.2.3.4', '2001:db8::1', '2001:db8:0:1::1', '::1', 'fe80::1'].map(clientKey)
    for (const key of keys) expect(ipKeys).not.toContain(key)
  })
})
