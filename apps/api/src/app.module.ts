import { Module } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'
import { TypeOrmModule } from '@nestjs/typeorm'
import { AiModule } from './ai/ai.module'
import { CatalogModule } from './catalog/catalog.module'
import { AiSetting } from './entities/ai-settings.entity'
import { Page } from './entities/page.entity'
import { Project } from './entities/project.entity'
import { HealthController } from './health.controller'
import { SeedService } from './seed/seed.service'

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // 本地 dev：仓库根 .env；生产容器由 compose 注入 env（文件不存在则忽略）
      envFilePath: ['../../.env', '.env'],
    }),
    TypeOrmModule.forRoot({
      type: 'postgres',
      url: process.env.DATABASE_URL,
      entities: [Project, Page, AiSetting],
      synchronize: true, // 开发/演示阶段：直接同步 schema
      autoLoadEntities: true,
      logging: false,
    }),
    TypeOrmModule.forFeature([Project, Page]),
    CatalogModule,
    AiModule,
  ],
  controllers: [HealthController],
  providers: [SeedService],
})
export class AppModule {}
