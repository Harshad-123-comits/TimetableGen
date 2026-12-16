const { createObjectCsvStringifier } = require('csv-writer');
const PDFDocument = require('pdfkit');

async function generateCsv(timetable, schedulerInput) {
  const { entries } = timetable;
  const { configuration, faculty, resources, sessions, subjects, divisions } = schedulerInput;

  const facultyMap = new Map(faculty.map(f => [f.id, f]));
  const resourceMap = new Map(resources.map(r => [r.id, r]));
  const sessionMap = new Map(sessions.map(s => [s.id, s]));
  const periodMap = new Map(configuration.periods.map(p => [p.id, p]));
  // These mapping might need to match object IDs properly
  // Since we rely on schedulerInput, the names might be directly in the session or mapped.
  // Actually schedulerInput doesn't always have subject name directly inside session, it has subjectId.
  // We need to resolve names. Since schedulerInput has subjects and divisions arrays...
  const subjectMap = new Map((subjects || []).map(s => [s.id || s._id?.toString(), s]));
  const divisionMap = new Map((divisions || []).map(d => [d.id || d._id?.toString(), d]));

  const records = [];

  for (const entry of entries) {
    const s = sessionMap.get(entry.sessionId.toString());
    const fac = facultyMap.get(entry.facultyId.toString());
    const res = resourceMap.get(entry.resourceId?.toString());
    const subj = subjectMap.get(entry.subjectId?.toString()) || { name: 'Unknown', code: '' };
    const div = divisionMap.get(entry.divisionId?.toString()) || { name: 'Unknown' };
    
    // Multi-period sessions are represented dynamically by their start and end period times
    // entry.periodIds contains the sequence of period IDs occupied
    let startTime = '';
    let endTime = '';
    if (entry.periodIds && entry.periodIds.length > 0) {
       const firstPeriod = periodMap.get(entry.periodIds[0]);
       const lastPeriod = periodMap.get(entry.periodIds[entry.periodIds.length - 1]);
       if (firstPeriod) startTime = firstPeriod.startTime;
       if (lastPeriod) endTime = lastPeriod.endTime;
    }

    records.push({
      sessionId: entry.sessionId,
      day: entry.day,
      startPeriod: entry.startPeriodId,
      startTime: startTime,
      endTime: endTime,
      subject: subj.name,
      subjectCode: subj.code || '',
      faculty: fac ? fac.name : 'Unknown',
      resource: res ? res.name : 'None',
      division: div.name,
      batch: entry.batchIds && entry.batchIds.length > 0 ? entry.batchIds.join(', ') : 'All',
      sessionType: s ? (s.sessionType || 'Lecture') : 'Unknown'
    });
  }

  const csvStringifier = createObjectCsvStringifier({
    header: [
      { id: 'sessionId', title: 'Session ID' },
      { id: 'day', title: 'Day' },
      { id: 'startPeriod', title: 'Start Period' },
      { id: 'startTime', title: 'Start Time' },
      { id: 'endTime', title: 'End Time' },
      { id: 'subject', title: 'Subject' },
      { id: 'subjectCode', title: 'Subject Code' },
      { id: 'faculty', title: 'Faculty' },
      { id: 'resource', title: 'Resource' },
      { id: 'division', title: 'Division' },
      { id: 'batch', title: 'Batch' },
      { id: 'sessionType', title: 'Session Type' }
    ]
  });

  let csvContent = '';
  // CSV Metadata Header
  csvContent += `"Timetable Version","${timetable.version}"\n`;
  csvContent += `"Status","${timetable.status}"\n`;
  csvContent += `"Generated Date","${timetable.generationMetadata?.generationTimestamp || new Date().toISOString()}"\n\n`;
  
  csvContent += csvStringifier.getHeaderString();
  csvContent += csvStringifier.stringifyRecords(records);

  return csvContent;
}

