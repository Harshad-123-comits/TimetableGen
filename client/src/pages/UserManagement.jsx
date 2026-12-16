import React, { useEffect, useState } from 'react';
import { UserPlus, Users, Shield } from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '../services/apiClient';

const UserManagement = () => {
  const [users, setUsers] = useState([]);
  const [faculties, setFaculties] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'FACULTY',
    department: '',
    facultyId: '',
  });
  const [submitting, setSubmitting] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [userList, facList] = await Promise.all([
        api.get('/auth/users'),
        api.get('/faculty').catch(() => []),
      ]);
      setUsers(Array.isArray(userList) ? userList : []);
      setFaculties(Array.isArray(facList) ? facList : []);
    } catch (err) {
      toast.error(err.message || 'Failed to load users');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleCreateUser = async (e) => {
    e.preventDefault();
    if (!form.name.trim() || !form.email.trim() || form.password.length < 6) {
      toast.error('Please enter name, valid email, and password (min 6 chars)');
      return;
    }
    setSubmitting(true);
    try {
      await api.post('/auth/register', {
        ...form,
        facultyId: form.role === 'FACULTY' && form.facultyId ? form.facultyId : undefined,
      });
      toast.success(`User ${form.email} created`);
      setForm({ name: '', email: '', password: '', role: 'FACULTY', department: '', facultyId: '' });
      await loadData();
    } catch (err) {
      toast.error(err.message || 'Failed to create user');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex items-center space-x-3">
        <div className="p-2.5 bg-indigo-500/10 rounded-xl border border-indigo-500/20">
          <Users className="w-6 h-6 text-indigo-400" />
        </div>
        <div>
          <h2 className="text-2xl font-bold text-white">User Management</h2>
          <p className="text-slate-400 text-sm">Create and manage ADMIN, HOD, and FACULTY accounts.</p>
        </div>
      </div>

      <form onSubmit={handleCreateUser} className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <label htmlFor="u-name" className="block text-xs font-semibold text-slate-400 mb-1">Full Name</label>
          <input
            id="u-name"
            type="text"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
            required
          />
        </div>
        <div>
          <label htmlFor="u-email" className="block text-xs font-semibold text-slate-400 mb-1">Email</label>
          <input
            id="u-email"
            type="email"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
            required
          />
        </div>
        <div>
          <label htmlFor="u-password" className="block text-xs font-semibold text-slate-400 mb-1">Password</label>
          <input
            id="u-password"
            type="password"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
            required
          />
        </div>
        <div>
          <label htmlFor="u-role" className="block text-xs font-semibold text-slate-400 mb-1">Role</label>
          <select
            id="u-role"
            value={form.role}
            onChange={(e) => setForm({ ...form, role: e.target.value })}
            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
          >
            <option value="FACULTY">FACULTY</option>
            <option value="HOD">HOD</option>
            <option value="ADMIN">ADMIN</option>
          </select>
        </div>
        {form.role === 'FACULTY' && (
          <div>
            <label htmlFor="u-fac" className="block text-xs font-semibold text-slate-400 mb-1">Link Faculty Profile</label>
            <select
              id="u-fac"
              value={form.facultyId}
              onChange={(e) => setForm({ ...form, facultyId: e.target.value })}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
            >
              <option value="">-- Optional --</option>
              {faculties.map((f) => (
                <option key={f._id} value={f._id}>{f.name} ({f.employeeId})</option>
              ))}
            </select>
          </div>
        )}
        <div className="flex items-end">
          <button
            type="submit"
            disabled={submitting}
            className="flex items-center space-x-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-semibold px-4 py-2 rounded-lg transition-colors"
          >
            <UserPlus className="w-4 h-4" />
            <span>{submitting ? 'Creating...' : 'Create User'}</span>
          </button>
        </div>
      </form>

      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-6 text-slate-400 text-sm">Loading users...</div>
        ) : users.length === 0 ? (
          <div className="p-6 text-slate-400 text-sm">No users found.</div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-950/60 text-slate-400 text-xs uppercase">
              <tr>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Role</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {users.map((u) => (
                <tr key={u._id} className="hover:bg-slate-800/40">
                  <td className="px-4 py-3 text-white font-medium">{u.name}</td>
                  <td className="px-4 py-3 text-slate-300">{u.email}</td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                      <Shield className="w-3 h-3" />
                      <span>{u.role}</span>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};

export default UserManagement;
