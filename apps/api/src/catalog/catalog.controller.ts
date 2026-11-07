import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common'
import { CreatePageDto, CreateProjectDto, UpdatePageDto, UpdateProjectDto } from './dto'
import { ProjectsService } from './catalog.service'

// 注意：页面二级路由挂在 projects 下（POST /api/projects/:id/pages）
@Controller('projects')
export class ProjectsController {
  constructor(private readonly catalog: ProjectsService) {}

  @Get()
  list() {
    return this.catalog.list()
  }

  @Post()
  create(@Body() dto: CreateProjectDto) {
    return this.catalog.create(dto.name)
  }

  @Get(':id')
  detail(@Param('id') id: string) {
    return this.catalog.findOrFail(id).then((project) => ({
      id: project.id,
      name: project.name,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
      pages: (project.pages || []).map((page) => ({
        id: page.id,
        name: page.name,
        doc: page.doc,
        createdAt: page.createdAt,
        updatedAt: page.updatedAt,
      })),
    }))
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateProjectDto) {
    return this.catalog.update(id, dto.name)
  }

  @Delete(':id')
  async remove(@Param('id') id: string) {
    await this.catalog.remove(id)
    return { ok: true }
  }

  @Post(':id/pages')
  createPage(@Param('id') id: string, @Body() dto: CreatePageDto) {
    return this.catalog.createPage(id, dto.name, dto.doc)
  }
}

@Controller('pages')
export class PagesController {
  constructor(private readonly catalog: ProjectsService) {}

  @Patch(':pageId')
  update(@Param('pageId') pageId: string, @Body() dto: UpdatePageDto) {
    return this.catalog.updatePage(pageId, dto)
  }

  @Delete(':pageId')
  async remove(@Param('pageId') pageId: string) {
    await this.catalog.removePage(pageId)
    return { ok: true }
  }
}
