import React from 'react';
import { Link } from 'react-router-dom';
import {
  Clock,
  BookOpen,
  Building2,
  Tags,
  Wrench,
  Layers,
  Users,
  CalendarClock,
  Shield,
  ArrowRight,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const SECTIONS = [
  {
    title: 'College Timings & Breaks',
    description: 'Configure working days, period slots, and lunch/short breaks.',
    to: '/college-config',
    icon: Clock,
  },
  {
    title: 'Academic Structure',
    description: 'Manage academic years, semesters, departments, divisions, and batches.',
    to: '/academic-hierarchy',
    icon: BookOpen,
  },
  {
    title: 'Rooms & Labs',
    description: 'Define classrooms, laboratories, capacity, workstations, and simultaneous batches.',
    to: '/resources',
    icon: Building2,
  },
  {
    title: 'Resource Types',
    description: 'Categorize rooms and labs for subject matching.',
    to: '/resource-types',
    icon: Tags,
  },
  {
    title: 'Equipment',
    description: 'Manage projectors, specialized workstations, and lab hardware.',
    to: '/equipment',
    icon: Wrench,
  },
  {
    title: 'Subjects & Sessions',
    description: 'Configure subjects, weekly hours, lab block lengths, and eligible faculty.',
    to: '/subjects',
    icon: Layers,
  },
  {
    title: 'Faculty & Workload',
    description: 'Manage faculty profiles, max daily/weekly hours, and break rules.',
    to: '/faculty',
    icon: Users,
  },
  {
    title: 'Faculty Availability & Leave',
    description: 'Set weekly teaching availability and scheduled leaves.',
    to: '/faculty/availability',
    icon: CalendarClock,
  },
  {
    title: 'Global Constraints',
    description: 'Review active hard and soft scheduling rules.',
    to: '/constraints',
    icon: Shield,
  },
];

const MasterDataHub = () => {
  const { role } = useAuth();
  const isReadOnly = role === 'HOD';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-3xl font-bold text-white">Master Data Setup</h2>
          <p className="text-slate-400 text-sm mt-1">
            {isReadOnly
              ? 'Read-only view of institution setup, rooms, subjects, and faculty.'
              : 'Configure your institution once; Weekly, Update, and Exam wizards reuse this data.'}
          </p>
        </div>
        {isReadOnly && (
          <span className="px-3 py-1 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
            Read-Only (HOD)
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {SECTIONS.map((sec) => {
          const Icon = sec.icon;
          return (
            <Link
              key={sec.to}
              to={sec.to}
              className="group bg-[#0F172A] border border-slate-800 hover:border-indigo-500/50 rounded-2xl p-5 transition-all flex flex-col justify-between gap-4"
            >
              <div className="flex items-start gap-3">
                <div className="p-2.5 rounded-xl bg-indigo-500/10 text-indigo-400">
                  <Icon className="w-5 h-5" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-white group-hover:text-indigo-300 transition-colors">
                    {sec.title}
                  </h3>
                  <p className="text-xs text-slate-400 mt-1">{sec.description}</p>
                </div>
              </div>
              <div className="flex items-center justify-end text-xs font-semibold text-indigo-400 group-hover:text-indigo-300">
                <span>{isReadOnly ? 'View' : 'Configure'}</span>
                <ArrowRight className="w-3.5 h-3.5 ml-1" aria-hidden="true" />
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
};

export default MasterDataHub;
