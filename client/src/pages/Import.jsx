import React, { useState, useEffect } from 'react';
import {
  Upload,
  FileText,
  CheckCircle,
  AlertTriangle,
  AlertCircle,
  Play,
  Info,
  Download,
  Plus,
  Trash2,
  Lock,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { academicApi, subjectApi, facultyApi, resourceApi, configApi } from '../services/entityApi';
import { api } from '../services/apiClient';
import toast from 'react-hot-toast';

const unwrap = (res) => (Array.isArray(res) ? res : res?.data || []);

const Import = () => {
  const [mode, setMode] = useState('ocr'); // ocr | csv | manual
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [session, setSession] = useState(null);
  const [error, setError] = useState(null);
  const [serviceUnavailableNotice, setServiceUnavailableNotice] = useState('');

  const [departments, setDepartments] = useState([]);
  const [semesters, setSemesters] = useState([]);
  const [divisions, setDivisions] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [facultyList, setFacultyList] = useState([]);
  const [resources, setResources] = useState([]);
  const [config, setConfig] = useState(null);

  const [selectedDept, setSelectedDept] = useState('');
  const [selectedSem, setSelectedSem] = useState('');
  const [selectedDiv, setSelectedDiv] = useState('');
  const [asFixed, setAsFixed] = useState(true);
  const [sourceLabel, setSourceLabel] = useState('');

  // CSV mode state
  const [csvText, setCsvText] = useState('');
  const [csvFile, setCsvFile] = useState(null);

  // Manual mode state
  const [manualRows, setManualRows] = useState([
    { day: 'Monday', startPeriod: '', subjectId: '', facultyId: '', resourceId: '', divisionId: '' },
  ]);

  const navigate = useNavigate();

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [depts, sems, divs, subs, facs, resList, cfg] = await Promise.all([
          academicApi.getDepartments(),
          academicApi.getSemesters(),
          academicApi.getDivisions().catch(() => []),
          subjectApi.getSubjects().catch(() => []),
          facultyApi.getFaculty().catch(() => []),
          resourceApi.getResources().catch(() => []),
          configApi.getConfig().catch(() => null),
        ]);
        setDepartments(unwrap(depts));
        setSemesters(unwrap(sems));
        setDivisions(unwrap(divs));
        setSubjects(unwrap(subs));
        setFacultyList(unwrap(facs));
        setResources(unwrap(resList));
        setConfig(cfg);
      } catch (err) {
        toast.error(err.message || 'Failed to load academic data');
      }
    };
    fetchData();
  }, []);

  const buildAcademicContext = () => {
    const semObj = semesters.find((s) => s._id === selectedSem);
    const academicYearId = semObj?.academicYearId?._id || semObj?.academicYearId || '';
    return {
      academicYearId,
      semesterId: selectedSem,
      departmentId: selectedDept,
      divisionIds: selectedDiv ? [selectedDiv] : [],
    };
  };

  const handleFileUpload = async (e) => {
    e.preventDefault();
    if (!file || !selectedDept || !selectedSem) {
      toast.error('Please fill in all required fields');
      return;
    }

    const formData = new FormData();
    formData.append('file', file);
    formData.append('academicContext', JSON.stringify(buildAcademicContext()));

    setUploading(true);
    setError(null);
    setServiceUnavailableNotice('');
    try {
      const data = await api.upload('/import/timetable', formData, { timeoutMs: 120000 });
      setSession(data);
      toast.success('File processed! Please review and confirm all entities below.');
    } catch (err) {
      if (err.status === 503) {
        setServiceUnavailableNotice(err.message);
      } else {
        setError(err.message);
      }
      toast.error(err.message);
    } finally {
      setUploading(false);
    }
  };

  const handleResolve = async (entity, value) => {
    if (!value) return;
    try {
      const isValueType = entity.type === 'DAY' || entity.type === 'PERIOD';
      const data = await api.post(`/import/timetable/${session._id}/resolve`, {
        rawText: entity.rawText,
        type: entity.type,
        ...(isValueType ? { resolvedValue: value } : { resolvedId: value }),
      });
      setSession(data);
      toast.success('Mapping resolved');
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleCreateDraft = async (fixedFlag = asFixed) => {
    setError(null);
    try {
      const created = await api.post(`/import/timetable/${session._id}/create-draft`, {
        asFixed: Boolean(fixedFlag),
        sourceLabel: sourceLabel || undefined,
      });
      toast.success(fixedFlag ? 'Saved as External Fixed Occupancy!' : 'Draft created!');
      navigate(fixedFlag ? '/timetables?status=EXTERNAL_FIXED' : created?._id ? `/scheduler?id=${created._id}` : '/scheduler');
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    }
  };

  const handleDownloadTemplate = async () => {
    try {
      const blob = await api.blob('/import/csv-template');
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'timetable-import-template.csv';
      a.click();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(err.message || 'Failed to download template');
    }
  };

  const handleCsvImport = async (e) => {
    e.preventDefault();
    if (!selectedDept || !selectedSem) {
      toast.error('Please select Department and Semester');
      return;
    }
    setUploading(true);
    setError(null);
    try {
      let created;
      if (csvFile) {
        const fd = new FormData();
        fd.append('file', csvFile);
        fd.append('academicContext', JSON.stringify(buildAcademicContext()));
        fd.append('asFixed', String(asFixed));
        if (sourceLabel) fd.append('sourceLabel', sourceLabel);
        created = await api.upload('/import/csv', fd);
      } else {
        created = await api.post('/import/csv', {
          academicContext: buildAcademicContext(),
          csvText,
          asFixed,
          sourceLabel: sourceLabel || undefined,
        });
      }
      toast.success(asFixed ? 'CSV imported as External Fixed Occupancy!' : 'CSV imported as Draft!');
      navigate(asFixed ? '/timetables?status=EXTERNAL_FIXED' : created?._id ? `/scheduler?id=${created._id}` : '/timetables');
    } catch (err) {
      setError(err.message);
      toast.error(err.message || 'CSV import failed');
    } finally {
      setUploading(false);
    }
  };

  const handleManualSubmit = async (e) => {
    e.preventDefault();
    if (!selectedDept || !selectedSem) {
      toast.error('Please select Department and Semester');
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const created = await api.post('/import/csv', {
        academicContext: buildAcademicContext(),
        rows: manualRows,
        asFixed,
        sourceLabel: sourceLabel || undefined,
      });
      toast.success(asFixed ? 'Saved as External Fixed Occupancy!' : 'Draft created!');
      navigate(asFixed ? '/timetables?status=EXTERNAL_FIXED' : created?._id ? `/scheduler?id=${created._id}` : '/timetables');
    } catch (err) {
      setError(err.message);
      toast.error(err.message || 'Manual import failed');
    } finally {
      setUploading(false);
    }
  };

  const getOptionsForEntity = (ent) => {
    if (ent.type === 'DAY') {
      return (config?.workingDays || []).map((d) => ({ value: d, label: d }));
    }
    if (ent.type === 'PERIOD') {
      return (config?.periods || [])
        .filter((p) => !p.type || p.type === 'TEACHING')
        .map((p) => ({
          value: p.id || p._id || p.name,
          label: `${p.name} (${p.startTime} - ${p.endTime})`,
        }));
    }
    if (ent.matches && ent.matches.length > 0) {
      return ent.matches.map((m) => ({ value: m.id, label: m.name }));
    }
    if (ent.type === 'SUBJECT') return subjects.map((s) => ({ value: s._id, label: `${s.name} (${s.code})` }));
    if (ent.type === 'FACULTY') return facultyList.map((f) => ({ value: f._id, label: `${f.name} (${f.employeeId})` }));
    if (ent.type === 'RESOURCE') return resources.map((r) => ({ value: r._id, label: `${r.name} (${r.code})` }));
    return [];
  };

  const filteredDivisions = divisions.filter((d) => {
    const deptMatch = !selectedDept || (d.departmentId?._id || d.departmentId) === selectedDept;
    const semMatch = !selectedSem || (d.semesterId?._id || d.semesterId) === selectedSem;
    return deptMatch && semMatch;
  });

  const teachingPeriods = (config?.periods || []).filter((p) => !p.type || p.type === 'TEACHING');

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-3xl font-bold text-white flex items-center">
            <Upload className="mr-3 text-purple-500" /> Import Existing Timetable
          </h2>
          <p className="text-slate-400 text-sm mt-1">
            Import via OCR + AI, CSV template, or manual entry. Save as External Fixed Occupancy so the solver avoids clashes.
          </p>
        </div>

        <div className="flex bg-slate-900 border border-slate-800 rounded-xl p-1 gap-1">
          {[
            { id: 'ocr', label: 'OCR + AI' },
            { id: 'csv', label: 'CSV Upload' },
            { id: 'manual', label: 'Manual Entry' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => { setMode(tab.id); setError(null); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                mode === tab.id ? 'bg-purple-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {serviceUnavailableNotice && (
        <div role="alert" className="bg-amber-500/10 border border-amber-500/40 rounded-xl p-4 text-amber-200 text-sm flex items-start justify-between gap-4">
          <div className="flex items-start space-x-3">
            <Info className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">OCR / Gemini Import Service Not Configured (503)</p>
              <p className="mt-1 text-amber-300/90">{serviceUnavailableNotice}</p>
            </div>
          </div>
          <div className="flex gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setMode('csv')}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold"
            >
              Use CSV Import
            </button>
            <button
              type="button"
              onClick={() => setMode('manual')}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold"
            >
              Manual Entry
            </button>
          </div>
        </div>
      )}

      {/* Shared Context & Fixed Occupancy Option */}
      {!session && (
        <div className="bg-[#1E293B] p-6 rounded-xl border border-gray-700 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-gray-300 text-sm mb-2 font-medium">Department</label>
              <select
                className="w-full bg-[#0B1121] border border-gray-700 text-white p-3 rounded-lg"
                value={selectedDept}
                onChange={(e) => setSelectedDept(e.target.value)}
                required
              >
                <option value="" disabled>Select Department</option>
                {departments.map((d) => (
                  <option key={d._id} value={d._id}>{d.name || d.code}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-gray-300 text-sm mb-2 font-medium">Semester</label>
              <select
                className="w-full bg-[#0B1121] border border-gray-700 text-white p-3 rounded-lg"
                value={selectedSem}
                onChange={(e) => setSelectedSem(e.target.value)}
                required
              >
                <option value="" disabled>Select Semester</option>
                {semesters.map((s) => (
                  <option key={s._id} value={s._id}>{s.name || s.term}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-gray-300 text-sm mb-2 font-medium">Division (Optional)</label>
              <select
                className="w-full bg-[#0B1121] border border-gray-700 text-white p-3 rounded-lg"
                value={selectedDiv}
                onChange={(e) => setSelectedDiv(e.target.value)}
              >
                <option value="">All Divisions in Scope</option>
                {filteredDivisions.map((d) => (
                  <option key={d._id} value={d._id}>{d.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-gray-700/70">
            <label className="flex items-center gap-2 text-sm text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={asFixed}
                onChange={(e) => setAsFixed(e.target.checked)}
              />
              <Lock className="w-4 h-4 text-amber-400" aria-hidden="true" />
              <span>Save as External Fixed Occupancy (read-only; solver avoids clashes)</span>
            </label>
            <input
              type="text"
              value={sourceLabel}
              onChange={(e) => setSourceLabel(e.target.value)}
              placeholder="Label (e.g. Civil Dept Fall)"
              className="bg-[#0B1121] border border-gray-700 text-white px-3 py-2 rounded-lg text-sm w-60"
            />
          </div>
        </div>
      )}

      {/* OCR Mode */}
      {mode === 'ocr' && !session && (
        <div className="bg-[#1E293B] p-8 rounded-xl border border-gray-700">
          <form onSubmit={handleFileUpload} className="space-y-6">
            <div className="border-2 border-dashed border-gray-600 rounded-lg p-12 text-center hover:bg-gray-700/40 transition-colors bg-[#0B1121]">
              <input
                type="file"
                accept="image/*,application/pdf"
                onChange={(e) => setFile(e.target.files[0])}
                className="hidden"
                id="file-upload"
              />
              <label htmlFor="file-upload" className="cursor-pointer flex flex-col items-center">
                <FileText className="w-12 h-12 text-gray-400 mb-4" />
                <span className="text-gray-300 font-medium">{file ? file.name : 'Click to select image or PDF'}</span>
                <span className="text-sm text-gray-500 mt-2">PNG, JPG, WEBP, or PDF up to 10MB</span>
              </label>
            </div>
            {error && <div className="text-red-400 text-sm">{error}</div>}
            <button
              type="submit"
              disabled={!file || !selectedDept || !selectedSem || uploading}
              className="w-full bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-bold py-4 rounded-lg flex justify-center items-center transition-colors shadow-lg"
            >
              {uploading ? 'Processing OCR & Gemini...' : 'Upload & Process'}
            </button>
          </form>
        </div>
      )}

      {/* CSV Mode */}
      {mode === 'csv' && !session && (
        <div className="bg-[#1E293B] p-6 rounded-xl border border-gray-700 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-lg font-bold text-white">CSV Timetable Import</h3>
              <p className="text-xs text-slate-400">
                Upload a CSV file or paste rows using the standard template columns.
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Download CSV Template</span>
            </button>
          </div>

          <form onSubmit={handleCsvImport} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">Upload CSV File</label>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => setCsvFile(e.target.files?.[0] || null)}
                className="text-sm text-slate-300"
              />
            </div>

            <div>
              <label htmlFor="csv-paste" className="block text-xs font-semibold text-slate-300 mb-1.5">
                Or Paste CSV Content
              </label>
              <textarea
                id="csv-paste"
                rows={6}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                placeholder={'day,startPeriod,subjectCode,facultyEmployeeId,roomCode,divisionName,batchName\nMonday,P1,CS501,CSE01,C101,Division A,'}
                className="w-full bg-[#0B1121] border border-gray-700 rounded-lg p-3 text-white font-mono text-xs"
              />
            </div>

            {error && <div role="alert" className="text-red-300 bg-red-950/50 border border-red-700/60 p-3 rounded-lg text-sm">{error}</div>}

            <button
              type="submit"
              disabled={uploading || (!csvFile && !csvText.trim())}
              className="w-full bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-bold py-3 rounded-lg"
            >
              {uploading ? 'Importing CSV...' : asFixed ? 'Import CSV as Fixed Occupancy' : 'Import CSV as Draft'}
            </button>
          </form>
        </div>
      )}

      {/* Manual Entry Mode */}
      {mode === 'manual' && !session && (
        <div className="bg-[#1E293B] p-6 rounded-xl border border-gray-700 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-bold text-white">Manual Schedule Entry</h3>
            <button
              type="button"
              onClick={() =>
                setManualRows((prev) => [
                  ...prev,
                  { day: config?.workingDays?.[0] || 'Monday', startPeriod: '', subjectId: '', facultyId: '', resourceId: '', divisionId: selectedDiv || '' },
                ])
              }
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add Row</span>
            </button>
          </div>

          <form onSubmit={handleManualSubmit} className="space-y-4">
            <div className="space-y-2 overflow-x-auto">
              {manualRows.map((row, idx) => (
                <div key={idx} className="grid grid-cols-6 gap-2 items-center min-w-[700px]">
                  <select
                    value={row.day}
                    onChange={(e) => {
                      const next = [...manualRows];
                      next[idx].day = e.target.value;
                      setManualRows(next);
                    }}
                    className="bg-[#0B1121] border border-gray-700 rounded-lg px-2 py-2 text-xs text-white"
                  >
                    {(config?.workingDays || ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']).map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                  <select
                    value={row.startPeriod}
                    onChange={(e) => {
                      const next = [...manualRows];
                      next[idx].startPeriod = e.target.value;
                      setManualRows(next);
                    }}
                    className="bg-[#0B1121] border border-gray-700 rounded-lg px-2 py-2 text-xs text-white"
                    required
                  >
                    <option value="">Period</option>
                    {teachingPeriods.map((p) => (
                      <option key={p.id || p.name} value={p.id || p.name}>{p.name}</option>
                    ))}
                  </select>
                  <select
                    value={row.subjectId}
                    onChange={(e) => {
                      const next = [...manualRows];
                      next[idx].subjectId = e.target.value;
                      setManualRows(next);
                    }}
                    className="bg-[#0B1121] border border-gray-700 rounded-lg px-2 py-2 text-xs text-white"
                    required
                  >
                    <option value="">Subject</option>
                    {subjects.map((s) => (
                      <option key={s._id} value={s._id}>{s.code} - {s.name}</option>
                    ))}
                  </select>
                  <select
                    value={row.facultyId}
                    onChange={(e) => {
                      const next = [...manualRows];
                      next[idx].facultyId = e.target.value;
                      setManualRows(next);
                    }}
                    className="bg-[#0B1121] border border-gray-700 rounded-lg px-2 py-2 text-xs text-white"
                    required
                  >
                    <option value="">Faculty</option>
                    {facultyList.map((f) => (
                      <option key={f._id} value={f._id}>{f.name}</option>
                    ))}
                  </select>
                  <select
                    value={row.resourceId}
                    onChange={(e) => {
                      const next = [...manualRows];
                      next[idx].resourceId = e.target.value;
                      setManualRows(next);
                    }}
                    className="bg-[#0B1121] border border-gray-700 rounded-lg px-2 py-2 text-xs text-white"
                    required
                  >
                    <option value="">Room</option>
                    {resources.map((r) => (
                      <option key={r._id} value={r._id}>{r.name}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setManualRows((prev) => prev.filter((_, i) => i !== idx))}
                    disabled={manualRows.length === 1}
                    className="p-2 text-red-400 hover:text-red-300 disabled:opacity-30 justify-self-end"
                    aria-label="Remove row"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>

            {error && <div role="alert" className="text-red-300 bg-red-950/50 border border-red-700/60 p-3 rounded-lg text-sm">{error}</div>}

            <button
              type="submit"
              disabled={uploading}
              className="w-full bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-bold py-3 rounded-lg"
            >
              {uploading ? 'Saving...' : asFixed ? 'Save Manual Entries as Fixed Occupancy' : 'Save Manual Entries as Draft'}
            </button>
          </form>
        </div>
      )}

      {/* OCR Review Step */}
      {session && (
        <div className="space-y-6">
          <div className="bg-[#1E293B] p-6 rounded-xl border border-gray-700">
            <h3 className="text-xl font-bold text-white mb-2">Entity Resolution Review ({session.status})</h3>
            <p className="text-sm text-gray-400 mb-4">
              Verify every extracted entity before saving as a draft or external fixed occupancy.
            </p>

            {error && <div className="bg-red-900/30 text-red-200 p-3 rounded mb-4">{error}</div>}

            <div className="space-y-3">
              {session.entities.map((ent, idx) => {
                const options = getOptionsForEntity(ent);
                return (
                  <div key={idx} className="flex flex-wrap items-center justify-between gap-3 bg-[#0B1121] p-3 rounded-lg border border-gray-700">
                    <div>
                      <span className="text-gray-400 text-xs uppercase font-bold mr-2">{ent.type}</span>
                      <span className="text-white font-medium">&quot;{ent.rawText}&quot;</span>
                    </div>

                    <div className="flex items-center gap-3">
                      {ent.status === 'RESOLVED' && <CheckCircle className="text-green-500 w-5 h-5" />}
                      {ent.status === 'AMBIGUOUS' && <AlertTriangle className="text-yellow-500 w-5 h-5" />}
                      {ent.status === 'UNRESOLVED' && <AlertCircle className="text-red-500 w-5 h-5" />}

                      <select
                        aria-label={`Resolve ${ent.type} ${ent.rawText}`}
                        className="bg-gray-800 text-white rounded p-1.5 text-sm border border-gray-600"
                        onChange={(e) => handleResolve(ent, e.target.value)}
                        value={ent.resolvedId || ent.resolvedValue || ''}
                      >
                        <option value="" disabled>Select match...</option>
                        {options.map((m) => (
                          <option key={m.value} value={m.value}>{m.label}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-8 flex flex-wrap justify-between items-center gap-3">
              <button
                type="button"
                onClick={() => { setSession(null); setError(null); }}
                className="text-sm text-gray-400 hover:text-white"
              >
                &larr; Upload Another File
              </button>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => handleCreateDraft(false)}
                  disabled={session.entities.some((e) => e.status !== 'RESOLVED')}
                  className="bg-green-600 hover:bg-green-500 disabled:opacity-50 text-white font-bold py-2 px-5 rounded flex items-center"
                >
                  <Play className="w-4 h-4 mr-2" /> Import into Draft
                </button>
                <button
                  type="button"
                  onClick={() => handleCreateDraft(true)}
                  disabled={session.entities.some((e) => e.status !== 'RESOLVED')}
                  className="bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-bold py-2 px-5 rounded flex items-center"
                >
                  <Lock className="w-4 h-4 mr-2" /> Save as External Fixed
                </button>
              </div>
            </div>
          </div>

          <div className="bg-[#1E293B] p-6 rounded-xl border border-gray-700">
            <h3 className="text-xl font-bold text-white mb-4">Gemini Extracted Preview</h3>
            <pre className="bg-[#0B1121] p-4 rounded-lg text-sm text-gray-300 overflow-auto max-h-96 border border-gray-700">
              {JSON.stringify(session.geminiProposal?.entries || [], null, 2)}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};

export default Import;
