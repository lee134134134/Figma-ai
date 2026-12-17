import { Injectable, OnModuleInit } from '@nestjs/common'
import { sampleDocument } from '@runui-ai/shared'
import { Prisma } from '@prisma/client'
import { PrismaService } from '../prisma/prisma.service'

@Injectable()
export class SeedService implements OnModuleInit {
  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit(): Promise<void> {
    try {
      const exists = await this.prisma.project.findFirst()
      if (exists) return
      await this.prisma.$transaction(async (tx) => {
        const project = await tx.project.create({ data: { name: '欢迎使用 RunUI AI' } })
        await tx.page.create({
          data: {
            projectId: project.id,
            name: '示例',
            doc: sampleDocument as unknown as Prisma.InputJsonValue,
          },
        })
      })
      console.log('[seed] 已创建示例项目与示例页面')
    } catch (err) {
      console.error('[seed] 初始化种子数据失败（忽略）:', err instanceof Error ? err.message : err)
    }
  }
}
