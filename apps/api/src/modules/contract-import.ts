import { Body, Controller, Header, HttpCode, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { ConfigService } from '@nestjs/config';
import { CurrentUser } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq } from 'drizzle-orm';
import type { CompanyScope } from '@lupa/core';
import { Area, InScope, RuleException, inScope, type AuthUser, type Db } from '../common/common.js';
import { companies } from '../db/schema.js';
import { pdfRequest, parseDraft } from './contract-reader.js';

type PdfUpload = { buffer: Buffer; mimetype: string; size: number };
const maxBytes = 10 * 1024 * 1024;

@Area('contracts')
@Controller('contracts')
export class ContractImportController {
  constructor(@InjectDrizzle() private readonly db: Db, private readonly config: ConfigService) {}

  /** The route suggests editable values only. No document, client or contract is persisted here. */
  @Post('import-pdf')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: maxBytes, files: 1, fields: 1, fieldSize: 20 } }))
  async read(
    @CurrentUser() user: AuthUser, @InScope() scope: CompanyScope, @Body('perspective') perspective: string,
    @UploadedFile() file?: PdfUpload,
  ) {
    if (!file || file.size > maxBytes || file.mimetype !== 'application/pdf'
      || file.buffer.subarray(0, 5).toString('latin1') !== '%PDF-' || !file.buffer.subarray(-2048).includes('%%EOF')
      || (perspective !== 'OWN' && perspective !== 'MAIN')) {
      throw new RuleException('contractPdfInvalid');
    }
    const apiKey = this.config.get<string>('OPENAI_API_KEY');
    if (!apiKey) throw new RuleException('contractPdfUnavailable', 503);
    // The client list and company tax data never need to leave Lupa.
    const firms = await this.db.select({ name: companies.name }).from(companies)
      .where(and(eq(companies.active, true), inScope(companies.id, scope))).limit(2);
    if (!firms.length) throw new RuleException('companyOutOfScope', 403);
    const company = firms.length === 1 ? firms[0].name : null;
    const signal = AbortSignal.timeout(85_000);
    try {
      const response = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST', redirect: 'error', signal,
        headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify(pdfRequest(file.buffer, perspective, company, user.locale)),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null) as { error?: { code?: string } } | null;
        const code = result?.error?.code;
        if (code === 'insufficient_quota' || code === 'credit_balance_exhausted' || code === 'billing_hard_limit_reached') {
          throw new RuleException('contractPdfQuota', 503);
        }
        if (response.status === 429) throw new RuleException('contractPdfBusy', 429);
        if (response.status === 413 || (response.status === 400 && /file|pdf|context_length|image/.test(code ?? ''))) {
          throw new RuleException('contractPdfUnreadable');
        }
        throw new RuleException('contractPdfUnavailable', 503);
      }
      const draft = parseDraft(await response.json(), perspective, company, user.locale);
      if (!draft) throw new RuleException('contractPdfUnreadable');
      return draft;
    } catch (err) {
      if (err instanceof RuleException) throw err;
      // Neither the request body nor provider diagnostics belong in API responses or logs.
      if (signal.aborted) throw new RuleException('contractPdfTimeout', 504);
      throw new RuleException('contractPdfUnavailable', 503);
    }
  }
}
