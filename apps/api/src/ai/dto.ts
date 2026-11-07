import { IsIn, IsNotEmpty, IsNumber, IsObject, IsOptional, IsString } from 'class-validator'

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