function generatePdf(timetable, schedulerInput, stream) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 30, size: 'A4', layout: 'landscape' });
    
    doc.pipe(stream);

    const { entries } = timetable;
    const { configuration, faculty, resources, subjects, divisions, sessions } = schedulerInput;

    const facultyMap = new Map(faculty.map(f => [f.id, f]));
    const resourceMap = new Map(resources.map(r => [r.id, r]));
    const subjectMap = new Map((subjects || []).map(s => [s.id || s._id?.toString(), s]));
    const sessionMap = new Map((sessions || []).map(s => [s.id, s]));

    // Header
    doc.fontSize(20).text('College Timetable', { align: 'center' });
    doc.fontSize(12).text(`Status: ${timetable.status}${timetable.status === 'PUBLISHED' ? ' (OFFICIAL / PUBLISHED TIMETABLE)' : ''}`, { align: 'center' });
    doc.text(`Version: ${timetable.version}`, { align: 'center' });
    doc.moveDown();

    const days = configuration.days;
    const periods = configuration.periods;

    // Draw Grid
    const startX = 50;
    let currentY = doc.y;
    const colWidth = (doc.page.width - 100) / (periods.length + 1);
    const rowHeight = 60;

    // Table Header (Periods)
    doc.fontSize(10);
    doc.rect(startX, currentY, colWidth, 30).stroke();
    doc.text('Day / Period', startX + 5, currentY + 10, { width: colWidth - 10, align: 'center' });

    periods.forEach((p, i) => {
      const x = startX + (i + 1) * colWidth;
      doc.rect(x, currentY, colWidth, 30).stroke();
      doc.text(`${p.name}\n${p.startTime}-${p.endTime}`, x + 5, currentY + 5, { width: colWidth - 10, align: 'center' });
    });

    currentY += 30;

    // Table Rows (Days)
    days.forEach((day, dIdx) => {
      // Check for page break
      if (currentY + rowHeight > doc.page.height - 50) {
        doc.addPage();
        currentY = 50;
        // Optionally redraw header here
      }

      // Day cell
      doc.rect(startX, currentY, colWidth, rowHeight).stroke();
      doc.text(day, startX + 5, currentY + (rowHeight/2) - 5, { width: colWidth - 10, align: 'center' });

      // Identify entries for this day
      const dayEntries = entries.filter(e => e.day === day);

      periods.forEach((p, pIdx) => {
        // Did we already draw this block via a multi-period session?
        const spanningEntry = dayEntries.find(e => e.periodIds.includes(p.id) && e.periodIds[0] !== p.id);
        
        const startingEntry = dayEntries.find(e => e.periodIds[0] === p.id);

        const x = startX + (pIdx + 1) * colWidth;

        if (startingEntry) {
          const span = startingEntry.periodIds.length;
          doc.rect(x, currentY, colWidth * span, rowHeight).stroke();

          const subj = subjectMap.get(startingEntry.subjectId?.toString())?.name || 'Subj';
          const fac = facultyMap.get(startingEntry.facultyId?.toString())?.name || 'Fac';
          const res = resourceMap.get(startingEntry.resourceId?.toString())?.roomNumber || startingEntry.resourceId || 'Rm';

          doc.fontSize(8).text(`${subj}`, x + 5, currentY + 5, { width: (colWidth * span) - 10, align: 'center' });
          doc.text(`${fac}`, x + 5, currentY + 20, { width: (colWidth * span) - 10, align: 'center' });
          doc.text(`${res}`, x + 5, currentY + 35, { width: (colWidth * span) - 10, align: 'center' });
        } else if (!spanningEntry) {
          // Empty cell
          doc.rect(x, currentY, colWidth, rowHeight).stroke();
        }
      });

      currentY += rowHeight;
    });

    // Add page numbers
    const pages = doc.bufferedPageRange ? doc.bufferedPageRange().count : 1;
    for (let i = 0; i < pages; i++) {
      if (doc.switchToPage) {
        doc.switchToPage(i);
      }
      doc.fontSize(8).text(
        `Page ${i + 1} of ${pages}`,
        0,
        doc.page.height - 20,
        { align: 'center', width: doc.page.width }
      );
    }

    doc.end();
    
    // We listen to finish in the route to know when stream is done, but for promise resolution:
    // It will be resolved when the stream finishes. (Handled via response piping in the router)
    resolve();
  });
}

module.exports = {
  generateCsv,
  generatePdf
};
