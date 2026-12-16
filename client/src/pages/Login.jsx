import React, { useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Lock, Mail, User, ShieldCheck, AlertCircle, Calendar } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../context/AuthContext';

const Login = () => {
  const { login, register, needsBootstrap } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from?.pathname || '/';

  const [mode, setMode] = useState('login'); // 'login' | 'bootstrap'
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const effectiveMode = needsBootstrap && mode === 'bootstrap' ? 'bootstrap' : 'login';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!email.trim() || !password) {
      setError('Email and password are required.');
      return;
    }
    if (effectiveMode === 'bootstrap') {
      if (name.trim().length < 2) {
        setError('Full name must be at least 2 characters.');
        return;
      }
      if (password.length < 6) {
        setError('Password must be at least 6 characters.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (effectiveMode === 'bootstrap') {
        await register({ name: name.trim(), email: email.trim(), password });
        toast.success('Admin account created and signed in');
      } else {
        await login(email.trim(), password);
        toast.success('Signed in successfully');
      }
      navigate(from, { replace: true });
    } catch (err) {
      const msg = err.message || 'Authentication failed';
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#0B1121] px-4 py-12">
      <div className="w-full max-w-md bg-[#0F172A] border border-slate-800 rounded-2xl shadow-2xl p-8">
        <div className="flex items-center justify-center space-x-3 mb-6">
          <div className="p-2.5 rounded-xl bg-indigo-500/15 border border-indigo-500/30">
            <Calendar className="w-7 h-7 text-indigo-400" />
          </div>
          <h1 className="text-2xl font-black tracking-tight text-transparent bg-clip-text bg-gradient-to-br from-indigo-400 to-cyan-400">
            TimetableGen
          </h1>
        </div>

        <h2 className="text-xl font-bold text-white text-center mb-1">
          {effectiveMode === 'bootstrap' ? 'Create Initial Admin Account' : 'Sign in to your account'}
        </h2>
        <p className="text-slate-400 text-sm text-center mb-6">
          {effectiveMode === 'bootstrap'
            ? 'No users exist yet. Bootstrap the first administrator account.'
            : 'Academic Timetable Scheduling & Management'}
        </p>

        {needsBootstrap && (
          <div className="flex rounded-xl bg-slate-900 p-1 mb-6 border border-slate-800">
            <button
              type="button"
              onClick={() => { setMode('login'); setError(''); }}
              className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors ${
                effectiveMode === 'login' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => { setMode('bootstrap'); setError(''); }}
              className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors ${
                effectiveMode === 'bootstrap' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Bootstrap Admin
            </button>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mb-5 flex items-start space-x-2.5 bg-red-500/10 border border-red-500/30 text-red-300 text-sm rounded-xl p-3.5"
          >
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-400" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {effectiveMode === 'bootstrap' && (
            <div>
              <label htmlFor="auth-name" className="block text-xs font-semibold text-slate-300 mb-1.5">
                Full Name
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-500 absolute left-3.5 top-3.5" />
                <input
                  id="auth-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Dr. System Admin"
                  className="w-full bg-slate-900 border border-slate-700 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white outline-none transition-all"
                  required
                />
              </div>
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-xs font-semibold text-slate-300 mb-1.5">
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-3.5" />
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@college.edu"
                className="w-full bg-slate-900 border border-slate-700 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white outline-none transition-all"
                required
              />
            </div>
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-xs font-semibold text-slate-300 mb-1.5">
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-3.5" />
              <input
                id="auth-password"
                type="password"
                autoComplete={effectiveMode === 'bootstrap' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full bg-slate-900 border border-slate-700 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white outline-none transition-all"
                required
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full mt-2 flex items-center justify-center space-x-2 bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 disabled:opacity-50 text-white font-semibold py-2.5 px-4 rounded-xl transition-all shadow-lg shadow-indigo-500/20"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>
              {submitting
                ? 'Please wait...'
                : effectiveMode === 'bootstrap'
                  ? 'Create Admin Account'
                  : 'Sign In'}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
};

export default Login;
