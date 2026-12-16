import React, { useState, useEffect } from 'react';
import { configApi } from '../services/entityApi';
import toast from 'react-hot-toast';

const CollegeConfig = () => {
  const [config, setConfig] = useState({
    name: '',
    workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
    collegeStartTime: '08:00',
    collegeEndTime: '17:00',
    periods: [],
    breaks: []
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetchConfig();
  }, []);

  const fetchConfig = async () => {
    try {
      const data = await configApi.getConfig();
      if (data && Object.keys(data).length > 0) {
        setConfig(data);
      }
    } catch (err) {
      toast.error('Failed to load college config: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      if (config._id) {
        await configApi.updateConfig(config);
      } else {
        await configApi.initializeConfig(config);
      }
      toast.success('Configuration saved successfully!');
      fetchConfig();
    } catch (err) {
      toast.error('Failed to save config: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  const addPeriod = () => {
    setConfig({
      ...config,
      periods: [...config.periods, { name: `P${config.periods.length + 1}`, startTime: '', endTime: '', durationMinutes: 50 }]
    });
  };

  const updatePeriod = (index, field, value) => {
    const newPeriods = [...config.periods];
    newPeriods[index][field] = value;
    setConfig({ ...config, periods: newPeriods });
  };

  const removePeriod = (index) => {
    setConfig({ ...config, periods: config.periods.filter((_, i) => i !== index) });
  };

  if (loading) return <div className="text-slate-400 p-8 flex justify-center"><div className="animate-pulse flex items-center space-x-2"><div className="w-4 h-4 bg-indigo-500 rounded-full"></div><span>Loading configuration...</span></div></div>;

  return (
    <div className="max-w-4xl mx-auto space-y-6 animate-fade-in">
      <div className="flex justify-between items-center mb-8">
        <h2 className="text-3xl font-bold text-white">College Configuration</h2>
      </div>
      
      <div className="bg-[#1E293B]/80 backdrop-blur-xl p-6 rounded-2xl border border-slate-700/50 shadow-xl">
        <h3 className="text-xl font-semibold text-indigo-400 mb-6">Basic Settings</h3>
        <div className="grid grid-cols-2 gap-6">
          <div className="col-span-2 md:col-span-1">
            <label className="block text-sm font-medium text-slate-400 mb-2">College Name</label>
            <input 
              type="text" 
              value={config.name || ''}
              onChange={(e) => setConfig({...config, name: e.target.value})}
              className="w-full bg-[#0F172A] border border-slate-700 rounded-xl px-4 py-3 text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/50 transition-all"
              placeholder="e.g. Example Engineering College"
            />
          </div>
          <div className="flex space-x-4">
            <div className="flex-1">
              <label className="block text-sm font-medium text-slate-400 mb-2">Start Time</label>
              <input 
                type="time" 
                value={config.collegeStartTime || ''}
                onChange={(e) => setConfig({...config, collegeStartTime: e.target.value})}
                className="w-full bg-[#0F172A] border border-slate-700 rounded-xl px-4 py-3 text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/50 transition-all"
              />
            </div>
            <div className="flex-1">
              <label className="block text-sm font-medium text-slate-400 mb-2">End Time</label>
              <input 
                type="time" 
                value={config.collegeEndTime || ''}
                onChange={(e) => setConfig({...config, collegeEndTime: e.target.value})}
                className="w-full bg-[#0F172A] border border-slate-700 rounded-xl px-4 py-3 text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/50 transition-all"
              />
            </div>
          </div>
        </div>
      </div>

      <div className="bg-[#1E293B]/80 backdrop-blur-xl p-6 rounded-2xl border border-slate-700/50 shadow-xl">
        <h3 className="text-xl font-semibold text-indigo-400 mb-6 flex justify-between items-center">
          <span>Periods</span>
          <button onClick={addPeriod} className="text-sm bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-400 px-4 py-1.5 rounded-lg border border-indigo-500/20 transition-colors">
            + Add Period
          </button>
        </h3>
        <div className="space-y-3">
          {config.periods?.length === 0 && <p className="text-slate-500 text-sm italic">No periods defined. Add some above.</p>}
          {config.periods?.map((p, idx) => (
            <div key={idx} className="flex items-center space-x-4 bg-[#0F172A] p-4 rounded-xl border border-slate-700/50 hover:border-slate-600 transition-colors">
              <input type="text" value={p.name} onChange={(e) => updatePeriod(idx, 'name', e.target.value)} className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white w-24 focus:ring-2 focus:ring-indigo-500/50" placeholder="P1" />
              <input type="time" value={p.startTime} onChange={(e) => updatePeriod(idx, 'startTime', e.target.value)} className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white focus:ring-2 focus:ring-indigo-500/50" />
              <span className="text-slate-500">to</span>
              <input type="time" value={p.endTime} onChange={(e) => updatePeriod(idx, 'endTime', e.target.value)} className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white focus:ring-2 focus:ring-indigo-500/50" />
              <div className="flex-1 flex justify-end">
                 <button onClick={() => removePeriod(idx)} className="text-red-400 hover:text-red-300 p-2 hover:bg-red-400/10 rounded-lg transition-colors">Remove</button>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="flex justify-end pt-4">
        <button 
          onClick={handleSave}
          disabled={saving}
          className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-medium px-8 py-3 rounded-xl transition-all shadow-lg shadow-indigo-500/20 transform hover:-translate-y-0.5"
        >
          {saving ? 'Saving...' : 'Save Configuration'}
        </button>
      </div>
    </div>
  );
};

export default CollegeConfig;
