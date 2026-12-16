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
  { key: 'load', title: 'Load Published' },
  { key: 'edit', title: 'Edit Draft' },
  { key: 'validate', title: 'Validate' },
  { key: 'submit', title: 'Submit' },
];

const UpdateWizard = () => {
  return (
    <WizardShell
      type="UPDATE"
      title="Update Existing Timetable"
      subtitle="Select a published timetable, create draft v+1, edit with live validation, and submit for approval."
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
                <h3 className="text-lg font-semibold text-white">Select Target Timetable Context</h3>
                <p className="text-xs text-slate-400 mt-1">
                  Choose the academic year, semester, department, and divisions of the published timetable to update.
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
              Browse published timetables in{' '}
              <Link to="/timetables?status=PUBLISHED" className="text-indigo-400 underline">
                All Timetables
              </Link>
              .
            </p>
          </div>
        );
      }}
    />
  );
};

export default UpdateWizard;
