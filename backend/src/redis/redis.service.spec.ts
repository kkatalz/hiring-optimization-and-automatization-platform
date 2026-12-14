import { ConfigModule } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { expect } from 'chai';
import * as sinon from 'sinon';
import { setTimeout } from 'timers/promises';
import {
  cleanDatabase,
  loadDatabase,
  testDatabaseConfig,
} from '../../test/database-setup';
import { testTenants } from '../../test/fixtures/testTenants';
import { testUsers } from '../../test/fixtures/testUsers';
import { testVacancies } from '../../test/fixtures/testVacancies';
import { BillingService } from '../billing/billing.service';
import { CandidateProfileModule } from '../candidateProfile/candidateProfile.module';
import { LanguageLevel } from '../entities/hiring.enum';
import { SubmissionAnswer } from '../entities/submissionAnswers';
import { Vacancy } from '../entities/vacancy';
import { VacancyQuestion } from '../entities/vacancyQuestion';
import { VacancySubmission } from '../entities/vacancySubmission';
import { QuestionModule } from '../question/question.module';
import { SaplingService } from '../sapling/sapling.service';
import { UserModule } from '../user/user.module';
import { VacancyService } from '../vacancy/vacancy.service';
import { VacancySubmissionService } from '../vacancySubmission/vacancySubmission.service';
import { RedisThrottlerStorage } from './redis-throttler.storage';
import { RedisModule } from './redis.module';
import { RedisService } from './redis.service';

