import React, { useState, useEffect } from 'react';
import { Upload, FileText, CheckCircle, AlertTriangle, AlertCircle, Play } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { academicApi } from '../services/entityApi';
import toast from 'react-hot-toast';

const Import = () => {
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [session, setSession] = useState(null);
  const [error, setError] = useState(null);
  
  const [departments, setDepartments] = useState([]);
  const [semesters, setSemesters] = useState([]);
  const [selectedDept, setSelectedDept] = useState('');
  const [selectedSem, setSelectedSem] = useState('');
  
  const navigate = useNavigate();

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [depts, sems] = await Promise.all([
          academicApi.getDepartments(),
          academicApi.getSemesters()
        ]);
        setDepartments(depts);
        setSemesters(sems);
      } catch (err) {
        toast.error('Failed to load academic data');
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

    const academicContext = {
      academicYearId: semesters.find(s => s._id === selectedSem)?.academicYear || 'mock-year',
      semesterId: selectedSem,
      departmentId: selectedDept,
      divisionIds: [] 
    };

    const formData = new FormData();
    formData.append('file', file);
    formData.append('academicContext', JSON.stringify(academicContext));

    setUploading(true);
    setError(null);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch('/api/import/timetable', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` },
        body: formData
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Upload failed');
      setSession(data);
      toast.success('File processed successfully!');
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    } finally {
      setUploading(false);
    }
  };

  const handleResolve = async (entity, newResolvedId) => {
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`/api/import/timetable/${session._id}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ 
          rawText: entity.rawText, 
          type: entity.type, 
          resolvedId: newResolvedId 
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      setSession(data);
      toast.success('Mapping resolved');
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleCreateDraft = async () => {
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`/api/import/timetable/${session._id}/create-draft`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to create draft');
      toast.success('Draft created!');
      navigate('/scheduler'); 
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <h2 className="text-3xl font-bold text-white flex items-center">
        <Upload className="mr-3 text-purple-500" /> Import Legacy Timetable
      </h2>
      
      {!session ? (
        <div className="bg-[#1E293B] p-8 rounded-xl border border-gray-700">
          <form onSubmit={handleFileUpload} className="space-y-6">
            
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-gray-300 text-sm mb-2 font-medium">Department</label>
                <select 
                  className="w-full bg-[#0B1121] border border-gray-700 text-white p-3 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500"
                  value={selectedDept}
                  onChange={(e) => setSelectedDept(e.target.value)}
                  required
                >
                  <option value="" disabled>Select Department</option>
                  {departments.map(d => (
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
                  {semesters.map(s => (
                    <option key={s._id} value={s._id}>{s.name || s.term}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="border-2 border-dashed border-gray-600 rounded-lg p-12 text-center hover:bg-gray-700 transition-colors bg-[#0B1121]">
              <input 
                type="file" 
                accept="image/*,application/pdf"
                onChange={e => setFile(e.target.files[0])}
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
            <h3 className="text-xl font-bold text-white mb-4">Entity Resolution ({session.status})</h3>
            
            {error && <div className="bg-red-900/30 text-red-200 p-3 rounded mb-4">{error}</div>}

            <div className="space-y-3">
              {session.entities.map((ent, idx) => (
                <div key={idx} className="flex items-center justify-between bg-[#0B1121] p-3 rounded-lg border border-gray-700">
                  <div>
                    <span className="text-gray-400 text-xs uppercase font-bold mr-2">{ent.type}</span>
                    <span className="text-white font-medium">"{ent.rawText}"</span>
                  </div>
                  
                  <div className="flex items-center gap-3">
                    {ent.status === 'RESOLVED' && <CheckCircle className="text-green-500 w-5 h-5" />}
                    {ent.status === 'AMBIGUOUS' && <AlertTriangle className="text-yellow-500 w-5 h-5" />}
                    {ent.status === 'UNRESOLVED' && <AlertCircle className="text-red-500 w-5 h-5" />}
                    
                    {ent.status !== 'RESOLVED' && ent.type !== 'DAY' && ent.type !== 'PERIOD' && (
                      <select 
                        className="bg-gray-800 text-white rounded p-1 text-sm border-gray-600"
                        onChange={(e) => handleResolve(ent, e.target.value)}
                        defaultValue=""
                      >
                        <option value="" disabled>Select match...</option>
                        {ent.matches?.map(m => (
                          <option key={m.id} value={m.id}>{m.name}</option>
                        ))}
                        <option value="NEW">Create New</option>
                      </select>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-8 flex justify-end">
              <button 
                onClick={handleCreateDraft}
                disabled={session.entities.some(e => e.status !== 'RESOLVED')}
                className="bg-green-600 hover:bg-green-500 disabled:opacity-50 text-white font-bold py-2 px-6 rounded flex items-center"
              >
                <Play className="w-4 h-4 mr-2" /> Import into Draft
              </button>
            </div>
          </div>
          
          <div className="bg-[#1E293B] p-6 rounded-xl border border-gray-700">
            <h3 className="text-xl font-bold text-white mb-4">Gemini Extracted Preview</h3>
            <pre className="bg-[#0B1121] p-4 rounded-lg text-sm text-gray-300 overflow-auto max-h-96 border border-gray-700">
              {JSON.stringify(session.geminiProposal.entries, null, 2)}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};

export default Import;
