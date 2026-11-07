import { HttpException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { createEmptyDoc, normalizeDesignDoc } from '@figma-ai/shared'
import type { DesignDoc } from '@figma-ai/shared'
import { Repository } from 'typeorm'
import { Page } from '../entities/page.entity'
import { Project } from '../entities/project.entity'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function assureUuid(id: string, message: string): void {
  if (!UUID_RE.test(id)) throw new NotFoundException(message)
}

@Injectable()
export class ProjectsService {
  constructor(
    @InjectRepository(Project) private readonly projectRepo: Repository<Project>,
    @InjectRepository(Page) private readonly pageRepo: Repository<Page>,
  ) {}

  /** GET /api/projects：含 pageCount 计数 */
  async list(): Promise<
    Array<{ id: string; name: string; createdAt: Date; updatedAt: Date; pageCount: number }>
  > {
    const projects = await this.projectRepo.find({ order: { createdAt: 'ASC' } })
    const counts = await this.pageRepo
      .createQueryBuilder('page')
      .select('page.project_id', 'projectId')
      .addSelect('COUNT(page.id)', 'count')
      .groupBy('page.project_id')
      .getRawMany<{ projectId: string; count: string }>()
    const countMap = new Map(counts.map((row) => [row.projectId, Number(row.count) || 0]))
    return projects.map((project) => ({
      id: project.id,
      name: project.name,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
      pageCount: countMap.get(project.id) || 0,
    }))
  }

  /** POST /api/projects：创建项目并附首个页面「页面 1」 */
  async create(name: string): Promise<{ id: string; name: string; createdAt: Date; updatedAt: Date }> {
    return this.projectRepo.manager.transaction(async (em) => {
      const project = await em.save(Project, em.create(Project, { name }))
      await em.save(Page, {
        projectId: project.id,
        name: '页面 1',
        doc: createEmptyDoc('页面 1'),
      })
      return { id: project.id, name: project.name, createdAt: project.createdAt, updatedAt: project.updatedAt }
    })
  }

  async findOrFail(id: string): Promise<Project> {
    assureUuid(id, '项目不存在')
    const project = await this.projectRepo.findOne({
      where: { id },
      relations: ['pages'],
      order: { pages: { createdAt: 'ASC' } },
    })
    if (!project) throw new NotFoundException('项目不存在')
    return project
  }

  async update(id: string, name: string): Promise<{ id: string; name: string; createdAt: Date; updatedAt: Date }> {
    assureUuid(id, '项目不存在')
    const project = await this.projectRepo.preload({ id, name })
    if (!project) throw new NotFoundException('项目不存在')
    await this.projectRepo.save(project)
    return { id: project.id, name: project.name, createdAt: project.createdAt, updatedAt: project.updatedAt }
  }

  async remove(id: string): Promise<void> {
    assureUuid(id, '项目不存在')
    const project = await this.projectRepo.findOne({ where: { id } })
    if (!project) throw new NotFoundException('项目不存在')
    await this.projectRepo.remove(project)
  }

  // ---------------- pages ----------------

  async createPage(projectId: string, name: string, doc?: unknown) {
    assureUuid(projectId, '项目不存在')
    const project = await this.projectRepo.findOne({ where: { id: projectId } })
    if (!project) throw new NotFoundException('项目不存在')
    const normalized = this.normalizeDoc(doc)
    const page = await this.pageRepo.save({
      projectId,
      name,
      doc: normalized ?? createEmptyPageDoc(name),
    } as Partial<Page>)
    return this.pageResponse(page)
  }

  async updatePage(pageId: string, patch: { name?: string; doc?: unknown }) {
    assureUuid(pageId, '页面不存在')
    const page = await this.pageRepo.findOne({ where: { id: pageId } })
    if (!page) throw new NotFoundException('页面不存在')
    if (patch.name !== undefined) page.name = patch.name
    if (patch.doc !== undefined) page.doc = this.normalizeDocForce(patch.doc)
    await this.pageRepo.save(page)
    return this.pageResponse(page)
  }

  async removePage(pageId: string): Promise<void> {
    assureUuid(pageId, '页面不存在')
    const page = await this.pageRepo.findOne({ where: { id: pageId } })
    if (!page) throw new NotFoundException('页面不存在')
    await this.pageRepo.remove(page)
  }

  private normalizeDoc(doc: unknown): DesignDoc | null {
    if (doc === undefined || doc === null || doc === '') return null
    return this.normalizeDocForce(doc)
  }

  private normalizeDocForce(doc: unknown): DesignDoc {
    // PATCH/POST 的 doc 坛宽容错：结构非法时返回 422
    try {
      return normalizeDesignDoc(doc as never)
    } catch (err) {
      throw new HttpException(
        {
          statusCode: 422,
          message: `文档 JSON 不合法：${(err as Error).message}`,
        },
        422,
      )
    }
  }

  private pageResponse(page: Page) {
    return {
      id: page.id,
      projectId: page.projectId,
      name: page.name,
      doc: page.doc,
      createdAt: page.createdAt,
      updatedAt: page.updatedAt,
    }
  }
}

function createEmptyPageDoc(name: string): DesignDoc {
  return createEmptyDoc(name)
}
