import { Controller, Get, HttpException, HttpStatus, Inject, NotFoundException, Param, Post, Req, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import busboy from 'busboy';
import type { Request, Response } from 'express';
import { Public } from '../access/decorators';
import { API_ENV, type ApiEnv } from '../config/env';
import { detectFileType } from './file-inspection';
import { verifyGrant } from './local-storage';
import { StorageService } from './storage.service';

const fail = (status: number, code: string, message: string) => new HttpException({ code, message }, status);

/**
 * Stockage local (STORAGE_DRIVER=local) : réception des fichiers envoyés par le navigateur et consultation
 * des fichiers privés. L'accès est donné par le lien signé lui-même (comme un lien présigné S3), valable
 * quelques minutes et limité à une clé, un dossier et une taille. Sans stockage local, ces routes répondent 404.
 */
@ApiExcludeController()
@Public()
@Controller('storage')
export class StorageController {
  constructor(private readonly storage: StorageService, @Inject(API_ENV) private readonly env: ApiEnv) {}

  @Post('uploads/:token')
  async upload(@Param('token') token: string, @Req() req: Request, @Res() res: Response): Promise<void> {
    const local = this.storage.local;
    if (!local) throw new NotFoundException();
    const grant = verifyGrant(this.env.STORAGE_SIGNING_KEY!, token);
    if (!grant || grant.a !== 'u') throw fail(HttpStatus.FORBIDDEN, 'UPLOAD_LINK_INVALID', 'Lien d’envoi invalide ou expiré');
    if (!req.headers['content-type']?.startsWith('multipart/form-data')) throw fail(HttpStatus.UNSUPPORTED_MEDIA_TYPE, 'MULTIPART_REQUIRED', 'Envoi multipart attendu');
    const declared = Number(req.headers['content-length'] ?? 0);
    if (declared > grant.m! + 64 * 1024) throw fail(HttpStatus.PAYLOAD_TOO_LARGE, 'FILE_TOO_LARGE', 'Fichier trop volumineux');

    const result = await new Promise<{ status: number; code?: string; message?: string }>((done) => {
      let bb: busboy.Busboy;
      try {
        bb = busboy({ headers: req.headers, limits: { files: 1, fields: 20, fieldSize: 1024, parts: 25, fileSize: grant.m! + 1 } });
      } catch {
        return done({ status: 400, code: 'MULTIPART_INVALID', message: 'Envoi illisible' });
      }
      let writing: Promise<{ status: number; code?: string; message?: string }> | null = null;
      bb.on('file', (name, stream) => {
        if (name !== 'file' || writing) { stream.resume(); return; }
        writing = local.write(grant.b, grant.k, stream, grant.m!).then(
          (w) => (w.ok ? { status: 204 } : w.reason === 'TOO_LARGE'
            ? { status: 413, code: 'FILE_TOO_LARGE', message: 'Fichier trop volumineux' }
            : { status: 400, code: 'FILE_EMPTY', message: 'Fichier vide' }),
          () => ({ status: 500, code: 'STORAGE_ERROR', message: 'Enregistrement du fichier impossible' }),
        );
      });
      bb.on('error', () => done({ status: 400, code: 'MULTIPART_INVALID', message: 'Envoi illisible' }));
      bb.on('close', () => done(writing ?? Promise.resolve({ status: 400, code: 'FILE_MISSING', message: 'Aucun fichier reçu' })));
      req.pipe(bb);
    });
    if (result.status === 204) { res.status(204).end(); return; }
    res.status(result.status).json({ error: { code: result.code, message: result.message } });
  }

  @Get('files/:token')
  async file(@Param('token') token: string, @Res() res: Response): Promise<void> {
    const local = this.storage.local;
    if (!local) throw new NotFoundException();
    const grant = verifyGrant(this.env.STORAGE_SIGNING_KEY!, token);
    if (!grant || grant.a !== 'd') throw fail(HttpStatus.FORBIDDEN, 'FILE_LINK_INVALID', 'Lien de consultation invalide ou expiré');
    const head = await local.head(grant.b, grant.k);
    if (!head) throw new NotFoundException({ code: 'FILE_NOT_FOUND', message: 'Fichier introuvable' });
    // Type déduit du contenu réel (jamais d'une extension ou d'un en-tête déclaré) ; affichage isolé, jamais exécuté.
    const type = detectFileType(await local.read(grant.b, grant.k, 'bytes=0-31')) ?? 'application/octet-stream';
    res.setHeader('Content-Type', type);
    res.setHeader('Content-Length', String(head.size));
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; object-src 'self'");
    res.setHeader('Content-Disposition', type === 'application/octet-stream' ? 'attachment' : 'inline');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    local.stream(grant.b, grant.k).on('error', () => res.destroy()).pipe(res);
  }
}
