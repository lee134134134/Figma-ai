import { Module } from '@nestjs/common'
import { AiController } from './ai.controller'
import { AiService } from './ai.service'
import { ImageGenService } from './image-gen.service'

@Module({
  controllers: [AiController],
  providers: [AiService, ImageGenService],
  exports: [AiService],
})
export class AiModule {}
