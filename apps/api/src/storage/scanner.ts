import { Logger } from '@nestjs/common';
import { Socket } from 'node:net';

export type ScanResult = { status: 'CLEAN' } | { status: 'INFECTED'; signature: string } | { status: 'ERROR'; message: string };

/** Antivirus des pièces déposées par les vendeurs. */
export abstract class DocumentScanner {
  abstract scan(data: Buffer): Promise<ScanResult>;
}

/**
 * Client clamd (protocole INSTREAM) : le fichier est envoyé par blocs préfixés de leur taille,
 * terminé par un bloc de longueur 0. Réponse « stream: OK » ou « stream: <signature> FOUND ».
 */
export class ClamdScanner extends DocumentScanner {
  constructor(private readonly host: string, private readonly port: number, private readonly timeoutMs = 30_000) { super(); }

  scan(data: Buffer): Promise<ScanResult> {
    return new Promise((resolve) => {
      const socket = new Socket();
      let reply = '';
      const done = (r: ScanResult) => { socket.destroy(); resolve(r); };
      socket.setTimeout(this.timeoutMs, () => done({ status: 'ERROR', message: 'Délai antivirus dépassé' }));
      socket.on('error', (e) => done({ status: 'ERROR', message: `Antivirus injoignable : ${e.message}` }));
      socket.on('data', (d) => { reply += d.toString('utf8'); });
      socket.on('end', () => {
        const r = reply.replace(/\0/g, '').trim();
        if (/: OK$/.test(r)) return done({ status: 'CLEAN' });
        const m = r.match(/: (.+) FOUND$/);
        if (m) return done({ status: 'INFECTED', signature: m[1]! });
        return done({ status: 'ERROR', message: `Réponse antivirus inattendue : ${r.slice(0, 200)}` });
      });
      socket.connect(this.port, this.host, () => {
        socket.write('zINSTREAM\0');
        const CHUNK = 64 * 1024;
        for (let i = 0; i < data.length; i += CHUNK) {
          const part = data.subarray(i, i + CHUNK);
          const size = Buffer.alloc(4);
          size.writeUInt32BE(part.length);
          socket.write(size);
          socket.write(part);
        }
        socket.write(Buffer.alloc(4)); // fin du flux
      });
    });
  }
}

/** DEVELOPMENT uniquement (la configuration refuse ce mode ailleurs) : aucun antivirus, journalisé. */
export class NoopScanner extends DocumentScanner {
  private readonly logger = new Logger('Antivirus');
  async scan(): Promise<ScanResult> {
    this.logger.warn('[DEVELOPMENT] Antivirus non configuré : document considéré comme sain');
    return { status: 'CLEAN' };
  }
}
