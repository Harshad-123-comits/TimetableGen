import React, { useState, useEffect } from 'react';

const ResourceManager = () => {
  const [resources, setResources] = useState([]);

  // Fetch from /api/resources in real implementation
  useEffect(() => {
    setResources([
      {
        id: 1,
        name: "Main Auditorium",
        code: "AUD-1",
        category: "ROOM",
        capacity: 200,
        isActive: true,
      },
      {
        id: 2,
        name: "Computer Lab 1",
        code: "CS-LAB-1",
        category: "LAB",
        capacity: 60,
        workstations: 30,
        isActive: true,
      }
    ]);
  }, []);

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex justify-between items-center mb-8">
        <div>
          <h2 className="text-3xl font-bold text-white">Resource Manager</h2>
          <p className="text-gray-400 mt-2">Manage rooms, laboratories, and their availability.</p>
        </div>
        <button className="bg-blue-600 hover:bg-blue-500 text-white font-medium px-4 py-2 rounded-lg transition-colors shadow-lg shadow-blue-500/20">
          + Add Resource
        </button>
      </div>

      <div className="bg-gray-800 rounded-xl border border-gray-700 shadow-xl overflow-hidden">
        <table className="w-full text-left text-sm text-gray-400">
          <thead className="bg-gray-900/50 text-gray-300 text-xs uppercase border-b border-gray-700">
            <tr>
              <th className="px-6 py-4 font-semibold">Name</th>
              <th className="px-6 py-4 font-semibold">Code</th>
              <th className="px-6 py-4 font-semibold">Category</th>
              <th className="px-6 py-4 font-semibold">Capacity</th>
              <th className="px-6 py-4 font-semibold">Workstations</th>
              <th className="px-6 py-4 font-semibold">Status</th>
              <th className="px-6 py-4 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-700">
            {resources.map((res) => (
              <tr key={res.id} className="hover:bg-gray-700/30 transition-colors">
                <td className="px-6 py-4 font-medium text-white">{res.name}</td>
                <td className="px-6 py-4">{res.code}</td>
                <td className="px-6 py-4">
                  <span className={`px-2 py-1 border rounded text-xs font-semibold ${
                    res.category === 'ROOM' ? 'bg-blue-900/30 text-blue-400 border-blue-800' : 'bg-purple-900/30 text-purple-400 border-purple-800'
                  }`}>
                    {res.category}
                  </span>
                </td>
                <td className="px-6 py-4">{res.capacity}</td>
                <td className="px-6 py-4">{res.workstations || '-'}</td>
                <td className="px-6 py-4">
                  <span className={`px-2 py-1 border rounded text-xs font-semibold ${
                    res.isActive ? 'bg-green-900/30 text-green-400 border-green-800' : 'bg-red-900/30 text-red-400 border-red-800'
                  }`}>
                    {res.isActive ? 'Active' : 'Inactive'}
                  </span>
                </td>
                <td className="px-6 py-4 text-right space-x-3">
                  <button className="text-blue-400 hover:text-blue-300 font-medium">Edit</button>
                  <button className="text-red-400 hover:text-red-300 font-medium">Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default ResourceManager;
