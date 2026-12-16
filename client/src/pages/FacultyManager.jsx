import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { facultyApi, academicApi } from '../services/entityApi';
import Modal from '../components/common/Modal';
import { toast } from 'react-hot-toast';

const FacultyManager = () => {
  const [faculties, setFaculties] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  
  const navigate = useNavigate();

  const [formData, setFormData] = useState({
    name: '',
    employeeId: '',
    departmentId: '',
    maxHoursPerDay: 6,
    maxHoursPerWeek: 24
  });

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    setIsLoading(true);
    try {
      const [facRes, depRes] = await Promise.all([
        facultyApi.getFaculty(),
        academicApi.getDepartments()
      ]);
      setFaculties(facRes);
      setDepartments(depRes);
      if (depRes.length > 0 && !formData.departmentId) {
        setFormData(prev => ({ ...prev, departmentId: depRes[0]._id }));
      }
    } catch (err) {
      toast.error(err.message || 'Failed to fetch data');
    } finally {
      setIsLoading(false);
    }
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      await facultyApi.createFaculty(formData);
      toast.success('Faculty added successfully');
      setIsModalOpen(false);
      setFormData({
        name: '',
        employeeId: '',
        departmentId: departments[0]?._id || '',
        maxHoursPerDay: 6,
        maxHoursPerWeek: 24
      });
      fetchData();
    } catch (err) {
      toast.error(err.message || 'Failed to add faculty');
    }
  };

  const handleAvailability = (faculty) => {
    navigate(`/faculty/availability?id=${faculty._id}&name=${encodeURIComponent(faculty.name)}&empId=${encodeURIComponent(faculty.employeeId)}`);
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex justify-between items-center mb-8">
        <h2 className="text-3xl font-bold text-white">Faculty Manager</h2>
        <button 
          onClick={() => setIsModalOpen(true)}
          className="bg-blue-600 hover:bg-blue-500 text-white font-medium px-4 py-2 rounded-lg transition-colors shadow-lg shadow-blue-500/20"
        >
          + Add Faculty
        </button>
      </div>

      <div className="bg-gray-800 rounded-xl border border-gray-700 shadow-xl overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center text-gray-400">Loading...</div>
        ) : (
          <table className="w-full text-left text-sm text-gray-400">
            <thead className="bg-gray-900/50 text-gray-300 text-xs uppercase border-b border-gray-700">
              <tr>
                <th className="px-6 py-4 font-semibold">Name</th>
                <th className="px-6 py-4 font-semibold">Emp ID</th>
                <th className="px-6 py-4 font-semibold">Department</th>
                <th className="px-6 py-4 font-semibold">Max Hrs/Day</th>
                <th className="px-6 py-4 font-semibold">Max Hrs/Week</th>
                <th className="px-6 py-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-700">
              {faculties.map((f) => (
                <tr key={f._id} className="hover:bg-gray-700/30 transition-colors">
                  <td className="px-6 py-4 font-medium text-white">{f.name}</td>
                  <td className="px-6 py-4">{f.employeeId}</td>
                  <td className="px-6 py-4">
                    <span className="px-2 py-1 bg-gray-900 border border-gray-600 rounded text-xs text-blue-400 font-semibold">
                      {f.departmentId?.name || 'Unknown'}
                    </span>
                  </td>
                  <td className="px-6 py-4">{f.maxHoursPerDay} hrs</td>
                  <td className="px-6 py-4">{f.maxHoursPerWeek} hrs</td>
                  <td className="px-6 py-4 text-right space-x-3">
                    <button className="text-blue-400 hover:text-blue-300 font-medium">Edit</button>
                    <button onClick={() => handleAvailability(f)} className="text-blue-400 hover:text-blue-300 font-medium">Availability</button>
                  </td>
                </tr>
              ))}
              {faculties.length === 0 && (
                <tr>
                  <td colSpan="6" className="px-6 py-8 text-center text-gray-500">
                    No faculty found. Add one to get started.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>

      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title="Add New Faculty">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-400 mb-1">Name</label>
            <input 
              required
              type="text" 
              name="name"
              value={formData.name}
              onChange={handleInputChange}
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-blue-500"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-400 mb-1">Employee ID</label>
            <input 
              required
              type="text" 
              name="employeeId"
              value={formData.employeeId}
              onChange={handleInputChange}
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-blue-500"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-400 mb-1">Department</label>
            <select
              required
              name="departmentId"
              value={formData.departmentId}
              onChange={handleInputChange}
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-blue-500"
            >
              {departments.map(d => (
                <option key={d._id} value={d._id}>{d.name}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-400 mb-1">Max Hrs/Day</label>
              <input 
                required
                type="number" 
                name="maxHoursPerDay"
                min="1"
                max="12"
                value={formData.maxHoursPerDay}
                onChange={handleInputChange}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-400 mb-1">Max Hrs/Week</label>
              <input 
                required
                type="number" 
                name="maxHoursPerWeek"
                min="1"
                max="60"
                value={formData.maxHoursPerWeek}
                onChange={handleInputChange}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>
          <div className="pt-4 flex justify-end space-x-3">
            <button 
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="px-4 py-2 text-gray-400 hover:text-white transition-colors"
            >
              Cancel
            </button>
            <button 
              type="submit"
              className="bg-blue-600 hover:bg-blue-500 text-white px-6 py-2 rounded-lg transition-colors shadow-lg shadow-blue-500/20"
            >
              Save
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default FacultyManager;
