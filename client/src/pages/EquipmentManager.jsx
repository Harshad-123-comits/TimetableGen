import React, { useState, useEffect } from 'react';

const EquipmentManager = () => {
  const [equipment, setEquipment] = useState([]);

  useEffect(() => {
    setEquipment([
      { id: 1, name: "Computers", code: "COMP", description: "Desktop Workstation", active: true },
      { id: 2, name: "Projector", code: "PROJ", description: "Ceiling mounted projector", active: true },
      { id: 3, name: "Internet", code: "NET", description: "High-speed internet access", active: true }
    ]);
  }, []);

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex justify-between items-center mb-8">
        <div>
          <h2 className="text-3xl font-bold text-white">Equipment Manager</h2>
          <p className="text-gray-400 mt-2">Manage all college equipment and facilities.</p>
        </div>
        <button className="bg-blue-600 hover:bg-blue-500 text-white font-medium px-4 py-2 rounded-lg transition-colors shadow-lg shadow-blue-500/20">
          + Add Equipment
        </button>
      </div>

      <div className="bg-gray-800 rounded-xl border border-gray-700 shadow-xl overflow-hidden">
        <table className="w-full text-left text-sm text-gray-400">
          <thead className="bg-gray-900/50 text-gray-300 text-xs uppercase border-b border-gray-700">
            <tr>
              <th className="px-6 py-4 font-semibold">Name</th>
              <th className="px-6 py-4 font-semibold">Code</th>
              <th className="px-6 py-4 font-semibold">Description</th>
              <th className="px-6 py-4 font-semibold">Status</th>
              <th className="px-6 py-4 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-700">
            {equipment.map((eq) => (
              <tr key={eq.id} className="hover:bg-gray-700/30 transition-colors">
                <td className="px-6 py-4 font-medium text-white">{eq.name}</td>
                <td className="px-6 py-4">{eq.code}</td>
                <td className="px-6 py-4">{eq.description}</td>
                <td className="px-6 py-4">
                  <span className={`px-2 py-1 border rounded text-xs font-semibold ${
                    eq.active ? 'bg-green-900/30 text-green-400 border-green-800' : 'bg-red-900/30 text-red-400 border-red-800'
                  }`}>
                    {eq.active ? 'Active' : 'Inactive'}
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

export default EquipmentManager;
