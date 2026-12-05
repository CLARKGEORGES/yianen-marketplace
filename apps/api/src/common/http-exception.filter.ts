import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { DomainError } from '@yianen/domain';

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown; requestId?: string };
}

const STATUS_CODES: Record<number, string> = {
  400: 'BAD_REQUEST', 401: 'UNAUTHENTICATED', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 405: 'METHOD_NOT_ALLOWED',
  409: 'CONFLICT', 413: 'PAYLOAD_TOO_LARGE', 422: 'VALIDATION_FAILED', 429: 'TOO_MANY_REQUESTS', 503: 'SERVICE_UNAVAILABLE',
};

const CLIENT_MESSAGES: Record<number, string> = {
  400: 'Requête invalide (corps JSON mal formé ?)',
  413: 'Corps de requête trop volumineux',
  415: 'Type de contenu non pris en charge',
};

function isClientHttpError(e: unknown): e is { status: number } {
  if (typeof e !== 'object' || e === null) return false;
  const { status, expose } = e as { status?: unknown; expose?: unknown };
  return expose === true && typeof status === 'number' && status >= 400 && status < 500;
}

/**
 * Format d'erreur unique : { error: { code, message, details, requestId } }.
 * Les erreurs inattendues ne divulguent jamais leur message interne (journalisé côté serveur).
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('HTTP');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request & { id?: string }>();
    const requestId = req.id;

    let status: number = HttpStatus.INTERNAL_SERVER_ERROR;
    let body: ApiErrorBody['error'] = { code: 'INTERNAL_ERROR', message: 'Erreur interne. Réessayez plus tard.' };

    if (exception instanceof DomainError) {
      status = HttpStatus.CONFLICT;
      body = { code: exception.code, message: exception.message };
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const response = exception.getResponse();
      const r = typeof response === 'object' && response !== null ? (response as Record<string, unknown>) : {};
      body = {
        code: typeof r.code === 'string' ? r.code : STATUS_CODES[status] ?? `HTTP_${status}`,
        message: typeof r.message === 'string' ? r.message : exception.message,
        ...(r.details !== undefined ? { details: r.details } : {}),
      };
    } else if (isClientHttpError(exception)) {
      // Erreurs du parseur de corps (JSON invalide, corps trop volumineux…) : 4xx exposables
      status = exception.status;
      body = { code: STATUS_CODES[status] ?? `HTTP_${status}`, message: CLIENT_MESSAGES[status] ?? 'Requête invalide' };
    } else {
      this.logger.error({ requestId, err: exception instanceof Error ? exception.stack : String(exception) });
    }
    res.status(status).json({ error: { ...body, requestId } } satisfies ApiErrorBody);
  }
}
