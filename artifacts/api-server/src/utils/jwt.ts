import jwt from "jsonwebtoken";

function signingSecret(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(name + ' required');
  return value;
}
const getAccessSecret = () => signingSecret('JWT_ACCESS_SECRET');
const getRefreshSecret = () => signingSecret('JWT_REFRESH_SECRET');

// Long-lived access token (effectively never expires as requested)
const ACCESS_TOKEN_EXPIRATION = "100y";
// Long-lived refresh token (effectively never expires as requested)
const REFRESH_TOKEN_EXPIRATION = "100y";

export interface TokenPayload {
  id: string;
  role: string;
}

export function generateTokens(payload: TokenPayload) {
  const accessToken = jwt.sign(payload, getAccessSecret(), { expiresIn: ACCESS_TOKEN_EXPIRATION });
  const refreshToken = jwt.sign(payload, getRefreshSecret(), { expiresIn: REFRESH_TOKEN_EXPIRATION });

  return { accessToken, refreshToken };
}

export function verifyAccessToken(token: string): TokenPayload {
  return jwt.verify(token, getAccessSecret()) as TokenPayload;
}

export function verifyRefreshToken(token: string): TokenPayload {
  return jwt.verify(token, getRefreshSecret()) as TokenPayload;
}
