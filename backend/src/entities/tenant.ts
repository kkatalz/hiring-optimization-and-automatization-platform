import { Question } from './question';
import { User } from './user';
import { Column, Entity, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import Stripe from 'stripe';

@Entity({ name: 'tenants' })
export class Tenant {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  email: string;

  @Column({ length: 100, unique: true })
  slug: string;

  @Column({ default: false })
  deleted: boolean;

  @Column({
    name: 'stripe_customer_id',
    type: 'varchar',
    nullable: true,
    unique: true,
  })
  stripeCustomerId: string | null;

  @Column({ name: 'stripe_subscription_id', type: 'varchar', nullable: true })
  stripeSubscriptionId: string | null;

  @Column({ name: 'subscription_status', type: 'varchar', nullable: true })
  subscriptionStatus: Stripe.Subscription.Status | null;

  @Column({ name: 'current_period_end', type: 'timestamptz', nullable: true })
  currentPeriodEnd: Date | null;

  @Column({ name: 'cancel_at_period_end', default: false })
  cancelAtPeriodEnd: boolean;

  @OneToMany(() => User, (user) => user.tenant, { cascade: true })
  users?: User[];

  @OneToMany(() => Question, (question) => question.tenant, { nullable: true })
  questions?: Question[];
}
