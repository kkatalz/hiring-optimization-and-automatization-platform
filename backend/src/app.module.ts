import {
  MiddlewareConsumer,
  Module,
  NestModule,
  RequestMethod,
} from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { TenantModule } from './tenant/tenant.module';
import ormconfig from './ormconfig';
import { UserModule } from './user/user.module';
import { AuthModule } from './auth/auth.module';
import { AuthMiddleware } from './middlewares/auth.middleware';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ClassSerializerInterceptor } from '@nestjs/common';
import { RolesGuard } from './guards/roles.guard';
import { VacancyModule } from './vacancy/vacancy.module';
import { VacancySubmissionModule } from './vacancySubmission/vacancySubmission.module';
import { InterviewModule } from './interview/interview.module';
import { CandidateProfileModule } from './candidateProfile/candidateProfile.module';
import { QuestionModule } from './question/question.module';
import { ClusteringModule } from './clustering/clustering.module';
import { BillingModule } from './billing/billing.module';
import { RedisModule } from './redis/redis.module';
import { RedisThrottlerStorage } from './redis/redis-throttler.storage';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRoot(ormconfig),
    ScheduleModule.forRoot(),
    // Sensitive endpoints tighten this locally with @Throttle.
    ThrottlerModule.forRootAsync({
      imports: [RedisModule],
      inject: [RedisThrottlerStorage],
      useFactory: (storage: RedisThrottlerStorage) => ({
        throttlers: [{ ttl: 60000, limit: 200 }],
        storage,
      }),
    }),
    TenantModule,
    UserModule,
    CandidateProfileModule,
    AuthModule,
    VacancyModule,
    VacancySubmissionModule,
    InterviewModule,
    QuestionModule,
    ClusteringModule,
    BillingModule,
    RedisModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: ClassSerializerInterceptor,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(AuthMiddleware)
      .forRoutes({ path: '*', method: RequestMethod.ALL });
  }
}
