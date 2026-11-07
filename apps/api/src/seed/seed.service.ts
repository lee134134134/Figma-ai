import { Injectable, OnModuleInit } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { sampleDocument } from '@figma-ai/shared'
import { Repository } from 'typeorm'
import { Page } from '../entities/page.entity'
import { Project } from '../entities/project.entity'

@Injectable()
export class SeedService implements OnModuleInit {
  constructor(
    @InjectRepository(Project) private readonly projectRepo: Repository<Project>,
    @InjectRepository(Page) private readonly pageRepo: Repository<Page>,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      const exists = await this.projectRepo.findOne({ where: {} })
      if (exists) return
      const project = await this.projectRepo.save(
        this.projectRepo.create({ name: '欢迎使用 Figma AI' }),
      )
      await this.pageRepo.save(
        this.pageRepo.create({
          projectId: project.id,
          name: '示例',
          doc: sampleDocument,
        }),
      )
      console.log('[seed] 已创建示例项目与示例页面')
    } catch (err) {
      console.error('[seed] 初始化种子数据失败（忽略）:', err instanceof Error ? err.message : err)
    }
  }
}
