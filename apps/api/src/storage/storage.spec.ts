import { createServer, type Server } from 'node:net';
import { detectFileType } from './file-inspection';
import { ClamdScanner, NoopScanner } from './scanner';

describe('détection du type réel', () => {
  it('reconnaît PDF, JPEG, PNG, WebP par leur signature', () => {
    expect(detectFileType(Buffer.from('%PDF-1.7'))).toBe('application/pdf');
    expect(detectFileType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(detectFileType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('image/png');
    expect(detectFileType(Buffer.from('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp');
  });
  it('rejette un exécutable ou un HTML déguisé', () => {
    expect(detectFileType(Buffer.from('MZ\x90\0'))).toBeNull();
    expect(detectFileType(Buffer.from('<html><script>'))).toBeNull();
    expect(detectFileType(Buffer.alloc(0))).toBeNull();
  });
});

describe('ClamdScanner (protocole INSTREAM)', () => {
  let server: Server;
  let port = 0;
  let lastPayload = Buffer.alloc(0);
  const reply = { value: 'stream: OK\0' };

  beforeAll((done) => {
    server = createServer((sock) => {
      const chunks: Buffer[] = [];
      sock.on('data', (d) => {
        chunks.push(d);
        const all = Buffer.concat(chunks);
        if (all.length >= 14 && all.subarray(-4).readUInt32BE(0) === 0) {
          lastPayload = all;
          if (reply.value === 'HANG') return;
          sock.end(reply.value);
        }
      });
    }).listen(0, '127.0.0.1', () => { port = (server.address() as { port: number }).port; done(); });
  });
  afterAll((done) => { server.close(() => done()); });

  it('fichier sain', async () => {
    reply.value = 'stream: OK\0';
    expect(await new ClamdScanner('127.0.0.1', port).scan(Buffer.from('contenu'))).toEqual({ status: 'CLEAN' });
    expect(lastPayload.subarray(0, 10).toString()).toBe('zINSTREAM\0');
    expect(lastPayload.readUInt32BE(10)).toBe(7);
  });
  it('virus détecté (signature EICAR)', async () => {
    reply.value = 'stream: Eicar-Test-Signature FOUND\0';
    expect(await new ClamdScanner('127.0.0.1', port).scan(Buffer.alloc(200_000, 1))).toEqual({ status: 'INFECTED', signature: 'Eicar-Test-Signature' });
  });
  it('réponse inattendue, délai, service injoignable → ERROR (jamais CLEAN)', async () => {
    reply.value = 'INSTREAM size limit exceeded. ERROR\0';
    expect((await new ClamdScanner('127.0.0.1', port).scan(Buffer.from('x'))).status).toBe('ERROR');
    reply.value = 'HANG';
    expect((await new ClamdScanner('127.0.0.1', port, 200).scan(Buffer.from('x'))).status).toBe('ERROR');
    expect((await new ClamdScanner('127.0.0.1', 1).scan(Buffer.from('x'))).status).toBe('ERROR');
  });
  it('mode développement', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await new NoopScanner().scan()).toEqual({ status: 'CLEAN' });
  });
});
