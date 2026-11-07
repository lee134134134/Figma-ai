import 'reflect-metadata'
import { ValidationPipe } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { AppModule } from './app.module'
import { AiService, describeEnvKeyStatus } from './ai/ai.service'

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule)
  app.setGlobalPrefix('api')
  app.enableCors({ origin: true })
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  )

  const port = Number(process.env.PORT) || 3001
  await app.listen(port, '0.0.0.0')
  console.log(`[api] listening on http://0.0.0.0:${port} (global prefix /api)`)

  // 启动日志：各 provider 密钥来源布尔（绝不打印密钥内容）
  for (const status of describeEnvKeyStatus()) {
    console.log(
      `[api] provider ${status.id}: hasKey=${status.hasKey}${
        status.viaAuthFile ? ' (来自 opencode auth.json)' : ''
      }`,
    )
  }
  try {
    const snapshot = await app.get(AiService).getProviders()
    console.log(
      `[api] AI active: ${snapshot.active.provider}/${snapshot.active.model}`,
    )
  } catch (err) {
    console.error('[api] AI provider 快照获取失败（不影响启动）:', err instanceof Error ? err.message : err)
  }
}

void bootstrap().catch((err) => {
  console.error('[api] 启动失败:', err)
  process.exit(1)
})
