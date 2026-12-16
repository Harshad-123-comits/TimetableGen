import React from 'react';
import { Link } from 'react-router-dom';
import { Calendar } from 'lucide-react';

const MyTimetable = () => {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-3xl font-bold text-white flex items-center gap-3">
          <Calendar className="w-7 h-7 text-indigo-400" aria-hidden="true" />
          <span>My Timetable</span>
        </h2>
        <p className="text-slate-400 text-sm mt-1">
          Read-only view of your assigned lectures and labs in published timetables.
        </p>
      </div>
      <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-6 text-sm text-slate-300">
        View published schedules in{' '}
        <Link to="/timetables?status=PUBLISHED" className="text-indigo-400 underline">
          Published Timetables
        </Link>{' '}
        or{' '}
        <Link to="/scheduler" className="text-indigo-400 underline">
          Timetable Grid
        </Link>
        .
      </div>
    </div>
  );
};

export default MyTimetable;
