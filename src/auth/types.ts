export type LoginProvider = 'kakao' | 'apple' | 'google';
export type Member = { id: string; provider: LoginProvider; name: string; deleting?: boolean; freeTurnLimit?: 20 | 30 | 50; canRequestSeniorConsent?: boolean };
export type Session = { token: string; expiresAt: number; user: Member };
