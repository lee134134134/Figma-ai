import { Body, Controller, Get, Put, Post } from '@nestjs/common'
import { AiGenerateDto, AiSettingsDto } from './dto'
import { AiService } from './ai.service'

@Controller('ai')
export class AiController {
  constructor(private readonly ai: AiService) {}

  @Get('providers')
  providers() {
    return this.ai.getProviders()
  }

  @Put('settings')
  settings(@Body() dto: AiSettingsDto) {
    return this.ai.saveSettings(dto).then(() => this.ai.getProviders())
  }

  @Post('generate')
  generate(@Body() dto: AiGenerateDto) {
    return this.ai.generate(dto)
  }
}
