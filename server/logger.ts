import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import winston from 'winston';
import type { AuditLogEntry, UserRole } from '../shared/types.ts';

const isTest = process.env['NODE_ENV'] === 'test';

export const logger = winston.createLogger({
  level: process.env['LOG_LEVEL'] || (isTest ? 'error' : 'info'),
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json(),
  ),
  defaultMeta: { service: 'nusantara-atlas-3d' },
  transports: [
    new winston.transports.Console({
      silent: isTest && process.env['LOG_LEVEL'] !== 'debug',
      format:
        process.env['NODE_ENV'] === 'production'
          ? winston.format.json()
          : winston.format.combine(
              winston.format.colorize(),
              winston.format.printf(({ level, message, timestamp, ...meta }) => {
                const rest = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
                return `[${String(timestamp)}] ${level}: ${String(message)}${rest}`;
              }),
            ),
    }),
  ],
});

const MAX_AUDIT_LOGS = 500;
const globalAudit = globalThis as typeof globalThis & {
  __nusantaraAuditLogs?: AuditLogEntry[];
};
const auditBuffer = (globalAudit.__nusantaraAuditLogs ??= []);

export function recordAuditEvent(entry: Omit<AuditLogEntry, 'id' | 'createdAt'>): AuditLogEntry {
  const fullEntry: AuditLogEntry = {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    ...entry,
  };
  auditBuffer.unshift(fullEntry);
  if (auditBuffer.length > MAX_AUDIT_LOGS) {
    auditBuffer.length = MAX_AUDIT_LOGS;
  }
  logger.info('AUDIT_EVENT', {
    auditId: fullEntry.id,
    userEmail: fullEntry.userEmail,
    userRole: fullEntry.userRole,
    action: fullEntry.action,
    resource: fullEntry.resource,
    status: fullEntry.status,
  });
  return fullEntry;
}

export function getAuditLogs(options?: {
  limit?: number;
  action?: string;
  role?: UserRole | 'system' | 'anonymous';
}): AuditLogEntry[] {
  const limit = Math.min(Math.max(options?.limit ?? 100, 1), 500);
  let filtered = auditBuffer;
  if (options?.action) {
    const q = options.action.toLowerCase();
    filtered = filtered.filter((item) => item.action.toLowerCase().includes(q));
  }
  if (options?.role) {
    filtered = filtered.filter((item) => item.userRole === options.role);
  }
  return filtered.slice(0, limit);
}

export function clearAuditLogsForTest(): void {
  auditBuffer.length = 0;
}

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly isOperational: boolean;

  constructor(
    message: string,
    statusCode = 500,
    code = 'INTERNAL_ERROR',
    isOperational = true,
  ) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.isOperational = isOperational;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Parameter permintaan tidak valid.') {
    super(message, 400, 'VALIDATION_ERROR');
  }
}

export class AuthenticationError extends AppError {
  constructor(message = 'Autentikasi diperlukan. Silakan masuk dengan akun Google Anda.') {
    super(message, 401, 'UNAUTHORIZED');
  }
}

export class AuthorizationError extends AppError {
  constructor(message = 'Anda tidak memiliki hak akses untuk tindakan ini.') {
    super(message, 403, 'FORBIDDEN');
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Data spasial atau sumber daya tidak ditemukan.') {
    super(message, 404, 'NOT_FOUND');
  }
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof AppError) {
    logger.warn('Operational error', {
      code: err.code,
      statusCode: err.statusCode,
      path: req.originalUrl,
      method: req.method,
      message: err.message,
    });
    res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
    });
    return;
  }

  const message = err instanceof Error ? err.message : 'Unknown error';
  const stack = err instanceof Error ? err.stack : undefined;
  logger.error('Unhandled server error', {
    path: req.originalUrl,
    method: req.method,
    message,
    stack,
  });

  res.status(500).json({
    error: 'Terjadi kesalahan internal pada server. Tim teknis telah mencatat insiden ini.',
    code: 'INTERNAL_SERVER_ERROR',
  });
}
