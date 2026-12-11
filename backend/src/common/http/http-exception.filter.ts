import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { RuleViolation } from '../../engine/shared/rule-violation';
import { BusinessRuleError, DomainError, ErrorCode, RateLimitedError } from '../errors/domain-errors';
import { redactUrl } from '../logging/redaction';
import { translatePostgresError } from '../errors/postgres-errors';

export interface ErrorResponseBody {
  statusCode: number;
  error: ErrorCode;
  message: string;
  details?: unknown;
  path: string;
  timestamp: string;
}

const STATUS_BY_CODE: Record<ErrorCode, number> = {
  VALIDATION_FAILED: HttpStatus.BAD_REQUEST,
  UNAUTHENTICATED: HttpStatus.UNAUTHORIZED,
  FORBIDDEN: HttpStatus.FORBIDDEN,
  NOT_FOUND: HttpStatus.NOT_FOUND,
  CONFLICT: HttpStatus.CONFLICT,
  BUSINESS_RULE_VIOLATION: HttpStatus.UNPROCESSABLE_ENTITY,
  RATE_LIMITED: HttpStatus.TOO_MANY_REQUESTS,
  INTERNAL_ERROR: HttpStatus.INTERNAL_SERVER_ERROR,
};

const CODE_BY_STATUS: Record<number, ErrorCode> = {
  400: 'VALIDATION_FAILED',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  422: 'BUSINESS_RULE_VIOLATION',
  429: 'RATE_LIMITED',
};

/** Produces one consistent JSON error shape for every failure. */
@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('HTTP');

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<Request>();
    const response = ctx.getResponse<Response>();
    const body = this.toBody(exception, redactUrl(request.originalUrl ?? request.url));
    if (exception instanceof RateLimitedError && exception.retryAfterSeconds) {
      response.setHeader('Retry-After', String(exception.retryAfterSeconds));
    }
    if (body.statusCode >= 500) {
      // Log the stack, never request bodies (which may contain credentials) or query strings.
      this.logger.error(
        `${request.method} ${redactUrl(request.originalUrl)} failed`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }
    response.status(body.statusCode).json(body);
  }

  private toBody(exception: unknown, path: string): ErrorResponseBody {
    const base = { path, timestamp: new Date().toISOString() };
    const domain =
      exception instanceof DomainError
        ? exception
        : exception instanceof RuleViolation
          ? new BusinessRuleError(exception.message, { rule: exception.rule, ...exception.details })
          : translatePostgresError(exception);
    if (domain) {
      return {
        statusCode: STATUS_BY_CODE[domain.code],
        error: domain.code,
        message: domain.message,
        details: domain.details,
        ...base,
      };
    }
    if (exception instanceof ThrottlerException) {
      return {
        statusCode: 429,
        error: 'RATE_LIMITED',
        message: 'Too many requests, please try again later',
        ...base,
      };
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const res = exception.getResponse();
      let message = exception.message;
      let details: unknown;
      if (typeof res === 'object' && res !== null) {
        const msg = (res as { message?: unknown }).message;
        if (Array.isArray(msg)) {
          message = 'Request validation failed';
          details = { errors: msg };
        } else if (typeof msg === 'string') {
          message = msg;
        }
      }
      return {
        statusCode: status,
        error: CODE_BY_STATUS[status] ?? (status >= 500 ? 'INTERNAL_ERROR' : 'VALIDATION_FAILED'),
        message,
        details,
        ...base,
      };
    }
    return {
      statusCode: 500,
      error: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred',
      ...base,
    };
  }
}
