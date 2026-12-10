import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import { useState, type SubmitEvent } from 'react';
import { getErrorMessage } from '@/shared/lib/errorMessage';
import { useCreateVacancyMutation } from '@/features/vacancies/api/vacancyEndpoints';
import { type CreateVacancyInput } from '@/types';
import VacancyForm from '../form/VacancyForm';
import { Alert, useMediaQuery } from '@mui/material';
import type { SerializedError } from '@reduxjs/toolkit';
import type { FetchBaseQueryError } from '@reduxjs/toolkit/query';

const EMPTY_VACANCY_FORM: CreateVacancyInput = {
  name: '',
  description: '',
  minSalary: undefined,
  maxSalary: undefined,
  timeCommitment: undefined,
  languageRequirements: [],
  requiredYearsOfExperience: undefined,
  tags: [],
  customWeights: {
    questions: undefined,
    tags: undefined,
    languages: undefined,
    experience: undefined,
    salary: undefined,
  },
  vacancyQuestions: [],
};

export const CreateVacancy = () => {
  const isMobile = useMediaQuery((theme) => theme.breakpoints.down('md'));

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<boolean>(false);

  const [open, setOpen] = useState(false);

  const [form, setForm] = useState<CreateVacancyInput>(EMPTY_VACANCY_FORM);

  const [createVacancy, { isLoading: isCreating }] = useCreateVacancyMutation();

  const handleCreate = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSuccess(false);
    setError(null);

    try {
      await createVacancy(form).unwrap();
      setSuccess(true);
      setForm(EMPTY_VACANCY_FORM);
    } catch (error: unknown) {
      const err = error as FetchBaseQueryError | SerializedError;

      const backendError =
        'data' in err
          ? ((err.data as { error?: string } | undefined)?.error ??
            'Unknown Error')
          : 'Unknown Error';

      const message = getErrorMessage(err);

      setError(
        `Failed to create vacancy. Error: ${backendError}. Message: ${message} Please try again.`,
      );
    }
  };

  const handleClose = () => {
    setOpen(false);
    setError(null);
  };

  return (
    <>
      <Dialog
        open={open}
        onClose={handleClose}
        fullScreen={isMobile}
        fullWidth
        maxWidth='sm'
      >
        <form onSubmit={handleCreate}>
          <DialogTitle>Create Vacancy</DialogTitle>
          <DialogContent sx={{ margin: '2px 6px' }}>
            <VacancyForm
              value={form}
              onChange={(next) => setForm(next as CreateVacancyInput)}
            />
          </DialogContent>

          {/* Success Alert */}
          {success && (
            <Alert severity='success' sx={{ mb: 2 }}>
              Vacancy created successfully!
            </Alert>
          )}
          {/* Error Alert */}
          {error && (
            <Alert
              severity='error'
              sx={{ mb: 2 }}
              onClose={() => setError(null)}
            >
              {error}
            </Alert>
          )}

          <DialogActions sx={{ marginBottom: '15px', marginRight: '20px' }}>
            <Button onClick={handleClose}>Cancel</Button>
            <Button
              type='submit'
              disabled={isCreating}
              sx={{
                backgroundColor: 'primary.main',
                color: 'primary.light',
                '&:hover': { backgroundColor: 'primary.dark' },
              }}
            >
              {isCreating ? 'Creating...' : 'Create Vacancy'}
            </Button>
          </DialogActions>
        </form>
      </Dialog>
      <Button variant='contained' onClick={() => setOpen(true)}>
        + New Vacancy
      </Button>
    </>
  );
};
export default CreateVacancy;
