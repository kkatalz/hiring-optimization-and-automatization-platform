import type { User, Vacancy } from '../../src/types';

export const RECRUITER_USER: User = {
  id: 'recruiter-1',
  email: 'recruiter@acme.com',
  firstName: 'Olena',
  lastName: 'Koval',
  role: 'recruiter',
  tenantId: 'tenant-1',
};

export const CANDIDATE_USER: User = {
  id: 'candidate-1',
  email: 'candidate@example.com',
  firstName: 'Taras',
  lastName: 'Shevchenko',
  role: 'candidate',
};

export const SAMPLE_VACANCIES: Vacancy[] = [
  {
    id: 'vac-react',
    name: 'React Developer',
    description: 'Build modern React 19 interfaces with TypeScript and MUI.',
    minSalary: 4000,
    maxSalary: 6000,
    tenantId: 'tenant-1',
    createdById: 'recruiter-1',
    numberOfSubmissions: 3,
    timeCommitment: 'FULL_TIME',
    requiredYearsOfExperience: 2,
    tags: ['React', 'TypeScript'],
    createdAt: '2026-04-01T10:00:00.000Z',
  },
  {
    id: 'vac-nest',
    name: 'NestJS Backend Engineer',
    description: 'Design APIs with NestJS, PostgreSQL, and Redis.',
    minSalary: 3000,
    maxSalary: 4500,
    tenantId: 'tenant-1',
    createdById: 'recruiter-1',
    numberOfSubmissions: 1,
    timeCommitment: 'PART_TIME',
    requiredYearsOfExperience: 3,
    tags: ['NestJS', 'PostgreSQL'],
    createdAt: '2026-04-02T10:00:00.000Z',
  },
];
