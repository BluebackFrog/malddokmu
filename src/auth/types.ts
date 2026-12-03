export type LoginProvider = 'kakao' | 'apple';
export type Member = { id: string; provider: LoginProvider; name: string; deleting?: boolean };
export type Session = { token: string; expiresAt: number; user: Member };
