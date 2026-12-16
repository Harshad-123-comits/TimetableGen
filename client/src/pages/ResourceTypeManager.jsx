import React, { useState, useEffect } from 'react';

const ResourceTypeManager = () => {
  const [types, setTypes] = useState([]);

  useEffect(() => {
    setTypes([
      { id: 1, name: "Classroom", description: "Standard classroom with whiteboard" },
      { id: 2, name: "Computer Lab", description: "Laboratory equipped with computers" },
      { id: 3, name: "Seminar Hall", description: "Large hall for seminars and guest lectures" }
    ]);
  }, []);

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex justify-between items-center mb-8">
        <div>
          <h2 className="text-3xl font-bold text-white">Resource Types</h2>
          <p className="text-gray-400 mt-2">Manage dynamic categories for rooms and laboratories.</p>
        </div>
        <button className="bg-blue-600 hover:bg-blue-500 text-white font-medium px-4 py-2 rounded-lg transition-colors shadow-lg shadow-blue-500/20">
          + Add Type
        </button>
      </div>

      <div className="bg-gray-800 rounded-xl border border-gray-700 shadow-xl overflow-hidden">
        <table className="w-full text-left text-sm text-gray-400">
          <thead className="bg-gray-900/50 text-gray-300 text-xs uppercase border-b border-gray-700">
            <tr>
              <th className="px-6 py-4 font-semibold">Type Name</th>
              <th className="px-6 py-4 font-semibold">Description</th>
              <th className="px-6 py-4 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-700">
            {types.map((type) => (
              <tr key={type.id} className="hover:bg-gray-700/30 transition-colors">
                <td className="px-6 py-4 font-medium text-white">{type.name}</td>
                <td className="px-6 py-4">{type.description}</td>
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

export default ResourceTypeManager;
