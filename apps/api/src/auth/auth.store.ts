import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import {
  AuthenticationStorage,
  type EmailTokenPurpose, type EmailTokenRecord, type EmailTokenStore,
  type MfaStore, type SessionRecord, type SessionStore, type TotpRecord,
} from '@nestjs/authentication';
import { and, count, eq, gt, isNull, lt, or, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { emailTokens, mfaFailures, mfaRecovery, mfaTotp, sessions } from '../db/schema.js';

type Row = typeof sessions.$inferSelect;
const toRecord = (r: Row): SessionRecord => ({
  id: r.id,
  userId: r.userId,
  createdAt: r.createdAt,
  expiresAt: r.expiresAt,
  lastActiveAt: r.lastActiveAt,
  mfa: (r.mfa ?? undefined) as SessionRecord['mfa'],
  metadata: (r.metadata ?? undefined) as Record<string, unknown> | undefined,
});

/** Sessions, two-step verification and reset tokens, kept in PostgreSQL. */
@Injectable()
export class AuthStore implements SessionStore, MfaStore, EmailTokenStore {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase, storage: AuthenticationStorage) {
    storage.registerSource({ sessions: this, mfa: this, emailTokens: this });
  }

  /* sessions */
  async getSession(id: string) {
    const [r] = await this.db.select().from(sessions).where(eq(sessions.id, id));
    return r ? toRecord(r) : undefined;
  }
  async createSession(s: SessionRecord) {
    await this.db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
    await this.db.insert(sessions).values({
      id: s.id, userId: s.userId, createdAt: s.createdAt, expiresAt: s.expiresAt,
      lastActiveAt: s.lastActiveAt, mfa: s.mfa ?? null, metadata: s.metadata ?? null,
    });
  }
  async touchSession(id: string, lastActiveAt: Date) {
    await this.db.update(sessions).set({ lastActiveAt }).where(eq(sessions.id, id));
  }
  async deleteSession(id: string) {
    const r = await this.db.delete(sessions).where(eq(sessions.id, id)).returning({ id: sessions.id });
    return r.length > 0;
  }
  async listUserSessions(userId: string) {
    return (await this.db.select().from(sessions).where(eq(sessions.userId, userId))).map(toRecord);
  }
  async deleteUserSessions(userId: string) {
    await this.db.delete(sessions).where(eq(sessions.userId, userId));
  }

  /* two-step verification */
  async getTotp(userId: string): Promise<TotpRecord | undefined> {
    const [r] = await this.db.select().from(mfaTotp).where(eq(mfaTotp.userId, userId));
    return r ? { secret: r.secret, confirmed: r.confirmed, pendingSecret: r.pendingSecret ?? undefined, lastUsedStep: r.lastUsedStep ?? undefined } : undefined;
  }
  async saveTotp(userId: string, rec: TotpRecord | null) {
    if (!rec) {
      await this.db.delete(mfaTotp).where(eq(mfaTotp.userId, userId));
      return;
    }
    const v = { secret: rec.secret, confirmed: rec.confirmed, pendingSecret: rec.pendingSecret ?? null, lastUsedStep: rec.lastUsedStep ?? null };
    await this.db.insert(mfaTotp).values({ userId, ...v }).onConflictDoUpdate({
      target: mfaTotp.userId,
      set: { ...v, lastUsedStep: sql`greatest(${mfaTotp.lastUsedStep}, excluded.last_used_step)` },
    });
  }
  async claimTotpStep(userId: string, step: number) {
    const r = await this.db.update(mfaTotp).set({ lastUsedStep: step })
      .where(and(eq(mfaTotp.userId, userId), or(isNull(mfaTotp.lastUsedStep), lt(mfaTotp.lastUsedStep, step))))
      .returning({ u: mfaTotp.userId });
    return r.length > 0;
  }
  async saveRecoveryCodes(userId: string, hashes: string[]) {
    await this.db.transaction(async (tx) => {
      await tx.delete(mfaRecovery).where(eq(mfaRecovery.userId, userId));
      if (hashes.length) await tx.insert(mfaRecovery).values(hashes.map((hash) => ({ userId, hash })));
    });
  }
  async consumeRecoveryCode(userId: string, hash: string) {
    const r = await this.db.delete(mfaRecovery).where(and(eq(mfaRecovery.userId, userId), eq(mfaRecovery.hash, hash))).returning();
    return r.length > 0;
  }
  async countRecoveryCodes(userId: string) {
    const [r] = await this.db.select({ n: count() }).from(mfaRecovery).where(eq(mfaRecovery.userId, userId));
    return Number(r?.n ?? 0);
  }
  async recordMfaFailure(userId: string, windowMs: number, now: number) {
    await this.db.insert(mfaFailures).values({ userId, at: now });
    return this.countMfaFailures(userId, windowMs, now);
  }
  async countMfaFailures(userId: string, windowMs: number, now: number) {
    const [r] = await this.db.select({ n: count() }).from(mfaFailures)
      .where(and(eq(mfaFailures.userId, userId), gt(mfaFailures.at, now - windowMs)));
    return Number(r?.n ?? 0);
  }
  async clearMfaFailures(userId: string) {
    await this.db.delete(mfaFailures).where(eq(mfaFailures.userId, userId));
  }

  /* password reset tokens */
  async saveEmailToken(t: EmailTokenRecord) {
    await this.db.insert(emailTokens).values({
      id: t.id, userId: t.userId, purpose: t.purpose, email: t.email, expiresAt: t.expiresAt,
      data: { fingerprint: t.fingerprint ?? null, createdAt: t.createdAt.toISOString() },
    });
  }
  async consumeEmailToken(id: string, purpose: EmailTokenPurpose) {
    const [r] = await this.db.delete(emailTokens).where(and(eq(emailTokens.id, id), eq(emailTokens.purpose, purpose))).returning();
    if (!r) return undefined;
    const d = (r.data ?? {}) as { fingerprint?: string | null; createdAt?: string };
    return {
      id: r.id, purpose: r.purpose as EmailTokenPurpose, userId: r.userId, email: r.email,
      fingerprint: d.fingerprint ?? undefined, createdAt: new Date(d.createdAt ?? Date.now()), expiresAt: r.expiresAt,
    };
  }
  async deleteUserEmailTokens(userId: string, purpose: EmailTokenPurpose) {
    await this.db.delete(emailTokens).where(and(eq(emailTokens.userId, userId), eq(emailTokens.purpose, purpose)));
  }
}
