import { createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import type { AppConfig } from './config';

const COOKIE_NAME = 'cyberdomino_session';
const TOKEN_TTL_SECONDS = 15 * 60;

declare global {
  namespace Express {
    interface Request {
      userId?: string;
    }
  }
}

const cookieValue = (request: Request): string | null => {
  const cookie = request.headers.cookie
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${COOKIE_NAME}=`));
  if (!cookie) return null;
  try {
    return decodeURIComponent(cookie.slice(COOKIE_NAME.length + 1));
  } catch {
    return null;
  }
};

export const createAccessToken = (userId: string, config: AppConfig): string =>
  jwt.sign({ sub: userId }, config.jwtSecret, {
    algorithm: 'HS256',
    audience: 'cyberdomino-api',
    expiresIn: TOKEN_TTL_SECONDS,
    issuer: 'cyberdomino',
  });

const tokenUserId = (token: string, config: AppConfig): string | null => {
  try {
    const claims = jwt.verify(token, config.jwtSecret, {
      algorithms: ['HS256'],
      audience: 'cyberdomino-api',
      issuer: 'cyberdomino',
    });
    return typeof claims === 'object' && typeof claims.sub === 'string'
      ? claims.sub
      : null;
  } catch {
    return null;
  }
};

export const requireAuthentication =
  (config: AppConfig) =>
  (request: Request, response: Response, next: NextFunction): void => {
    const authorization = request.get('authorization');
    const bearer = authorization?.match(/^Bearer ([^\s]+)$/i)?.[1];
    const userId = tokenUserId(bearer || cookieValue(request) || '', config);
    if (!userId) {
      response.status(401).json({ error: 'Authentication is required.' });
      return;
    }
    request.userId = userId;
    next();
  };

export const setSessionCookie = (
  response: Response,
  userId: string,
  config: AppConfig,
): void => {
  response.cookie(COOKIE_NAME, createAccessToken(userId, config), {
    httpOnly: true,
    secure: config.environment === 'production',
    sameSite: 'strict',
    path: '/api',
    maxAge: TOKEN_TTL_SECONDS * 1000,
  });
};

export const clearSessionCookie = (response: Response, config: AppConfig): void => {
  response.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    secure: config.environment === 'production',
    sameSite: 'strict',
    path: '/api',
  });
};

export const hashPassword = (password: string): Promise<string> =>
  bcrypt.hash(
    createHash('sha256')
      .update('CyberDomino password\0')
      .update(password)
      .digest('base64'),
    12,
  );

export const verifyPassword = (password: string, passwordHash: string): Promise<boolean> =>
  bcrypt.compare(
    createHash('sha256')
      .update('CyberDomino password\0')
      .update(password)
      .digest('base64'),
    passwordHash,
  );
