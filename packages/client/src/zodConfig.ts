// Zod가 `new Function`을 쓸 수 있는지 떠보지 않게 한다. 운영의 정책(deploy/Caddyfile)이 그것을 막아, 화면을 열 때마다
// 위반이 하나씩 남아 진짜 위반을 가린다. 객체 스키마는 만들어질 때 이 값을 읽는다.
import { z } from 'zod'

z.config({ jitless: true })
