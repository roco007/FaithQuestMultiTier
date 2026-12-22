import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
// The Prisma 7 `prisma-client` generator emits TypeScript into `src/generated`,
// so the compiled client is part of the Nest build (see prisma/schema.prisma).
import { PrismaClient } from '../generated/prisma/client.js';

/**
 * Single Prisma client for the whole process.
 *
 * Prisma 7 uses driver adapters: the connection pool belongs to the `pg`
 * driver (speaking PostgreSQL directly to Supabase's pooler), and the URL must
 * match the database targeted by `prisma.config.ts`. One instance per process
 * is the documented rule (prisma-orm-setup/v7-client-setup, step 5).
 */
@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);

  constructor(config: ConfigService) {
    const connectionString = config.get<string>('databaseUrl');
    if (!connectionString) {
      throw new Error(
        'DATABASE_URL is not set — copy backend/.env.example to backend/.env first.',
      );
    }
    super({
      adapter: new PrismaPg({ connectionString }),
      log: config.get<string>('nodeEnv') === 'development'
        ? ['warn', 'error']
        : ['error'],
    });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
    this.logger.log('Connected to PostgreSQL');
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}