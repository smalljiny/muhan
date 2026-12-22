# Spec Decisions

- Spec: docs/topics/stat-upgrade-purchase/spec.md
- Initial spec lines: 407

## Round 1 — spec-review-261222123300.md

- Early warning: none

| ID | Required Fix | Decision | Change |
|---|---|---|---|
| R1-1 | [B1] §3.10 통합 ①(hp)이 1억 초과분을 다 써 ②(strength)가 U3로 거부됨 | accepted | 순서를 ① strength(경험치 −2e6·금화 −1e6) → ② hp(units 1)로 바꾸고 각 단계 잔여 경험치를 적음 |
| R1-2 | [B1] "굴림은 고정 seam을 주입한다"가 하네스·부팅 조립 동결·`mrand: defaultCombatRng` 고정과 모순 | accepted | 통합 테스트는 굴림 비의존 불변식(hpMax > 800, 증가량 범위, 저장 hpMaxBonus = 재접속 hpMax − 800)으로 검증, 굴림 값별 결과는 단위 테스트가 맡는다 |
