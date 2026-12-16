import React from 'react';
import { useDraggable } from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';

export const DraggableSession = ({ id, session, subjects, faculty, resources, divisions, batches }) => {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: id,
    data: session
  });

  const getEntityName = (eid, list, defaultName = 'Unknown') => {
    const item = list.find(x => x._id === eid || x.id === eid);
    return item ? item.name : defaultName;
  };

  const style = {
    transform: CSS.Translate.toString(transform),
    opacity: isDragging ? 0.5 : 1,
    zIndex: isDragging ? 999 : 'auto',
    cursor: 'grab'
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...listeners}
      {...attributes}
      className="mb-2 p-2 bg-gray-800 rounded shadow border border-gray-600 hover:border-blue-500 transition-colors"
    >
      <div className="font-bold text-blue-300">
        {getEntityName(session.subjectId, subjects, 'Unknown Subject')}
      </div>
      <div className="text-sm text-gray-300">
        {getEntityName(session.facultyId, faculty, 'Unknown Faculty')}
      </div>
      <div className="text-sm text-purple-300">
        {getEntityName(session.resourceId, resources, 'Unknown Room')}
      </div>
      <div className="text-xs text-gray-400 mt-1">
        {getEntityName(session.divisionId, divisions, 'Div')}
        {session.batchIds && session.batchIds.length > 0 && 
          " / " + session.batchIds.map(bid => getEntityName(bid, batches, 'Batch')).join(', ')
        }
      </div>
    </div>
  );
};
