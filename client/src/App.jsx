import React, { useState, useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Link, useLocation, useNavigate, Navigate } from 'react-router-dom';
import { LayoutDashboard, Settings, BookOpen, Users, Layers, Shield, Brain, Calendar, LogOut, UserCheck, ListChecks, Building2, Wrench, Tags, Menu, X } from 'lucide-react';
import toast, { Toaster } from 'react-hot-toast';
import { AnimatePresence, motion } from 'framer-motion';

import { AuthProvider, useAuth } from './context/AuthContext';
import ProtectedRoute from './components/auth/ProtectedRoute';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import UserManagement from './pages/UserManagement';
import CollegeConfig from './pages/CollegeConfig';
import AcademicHierarchy from './pages/AcademicHierarchy';
import FacultyManager from './pages/FacultyManager';
import FacultyAvailability from './pages/FacultyAvailability';
import SubjectManager from './pages/SubjectManager';
import ResourceManager from './pages/ResourceManager';
import ResourceTypeManager from './pages/ResourceTypeManager';
import EquipmentManager from './pages/EquipmentManager';
import ConstraintManager from './pages/ConstraintManager';
import AIConstraintAssistant from './pages/AIConstraintAssistant';
import Scheduler from './pages/Scheduler';
import Timetables from './pages/Timetables';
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
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <PageWrapper><Dashboard /></PageWrapper>
            </ProtectedRoute>
          }
        />
        <Route
          path="/import"
          element={
            <ProtectedRoute allowedRoles={['ADMIN', 'HOD']}>
              <PageWrapper><Import /></PageWrapper>
            </ProtectedRoute>
          }
        />
        <Route
          path="/scheduler"
          element={
            <ProtectedRoute>
              <PageWrapper><Scheduler /></PageWrapper>
            </ProtectedRoute>
          }
        />
        <Route
          path="/timetables"
          element={
            <ProtectedRoute>
              <PageWrapper><Timetables /></PageWrapper>
            </ProtectedRoute>
          }
        />
        <Route
          path="/college-config"
          element={
            <ProtectedRoute allowedRoles={['ADMIN', 'HOD']}>
              <PageWrapper><CollegeConfig /></PageWrapper>
            </ProtectedRoute>
          }
        />
        <Route
          path="/academic-hierarchy"
          element={
            <ProtectedRoute allowedRoles={['ADMIN', 'HOD']}>
              <PageWrapper><AcademicHierarchy /></PageWrapper>
            </ProtectedRoute>
          }
        />
        <Route
          path="/faculty"
          element={
            <ProtectedRoute allowedRoles={['ADMIN', 'HOD', 'FACULTY']}>
              <PageWrapper><FacultyManager /></PageWrapper>
            </ProtectedRoute>
          }
        />
        <Route
          path="/faculty/availability"
          element={
            <ProtectedRoute allowedRoles={['ADMIN', 'HOD', 'FACULTY']}>
              <PageWrapper><FacultyAvailability /></PageWrapper>
            </ProtectedRoute>
          }
        />
        <Route
          path="/subjects"
          element={
            <ProtectedRoute allowedRoles={['ADMIN', 'HOD']}>
              <PageWrapper><SubjectManager /></PageWrapper>
            </ProtectedRoute>
          }
        />
        <Route
          path="/resources"
          element={
            <ProtectedRoute allowedRoles={['ADMIN', 'HOD']}>
              <PageWrapper><ResourceManager /></PageWrapper>
            </ProtectedRoute>
          }
        />
        <Route
          path="/resource-types"
          element={
            <ProtectedRoute allowedRoles={['ADMIN', 'HOD']}>
              <PageWrapper><ResourceTypeManager /></PageWrapper>
            </ProtectedRoute>
          }
        />
        <Route
          path="/equipment"
          element={
            <ProtectedRoute allowedRoles={['ADMIN', 'HOD']}>
              <PageWrapper><EquipmentManager /></PageWrapper>
            </ProtectedRoute>
          }
        />
        <Route
          path="/constraints"
          element={
            <ProtectedRoute allowedRoles={['ADMIN', 'HOD']}>
              <PageWrapper><ConstraintManager /></PageWrapper>
            </ProtectedRoute>
          }
        />
        <Route
          path="/constraints/ai"
          element={
            <ProtectedRoute allowedRoles={['ADMIN', 'HOD']}>
              <PageWrapper><AIConstraintAssistant /></PageWrapper>
            </ProtectedRoute>
          }
        />
        <Route
          path="/users"
          element={
            <ProtectedRoute allowedRoles={['ADMIN']}>
              <PageWrapper><UserManagement /></PageWrapper>
            </ProtectedRoute>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AnimatePresence>
  );
};

