import React from 'react';
import { BrowserRouter as Router, Routes, Route, Link, useLocation } from 'react-router-dom';
import { LayoutDashboard, Settings, BookOpen, Users, Layers, Shield, Brain, Calendar } from 'lucide-react';
import { Toaster } from 'react-hot-toast';
import { AnimatePresence, motion } from 'framer-motion';

import CollegeConfig from './pages/CollegeConfig';
import AcademicHierarchy from './pages/AcademicHierarchy';
import FacultyManager from './pages/FacultyManager';
import FacultyAvailability from './pages/FacultyAvailability';
import SubjectManager from './pages/SubjectManager';
import ConstraintManager from './pages/ConstraintManager';
import AIConstraintAssistant from './pages/AIConstraintAssistant';
import Scheduler from './pages/Scheduler';
import Import from './pages/Import';

// Page Transition Wrapper
const PageWrapper = ({ children }) => {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      transition={{ duration: 0.3, ease: 'easeOut' }}
    >
      {children}
    </motion.div>
  );
};

// Animated Routes Component
const AnimatedRoutes = () => {
  const location = useLocation();
  return (
    <AnimatePresence mode="wait">
      <Routes location={location} key={location.pathname}>
        <Route path="/" element={<PageWrapper><div><h2 className="text-3xl font-bold mb-4 bg-clip-text text-transparent bg-gradient-to-r from-blue-400 to-indigo-500">Dashboard</h2><p className="text-slate-400">Welcome to the AI-Powered Timetable Generator.</p></div></PageWrapper>} />
        <Route path="/import" element={<PageWrapper><Import /></PageWrapper>} />
        <Route path="/scheduler" element={<PageWrapper><Scheduler /></PageWrapper>} />
        <Route path="/college-config" element={<PageWrapper><CollegeConfig /></PageWrapper>} />
        <Route path="/academic-hierarchy" element={<PageWrapper><AcademicHierarchy /></PageWrapper>} />
        <Route path="/faculty" element={<PageWrapper><FacultyManager /></PageWrapper>} />
        <Route path="/faculty/availability" element={<PageWrapper><FacultyAvailability /></PageWrapper>} />
        <Route path="/subjects" element={<PageWrapper><SubjectManager /></PageWrapper>} />
        <Route path="/constraints" element={<PageWrapper><ConstraintManager /></PageWrapper>} />
        <Route path="/constraints/ai" element={<PageWrapper><AIConstraintAssistant /></PageWrapper>} />
      </Routes>
    </AnimatePresence>
  );
};

function App() {
  return (
    <Router>
      <div className="flex h-screen bg-[#0B1121] text-slate-200 font-sans selection:bg-indigo-500/30">
        <Toaster 
          position="top-right"
          toastOptions={{
            style: { background: '#1e293b', color: '#fff', border: '1px solid #334155' },
            error: {
              style: { background: '#450a0a', color: '#fca5a5', border: '1px solid #7f1d1d' },
              iconTheme: { primary: '#ef4444', secondary: '#450a0a' },
            },
            success: {
              style: { background: '#052e16', color: '#86efac', border: '1px solid #14532d' },
              iconTheme: { primary: '#22c55e', secondary: '#052e16' },
            }
          }} 
        />
        
        {/* Sidebar */}
        <aside className="w-64 bg-[#0F172A] border-r border-slate-800 flex flex-col shadow-2xl relative z-10">
          <div className="p-6">
            <h1 className="text-2xl font-black tracking-tight text-transparent bg-clip-text bg-gradient-to-br from-indigo-400 to-cyan-400">
              TimetableGen
            </h1>
          </div>
          <nav className="mt-4 flex-1 overflow-y-auto space-y-1 px-3 custom-scrollbar">
            <Link to="/" className="flex items-center px-3 py-2.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-all group">
              <LayoutDashboard className="w-5 h-5 mr-3 group-hover:text-indigo-400 transition-colors" />
              <span className="font-medium text-sm">Dashboard</span>
            </Link>
            <Link to="/import" className="flex items-center px-3 py-2.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-all group">
              <Layers className="w-5 h-5 mr-3 group-hover:text-indigo-400 transition-colors" />
              <span className="font-medium text-sm">Import Legacy</span>
            </Link>
            <Link to="/scheduler" className="flex items-center px-3 py-2.5 rounded-lg text-indigo-400 bg-indigo-500/10 hover:bg-indigo-500/20 transition-all group border border-indigo-500/20">
              <Calendar className="w-5 h-5 mr-3 group-hover:text-indigo-300 transition-colors" />
              <span className="font-semibold text-sm">Generate Timetable</span>
            </Link>
            
            <div className="px-3 pt-6 pb-2 text-xs font-bold text-slate-500 uppercase tracking-wider">Configuration</div>
            <Link to="/college-config" className="flex items-center px-3 py-2.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-all group">
              <Settings className="w-5 h-5 mr-3 group-hover:text-cyan-400 transition-colors" />
              <span className="font-medium text-sm">College Setup</span>
            </Link>
            <Link to="/academic-hierarchy" className="flex items-center px-3 py-2.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-all group">
              <BookOpen className="w-5 h-5 mr-3 group-hover:text-cyan-400 transition-colors" />
              <span className="font-medium text-sm">Academic Config</span>
            </Link>
            <Link to="/subjects" className="flex items-center px-3 py-2.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-all group">
              <Layers className="w-5 h-5 mr-3 group-hover:text-cyan-400 transition-colors" />
              <span className="font-medium text-sm">Subjects & Sessions</span>
            </Link>
            <Link to="/faculty" className="flex items-center px-3 py-2.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-all group">
              <Users className="w-5 h-5 mr-3 group-hover:text-cyan-400 transition-colors" />
              <span className="font-medium text-sm">Faculty Manager</span>
            </Link>
            
            <div className="px-3 pt-6 pb-2 text-xs font-bold text-slate-500 uppercase tracking-wider">Rules & AI</div>
            <Link to="/constraints" className="flex items-center px-3 py-2.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-all group">
              <Shield className="w-5 h-5 mr-3 group-hover:text-purple-400 transition-colors" />
              <span className="font-medium text-sm">Constraint Manager</span>
            </Link>
            <Link to="/constraints/ai" className="flex items-center px-3 py-2.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-all group">
              <Brain className="w-5 h-5 mr-3 group-hover:text-purple-400 transition-colors" />
              <span className="font-medium text-sm">AI Assistant</span>
            </Link>
          </nav>
          
          <div className="p-4 border-t border-slate-800">
            <button 
              onClick={() => {
                localStorage.removeItem('token');
                toast.success('Logged out successfully');
                window.location.reload();
              }}
              className="w-full flex items-center justify-center px-3 py-2.5 rounded-lg text-slate-400 hover:text-white hover:bg-red-500/10 hover:border-red-500/20 border border-transparent transition-all group"
            >
              <span className="font-medium text-sm">Logout</span>
            </button>
          </div>
        </aside>

        {/* Main Content */}
        <main className="flex-1 overflow-y-auto bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-slate-900 via-[#0B1121] to-[#0B1121]">
          <div className="p-10 max-w-7xl mx-auto">
            <AnimatedRoutes />
          </div>
        </main>
      </div>
    </Router>
  );
}

export default App;
