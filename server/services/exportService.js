const { createObjectCsvStringifier } = require('csv-writer');
const PDFDocument = require('pdfkit');

function sanitizeCsvCell(val) {
  const str = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

function filterEntriesByView(entries = [], { view, entityId } = {}) {
  if (!view || !entityId) return entries;
  if (view === 'faculty') {
    return entries.filter((e) => e.facultyId?.toString() === entityId);
  }
  if (view === 'room') {
    return entries.filter((e) => e.resourceId?.toString() === entityId);
  }
  if (view === 'division') {
    return entries.filter((e) => e.divisionId?.toString() === entityId);
  }
  return entries;
}

async function generateCsv(timetable, schedulerInput, filterOpts = {}) {
  const entries = filterEntriesByView(timetable.entries || [], filterOpts);
  const { configuration, faculty = [], resources = [], sessions = [], subjects = [], divisions = [] } = schedulerInput;

  const facultyMap = new Map(faculty.map((f) => [f.id, f]));
  const resourceMap = new Map(resources.map((r) => [r.id, r]));
  const sessionMap = new Map(sessions.map((s) => [s.id, s]));
  const periodMap = new Map((configuration.periods || []).map((p) => [p.id, p]));
  const subjectMap = new Map((subjects || []).map((s) => [s.id || s._id?.toString(), s]));
  const divisionMap = new Map((divisions || []).map((d) => [d.id || d._id?.toString(), d]));

  const records = [];

  for (const entry of entries) {
    const s = sessionMap.get(entry.sessionId.toString());
    const fac = facultyMap.get(entry.facultyId.toString());
    const res = resourceMap.get(entry.resourceId?.toString());
    const subj = subjectMap.get(entry.subjectId?.toString()) || { name: 'Unknown', code: '' };
    const div = divisionMap.get(entry.divisionId?.toString()) || { name: 'Unknown' };

    let startTime = '';
    let endTime = '';
    if (entry.periodIds && entry.periodIds.length > 0) {
      const firstPeriod = periodMap.get(entry.periodIds[0]);
      const lastPeriod = periodMap.get(entry.periodIds[entry.periodIds.length - 1]);
      if (firstPeriod) startTime = firstPeriod.startTime;
      if (lastPeriod) endTime = lastPeriod.endTime;
    }

    records.push({
      sessionId: sanitizeCsvCell(entry.sessionId),
      day: sanitizeCsvCell(entry.day),
      startPeriod: sanitizeCsvCell(entry.startPeriodId),
      startTime: sanitizeCsvCell(startTime),
      endTime: sanitizeCsvCell(endTime),
      subject: sanitizeCsvCell(subj.name),
      subjectCode: sanitizeCsvCell(subj.code || ''),
      faculty: sanitizeCsvCell(fac ? fac.name : 'Unknown'),
      resource: sanitizeCsvCell(res ? res.name : 'None'),
      division: sanitizeCsvCell(div.name),
      batch: sanitizeCsvCell(entry.batchIds && entry.batchIds.length > 0 ? entry.batchIds.join(', ') : 'All'),
      sessionType: sanitizeCsvCell(s ? (s.sessionType || s.type || 'Lecture') : 'Unknown'),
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
      { id: 'sessionType', title: 'Session Type' },
    ],
  });

  let csvContent = '';
  csvContent += `"Timetable Version","${sanitizeCsvCell(timetable.version).replace(/"/g, '""')}"\n`;
  csvContent += `"Status","${sanitizeCsvCell(timetable.status).replace(/"/g, '""')}"\n`;
  if (filterOpts.view && filterOpts.entityId) {
    const viewTag = sanitizeCsvCell(`${filterOpts.view}:${filterOpts.entityId}`).replace(/"/g, '""');
    csvContent += `"View Filter","${viewTag}"\n`;
  }
  const genTs = sanitizeCsvCell(timetable.generationMetadata?.generationTimestamp || new Date().toISOString()).replace(/"/g, '""');
  csvContent += `"Generated Date","${genTs}"\n\n`;

  csvContent += csvStringifier.getHeaderString();
  if (records.length > 0) {
    csvContent += csvStringifier.stringifyRecords(records);
  }

  return csvContent;
}

function generatePdf(timetable, schedulerInput, stream, filterOpts = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 30, size: 'A4', layout: 'landscape', bufferPages: true });

    stream.on('finish', resolve);
    doc.on('error', reject);
    doc.pipe(stream);

    const entries = filterEntriesByView(timetable.entries || [], filterOpts);
    const { configuration, faculty = [], resources = [], subjects = [], divisions = [] } = schedulerInput;

    const facultyMap = new Map(faculty.map((f) => [f.id, f]));
    const resourceMap = new Map(resources.map((r) => [r.id, r]));
    const subjectMap = new Map((subjects || []).map((s) => [s.id || s._id?.toString(), s]));
    const divisionMap = new Map((divisions || []).map((d) => [d.id || d._id?.toString(), d]));

    let viewLabel = 'All Entries';
    if (filterOpts.view === 'faculty' && filterOpts.entityId) {
      viewLabel = `Faculty: ${facultyMap.get(filterOpts.entityId)?.name || filterOpts.entityId}`;
    } else if (filterOpts.view === 'room' && filterOpts.entityId) {
      viewLabel = `Room: ${resourceMap.get(filterOpts.entityId)?.name || filterOpts.entityId}`;
    } else if (filterOpts.view === 'division' && filterOpts.entityId) {
      viewLabel = `Division: ${divisionMap.get(filterOpts.entityId)?.name || filterOpts.entityId}`;
    }

    doc.fontSize(20).text('College Timetable', { align: 'center' });
    doc
      .fontSize(11)
      .text(
        `Status: ${timetable.status}${timetable.status === 'PUBLISHED' ? ' (OFFICIAL)' : ''} | Version: v${timetable.version} | View: ${viewLabel}`,
        { align: 'center' }
      );
    doc.moveDown();

    const days = configuration.days || [];
    const periods = configuration.periods || [];

    if (periods.length === 0 || days.length === 0) {
      doc.fontSize(12).text('No periods or working days configured.', { align: 'center' });
      doc.end();
      return;
    }

    if (entries.length === 0) {
      doc.fontSize(12).text('No scheduled sessions in this timetable view.', { align: 'center' });
      doc.end();
      return;
    }

    const startX = 40;
    let currentY = doc.y;
    const colWidth = (doc.page.width - 80) / (periods.length + 1);

    const drawHeader = () => {
      doc.fontSize(9);
      doc.rect(startX, currentY, colWidth, 30).stroke();
      doc.text('Day / Period', startX + 4, currentY + 10, { width: colWidth - 8, align: 'center' });
      periods.forEach((p, i) => {
        const x = startX + (i + 1) * colWidth;
        doc.rect(x, currentY, colWidth, 30).stroke();
        doc.text(`${p.name}\n${p.startTime}-${p.endTime}`, x + 3, currentY + 4, {
          width: colWidth - 6,
          align: 'center',
        });
      });
      currentY += 30;
    };

    drawHeader();

    days.forEach((day) => {
      const dayEntries = entries.filter((e) => e.day === day);
      // Compute max stacked entries in a single cell (for parallel batch labs / multi-division view)
      let maxStack = 1;
      for (const p of periods) {
        const count = dayEntries.filter((e) => e.periodIds?.[0] === p.id).length;
        if (count > maxStack) maxStack = count;
      }
      const rowHeight = Math.max(58, maxStack * 42 + 12);

      if (currentY + rowHeight > doc.page.height - 45) {
        doc.addPage();
        currentY = 40;
        drawHeader();
      }

      doc.fontSize(9);
      doc.rect(startX, currentY, colWidth, rowHeight).stroke();
      doc.text(day, startX + 4, currentY + rowHeight / 2 - 5, { width: colWidth - 8, align: 'center' });

      periods.forEach((p, pIdx) => {
        const startingEntries = dayEntries.filter((e) => e.periodIds?.[0] === p.id);
        const spanningEntry = dayEntries.find(
          (e) => e.periodIds?.includes(p.id) && e.periodIds[0] !== p.id
        );
        const x = startX + (pIdx + 1) * colWidth;

        if (startingEntries.length > 0) {
          const span = startingEntries[0].periodIds.length || 1;
          doc.rect(x, currentY, colWidth * span, rowHeight).stroke();
          startingEntries.forEach((se, idx) => {
            const subj = subjectMap.get(se.subjectId?.toString())?.name || 'Subject';
            const fac = facultyMap.get(se.facultyId?.toString())?.name || 'Faculty';
            const res = resourceMap.get(se.resourceId?.toString())?.name || 'Room';
            const yOff = currentY + 5 + idx * 42;
            doc.fontSize(7.5).text(`${subj} (${fac})`, x + 4, yOff, {
              width: colWidth * span - 8,
              align: 'center',
            });
            doc.fontSize(7).text(res, x + 4, yOff + 18, {
              width: colWidth * span - 8,
              align: 'center',
            });
          });
        } else if (!spanningEntry) {
          doc.rect(x, currentY, colWidth, rowHeight).stroke();
        }
      });

      currentY += rowHeight;
    });

    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      doc.fontSize(8).text(`Page ${i + 1} of ${range.count}`, 0, doc.page.height - 22, {
        align: 'center',
        width: doc.page.width,
      });
    }

    doc.end();
  });
}

module.exports = {
  generateCsv,
  generatePdf,
  filterEntriesByView,
};
