import { IsNotEmpty, IsOptional, IsString } from 'class-validator'

export class CreateProjectDto {
  @IsString()
  @IsNotEmpty()
  name: string
}

export class UpdateProjectDto {
  @IsString()
  @IsNotEmpty()
  name: string
}

export class CreatePageDto {
  @IsString()
  @IsNotEmpty()
  name: string

  @IsOptional()
  doc?: any
}

export class UpdatePageDto {
  @IsOptional()
  @IsString()
  name?: string

  @IsOptional()
  doc?: any
}
