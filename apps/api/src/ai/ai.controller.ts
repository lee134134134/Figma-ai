import { Body, Controller, Get, Put, Post, Param } from '@nestjs/common'
import { AiGenerateDto, AiSettingsDto, ImagePlanDto, ImageGenerateDto } from './dto'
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

  @Post('generate/sections')
  startSections(@Body() dto: AiGenerateDto) {
    return this.ai.startSectionTask(dto)
  }

  @Get('generate/sections/:id')
  sectionsTask(@Param('id') id: string) {
    return this.ai.getSectionTask(id)
  }

  @Post('images/plan')
  imagePlan(@Body() dto: ImagePlanDto) {
    return this.ai.planImages(dto as any)
  }

  @Post('images/generate')
  imageGenerate(@Body() dto: ImageGenerateDto) {
    return this.ai.generateImageForNode(dto as any)
  }

  @Post('images/tasks')
  imageTaskCreate(@Body() dto: ImageGenerateDto) {
    return this.ai.startImageTask(dto as any)
  }

  @Get('images/tasks/:id')
  imageTask(@Param('id') id: string) {
    return this.ai.getImageTask(id)
  }

  @Post('verify')
  verify(@Body() body: any) {
    return this.ai.verify(body)
  }

  @Post('render')
  render(@Body() body: any) {
    return this.ai.render(body)
  }

  @Post('autofix')
  autofix(@Body() body: any) {
    return this.ai.autofix(body)
  }

  @Get('tasks/:id')
  task(@Param('id') id: string) {
    return this.ai.getTask(id)
  }

  @Post('tasks/:id/stop')
  stopTask(@Param('id') id: string) {
    return this.ai.stopTask(id)
  }

  @Post('tasks/:id/pause')
  pauseTask(@Param('id') id: string) {
    return this.ai.pauseTask(id)
  }

  @Post('tasks/:id/resume')
  resumeTask(@Param('id') id: string) {
    return this.ai.resumeTask(id)
  }

  @Post('codegen')
  codegen(@Body() body: any) {
    return this.ai.codegen(body)
  }

  @Post('autofix-design')
  autofixDesign(@Body() body: any) {
    return this.ai.startDesignAutofix(body)
  }

  @Get('design-tasks/:id')
  designTask(@Param('id') id: string) {
    return this.ai.getDesignTask(id)
  }

  @Post('design-tasks/:id/stop')
  stopDesignTask(@Param('id') id: string) {
    return this.ai.stopDesignTask(id)
  }

  @Post('design-tasks/:id/pause')
  pauseDesignTask(@Param('id') id: string) {
    return this.ai.pauseDesignTask(id)
  }

  @Post('design-tasks/:id/resume')
  resumeDesignTask(@Param('id') id: string) {
    return this.ai.resumeDesignTask(id)
  }
}
