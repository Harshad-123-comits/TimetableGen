import React from 'react';
import { Link } from 'react-router-dom';
import WizardShell from '../components/wizard/WizardShell';
import ContextSelector from '../components/wizard/ContextSelector';

const STEPS = [
  {
    key: 'context',
    title: 'Context',
    validate: (ctx) => {
      if (!ctx?.academicYearId) return 'Please select an Academic Year.';
      if (!ctx?.semesterId) return 'Please select a Semester.';
      if (!ctx?.departmentId) return 'Please select a Department.';
      if (!Array.isArray(ctx?.divisionIds) || ctx.divisionIds.length === 0) {
        return 'Please select at least one Division.';
      }
      return true;
    },
  },
  { key: 'summary', title: 'Data Summary' },
  { key: 'constraints', title: 'Constraints' },
  { key: 'precheck', title: 'Pre-check' },
  { key: 'generate', title: 'Generate' },
  { key: 'review', title: 'Review' },
];

const WeeklyWizard = () => {
  return (
    <WizardShell
      type="WEEKLY"
      title="Generate Weekly Timetable"
      subtitle="Select your academic context, verify master data, add constraints, pre-check, generate, and review."
      steps={STEPS}
      initialContext={{
        academicYearId: '',
        semesterId: '',
        departmentId: '',
        year: '',
        divisionIds: [],
      }}
      renderStep={({ step, context, setContext }) => {
        if (step.key === 'context') {
          return (
            <div className="space-y-4">
              <div>
                <h3 className="text-lg font-semibold text-white">Select Academic Context</h3>
                <p className="text-xs text-slate-400 mt-1">
                  Choose the academic year, semester, department, year, and one or more divisions to schedule.
                </p>
              </div>
              <ContextSelector value={context} onChange={setContext} divisionMode="multi" />
            </div>
          );
        }

        return (
          <div className="space-y-4 py-4">
            <h3 className="text-lg font-semibold text-white">{step.title}</h3>
            <p className="text-sm text-slate-300">
              Selected divisions: {context.divisionIds?.length || 0}. You can also open the classic grid directly in{' '}
              <Link to="/scheduler" className="text-indigo-400 underline">
                Scheduler
              </Link>
              .
            </p>
          </div>
        );
      }}
    />
  );
};

export default WeeklyWizard;
