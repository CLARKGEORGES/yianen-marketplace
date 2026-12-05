import type { Request } from 'express';

export interface ClientInfo { ip: string; userAgent: string | null; requestId: string | null }

/** IP réelle (via `trust proxy` derrière l'ALB/Cloudflare) et agent utilisateur tronqué. */
export function clientInfo(req: Request): ClientInfo {
  return {
    ip: (req.ip ?? req.socket.remoteAddress ?? 'unknown').slice(0, 45),
    userAgent: req.header('user-agent')?.slice(0, 255) ?? null,
    requestId: (req as Request & { id?: string }).id ?? null,
  };
}
