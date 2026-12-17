import { Module } from '@nestjs/common'
import { PagesController, ProjectsController } from './catalog.controller'
import { ProjectsService } from './catalog.service'

@Module({
  controllers: [ProjectsController, PagesController],
  providers: [ProjectsService],
})
export class CatalogModule {}
