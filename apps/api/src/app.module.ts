import { Module } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'
import { AiModule } from './ai/ai.module'
import { CatalogModule } from './catalog/catalog.module'
import { HealthController } from './health.controller'
import { PrismaModule } from './prisma/prisma.module'
import { SeedService } from './seed/seed.service'

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // 本地 dev：仓库根 .env；生产容器由 compose 注入 env（文件不存在则忽略）
      envFilePath: ['../../.env', '.env'],
    }),
    PrismaModule,
    CatalogModule,
    AiModule,
  ],
  controllers: [HealthController],
  providers: [SeedService],
})
export class AppModule {}