export const AppShell = () => {
  const { user, role, isAuthenticated, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const isAdminOrHod = role === 'ADMIN' || role === 'HOD';
  const isAdmin = role === 'ADMIN';

  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname]);

  const handleLogout = async () => {
    await logout();
    toast.success('Logged out successfully');
    navigate('/login', { replace: true });
  };

  if (location.pathname === '/login') {
    if (isAuthenticated) {
      return <Navigate to="/" replace />;
    }
    return <Login />;
  }

  return (
    <div className="flex flex-col md:flex-row h-screen bg-[#0B1121] text-slate-200 font-sans selection:bg-indigo-500/30">
      {/* Mobile Header */}
      {isAuthenticated && (
        <header className="md:hidden flex items-center justify-between px-4 py-3 bg-[#0F172A] border-b border-slate-800 z-30 shrink-0">
          <span className="text-lg font-black tracking-tight text-transparent bg-clip-text bg-gradient-to-br from-indigo-400 to-cyan-400">
            TimetableGen
          </span>
          <button
            type="button"
            onClick={() => setMobileNavOpen((prev) => !prev)}
            aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileNavOpen}
            className="p-2 rounded-lg text-slate-200 hover:bg-slate-800 transition-colors"
          >
            {mobileNavOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </header>
      )}

      {/* Mobile Drawer Backdrop */}
      {isAuthenticated && mobileNavOpen && (
        <div
          className="fixed inset-0 bg-black/60 z-30 md:hidden"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      {isAuthenticated && (
        <aside
          aria-label="Primary navigation"
          className={`fixed md:relative inset-y-0 left-0 z-40 w-64 bg-[#0F172A] border-r border-slate-800 flex flex-col shadow-2xl transform transition-transform duration-200 ease-out ${
            mobileNavOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
          }`}
        >
          <div className="p-6">
            <h1 className="text-2xl font-black tracking-tight text-transparent bg-clip-text bg-gradient-to-br from-indigo-400 to-cyan-400">
              TimetableGen
            </h1>
            {user && (
              <div className="mt-3 flex items-center justify-between text-xs text-slate-400 bg-slate-900/70 px-3 py-2 rounded-lg border border-slate-800">
                <span className="truncate font-medium text-slate-200">{user.name}</span>
                <span className="ml-2 px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 font-semibold text-[10px]">
                  {role}
                </span>
              </div>
            )}
          </div>
          <nav className="mt-2 flex-1 overflow-y-auto space-y-1 px-3 custom-scrollbar">
            <Link to="/" className="flex items-center px-3 py-2.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-all group">
              <LayoutDashboard className="w-5 h-5 mr-3 group-hover:text-indigo-400 transition-colors" />
              <span className="font-medium text-sm">Dashboard</span>
            </Link>

            {isAdminOrHod && (
              <Link to="/import" className="flex items-center px-3 py-2.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-all group">
                <Layers className="w-5 h-5 mr-3 group-hover:text-indigo-400 transition-colors" />
                <span className="font-medium text-sm">Import Legacy</span>
              </Link>
            )}

            <Link to="/scheduler" className="flex items-center px-3 py-2.5 rounded-lg text-indigo-400 bg-indigo-500/10 hover:bg-indigo-500/20 transition-all group border border-indigo-500/20">
              <Calendar className="w-5 h-5 mr-3 group-hover:text-indigo-300 transition-colors" />
              <span className="font-semibold text-sm">{isAdminOrHod ? 'Generate Timetable' : 'View Timetables'}</span>
            </Link>

            <Link to="/timetables" className="flex items-center px-3 py-2.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-all group">
              <ListChecks className="w-5 h-5 mr-3 group-hover:text-indigo-400 transition-colors" />
              <span className="font-medium text-sm">All Timetables</span>
            </Link>

            {isAdminOrHod && (
              <>
                <div className="px-3 pt-6 pb-2 text-xs font-bold text-slate-400 uppercase tracking-wider">Configuration</div>
                <Link to="/college-config" className="flex items-center px-3 py-2.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/5 transition-all group">
                  <Settings className="w-5 h-5 mr-3 group-hover:text-cyan-400 transition-colors" />
                  <span className="font-medium text-sm">College Setup</span>
                </Link>
                <Link to="/academic-hierarchy" className="flex items-center px-3 py-2.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/5 transition-all group">
                  <BookOpen className="w-5 h-5 mr-3 group-hover:text-cyan-400 transition-colors" />
                  <span className="font-medium text-sm">Academic Config</span>
                </Link>
                <Link to="/subjects" className="flex items-center px-3 py-2.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/5 transition-all group">
                  <Layers className="w-5 h-5 mr-3 group-hover:text-cyan-400 transition-colors" />
                  <span className="font-medium text-sm">Subjects & Sessions</span>
                </Link>
                <Link to="/resources" className="flex items-center px-3 py-2.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/5 transition-all group">
                  <Building2 className="w-5 h-5 mr-3 group-hover:text-cyan-400 transition-colors" />
                  <span className="font-medium text-sm">Rooms & Labs</span>
                </Link>
                <Link to="/resource-types" className="flex items-center px-3 py-2.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/5 transition-all group">
                  <Tags className="w-5 h-5 mr-3 group-hover:text-cyan-400 transition-colors" />
                  <span className="font-medium text-sm">Resource Types</span>
                </Link>
                <Link to="/equipment" className="flex items-center px-3 py-2.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/5 transition-all group">
                  <Wrench className="w-5 h-5 mr-3 group-hover:text-cyan-400 transition-colors" />
                  <span className="font-medium text-sm">Equipment</span>
                </Link>
              </>
            )}

            <Link to="/faculty" className="flex items-center px-3 py-2.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-all group">
              <Users className="w-5 h-5 mr-3 group-hover:text-cyan-400 transition-colors" />
              <span className="font-medium text-sm">{isAdminOrHod ? 'Faculty Manager' : 'My Profile & Availability'}</span>
            </Link>

            {isAdminOrHod && (
              <>
                <div className="px-3 pt-6 pb-2 text-xs font-bold text-slate-500 uppercase tracking-wider">Rules & AI</div>
                <Link to="/constraints" className="flex items-center px-3 py-2.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-all group">
                  <Shield className="w-5 h-5 mr-3 group-hover:text-purple-400 transition-colors" />
                  <span className="font-medium text-sm">Constraint Manager</span>
                </Link>
                <Link to="/constraints/ai" className="flex items-center px-3 py-2.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-all group">
                  <Brain className="w-5 h-5 mr-3 group-hover:text-purple-400 transition-colors" />
                  <span className="font-medium text-sm">AI Assistant</span>
                </Link>
              </>
            )}

            {isAdmin && (
              <>
                <div className="px-3 pt-6 pb-2 text-xs font-bold text-slate-500 uppercase tracking-wider">Administration</div>
                <Link to="/users" className="flex items-center px-3 py-2.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-all group">
                  <UserCheck className="w-5 h-5 mr-3 group-hover:text-indigo-400 transition-colors" />
                  <span className="font-medium text-sm">User Management</span>
                </Link>
              </>
            )}
          </nav>

          <div className="p-4 border-t border-slate-800">
            <button
              onClick={handleLogout}
              className="w-full flex items-center justify-center space-x-2 px-3 py-2.5 rounded-lg text-slate-400 hover:text-white hover:bg-red-500/10 hover:border-red-500/20 border border-transparent transition-all group"
            >
              <LogOut className="w-4 h-4 group-hover:text-red-400" />
              <span className="font-medium text-sm">Logout</span>
            </button>
          </div>
        </aside>
      )}

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-slate-900 via-[#0B1121] to-[#0B1121]">
        <div className="p-4 sm:p-6 md:p-10 max-w-7xl mx-auto">
          <AnimatedRoutes />
        </div>
      </main>
    </div>
  );
};

function App() {
  return (
    <AuthProvider>
      <Router>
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
            },
          }}
        />
        <AppShell />
      </Router>
    </AuthProvider>
  );
}

export default App;
