import React from 'react';
import { useDroppable } from '@dnd-kit/core';

export const DroppableCell = ({ id, day, periodId, colSpan, children }) => {
  const { isOver, setNodeRef } = useDroppable({
    id: id,
    data: { day, periodId }
  });

  const style = {
    backgroundColor: isOver ? 'rgba(59, 130, 246, 0.4)' : undefined,
  };

  return (
    <td
      ref={setNodeRef}
      style={style}
      colSpan={colSpan || 1}
      className={`border border-gray-700 p-2 min-w-[150px] align-top transition-colors ${colSpan ? 'bg-blue-900/30' : 'bg-gray-900'}`}
    >
      {children}
    </td>
  );
};
