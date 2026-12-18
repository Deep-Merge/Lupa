import { Controller, Get, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { DrizzleModule } from '@nestjs/drizzle';
import { AuthenticationModule, Public } from '@nestjs/authentication';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { drizzle } from 'drizzle-orm/node-postgres';
import { AuthModule } from './auth/auth.module.js';
import { CommonModule } from './common/common.js';
import { LedgerService } from './common/ledger.js';
import { ClientsModule } from './modules/clients.module.js';
import { ProjectsModule } from './modules/projects.module.js';
import { BillingModule } from './modules/billing.module.js';
import { MoneyModule } from './modules/money.module.js';
import { InsightsModule } from './modules/insights.module.js';
import { DocumentsModule } from './modules/documents.module.js';
import { AdminModule } from './modules/admin.module.js';
import { SalesModule } from './modules/sales.module.js';
import { OpsModule } from './modules/ops.module.js';
import { OrdersModule } from './modules/orders.module.js';

@Controller()
class HealthController {
  @Public()
  @Get('health')
  health() {
    return { ok: true };
  }
}

@Module({ providers: [LedgerService], exports: [LedgerService] })
class LedgerModule {}

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DrizzleModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({ drizzle, connection: config.getOrThrow<string>('DATABASE_URL') }),
    }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 300 }]),
    AuthenticationModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        session: {
          absoluteTtl: '7d',
          idleTtl: '12h',
          trustedOrigins: [config.get<string>('WEB_URL') ?? 'http://localhost:3000'],
          metadata: (req) => ({ userAgent: String(req.headers['user-agent'] ?? '').slice(0, 200) }),
        },
        mfa: {
          issuer: 'Lupa',
          encryption: { keys: [config.getOrThrow<string>('TOTP_ENCRYPTION_KEY')] },
        },
        passwordReset: { url: `${config.get<string>('WEB_URL') ?? 'http://localhost:3000'}/reset-password`, ttl: '48h' },
        refreshToken: false,
      }),
    }),
    CommonModule,
    { module: LedgerModule, global: true },
    AuthModule,
    ClientsModule,
    ProjectsModule,
    BillingModule,
    MoneyModule,
    InsightsModule,
    DocumentsModule,
    AdminModule,
    SalesModule,
    OpsModule, OrdersModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
