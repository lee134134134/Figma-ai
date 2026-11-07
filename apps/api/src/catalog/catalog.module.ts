import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { Page } from '../entities/page.entity'
import { Project } from '../entities/project.entity'
import { PagesController, ProjectsController } from './catalog.controller'
import { ProjectsService } from './catalog.service'

@Module({
  imports: [TypeOrmModule.forFeature([Project, Page])],
  controllers: [ProjectsController, PagesController],
  providers: [ProjectsService],
})
export class CatalogModule {}
