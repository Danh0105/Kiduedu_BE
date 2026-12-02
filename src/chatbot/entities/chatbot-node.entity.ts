import type { Relation } from 'typeorm';
import { Entity, PrimaryGeneratedColumn, Column, OneToMany, Index } from 'typeorm';
import { ChatbotOption } from './chatbot-option.entity';
import { AuditEntity } from 'src/common/entities/base.entity';

@Entity('chatbot_nodes')
export class ChatbotNode extends AuditEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index({ unique: true })
  @Column({ length: 100 })
  key: string;

  @Column({ type: 'text' })
  content: string;

  @Column({ name: 'is_start', default: false })
  isStart: boolean;

  @OneToMany(() => ChatbotOption, (option) => option.node, {
    cascade: true,
  })
  options: Relation<ChatbotOption[]>;
}
