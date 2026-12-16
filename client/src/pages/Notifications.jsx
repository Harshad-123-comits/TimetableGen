import React from 'react';
import { Bell } from 'lucide-react';
import { EmptyState } from '../components/common/PageState';

const Notifications = () => {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-3xl font-bold text-white flex items-center gap-3">
          <Bell className="w-7 h-7 text-indigo-400" aria-hidden="true" />
          <span>Notifications</span>
        </h2>
        <p className="text-slate-400 text-sm mt-1">
          Updates on published timetables, approvals, and schedule changes.
        </p>
      </div>
      <EmptyState
        title="No notifications yet"
        description="You will be notified here when timetables affecting you are published or updated."
      />
    </div>
  );
};

export default Notifications;
