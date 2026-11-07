import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { AiSetting } from '../entities/ai-settings.entity'
import { AiController } from './ai.controller'
import { AiService } from './ai.service'

@Module({
  imports: [TypeOrmModule.forFeature([AiSetting])],
  controllers: [AiController],
  providers: [AiService],
  exports: [AiService],
})
export class AiModule {}
