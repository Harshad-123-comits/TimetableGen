import React from 'react';
import { useDroppable } from '@dnd-kit/core';

export const DroppableCell = ({
  id,
  day,
  periodId,
  colSpan,
  validationState,
  validationReason,
  children,
}) => {
  const { isOver, setNodeRef } = useDroppable({
    id: id,
    data: { day, periodId },
  });

  let ringClass = '';
  let bgStyle;
  if (isOver) {
    if (validationState === 'invalid') {
      ringClass = 'ring-2 ring-inset ring-red-500 bg-red-950/40';
    } else if (validationState === 'valid') {
      ringClass = 'ring-2 ring-inset ring-emerald-400 bg-emerald-950/30';
    } else {
      bgStyle = 'rgba(59, 130, 246, 0.35)';
    }
  }

  return (
    <td
      ref={setNodeRef}
      style={bgStyle ? { backgroundColor: bgStyle } : undefined}
      colSpan={colSpan || 1}
      title={isOver && validationState === 'invalid' ? validationReason : undefined}
      className={`border border-gray-700 p-2 min-w-[150px] align-top transition-colors ${
        colSpan ? 'bg-blue-900/30' : 'bg-gray-900'
      } ${ringClass}`}
    >
      {isOver && validationState === 'invalid' && validationReason && (
        <div className="mb-1.5 text-[11px] font-medium text-red-300 bg-red-900/60 border border-red-700/60 rounded px-2 py-1">
          {validationReason}
        </div>
      )}
      {isOver && validationState === 'valid' && (
        <div className="mb-1.5 text-[11px] font-medium text-emerald-300 bg-emerald-900/50 border border-emerald-700/60 rounded px-2 py-0.5">
          Valid drop slot
        </div>
      )}
      {children}
    </td>
  );
};
