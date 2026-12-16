import React, { useState, useEffect } from 'react';
import { Upload, FileText, CheckCircle, AlertTriangle, AlertCircle, Play, Info } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { academicApi, subjectApi, facultyApi, resourceApi, configApi } from '../services/entityApi';
import { api } from '../services/apiClient';
import toast from 'react-hot-toast';

const Import = () => {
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
        setDepartments(Array.isArray(depts) ? depts : []);
        setSemesters(Array.isArray(sems) ? sems : []);
        setDivisions(Array.isArray(divs) ? divs : []);
        setSubjects(Array.isArray(subs) ? subs : []);
        setFacultyList(Array.isArray(facs) ? facs : []);
        setResources(Array.isArray(resList) ? resList : []);
        setConfig(cfg);
      } catch (err) {
        toast.error(err.message || 'Failed to load academic data');
      }
    };
    fetchData();
  }, []);

  const handleFileUpload = async (e) => {
    e.preventDefault();
    if (!file || !selectedDept || !selectedSem) {
      toast.error('Please fill in all required fields');
      return;
    }

    const semObj = semesters.find((s) => s._id === selectedSem);
    const academicYearId = semObj?.academicYearId?._id || semObj?.academicYearId || '';

    const academicContext = {
      academicYearId,
      semesterId: selectedSem,
      departmentId: selectedDept,
      divisionIds: selectedDiv ? [selectedDiv] : [],
    };

    const formData = new FormData();
    formData.append('file', file);
    formData.append('academicContext', JSON.stringify(academicContext));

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

  const handleCreateDraft = async () => {
    setError(null);
    try {
      const created = await api.post(`/import/timetable/${session._id}/create-draft`, {});
      toast.success('Draft created!');
      navigate(created?._id ? `/scheduler?id=${created._id}` : '/scheduler');
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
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

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <h2 className="text-3xl font-bold text-white flex items-center">
        <Upload className="mr-3 text-purple-500" /> Import Legacy Timetable
      </h2>

      {serviceUnavailableNotice && (
        <div role="alert" className="bg-amber-500/10 border border-amber-500/40 rounded-xl p-4 text-amber-200 text-sm flex items-start space-x-3">
          <Info className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">OCR / Gemini Import Service Not Configured (503)</p>
            <p className="mt-1 text-amber-300/90">{serviceUnavailableNotice}</p>
          </div>
        </div>
      )}

      {!session ? (
        <div className="bg-[#1E293B] p-8 rounded-xl border border-gray-700">
          <form onSubmit={handleFileUpload} className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-gray-300 text-sm mb-2 font-medium">Department</label>
                <select
                  className="w-full bg-[#0B1121] border border-gray-700 text-white p-3 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500"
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
                  className="w-full bg-[#0B1121] border border-gray-700 text-white p-3 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500"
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
                  className="w-full bg-[#0B1121] border border-gray-700 text-white p-3 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500"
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
      ) : (
        <div className="space-y-6">
          <div className="bg-[#1E293B] p-6 rounded-xl border border-gray-700">
            <h3 className="text-xl font-bold text-white mb-2">Entity Resolution Review ({session.status})</h3>
            <p className="text-sm text-gray-400 mb-4">
              Verify every extracted entity before creating a timetable draft.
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

            <div className="mt-8 flex justify-between items-center">
              <button
                type="button"
                onClick={() => { setSession(null); setError(null); }}
                className="text-sm text-gray-400 hover:text-white"
              >
                &larr; Upload Another File
              </button>
              <button
                onClick={handleCreateDraft}
                disabled={session.entities.some((e) => e.status !== 'RESOLVED')}
                className="bg-green-600 hover:bg-green-500 disabled:opacity-50 text-white font-bold py-2 px-6 rounded flex items-center"
              >
                <Play className="w-4 h-4 mr-2" /> Import into Draft
              </button>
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
