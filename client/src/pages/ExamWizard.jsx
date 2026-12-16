import React from 'react';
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
      if (!Array.isArray(ctx?.years) || ctx.years.length === 0) {
        return 'Please select at least one Year.';
      }
      return true;
    },
  },
  { key: 'setup', title: 'Exam Setup' },
  { key: 'rules', title: 'Rules via AI' },
  { key: 'precheck', title: 'Pre-check' },
  { key: 'generate', title: 'Generate' },
  { key: 'review', title: 'Review & Publish' },
];

const ExamWizard = () => {
  return (
    <WizardShell
      type="EXAM"
      title="Generate Exam Timetable"
      subtitle="Configure exam dates, slots, room seating, invigilators, and schedule exams clash-free."
      steps={STEPS}
      initialContext={{
        academicYearId: '',
        semesterId: '',
        departmentId: '',
        years: [],
      }}
      renderStep={({ step, context, setContext }) => {
        if (step.key === 'context') {
          return (
            <div className="space-y-4">
              <div>
                <h3 className="text-lg font-semibold text-white">Select Exam Context</h3>
                <p className="text-xs text-slate-400 mt-1">
                  Select the academic year, semester, department, and study years included in this exam schedule.
                </p>
              </div>
              <ContextSelector
                value={context}
                onChange={setContext}
                yearMode="multi"
                showDivisions={false}
              />
            </div>
          );
        }

        return (
          <div className="space-y-4 py-4">
            <h3 className="text-lg font-semibold text-white">{step.title}</h3>
            <p className="text-sm text-slate-400">
              Years selected: {(context.years || []).join(', ') || 'None'}.
            </p>
          </div>
        );
      }}
    />
  );
};

export default ExamWizard;
