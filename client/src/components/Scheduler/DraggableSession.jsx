import React from 'react';
import { useDraggable } from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { Lock, Unlock } from 'lucide-react';

export const DraggableSession = ({
  id,
  session,
  subjects,
  faculty,
  resources,
  divisions,
  batches,
  canEdit = true,
  onKeyboardMove,
  onToggleLock,
}) => {
  const isLocked = Boolean(session.locked);
  const allowDrag = canEdit && !isLocked;

  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: id,
    data: session,
    disabled: !allowDrag,
  });

  const getEntityName = (eid, list, defaultName = 'Unknown') => {
    const item = list.find((x) => x._id === eid || x.id === eid);
    return item ? item.name : defaultName;
  };

  const subjectName = getEntityName(session.subjectId, subjects, 'Unknown Subject');
  const facultyName = getEntityName(session.facultyId, faculty, 'Unknown Faculty');
  const resourceName = getEntityName(session.resourceId, resources, 'Unknown Room');
  const divName = getEntityName(session.divisionId, divisions, 'Div');
  const durationCount = session.periodIds?.length || 1;

  const style = {
    transform: CSS.Translate.toString(transform),
    opacity: isDragging ? 0.5 : 1,
    zIndex: isDragging ? 999 : 'auto',
    cursor: allowDrag ? 'grab' : 'default',
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...(allowDrag ? listeners : {})}
      {...(allowDrag ? attributes : {})}
      aria-label={`${subjectName} by ${facultyName} in ${resourceName} on ${session.day}, ${durationCount} period(s)${isLocked ? ', locked' : ''}`}
      className={`mb-2 p-2.5 bg-gray-800 rounded-lg shadow border transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-400 ${
        isLocked
          ? 'border-amber-500/60 bg-amber-950/20'
          : durationCount > 1
            ? 'border-indigo-500/60 bg-indigo-950/30'
            : 'border-gray-600'
      } hover:border-blue-500`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="font-bold text-blue-300 text-sm">{subjectName}</div>
        <div className="flex items-center gap-1 shrink-0">
          {isLocked && (
            <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40">
              <Lock className="w-2.5 h-2.5" aria-hidden="true" />
              Locked
            </span>
          )}
          {durationCount > 1 && (
            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-500/25 text-indigo-200 border border-indigo-400/40">
              {durationCount}P
            </span>
          )}
        </div>
      </div>
      <div className="text-xs text-gray-300 mt-0.5">{facultyName}</div>
      <div className="text-xs text-purple-300">{resourceName}</div>
      <div className="flex items-center justify-between text-[11px] text-gray-400 mt-1 gap-2">
        <span className="truncate">
          {divName}
          {session.batchIds &&
            session.batchIds.length > 0 &&
            ' / ' + session.batchIds.map((bid) => getEntityName(bid, batches, 'Batch')).join(', ')}
        </span>
        <div className="flex items-center gap-1 shrink-0">
          {canEdit && onToggleLock && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onToggleLock(session);
              }}
              className="text-[10px] px-1.5 py-0.5 rounded bg-slate-700 hover:bg-amber-600 text-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-400 inline-flex items-center gap-0.5"
              aria-label={`${isLocked ? 'Unlock' : 'Lock'} ${subjectName}`}
            >
              {isLocked ? <Unlock className="w-2.5 h-2.5" aria-hidden="true" /> : <Lock className="w-2.5 h-2.5" aria-hidden="true" />}
              <span>{isLocked ? 'Unlock' : 'Lock'}</span>
            </button>
          )}
          {allowDrag && onKeyboardMove && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onKeyboardMove(session);
              }}
              className="text-[10px] px-1.5 py-0.5 rounded bg-slate-700 hover:bg-indigo-600 text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-400"
              aria-label={`Move ${subjectName}`}
            >
              Move
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
