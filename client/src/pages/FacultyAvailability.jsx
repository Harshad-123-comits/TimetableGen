import React, { useState, useEffect, useCallback } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { facultyApi, configApi } from '../services/entityApi';
import { toast } from 'react-hot-toast';
import { ArrowLeft } from 'lucide-react';

const FacultyAvailability = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  
  const facultyId = searchParams.get('id');
  const facultyName = searchParams.get('name') || 'Faculty';
  const facultyEmpId = searchParams.get('empId') || '';

  const [days, setDays] = useState([]);
  const [periods, setPeriods] = useState([]);
  const [grid, setGrid] = useState({});
  const [isLoading, setIsLoading] = useState(true);

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    try {
      const [configRes, availRes] = await Promise.all([
        configApi.getConfig(),
        facultyApi.getAvailability(facultyId).catch(err => {
          // If availability not found, returns 404, we can handle it gracefully
          if (err.message.includes('404')) return { schedule: [] };
          throw err;
        })
      ]);
      
      const config = configRes;
      if (!config || !config.workingDays) {
        toast.error('College configuration not found');
        return;
      }
      
      setDays(config.workingDays);
      setPeriods(config.periods.filter(p => p.type === 'TEACHING'));
      
      // Initialize grid
      const newGrid = {};
      config.workingDays.forEach(day => {
        newGrid[day] = {};
        config.periods.filter(p => p.type === 'TEACHING').forEach(p => {
          newGrid[day][p.name] = true; // Default true (available)
        });
      });
      
      // Merge with API data
      const schedule = availRes.schedule || [];
      if (schedule.length > 0) {
        // Reset all to false if we have a saved schedule, then apply saved
        Object.keys(newGrid).forEach(d => {
          Object.keys(newGrid[d]).forEach(p => newGrid[d][p] = false);
        });
        
        schedule.forEach(item => {
          if (newGrid[item.day]) {
            item.availablePeriods.forEach(p => {
              if (newGrid[item.day][p] !== undefined) {
                newGrid[item.day][p] = true;
              }
            });
          }
        });
      }

      setGrid(newGrid);
    } catch (err) {
      toast.error(err.message || 'Failed to fetch availability data');
    } finally {
      setIsLoading(false);
    }
  }, [facultyId]);

  useEffect(() => {
    if (!facultyId) {
      toast.error('No faculty selected');
      navigate('/faculty');
      return;
    }
    fetchData();
  }, [facultyId, navigate, fetchData]);

  const toggleCell = (day, period) => {
    setGrid(prev => ({
      ...prev,
      [day]: {
        ...prev[day],
        [period]: !prev[day][period]
      }
    }));
  };

  const handleSave = async () => {
    try {
      const schedule = [];
      Object.keys(grid).forEach(day => {
        const availablePeriods = Object.keys(grid[day]).filter(p => grid[day][p]);
        schedule.push({
          day,
          availablePeriods
        });
      });

      await facultyApi.updateAvailability(facultyId, schedule);
      toast.success('Availability saved successfully');
      navigate('/faculty');
    } catch (err) {
      toast.error(err.message || 'Failed to save availability');
    }
  };

  if (isLoading) {
    return <div className="p-8 text-center text-gray-400">Loading availability...</div>;
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex justify-between items-center mb-8">
        <div>
          <button onClick={() => navigate('/faculty')} className="flex items-center text-gray-400 hover:text-white mb-2 transition-colors text-sm">
            <ArrowLeft className="w-4 h-4 mr-1" /> Back to Faculty
          </button>
          <h2 className="text-3xl font-bold text-white">Availability Grid</h2>
          <p className="text-gray-400 mt-2">Editing schedule for <span className="font-semibold text-blue-400">{facultyName} {facultyEmpId ? `(${facultyEmpId})` : ''}</span></p>
        </div>
        <button 
          onClick={handleSave}
          className="bg-blue-600 hover:bg-blue-500 text-white font-medium px-6 py-2 rounded-lg transition-colors shadow-lg shadow-blue-500/20"
        >
          Save Grid
        </button>
      </div>

      <div className="bg-gray-800 rounded-xl border border-gray-700 shadow-xl overflow-hidden overflow-x-auto">
        <table className="w-full text-center text-sm text-gray-300">
          <thead className="bg-gray-900/80 border-b border-gray-700">
            <tr>
              <th className="px-4 py-4 font-semibold text-left text-gray-400 w-32">Day / Period</th>
              {periods.map(p => (
                <th key={p.name} className="px-4 py-4 font-semibold" title={`${p.startTime} - ${p.endTime}`}>{p.name}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-700">
            {days.map(day => (
              <tr key={day} className="hover:bg-gray-700/20 transition-colors">
                <td className="px-4 py-4 font-medium text-left bg-gray-900/30">{day}</td>
                {periods.map(p => (
                  <td key={p.name} className="p-2">
                    <button 
                      onClick={() => toggleCell(day, p.name)}
                      className={`w-10 h-10 mx-auto rounded-lg flex items-center justify-center transition-all ${
                        grid[day]?.[p.name] 
                          ? 'bg-blue-600/20 border-2 border-blue-500 text-blue-400 hover:bg-blue-600/30' 
                          : 'bg-gray-900/50 border-2 border-gray-700 text-gray-600 hover:border-gray-500 hover:text-gray-400'
                      }`}
                    >
                      {grid[day]?.[p.name] ? '✓' : '✗'}
                    </button>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex space-x-6 pt-4 text-sm">
        <div className="flex items-center text-gray-400">
          <div className="w-4 h-4 rounded bg-blue-600/20 border border-blue-500 mr-2 flex items-center justify-center text-[10px] text-blue-400">✓</div>
          Available
        </div>
        <div className="flex items-center text-gray-400">
          <div className="w-4 h-4 rounded bg-gray-900/50 border border-gray-700 mr-2 flex items-center justify-center text-[10px] text-gray-500">✗</div>
          Unavailable
        </div>
      </div>
    </div>
  );
};

export default FacultyAvailability;
