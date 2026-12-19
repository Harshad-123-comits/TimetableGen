import React, { useState } from 'react';

const ConstraintProposalPreview = ({ proposal, originalInput: _originalInput, onApprove, onReject, isLoading }) => {
  const [editedProposal, setEditedProposal] = useState({ ...proposal });

  const handleChange = (field, value) => {
    setEditedProposal((prev) => ({
      ...prev,
      [field]: value
    }));
  };

  const handleParamChange = (key, value) => {
    setEditedProposal((prev) => ({
      ...prev,
      parameters: {
        ...prev.parameters,
        [key]: value
      }
    }));
  };

  return (
    <div className="bg-blue-900/20 border border-blue-800 rounded-xl p-6">
      <div className="flex justify-between items-start mb-4">
        <div>
          <h3 className="text-blue-400 font-bold">Detected Constraint</h3>
          <p className="text-xl text-white mt-1">{editedProposal.code}</p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 mb-6">
        <div>
          <label className="block text-xs text-gray-500 uppercase font-semibold mb-1">Type</label>
          <select 
            className="bg-gray-800 text-white rounded p-2 border border-gray-700 w-full"
            value={editedProposal.type || 'HARD'}
            onChange={(e) => handleChange('type', e.target.value)}
          >
            <option value="HARD">HARD</option>
            <option value="SOFT">SOFT</option>
          </select>
        </div>
        
        <div>
          <label className="block text-xs text-gray-500 uppercase font-semibold mb-1">Scope</label>
          <select 
            className="bg-gray-800 text-white rounded p-2 border border-gray-700 w-full"
            value={editedProposal.scope || 'FACULTY'}
            onChange={(e) => handleChange('scope', e.target.value)}
          >
            <option value="FACULTY">FACULTY</option>
            <option value="DEPARTMENT">DEPARTMENT</option>
            <option value="DIVISION">DIVISION</option>
            <option value="BATCH">BATCH</option>
            <option value="COLLEGE">COLLEGE</option>
          </select>
        </div>

        {editedProposal.target && (
          <div className="col-span-2">
            <label className="block text-xs text-gray-500 uppercase font-semibold mb-1">Target</label>
            <div className="bg-gray-800 p-2 rounded text-gray-300 font-mono text-sm border border-gray-700">
              {JSON.stringify(editedProposal.target)}
            </div>
            {/* Real implementation would ideally use a proper TargetSelector here, but for preview we show JSON or ID */}
          </div>
        )}

        <div className="col-span-2">
          <label className="block text-xs text-gray-500 uppercase font-semibold mb-2">Parameters</label>
          {editedProposal.parameters && Object.keys(editedProposal.parameters).map(key => (
            <div key={key} className="flex items-center mb-2">
              <span className="text-gray-300 w-1/3">{key}:</span>
              <input
                type="text"
                className="bg-gray-800 text-white rounded p-2 border border-gray-700 flex-1"
                value={editedProposal.parameters[key]}
                onChange={(e) => handleParamChange(key, e.target.value)}
              />
            </div>
          ))}
          {(!editedProposal.parameters || Object.keys(editedProposal.parameters).length === 0) && (
            <span className="text-gray-500 text-sm">No parameters needed.</span>
          )}
        </div>
      </div>

      <div className="mt-6 flex justify-end space-x-4 border-t border-blue-800/50 pt-4">
        <button 
          onClick={onReject}
          disabled={isLoading}
          className="text-red-400 hover:text-red-300 px-4 py-2 disabled:opacity-50"
        >
          Reject
        </button>
        <button 
          onClick={() => onApprove(editedProposal)}
          disabled={isLoading}
          className="bg-green-600 hover:bg-green-500 text-white px-6 py-2 rounded-lg disabled:opacity-50"
        >
          {isLoading ? 'Saving...' : 'Approve & Save'}
        </button>
      </div>
    </div>
  );
};

export default ConstraintProposalPreview;
