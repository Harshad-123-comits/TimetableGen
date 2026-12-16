// Helper to convert "HH:mm" to minutes since midnight
const timeToMinutes = (timeStr) => {
  if (!timeStr) return 0;
  const [hours, minutes] = timeStr.split(':').map(Number);
  return (hours * 60) + minutes;
};

// Check if two intervals [start1, end1] and [start2, end2] overlap
const isOverlapping = (start1, end1, start2, end2) => {
  return Math.max(start1, start2) < Math.min(end1, end2);
};

// Validates a set of periods and breaks for a college config
const validateTimetableConfig = (collegeStartTime, collegeEndTime, periods, breaks) => {
  const cStart = timeToMinutes(collegeStartTime);
  const cEnd = timeToMinutes(collegeEndTime);

  if (cStart >= cEnd) {
    throw new Error("College end time must be after start time");
  }

  const allIntervals = [];

  // Check periods
  for (const period of periods) {
    const pStart = timeToMinutes(period.startTime);
    const pEnd = timeToMinutes(period.endTime);
    
    if (pStart >= pEnd) {
      throw new Error(`Period ${period.name} end time must be after start time`);
    }
    if (pStart < cStart || pEnd > cEnd) {
      throw new Error(`Period ${period.name} falls outside college hours`);
    }

    allIntervals.push({ name: period.name, start: pStart, end: pEnd, type: 'Period' });
  }

  // Check breaks
  for (const brk of breaks) {
    const bStart = timeToMinutes(brk.startTime);
    const bEnd = timeToMinutes(brk.endTime);

    if (bStart >= bEnd) {
      throw new Error(`Break ${brk.name} end time must be after start time`);
    }
    if (bStart < cStart || bEnd > cEnd) {
      throw new Error(`Break ${brk.name} falls outside college hours`);
    }

    allIntervals.push({ name: brk.name, start: bStart, end: bEnd, type: 'Break' });
  }

  // Check for any overlaps among all periods and breaks
  for (let i = 0; i < allIntervals.length; i++) {
    for (let j = i + 1; j < allIntervals.length; j++) {
      if (isOverlapping(allIntervals[i].start, allIntervals[i].end, allIntervals[j].start, allIntervals[j].end)) {
         // It is sometimes valid for breaks and periods to overlap if a break IS a period. 
         // But per spec, "Breaks are not periods unless the configuration requires them to be. The scheduler must treat break intervals as unavailable."
         // For strictest validation, we warn or error if a TEACHING period overlaps with a BREAK.
         // Let's assume strict no-overlap between any two explicitly defined intervals, 
         // except if a period is of type 'BREAK', then it shouldn't be redefined in breaks array.
         // Actually, if a user defines periods P1, P2 and a lunch break in between, they shouldn't overlap.
         throw new Error(`Overlap detected between ${allIntervals[i].type} '${allIntervals[i].name}' and ${allIntervals[j].type} '${allIntervals[j].name}'`);
      }
    }
  }
};

module.exports = {
  timeToMinutes,
  isOverlapping,
  validateTimetableConfig
};
