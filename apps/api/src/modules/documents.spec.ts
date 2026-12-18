import { contentMatches } from './documents.module.js';

const b = (...x: (number | string)[]) => Buffer.concat(x.map((v) => (typeof v === 'string' ? Buffer.from(v, 'latin1') : Buffer.from([v]))));

describe('upload content check', () => {
  it('accepts files whose bytes match the declared type', () => {
    expect(contentMatches('application/pdf', b('%PDF-1.7\n'))).toBe(true);
    expect(contentMatches('image/png', b(0x89, 'PNG', 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe(true);
    expect(contentMatches('image/jpeg', b(0xff, 0xd8, 0xff, 0xe0))).toBe(true);
    expect(contentMatches('image/webp', b('RIFF', 0, 0, 0, 0, 'WEBPVP8 '))).toBe(true);
    expect(contentMatches('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', b('PK', 3, 4, 20))).toBe(true);
    expect(contentMatches('application/msword', b(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1))).toBe(true);
    expect(contentMatches('text/csv', b('Código;Valor\nA;1\n'))).toBe(true);
  });

  it('refuses renamed or disguised files', () => {
    expect(contentMatches('image/png', b('<html><script>alert(1)</script>'))).toBe(false);
    expect(contentMatches('application/pdf', b('PK', 3, 4))).toBe(false);
    expect(contentMatches('text/csv', b('  <svg onload=alert(1)>'))).toBe(false);
    expect(contentMatches('text/csv', b('a,b', 0, 'c'))).toBe(false);
    expect(contentMatches('application/vnd.ms-excel', b('PK', 3, 4))).toBe(false);
    expect(contentMatches('application/x-msdownload', b('MZ'))).toBe(false);
  });
});
