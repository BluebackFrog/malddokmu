import KoreanLunarCalendar from 'korean-lunar-calendar';

export type KakaoAccount = {
  profile?: { nickname?: unknown };
  birthyear?: unknown;
  birthday?: unknown;
  birthday_type?: unknown;
  is_leap_month?: unknown;
};

const dayMs = 86_400_000;
const koreaOffset = 9 * 3_600_000;

// 생년월일 원문은 인증 처리 중에만 사용한다. 로그인 기간 중 만 60세가 될 때만 적용일이 필요하다.
export function seniorEligibility(account: KakaoAccount | undefined, now = Date.now()): string {
  if (typeof account?.birthyear !== 'string' || !/^\d{4}$/.test(account.birthyear)
      || typeof account.birthday !== 'string' || !/^\d{4}$/.test(account.birthday)) return '';
  const year = Number(account.birthyear);
  const month = Number(account.birthday.slice(0, 2));
  const day = Number(account.birthday.slice(2));
  const calendar = new KoreanLunarCalendar();
  if (account.birthday_type === 'SOLAR') {
    if (!calendar.setSolarDate(year, month, day)) return '';
  } else if (account.birthday_type === 'LUNAR') {
    if (typeof account.is_leap_month !== 'boolean'
        || !calendar.setLunarDate(year, month, day, account.is_leap_month)) return '';
  } else {
    return '';
  }

  const birth = calendar.getSolarCalendar();
  const bornAt = Date.UTC(birth.year, birth.month - 1, birth.day) - koreaOffset;
  if (bornAt > now) return '';
  const anniversary = Date.UTC(birth.year + 60, birth.month - 1, birth.day);
  if (anniversary <= now + koreaOffset) return 'eligible';
  if (anniversary > now + koreaOffset + 31 * dayMs) return 'under60';
  return new Date(anniversary).toISOString().slice(0, 10);
}
