import { HttpException, Injectable, NotFoundException } from '@nestjs/common'
import { createEmptyDoc, normalizeDesignDoc } from '@runui-ai/shared'
import type { DesignDoc } from '@runui-ai/shared'
import { Page, Prisma } from '@prisma/client'
import { PrismaService } from '../prisma/prisma.service'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function assureUuid(id: string, message: string): void {
  if (!UUID_RE.test(id)) throw new NotFoundException(message)
}

/** 记录不存在（Prisma P2025）统一映射为 404 */
function isRecordNotFound(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025'
}

function asJson(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue
}

@Injectable()
export class ProjectsService {
  constructor(private readonly prisma: PrismaService) {}

  /** GET /api/projects：含 pageCount 计数 */
  async list(): Promise<
    Array<{ id: string; name: string; createdAt: Date; updatedAt: Date; pageCount: number }>
  > {
    const projects = await this.prisma.project.findMany({ orderBy: { createdAt: 'asc' } })
    const counts = await this.prisma.page.groupBy({
      by: ['projectId'],
      _count: { id: true },
    })
    const countMap = new Map(counts.map((row) => [row.projectId, row._count.id]))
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
    return this.prisma.$transaction(async (tx) => {
      const project = await tx.project.create({ data: { name } })
      await tx.page.create({
        data: {
          projectId: project.id,
          name: '页面 1',
          doc: asJson(createEmptyDoc('页面 1')),
        },
      })
      return { id: project.id, name: project.name, createdAt: project.createdAt, updatedAt: project.updatedAt }
    })
  }

  async findOrFail(id: string) {
    assureUuid(id, '项目不存在')
    const project = await this.prisma.project.findUnique({
      where: { id },
      include: { pages: { orderBy: { createdAt: 'asc' } } },
    })
    if (!project) throw new NotFoundException('项目不存在')
    return project
  }

  async update(id: string, name: string): Promise<{ id: string; name: string; createdAt: Date; updatedAt: Date }> {
    assureUuid(id, '项目不存在')
    try {
      const project = await this.prisma.project.update({ where: { id }, data: { name } })
      return { id: project.id, name: project.name, createdAt: project.createdAt, updatedAt: project.updatedAt }
    } catch (err) {
      if (isRecordNotFound(err)) throw new NotFoundException('项目不存在')
      throw err
    }
  }

  async remove(id: string): Promise<void> {
    assureUuid(id, '项目不存在')
    try {
      await this.prisma.project.delete({ where: { id } })
    } catch (err) {
      if (isRecordNotFound(err)) throw new NotFoundException('项目不存在')
      throw err
    }
  }

  // ---------------- pages ----------------

  async createPage(projectId: string, name: string, doc?: unknown) {
    assureUuid(projectId, '项目不存在')
    const project = await this.prisma.project.findUnique({ where: { id: projectId } })
    if (!project) throw new NotFoundException('项目不存在')
    const normalized = this.normalizeDoc(doc)
    const page = await this.prisma.page.create({
      data: {
        projectId,
        name,
        doc: asJson(normalized ?? createEmptyPageDoc(name)),
      },
    })
    return this.pageResponse(page)
  }

  async updatePage(pageId: string, patch: { name?: string; doc?: unknown }) {
    assureUuid(pageId, '页面不存在')
    const existing = await this.prisma.page.findUnique({ where: { id: pageId } })
    if (!existing) throw new NotFoundException('页面不存在')
    const data: Prisma.PageUpdateInput = {}
    if (patch.name !== undefined) data.name = patch.name
    if (patch.doc !== undefined) data.doc = asJson(this.normalizeDocForce(patch.doc))
    try {
      const page = await this.prisma.page.update({ where: { id: pageId }, data })
      return this.pageResponse(page)
    } catch (err) {
      if (isRecordNotFound(err)) throw new NotFoundException('页面不存在')
      throw err
    }
  }

  async removePage(pageId: string): Promise<void> {
    assureUuid(pageId, '页面不存在')
    try {
      await this.prisma.page.delete({ where: { id: pageId } })
    } catch (err) {
      if (isRecordNotFound(err)) throw new NotFoundException('页面不存在')
      throw err
    }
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
