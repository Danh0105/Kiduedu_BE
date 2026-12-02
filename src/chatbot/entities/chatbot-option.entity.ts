import type { Relation } from 'typeorm';
import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn } from 'typeorm';
import { ChatbotNode } from './chatbot-node.entity';
import { AuditEntity } from 'src/common/entities/base.entity';

@Entity('chatbot_options')
export class ChatbotOption extends AuditEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'node_id' })
  nodeId: number;

  @ManyToOne(() => ChatbotNode, (node) => node.options, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'node_id' })
  node: Relation<ChatbotNode>;

  @Column({ length: 255 })
  label: string;

  @Column({ length: 50, nullable: true })
  icon?: string;

  @Column({ name: 'next_node_key', length: 100 })
  nextNodeKey: string;

  @Column({ name: 'sort_order', default: 0 })
  sortOrder: number;
}
