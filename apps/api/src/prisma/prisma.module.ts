import { Global, Module } from '@nestjs/common'
import { PrismaService } from './prisma.service'

/** 全局数据层模块：替代 TypeOrmModule.forRoot/forFeature */
@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
