import { InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  EntityManager,
  Repository,
  SelectQueryBuilder,
} from 'typeorm';

import { Vacancy } from '../entities/vacancy';
import { VacancyQuestion } from '../entities/vacancyQuestion';
import {
  BadRequestException,
  ConflictException,
  forwardRef,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import { QuestionType } from '../entities/question.enum';
import { VacancyDto } from '../vacancy/dto/vacancy.dto';
import { GeneralVacancyDto } from '../vacancy/dto/generalVacancy.dto';
import { CreateVacancyDto } from '../vacancy/dto/createVacancy.dto';
import { UpdateVacancyDto } from '../vacancy/dto/updateVacancy.dto';
import { UserDto } from '../user/dto/user.dto';
import { UserRole } from '../entities/role.enum';
import { vacancyToVacancyDto } from '../vacancy/map/vacancy.map';
import { vacancyToGeneralVacancyDto } from '../vacancy/map/generalVacancy.map';
import { VacancyQuestionDto } from '../vacancy/dto/vacancyQuestion.dto';
import { vacancyQuestionToDto } from '../vacancy/map/vacancyQuestion.map';
import { UserService } from '../user/user.service';
import { QuestionService } from '../question/question.service';
import { CreateVacancyQuestionDto } from './dto/createVacancyQuestion.dto';
import { VacancyQuestionDetailedDto } from './dto/vacancyQuestionDetailed.dto';
import { vacancyQuestionToDetailedDto } from './map/vacancyQuestionDetailed.map';
import { PublicVacancyQuestionDto } from './dto/publicVacancyQuestion.dto';
import { vacancyQuestionToPublicDto } from './map/publicVacancyQuestion.map';
import { CreateVacancyQuestionInlineDto } from './dto/createVacancyWithQuestions.dto';
import { UpdateVacancyQuestionInlineDto } from './dto/updateVacancyWithQuestions.dto';
import { VacancySubmissionService } from '../vacancySubmission/vacancySubmission.service';
import { VacancyFilterDto } from '../vacancy/dto/vacancyFilter.dto';
import { LanguageLevelRank } from '../entities/hiring.enum';
import {
  PaginatedResponse,
  DEFAULT_PAGE,
  DEFAULT_LIMIT,
  paginateArray,
  toPaginatedResponse,
} from '../types/pagination';
import { BillingService } from '../billing/billing.service';
import { RedisService } from '../redis/redis.service';

@Injectable()
export class VacancyService {
  constructor(
    @InjectRepository(Vacancy)
    private readonly vacancyRepository: Repository<Vacancy>,

    @InjectRepository(VacancyQuestion)
    private readonly vacancyQuestionRepository: Repository<VacancyQuestion>,

    private readonly userService: UserService,
    private readonly questionService: QuestionService,

    @Inject(forwardRef(() => VacancySubmissionService))
    private readonly vacancySubmissionService: VacancySubmissionService,

    private readonly dataSource: DataSource,
    private readonly billingService: BillingService,
    private readonly redisService: RedisService,
  ) {}

  private static readonly VACANCY_FILTER_CACHE_TTL_SECONDS = 300; // 5 minutes

  async findAllVacancies(tenantId?: string): Promise<VacancyDto[]> {
    const vacancies = await this.vacancyRepository.find({
      where: tenantId ? { tenantId } : {},
    });

    return vacancies.map(vacancyToVacancyDto);
  }

  /** Tags across all vacancies, scoped to one tenant when a tenantId
   * is given and across every tenant when it is not. */
  async findAllExistingTags(tenantId?: string): Promise<string[]> {
    const cacheKey = this.buildKeyForTagsCache(tenantId);
    const cachedTags = await this.redisService.getValue<string[]>(cacheKey);

    if (cachedTags) return cachedTags;

    const vacancies = await this.findAllVacancies(tenantId);

    const tags = new Set<string>();
    vacancies.forEach((vacancy) => {
      vacancy.tags?.forEach((tag) => tags.add(tag));
    });

    const result = Array.from(tags);

    // Save the result in Redis for 5 minutes so the next visitor gets a cache hit
    await this.redisService.setValue(
      cacheKey,
      result,
      VacancyService.VACANCY_FILTER_CACHE_TTL_SECONDS,
    );

    return result;
  }

  /** Language codes across all vacancies, scoped to one tenant when a
   * tenantId is given and across every tenant when it is not. */
  async findAllExistingLanguagesCodes(tenantId?: string): Promise<string[]> {
    const cacheKey = this.buildKeyForLanguagesCache(tenantId);
    const cachedLanguages =
      await this.redisService.getValue<string[]>(cacheKey);

    if (cachedLanguages) return cachedLanguages;

    const vacancies = await this.findAllVacancies(tenantId);

    const languagesCodes = new Set<string>();
    vacancies.forEach((vacancy) => {
      vacancy.languageRequirements?.forEach((lang) => {
        if (lang.code) languagesCodes.add(lang.code);
      });
    });

    const result = Array.from(languagesCodes);

    await this.redisService.setValue(
      cacheKey,
      result,
      VacancyService.VACANCY_FILTER_CACHE_TTL_SECONDS,
    );

    return result;
  }

  async findAllWithFilters(
    filterDto?: VacancyFilterDto,
    tenantId?: string,
  ): Promise<PaginatedResponse<VacancyDto>> {
    const vacancies = await this.fetchVacanciesWithFilters(
      filterDto,
      true,
      tenantId,
    );
    return paginateArray(
      vacancies.map(vacancyToVacancyDto),
      filterDto?.page,
      filterDto?.limit,
    );
  }

  async findAllWithFiltersPublic(
    filterDto?: VacancyFilterDto,
  ): Promise<PaginatedResponse<GeneralVacancyDto>> {
    const vacancies = await this.fetchVacanciesWithFilters(filterDto, true);
    return paginateArray(
      vacancies.map(vacancyToGeneralVacancyDto),
      filterDto?.page,
      filterDto?.limit,
    );
  }

  async findVacancyByIdForBrowse(
    vacancyId: string,
  ): Promise<GeneralVacancyDto> {
    const vacancy = await this.vacancyRepository
      .createQueryBuilder('vacancy')
      .leftJoinAndSelect('vacancy.vacancyQuestions', 'vq')
      .loadRelationCountAndMap('vacancy.submissionCount', 'vacancy.submissions')
      .where('vacancy.id = :vacancyId', { vacancyId })
      .getOne();

    if (!vacancy) {
      throw new HttpException('Vacancy is not found.', HttpStatus.NOT_FOUND);
    }

    return vacancyToGeneralVacancyDto(vacancy);
  }

  private async fetchVacanciesWithFilters(
    filterDto?: VacancyFilterDto,
    loadSubmissionCount = false,
    tenantId?: string,
  ): Promise<Vacancy[]> {
    const query = this.vacancyRepository
      .createQueryBuilder('vacancy')
      .leftJoinAndSelect('vacancy.vacancyQuestions', 'vq');

    if (loadSubmissionCount) {
      query.loadRelationCountAndMap(
        'vacancy.submissionCount',
        'vacancy.submissions',
      );
    }

    if (tenantId) {
      query.andWhere('vacancy.tenant_id = :tenantId', { tenantId });
    }

    if (filterDto?.name) {
      query.andWhere('vacancy.name ILIKE :name', {
        name: `%${filterDto.name}%`,
      });
    }

    if (filterDto?.timeCommitment?.length) {
      query.andWhere('vacancy.time_commitment IN (:...timeCommitments)', {
        timeCommitments: filterDto.timeCommitment,
      });
    }

    if (filterDto?.minRequiredExperience != null) {
      query.andWhere(
        '(vacancy.required_years_of_experience >= :minExp OR vacancy.required_years_of_experience IS NULL)',
        { minExp: filterDto.minRequiredExperience },
      );
    }

    if (filterDto?.maxRequiredExperience != null) {
      query.andWhere(
        '(vacancy.required_years_of_experience <= :maxExp OR vacancy.required_years_of_experience IS NULL)',
        { maxExp: filterDto.maxRequiredExperience },
      );
    }

    if (filterDto?.minSalary != null) {
      query.andWhere(
        'COALESCE(vacancy.max_salary, vacancy.min_salary) >= :minSalary',
        { minSalary: filterDto.minSalary },
      );
    }

    if (filterDto?.maxSalary != null) {
      query.andWhere(
        'COALESCE(vacancy.min_salary, vacancy.max_salary) <= :maxSalary',
        { maxSalary: filterDto.maxSalary },
      );
    }

    this.applyVacancySorting(query, filterDto?.sortBy, filterDto?.order);

    let vacancies = await query.getMany();

    if (filterDto?.tags?.length) {
      const filterTags = new Set(filterDto.tags.map((t) => t.toLowerCase()));

      vacancies = vacancies.filter((v) =>
        v.tags?.some((t) => filterTags.has(t.toLowerCase())),
      );
    }

    // Keep only vacancies whose fields match the filter.
    // Blank fields are treated as "no requirement" and will not be filtered out.
    // Example: filter { code: undefined, level: 'B2' } keeps a vacancy that has English C1 (C1 >= B2), but drops
    // one whose requirement has no level.
    // See LanguageProficiency for the full semantics.
    if (filterDto?.languageRequirements?.length) {
      vacancies = vacancies.filter((v) => {
        if (!v.languageRequirements?.length) return false;

        return filterDto.languageRequirements!.some((filterLang) =>
          v.languageRequirements!.some((vacLang) => {
            if (filterLang.code && vacLang.code !== filterLang.code)
              return false;

            if (filterLang.level) {
              if (!vacLang.level) return false;

              return (
                LanguageLevelRank.indexOf(vacLang.level) >=
                LanguageLevelRank.indexOf(filterLang.level)
              );
            }
            return true;
          }),
        );
      });
    }

    return vacancies;
  }

  async findVacanciesWithSubmissions(
    requesterId: string,
    page?: number,
    limit?: number,
  ): Promise<PaginatedResponse<VacancyDto>> {
    const p = page ?? DEFAULT_PAGE;
    const l = limit ?? DEFAULT_LIMIT;
    const requester = await this.userService.findById(requesterId);

    const vacancyQuery = this.vacancyRepository
      .createQueryBuilder('vacancy')
      .innerJoinAndSelect('vacancy.submissions', 'submission')
      .leftJoinAndSelect('vacancy.vacancyQuestions', 'vq');

    if (requester.role !== UserRole.superAdmin) {
      if (
        requester.role === UserRole.admin ||
        requester.role === UserRole.recruiter
      ) {
        vacancyQuery.andWhere('vacancy.tenantId = :tenantId', {
          tenantId: requester.tenantId,
        });
      } else if (requester.role === UserRole.candidate) {
        throw new HttpException(
          'Candidates are not allowed to see if vacancies have submissions.',
          HttpStatus.FORBIDDEN,
        );
      }
    }

    const [vacancies, total] = await vacancyQuery
      .orderBy('vacancy.createdAt', 'DESC')
      .skip((p - 1) * l)
      .take(l)
      .getManyAndCount();

    return toPaginatedResponse(vacancies.map(vacancyToVacancyDto), total, p, l);
  }

  async findVacancyById(vacancyId: string): Promise<VacancyDto> {
    const vacancy = await this.fetchVacancyById(vacancyId);
    return vacancyToVacancyDto(vacancy);
  }

  private async fetchVacancyById(vacancyId: string): Promise<Vacancy> {
    const vacancy = await this.vacancyRepository
      .createQueryBuilder('vacancy')
      .leftJoinAndSelect('vacancy.vacancyQuestions', 'vq')
      .loadRelationCountAndMap('vacancy.submissionCount', 'vacancy.submissions')
      .where('vacancy.id = :vacancyId', { vacancyId })
      .getOne();

    if (!vacancy) {
      throw new HttpException('Vacancy is not found.', HttpStatus.NOT_FOUND);
    }

    return vacancy;
  }

  async findAllByTenantId(
    tenantId: string,
    page?: number,
    limit?: number,
  ): Promise<PaginatedResponse<VacancyDto>> {
    const p = page ?? DEFAULT_PAGE;
    const l = limit ?? DEFAULT_LIMIT;

    const [vacancies, total] = await this.vacancyRepository.findAndCount({
      where: { tenantId },
      relations: ['vacancyQuestions'],
      order: { createdAt: 'DESC' },
      skip: (p - 1) * l,
      take: l,
    });

    return toPaginatedResponse(vacancies.map(vacancyToVacancyDto), total, p, l);
  }

  async create(
    createVacancyDto: CreateVacancyDto,
    creator: UserDto,
  ): Promise<VacancyDto> {
    const { vacancyQuestions, ...vacancyFields } = createVacancyDto;

    const savedVacancy = await this.dataSource.transaction(async (manager) => {
      await this.billingService.canCreateVacancy(creator.tenantId!, manager);
      return this.saveBaseVacancy(vacancyFields, creator, manager);
    });

    // New vacancy may have introduced new tags or languages, so clear old cached lists
    await this.clearVacancyFilterCache(savedVacancy.tenantId);

    if (vacancyQuestions?.length) {
      await this.handleVacancyQuestions(
        savedVacancy.id,
        savedVacancy.tenantId,
        vacancyQuestions,
      );
    }

    return this.getPopulatedVacancy(savedVacancy.id);
  }

  async update(
    vacancyId: string,
    updateVacancyDto: UpdateVacancyDto,
  ): Promise<VacancyDto> {
    const vacancy: Vacancy =
      await this.findVacancyByIdWithSubmissionsAndAnswers(vacancyId);

    Object.keys(updateVacancyDto).forEach((key) => {
      if (updateVacancyDto[key] !== undefined && key !== 'vacancyQuestions') {
        vacancy[key] = updateVacancyDto[key];
      }
    });

    if (
      vacancy.minSalary != null &&
      vacancy.maxSalary != null &&
      vacancy.maxSalary < vacancy.minSalary
    ) {
      throw new BadRequestException(
        `maxSalary (${vacancy.maxSalary}) must be greater than or equal to minSalary (${vacancy.minSalary}).`,
      );
    }

    if (updateVacancyDto.vacancyQuestions !== undefined) {
      await this.syncVacancyQuestions(
        vacancy,
        updateVacancyDto.vacancyQuestions,
      );
    }

    const fieldsThatAffectMatchScore = [
      updateVacancyDto.vacancyQuestions,
      updateVacancyDto.tags,
      updateVacancyDto.languageRequirements,
      updateVacancyDto.requiredYearsOfExperience,
      updateVacancyDto.minSalary,
      updateVacancyDto.maxSalary,
      updateVacancyDto.customWeights,
    ];

    const shouldRecalculateMatchScores = fieldsThatAffectMatchScore.some(
      (field) => field !== undefined,
    );

    // Recluster submissions and recalculate match scores if any of the fields that affect match score were updated
    if (shouldRecalculateMatchScores) {
      vacancy.needsReclustering = true;
    }

    // Questions were already reconciled explicitly via syncVacancyQuestions;
    // detach the relation so the cascade on save doesn't re-insert removed links.
    vacancy.vacancyQuestions = undefined;
    await this.vacancyRepository.save(vacancy);

    if (
      updateVacancyDto.tags !== undefined ||
      updateVacancyDto.languageRequirements !== undefined
    )
      await this.clearVacancyFilterCache(vacancy.tenantId);

    if (shouldRecalculateMatchScores) {
      await this.recalculateSubmissionMatchScores(vacancyId);
    }

    return this.getPopulatedVacancy(vacancyId);
  }

  async remove(vacancyId: string): Promise<VacancyDto> {
    const vacancy = await this.findVacancyById(vacancyId);

    try {
      await this.vacancyRepository.delete(vacancyId);
    } catch (error) {
      if (error?.driverError?.code === '23503' || error?.code === '23503') {
        throw new ConflictException(
          'Cannot delete this vacancy because related records depend on it.',
        );
      }
      throw error; // unexpected → bubbles up as 500, without leaking DB internals
    }

    // Deleted vacancy may have been the last one using a tag or language, so clear old cache
    await this.clearVacancyFilterCache(vacancy.tenantId);

    return vacancy;
  }

  async getTenantIdByVacancyId(vacancyId: string): Promise<string> {
    const vacancy = await this.vacancyRepository.findOne({
      where: { id: vacancyId },
      select: ['tenantId'],
    });

    if (!vacancy) {
      throw new HttpException('Vacancy is not found.', HttpStatus.NOT_FOUND);
    }

    return vacancy.tenantId;
  }

  //  METHODS RELATED TO MANAGING VACANCY QUESTIONS
  async addQuestionToVacancy(
    vacancyId: string,
    questionId: string,
    body: CreateVacancyQuestionDto,
  ): Promise<VacancyQuestionDto> {
    const vacancy = await this.findVacancyById(vacancyId);
    const question = await this.questionService.findDtoById(questionId);

    // Allow adding question to vacancy only if they belong to the same tenant
    if (vacancy.tenantId !== question.tenantId) {
      throw new HttpException(
        `Vacancy and Question belong to different tenants. Vacancy belongs to tenant with ID: ${vacancy.tenantId}, while Question belongs to tenant with ID: ${question.tenantId}.`,
        HttpStatus.BAD_REQUEST,
      );
    }

    const existing = await this.vacancyQuestionRepository.findOne({
      where: { vacancyId, questionId },
    });

    if (existing) {
      throw new HttpException(
        'Question is already linked to this vacancy.',
        HttpStatus.CONFLICT,
      );
    }

    if (body.expectedValue) {
      this.validateExpectedValue(
        body.expectedValue,
        question.type,
        question.answerOptions,
        question.label,
      );
    }

    const vacancyQuestion = this.vacancyQuestionRepository.create({
      vacancyId,
      questionId,
      isRequired: body.isRequired,
      priority: body.priority ?? 1,
      expectedValue: body.expectedValue,
    });

    const saved = await this.vacancyQuestionRepository.save(vacancyQuestion);
    return vacancyQuestionToDto(saved);
  }

  async removeQuestionFromVacancy(
    vacancyId: string,
    questionId: string,
  ): Promise<VacancyQuestionDto> {
    await this.findVacancyById(vacancyId);
    await this.questionService.findDtoById(questionId);

    const existing = await this.vacancyQuestionRepository.findOne({
      where: { vacancyId, questionId },
    });

    if (!existing) {
      throw new HttpException(
        'Question is not linked to this vacancy.',
        HttpStatus.NOT_FOUND,
      );
    }

    const dto = vacancyQuestionToDto(existing);
    await this.vacancyQuestionRepository.remove(existing);

    return dto;
  }

  async findAllQuestionsByVacancyId(
    vacancyId: string,
  ): Promise<VacancyQuestionDetailedDto[]> {
    const vacancyQuestions: VacancyQuestion[] =
      await this.vacancyQuestionRepository
        .createQueryBuilder('vq')
        .innerJoinAndSelect('vq.question', 'question')
        .where('vq.vacancyId = :vacancyId', { vacancyId })
        .getMany();

    return vacancyQuestions.map(vacancyQuestionToDetailedDto);
  }

  /**
   * The same questions as findAllQuestionsByVacancyId, minus the scoring
   * rules. This is what a candidate needs in order to fill in an application.
   */
  async findPublicQuestionsByVacancyId(
    vacancyId: string,
  ): Promise<PublicVacancyQuestionDto[]> {
    const vacancyQuestions: VacancyQuestion[] =
      await this.vacancyQuestionRepository
        .createQueryBuilder('vq')
        .innerJoinAndSelect('vq.question', 'question')
        .where('vq.vacancyId = :vacancyId', { vacancyId })
        .getMany();

    return vacancyQuestions.map(vacancyQuestionToPublicDto);
  }

  async findAllVacanciesThatHaveQuestions(
    tenantId?: string,
    page?: number,
    limit?: number,
  ): Promise<PaginatedResponse<VacancyDto>> {
    const p = page ?? DEFAULT_PAGE;
    const l = limit ?? DEFAULT_LIMIT;

    const query = this.vacancyRepository
      .createQueryBuilder('vacancy')
      .innerJoinAndSelect('vacancy.vacancyQuestions', 'vq');

    if (tenantId) {
      query.andWhere('vacancy.tenantId = :tenantId', { tenantId });
    }

    const [vacancies, total] = await query
      .orderBy('vacancy.createdAt', 'DESC')
      .skip((p - 1) * l)
      .take(l)
      .getManyAndCount();

    return toPaginatedResponse(vacancies.map(vacancyToVacancyDto), total, p, l);
  }

  async findVacancyByIdWithSubmissionsAndAnswers(
    vacancyId: string,
  ): Promise<Vacancy> {
    const vacancy = await this.vacancyRepository.findOne({
      where: { id: vacancyId },
      relations: [
        'vacancyQuestions',
        'vacancyQuestions.question',
        'submissions',
        'submissions.answers',
      ],
    });

    if (!vacancy) {
      throw new HttpException('Vacancy is not found.', HttpStatus.NOT_FOUND);
    }

    return vacancy;
  }

  private async saveBaseVacancy(
    fields: Partial<CreateVacancyDto>,
    creator: UserDto,
    manager: EntityManager,
  ): Promise<Vacancy> {
    const repository = manager.getRepository(Vacancy); // the transaction's repository, not this.vacancyRepository

    return repository.save(
      repository.create({
        ...fields,
        tenantId: creator.tenantId,
        createdById: creator.id,
      }),
    );
  }

  /**
   * Creates questions via QuestionService and links them to the Vacancy if this question doesn't exist yet.
   *  If the question already exists, just links it to the Vacancy.
   */
  private async handleVacancyQuestions(
    vacancyId: string,
    tenantId: string,
    questions: CreateVacancyQuestionInlineDto[],
  ): Promise<void> {
    const vacancyQuestions: VacancyQuestion[] = [];

    // Process sequentially to avoid race condition when two questions with the
    // same label/type both try to create the same Question record concurrently.
    for (const q of questions) {
      let question = await this.questionService.findExistingQuestion(
        q,
        tenantId,
      );

      if (!question) {
        question = await this.questionService.create(
          { label: q.label, type: q.type, answerOptions: q.answerOptions },
          tenantId,
        );
      }

      if (q.expectedValue) {
        this.validateExpectedValue(
          q.expectedValue,
          q.type,
          q.answerOptions ?? question.answerOptions,
          q.label,
        );
      }

      vacancyQuestions.push(
        this.vacancyQuestionRepository.create({
          vacancyId,
          questionId: question.id,
          isRequired: q.isRequired,
          priority: q.priority ?? 1,
          expectedValue: q.expectedValue,
        }),
      );
    }

    await this.vacancyQuestionRepository.save(vacancyQuestions);
  }

  /**
   * Validates the expectedValue.
   * For boolean questions, expectedValue must be 'true' or 'false'.
   * For dropdown questions, expectedValue must be from answerOptions
   */
  private validateExpectedValue(
    expectedValue: string | string[],
    questionType: QuestionType,
    answerOptions: string[] | undefined,
    questionLabel: string,
  ): void {
    if (questionType === QuestionType.boolean) {
      if (Array.isArray(expectedValue)) {
        throw new BadRequestException(
          `Expected value for boolean question '${questionLabel}' must be a string ('true' or 'false'), not an array.`,
        );
      }
      if (expectedValue !== 'true' && expectedValue !== 'false') {
        throw new BadRequestException(
          `Expected value for boolean question '${questionLabel}' must be 'true' or 'false', but received: '${expectedValue}'.`,
        );
      }
    }

    if (questionType === QuestionType.dropdown) {
      if (!Array.isArray(expectedValue)) {
        throw new BadRequestException(
          `Expected value for dropdown question '${questionLabel}' must be an array of strings.`,
        );
      }

      if (!answerOptions?.length) {
        throw new BadRequestException(
          `Question '${questionLabel}' does not have defined answer options, so expected value cannot be provided.`,
        );
      }

      for (const val of expectedValue) {
        if (!answerOptions.includes(val)) {
          throw new BadRequestException(
            `Expected value for dropdown question '${questionLabel}' must be one of: ${answerOptions.join(', ')}. Received: '${val}'.`,
          );
        }
      }
    }
  }

  private async getPopulatedVacancy(id: string): Promise<VacancyDto> {
    const vacancy = await this.vacancyRepository.findOne({
      where: { id },
      relations: ['vacancyQuestions', 'vacancyQuestions.question'],
    });

    if (!vacancy) {
      throw new HttpException(
        'Vacancy not found after creation/update.',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    return vacancyToVacancyDto(vacancy);
  }

  /**
   * Reconciles a vacancy's existing questions against the set sent on update:
   *  - questions matching an existing linked Question are updated in place,
   *  - questions with a new (label, type, answerOptions) identity are created
   *    (or matched to an existing tenant Question) and linked,
   *  - previously linked questions absent from the payload are unlinked.
   *
   * -renaming a question resolves to a different Question rather than mutating
   * the shared one (which other vacancies may use).
   * - Unlinking never deletes the Question entity or any submission answers:
   *     the question is getting unlinked.
   */
  private async syncVacancyQuestions(
    vacancy: Vacancy,
    incoming: UpdateVacancyQuestionInlineDto[],
  ): Promise<void> {
    const existingLinks = vacancy.vacancyQuestions ?? [];
    const existingLinkById = new Map(
      existingLinks.map((link) => [link.questionId, link]),
    );

    const linksToSave: VacancyQuestion[] = [];
    const keptQuestionIds = new Set<string>();

    for (const q of incoming) {
      const currentLink = q.questionId
        ? existingLinkById.get(q.questionId)
        : undefined;

      // An already-linked question whose identity fields weren't changed is
      // updated in place; its answer options come from the linked Question.
      if (currentLink && !this.questionIdentityChanged(q, currentLink)) {
        if (q.expectedValue !== undefined) {
          this.validateExpectedValue(
            q.expectedValue,
            q.type,
            q.answerOptions ?? currentLink.question?.answerOptions,
            q.label,
          );
        }

        currentLink.isRequired = q.isRequired;
        currentLink.priority = q.priority ?? currentLink.priority;
        currentLink.expectedValue = q.expectedValue;

        keptQuestionIds.add(currentLink.questionId);
        linksToSave.push(currentLink);
        continue;
      }

      // A newly added question, or an existing one whose (label, type,
      // answerOptions) identity was edited: resolve it to a concrete Question
      // (creating one if needed), mirroring the create flow.
      let question = await this.questionService.findExistingQuestion(
        q,
        vacancy.tenantId,
      );

      if (!question) {
        question = await this.questionService.create(
          { label: q.label, type: q.type, answerOptions: q.answerOptions },
          vacancy.tenantId,
        );
      }

      if (q.expectedValue !== undefined) {
        this.validateExpectedValue(
          q.expectedValue,
          q.type,
          q.answerOptions ?? question.answerOptions,
          q.label,
        );
      }

      // Skip if this question ended up resolving to one already handled.
      if (keptQuestionIds.has(question.id)) continue;

      const link =
        existingLinkById.get(question.id) ??
        this.vacancyQuestionRepository.create({
          vacancyId: vacancy.id,
          questionId: question.id,
        });

      link.isRequired = q.isRequired;
      link.priority = q.priority ?? link.priority ?? 1;
      link.expectedValue = q.expectedValue;

      keptQuestionIds.add(question.id);
      linksToSave.push(link);
    }

    // Unlink questions the user removed (or renamed away from) in the form.
    const linksToRemove = existingLinks.filter(
      (link) => !keptQuestionIds.has(link.questionId),
    );
    if (linksToRemove.length) {
      await this.vacancyQuestionRepository.remove(linksToRemove);
    }

    if (linksToSave.length) {
      await this.vacancyQuestionRepository.save(linksToSave);
    }
  }

  /**
   * Whether an incoming question changes the identity (label, type, or answer
   * options) of the Question currently linked. Omitted answerOptions means
   * "unspecified, keep as is" rather than "cleared", so it never counts as a
   * change on its own.
   */
  private questionIdentityChanged(
    q: UpdateVacancyQuestionInlineDto,
    link: VacancyQuestion,
  ): boolean {
    const linkedQuestion = link.question;
    if (!linkedQuestion) return true;

    if (q.label !== linkedQuestion.label) return true;
    if (q.type !== linkedQuestion.type) return true;

    if (
      q.answerOptions !== undefined &&
      JSON.stringify(q.answerOptions) !==
        JSON.stringify(linkedQuestion.answerOptions ?? [])
    ) {
      return true;
    }

    return false;
  }

  /**
   * Recalculates matchScore for all submissions linked to this vacancy.
   */
  private async recalculateSubmissionMatchScores(
    vacancyId: string,
  ): Promise<void> {
    const allVacancyQuestions =
      await this.findAllQuestionsByVacancyId(vacancyId);

    const vacancy = await this.vacancyRepository.findOne({
      where: { id: vacancyId },
      relations: [
        'submissions',
        'submissions.answers',
        'submissions.candidateProfile',
      ],
    });

    if (!vacancy?.submissions?.length) return;

    for (const submission of vacancy.submissions) {
      submission.matchScore = this.vacancySubmissionService.calculateMatchScore(
        submission.answers || [],
        allVacancyQuestions,
        {
          candidateLanguages: submission.candidateProfile?.languages,
          candidateYearsOfExperience:
            submission.candidateProfile?.yearsOfExperience,
          vacancyLanguageRequirements: vacancy.languageRequirements,
          vacancyRequiredYearsOfExperience: vacancy.requiredYearsOfExperience,
          vacancyTags: vacancy.tags,
          vacancyMinSalary: vacancy.minSalary,
          vacancyMaxSalary: vacancy.maxSalary,
          submissionTags: submission.tags,
          expectedSalary:
            submission.expectedSalary != null
              ? Number(submission.expectedSalary)
              : null,
          customWeights: vacancy.customWeights,
        },
      );
    }

    await this.vacancyRepository.manager.save(vacancy.submissions);
  }

  private static readonly SQL_SORT_FIELDS = [
    'createdAt',
    'requiredYearsOfExperience',
    'minSalary',
    'maxSalary',
  ];

  private applyVacancySorting(
    query: SelectQueryBuilder<Vacancy>,
    sortBy?: string,
    order?: 'ASC' | 'DESC',
  ): void {
    if (sortBy && VacancyService.SQL_SORT_FIELDS.includes(sortBy)) {
      const direction = order === 'ASC' || order === 'DESC' ? order : 'DESC';
      query.orderBy(`vacancy.${sortBy}`, direction, 'NULLS LAST');
    } else {
      query.orderBy('vacancy.createdAt', 'DESC');
    }
  }

  // Helper methods for Redis
  // ---------------------
  private buildKeyForTagsCache(tenantId?: string): string {
    return tenantId
      ? `vacancies:tags:tenant:${tenantId}`
      : 'vacancies:tags:public';
  }

  private buildKeyForLanguagesCache(tenantId?: string): string {
    return tenantId
      ? `vacancies:languages:tenant:${tenantId}`
      : 'vacancies:languages:public';
  }

  //** Deletes the cached (tag and language) filter lists for BOTH this company AND the public job board */
  private async clearVacancyFilterCache(tenantId: string): Promise<void> {
    await this.redisService.deleteKeys(
      this.buildKeyForTagsCache(tenantId),
      this.buildKeyForTagsCache(),
      this.buildKeyForLanguagesCache(tenantId),
      this.buildKeyForLanguagesCache(),
    );
  }
  // -----------------------
}
