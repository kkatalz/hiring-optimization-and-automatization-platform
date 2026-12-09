import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddStripeToTenantAndCreateStripeWebhookEventEntity1795793034026
  implements MigrationInterface
{
  name = 'AddStripeToTenantAndCreateStripeWebhookEventEntity1795793034026';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "stripe_webhook_events" ("id" character varying NOT NULL, "type" character varying NOT NULL, "processed_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_0cf13fd3f2ff5604e092bc1ff48" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenants" ADD "stripe_customer_id" character varying`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenants" ADD CONSTRAINT "UQ_498a82f34ba42d1e79f0139eee2" UNIQUE ("stripe_customer_id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenants" ADD "stripe_subscription_id" character varying`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenants" ADD "subscription_status" character varying`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenants" ADD "current_period_end" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenants" ADD "cancel_at_period_end" boolean NOT NULL DEFAULT false`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tenants" DROP COLUMN "cancel_at_period_end"`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenants" DROP COLUMN "current_period_end"`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenants" DROP COLUMN "subscription_status"`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenants" DROP COLUMN "stripe_subscription_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenants" DROP CONSTRAINT "UQ_498a82f34ba42d1e79f0139eee2"`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenants" DROP COLUMN "stripe_customer_id"`,
    );
    await queryRunner.query(`DROP TABLE "stripe_webhook_events"`);
  }
}
