import { IsBoolean, IsIn, IsNotEmpty, IsNumber, IsObject, IsOptional, IsString } from 'class-validator'

export class AiGenerateDto {
  @IsString()
  @IsNotEmpty()
  prompt: string

  @IsOptional()
  @IsIn(['create', 'edit'])
  mode?: 'create' | 'edit'

  @IsOptional()
  doc?: any

  @IsOptional()
  @IsString()
  provider?: string

  @IsOptional()
  @IsString()
  model?: string

  @IsOptional()
  @IsNumber()
  width?: number

  @IsOptional()
  @IsBoolean()
  sections?: boolean

  @IsOptional()
  generateImages?: boolean
}

export class ImagePlanDto {
  @IsNotEmpty()
  doc: any

  @IsString()
  @IsNotEmpty()
  prompt: string

  @IsOptional()
  @IsString()
  provider?: string

  @IsOptional()
  @IsString()
  model?: string
}

export class ImageGenerateDto {
  @IsNotEmpty()
  doc: any

  @IsString()
  @IsNotEmpty()
  nodeId: string

  @IsOptional()
  @IsString()
  prompt?: string

  @IsOptional()
  @IsString()
  engine?: 'svg' | 'sana' | 'auto'

  @IsOptional()
  @IsString()
  provider?: string

  @IsOptional()
  @IsString()
  model?: string
}

export interface AiProviderConfigDto {
  apiKey?: string
  baseUrl?: string
  modelsUrl?: string
  model?: string
}

export class AiSettingsDto {
  @IsOptional()
  @IsString()
  provider?: string

  @IsOptional()
  @IsString()
  model?: string

  @IsOptional()
  @IsObject()
  providers?: Record<string, AiProviderConfigDto>
}
