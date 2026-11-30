import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

@Entity({ name: 'stripe_webhook_events' })
export class StripeWebhookEvent {
  @PrimaryColumn()
  id: string;

  @Column()
  type: string;

  @CreateDateColumn({ name: 'processed_at', type: 'timestamptz' })
  processedAt: Date;
}