describe('RedisService (integration)', () => {
  let module: TestingModule;
  let redisService: RedisService;
  let throttlerStorage: RedisThrottlerStorage;
  let vacancyService: VacancyService;

  beforeEach(async () => {
    module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true }),
        TypeOrmModule.forRoot(testDatabaseConfig),
        TypeOrmModule.forFeature([
          Vacancy,
          VacancyQuestion,
          VacancySubmission,
          SubmissionAnswer,
        ]),
        UserModule,
        QuestionModule,
        CandidateProfileModule,
        RedisModule,
      ],
      providers: [
        VacancyService,
        VacancySubmissionService,
        { provide: SaplingService, useValue: { detectAiContent: () => null } },
        {
          provide: BillingService,
          useValue: { canCreateVacancy: () => Promise.resolve() },
        },
      ],
    }).compile();

    redisService = module.get<RedisService>(RedisService);
    throttlerStorage = module.get<RedisThrottlerStorage>(RedisThrottlerStorage);
    vacancyService = module.get<VacancyService>(VacancyService);

    await redisService.client.flushdb();
    await loadDatabase({
      Tenant: testTenants,
      User: testUsers,
      Vacancy: testVacancies,
    });
  });

  afterEach(async () => {
    sinon.restore();
    if (redisService) {
      await redisService.client.flushdb();
    }
    if (module) {
      await module.close();
    }
    await cleanDatabase();
  });

  it('should be defined', () => {
    expect(redisService).to.exist;
    expect(throttlerStorage).to.exist;
    expect(vacancyService).to.exist;
  });

  describe('cache operations (getValue, setValue, deleteKeys)', () => {
    it('should store, retrieve, and delete JSON values with a TTL', async () => {
      const key = 'test:tags';
      const value = ['React', 'NestJS'];

      expect(await redisService.getValue<string[]>(key)).to.be.null;

      await redisService.setValue(key, value, 60);

      expect(await redisService.getValue<string[]>(key)).to.deep.equal(value);

      const ttl = await redisService.client.ttl(key);
      expect(ttl).to.be.greaterThan(0);
      expect(ttl).to.be.at.most(60);

      await redisService.deleteKeys(key);
      expect(await redisService.getValue<string[]>(key)).to.be.null;
    });

    it('should fail open (return null) when Redis GET throws an error', async () => {
      sinon
        .stub(redisService.client, 'get')
        .rejects(new Error('Connection lost'));
      const warnStub = sinon.stub(redisService['logger'], 'warn');

      const result = await redisService.getValue<string[]>('test:broken');

      expect(result).to.be.null;
      expect(warnStub.calledOnce).to.equal(true);
    });
  });

  describe('distributed locks (setLock, deleteLock)', () => {
    it('should reject a second caller until deleteLock runs with the matching token and ignore a wrong token', async () => {
      const lockKey = 'lock:billing:checkout:tenant-1';

      const firstToken = await redisService.setLock(lockKey, 10_000);
      expect(firstToken).to.be.a('string');

      // Second caller cannot acquire the lock while it is held
      const secondToken = await redisService.setLock(lockKey, 10_000);
      expect(secondToken).to.be.null;

      // Attempting to unlock with a wrong token must NOT delete the active lock
      await redisService.deleteLock(lockKey, 'wrong-lock-token');
      expect(await redisService.client.get(lockKey)).to.equal(firstToken);
      expect(await redisService.setLock(lockKey, 10_000)).to.be.null;

      // Unlocking with the matching token releases the lock
      await redisService.deleteLock(lockKey, firstToken!);
      expect(await redisService.client.get(lockKey)).to.be.null;

      // A new caller can now acquire the lock with a fresh token
      const nextToken = await redisService.setLock(lockKey, 10_000);
      expect(nextToken).to.be.a('string');
      expect(nextToken).to.not.equal(firstToken);
    });

    it('should auto-expire a lock after its TTL elapses', async () => {
      const lockKey = 'lock:billing:checkout:expiring';

      const firstToken = await redisService.setLock(lockKey, 100);
      expect(firstToken).to.be.a('string');

      await setTimeout(150);

      const nextToken = await redisService.setLock(lockKey, 10_000);
      expect(nextToken).to.be.a('string');
      expect(nextToken).to.not.equal(firstToken);
    });
  });

  describe('RedisThrottlerStorage', () => {
    it('should return isBlocked: true once hits exceed the limit', async () => {
      const key = '127.0.0.1-login';
      const ttlMs = 60_000;
      const limit = 3;

      for (let i = 1; i <= limit; i++) {
        const record = await throttlerStorage.increment(
          key,
          ttlMs,
          limit,
          0,
          'default',
        );

        expect(record.totalHits).to.equal(i);
        expect(record.isBlocked).to.equal(false);
        expect(record.timeToExpire).to.be.greaterThan(0);
        expect(record.timeToExpire).to.be.at.most(60);
        expect(record.timeToBlockExpire).to.equal(0);
      }

      const blockedRecord = await throttlerStorage.increment(
        key,
        ttlMs,
        limit,
        0,
        'default',
      );

      expect(blockedRecord.totalHits).to.equal(limit + 1);
      expect(blockedRecord.isBlocked).to.equal(true);
      expect(blockedRecord.timeToBlockExpire).to.equal(
        blockedRecord.timeToExpire,
      );
      expect(blockedRecord.timeToBlockExpire).to.be.greaterThan(0);

      // Verify the counter key has an expiration timer set atomically
      const pttl = await redisService.client.pttl(`throttle:default:${key}`);
      expect(pttl).to.be.greaterThan(0);
      expect(pttl).to.be.at.most(ttlMs);
    });
  });

  describe('VacancyService caching and invalidation', () => {
    const tenantA = testTenants[0];
    const tenantB = testTenants[1];
    const adminTenantA = testUsers[0];
    const recruiterTenantB = testUsers[3];

    it('should return cached tags on second call without calling findAllVacancies again', async () => {
      const findAllSpy = sinon.spy(vacancyService, 'findAllVacancies');

      const firstResult = await vacancyService.findAllExistingTags();
      expect(firstResult).to.have.members([
        'React',
        'TypeScript',
        'Frontend',
        'Node.js',
        'Backend',
      ]);
      expect(findAllSpy.calledOnce).to.equal(true);

      const secondResult = await vacancyService.findAllExistingTags();
      expect(secondResult).to.deep.equal(firstResult);
      expect(findAllSpy.calledOnce).to.equal(true);

      const cachedValue = await redisService.getValue<string[]>(
        'vacancies:tags:public',
      );
      expect(cachedValue).to.deep.equal(firstResult);
    });

    it('should never return Company A cached tags to Company B', async () => {
      await vacancyService.create(
        {
          name: 'Python Engineer',
          description: 'Django backend role',
          tags: ['Python', 'Django'],
        },
        recruiterTenantB,
      );

      const companyATags = await vacancyService.findAllExistingTags(tenantA.id);
      const companyBTags = await vacancyService.findAllExistingTags(tenantB.id);

      expect(companyATags).to.have.members([
        'React',
        'TypeScript',
        'Frontend',
        'Node.js',
        'Backend',
      ]);
      expect(companyATags).to.not.include('Python');
      expect(companyATags).to.not.include('Django');

      expect(companyBTags).to.have.members(['Python', 'Django']);
      expect(companyBTags).to.not.include('React');
      expect(companyBTags).to.not.include('TypeScript');

      // Re-reading from cache keeps each tenant strictly isolated
      const cachedCompanyATags = await vacancyService.findAllExistingTags(
        tenantA.id,
      );
      const cachedCompanyBTags = await vacancyService.findAllExistingTags(
        tenantB.id,
      );
      expect(cachedCompanyATags).to.deep.equal(companyATags);
      expect(cachedCompanyBTags).to.deep.equal(companyBTags);
    });

    it('should delete both the company key and the public key when creating a vacancy', async () => {
      const tenantTagsKey = `vacancies:tags:tenant:${tenantA.id}`;
      const publicTagsKey = 'vacancies:tags:public';
      const tenantLangsKey = `vacancies:languages:tenant:${tenantA.id}`;
      const publicLangsKey = 'vacancies:languages:public';

      // Populate all 4 cache keys
      await vacancyService.findAllExistingTags(tenantA.id);
      await vacancyService.findAllExistingTags();
      await vacancyService.findAllExistingLanguagesCodes(tenantA.id);
      await vacancyService.findAllExistingLanguagesCodes();

      expect(await redisService.getValue(tenantTagsKey)).to.not.be.null;
      expect(await redisService.getValue(publicTagsKey)).to.not.be.null;
      expect(await redisService.getValue(tenantLangsKey)).to.not.be.null;
      expect(await redisService.getValue(publicLangsKey)).to.not.be.null;

      await vacancyService.create(
        {
          name: 'GraphQL Engineer',
          description: 'API role',
          tags: ['GraphQL'],
          languageRequirements: [{ code: 'de', level: LanguageLevel.B2 }],
        },
        adminTenantA,
      );

      expect(await redisService.getValue(tenantTagsKey)).to.be.null;
      expect(await redisService.getValue(publicTagsKey)).to.be.null;
      expect(await redisService.getValue(tenantLangsKey)).to.be.null;
      expect(await redisService.getValue(publicLangsKey)).to.be.null;

      // Subsequent reads load the fresh values from PostgreSQL
      expect(await vacancyService.findAllExistingTags(tenantA.id)).to.include(
        'GraphQL',
      );
      expect(await vacancyService.findAllExistingTags()).to.include('GraphQL');
      expect(await vacancyService.findAllExistingLanguagesCodes()).to.include(
        'de',
      );
    });

    it('should delete both the company key and the public key when updating a vacancy tags or languages', async () => {
      const tenantTagsKey = `vacancies:tags:tenant:${tenantA.id}`;
      const publicTagsKey = 'vacancies:tags:public';
      const tenantLangsKey = `vacancies:languages:tenant:${tenantA.id}`;
      const publicLangsKey = 'vacancies:languages:public';

      await vacancyService.findAllExistingTags(tenantA.id);
      await vacancyService.findAllExistingTags();
      await vacancyService.findAllExistingLanguagesCodes(tenantA.id);
      await vacancyService.findAllExistingLanguagesCodes();

      // Updating only non-filter fields keeps the cache intact
      await vacancyService.update(testVacancies[0].id, {
        name: 'Updated Zoo Keeper',
        description: 'Updated description',
      });

      expect(await redisService.getValue(tenantTagsKey)).to.not.be.null;
      expect(await redisService.getValue(publicTagsKey)).to.not.be.null;

      // Updating tags invalidates both company and public keys
      await vacancyService.update(testVacancies[0].id, {
        name: 'Updated Zoo Keeper',
        description: 'Updated description',
        tags: ['Rust'],
      });

      expect(await redisService.getValue(tenantTagsKey)).to.be.null;
      expect(await redisService.getValue(publicTagsKey)).to.be.null;
      expect(await redisService.getValue(tenantLangsKey)).to.be.null;
      expect(await redisService.getValue(publicLangsKey)).to.be.null;

      expect(await vacancyService.findAllExistingTags(tenantA.id)).to.include(
        'Rust',
      );
      expect(await vacancyService.findAllExistingTags()).to.include('Rust');
    });

    it('should delete both the company key and the public key when deleting a vacancy', async () => {
      const tenantTagsKey = `vacancies:tags:tenant:${tenantA.id}`;
      const publicTagsKey = 'vacancies:tags:public';
      const tenantLangsKey = `vacancies:languages:tenant:${tenantA.id}`;
      const publicLangsKey = 'vacancies:languages:public';

      await vacancyService.findAllExistingTags(tenantA.id);
      await vacancyService.findAllExistingTags();
      await vacancyService.findAllExistingLanguagesCodes(tenantA.id);
      await vacancyService.findAllExistingLanguagesCodes();

      // testVacancies[2] has tags ['React', 'TypeScript', 'Frontend'] and languages ['en', 'uk']
      await vacancyService.remove(testVacancies[2].id);

      expect(await redisService.getValue(tenantTagsKey)).to.be.null;
      expect(await redisService.getValue(publicTagsKey)).to.be.null;
      expect(await redisService.getValue(tenantLangsKey)).to.be.null;
      expect(await redisService.getValue(publicLangsKey)).to.be.null;

      const freshTags = await vacancyService.findAllExistingTags();
      expect(freshTags).to.have.members(['Node.js', 'TypeScript', 'Backend']);
      expect(freshTags).to.not.include('React');
      expect(freshTags).to.not.include('Frontend');

      const freshLangs = await vacancyService.findAllExistingLanguagesCodes();
      expect(freshLangs).to.deep.equal(['en']);
    });
  });
});
