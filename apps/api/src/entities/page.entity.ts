import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm'
import type { DesignDoc } from '@figma-ai/shared'
import { Project } from './project.entity'

@Entity('pages')
@Index('pages_project_id_idx', ['projectId'])
export class Page {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'project_id', type: 'uuid' })
  projectId: string

  @ManyToOne(() => Project, (project) => project.pages, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'project_id' })
  project: Project

  @Column({ type: 'text' })
  name: string

  @Column({ type: 'jsonb' })
  doc: DesignDoc

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date
}
