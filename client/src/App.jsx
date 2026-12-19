import React, { useState, useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Link, useLocation, useNavigate, Navigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Layers,
  Calendar,
  LogOut,
  UserCheck,
  ListChecks,
  Menu,
  X,
  Database,
  RefreshCw,
  FileSpreadsheet,
  CheckCircle2,
  Bell,
  Clock,
  GitBranch,
} from 'lucide-react';
import toast, { Toaster } from 'react-hot-toast';
import { AnimatePresence, motion } from 'framer-motion';

import { AuthProvider } from './context/AuthContext';
import { useAuth } from './context/useAuth';
import ProtectedRoute from './components/auth/ProtectedRoute';
import NotificationBell from './components/common/NotificationBell';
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
import MasterDataHub from './pages/MasterDataHub';
import WeeklyWizard from './pages/WeeklyWizard';
import UpdateWizard from './pages/UpdateWizard';
import ExamWizard from './pages/ExamWizard';
import Approvals from './pages/Approvals';
import ImpactReport from './pages/ImpactReport';
import MyTimetable from './pages/MyTimetable';
import Notifications from './pages/Notifications';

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
          path="/master-data"
          element={
            <ProtectedRoute allowedRoles={['ADMIN', 'HOD']}>
              <PageWrapper><MasterDataHub /></PageWrapper>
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
          path="/timetables"
          element={
            <ProtectedRoute>
              <PageWrapper><Timetables /></PageWrapper>
            </ProtectedRoute>
          }
        />
        <Route
          path="/timetables/weekly/new"
          element={
            <ProtectedRoute allowedRoles={['ADMIN', 'HOD']}>
              <PageWrapper><WeeklyWizard /></PageWrapper>
            </ProtectedRoute>
          }
        />
        <Route
          path="/timetables/update"
          element={
            <ProtectedRoute allowedRoles={['ADMIN', 'HOD']}>
              <PageWrapper><UpdateWizard /></PageWrapper>
            </ProtectedRoute>
          }
        />
        <Route
          path="/timetables/exam/new"
          element={
            <ProtectedRoute allowedRoles={['ADMIN', 'HOD']}>
              <PageWrapper><ExamWizard /></PageWrapper>
            </ProtectedRoute>
          }
        />
        <Route
          path="/approvals"
          element={
            <ProtectedRoute allowedRoles={['ADMIN', 'HOD']}>
              <PageWrapper><Approvals /></PageWrapper>
            </ProtectedRoute>
          }
        />
        <Route
          path="/impact-report"
          element={
            <ProtectedRoute allowedRoles={['ADMIN', 'HOD']}>
              <PageWrapper><ImpactReport /></PageWrapper>
            </ProtectedRoute>
          }
        />
        <Route
          path="/my-timetable"
          element={
            <ProtectedRoute allowedRoles={['ADMIN', 'HOD', 'FACULTY']}>
              <PageWrapper><MyTimetable /></PageWrapper>
            </ProtectedRoute>
          }
        />
        <Route
          path="/notifications"
          element={
            <ProtectedRoute>
              <PageWrapper><Notifications /></PageWrapper>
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

const NavLinkItem = ({ to, icon: Icon, label, active }) => (
  <Link
    to={to}
    className={`flex items-center px-3 py-2.5 rounded-lg transition-all group ${
      active
        ? 'text-indigo-300 bg-indigo-500/15 border border-indigo-500/30 font-semibold'
        : 'text-slate-300 hover:text-white hover:bg-white/5 border border-transparent font-medium'
    }`}
  >
    <Icon className={`w-4 h-4 mr-3 shrink-0 ${active ? 'text-indigo-300' : 'text-slate-400 group-hover:text-indigo-400'}`} />
    <span className="text-sm truncate">{label}</span>
  </Link>
);

export const AppShell = () => {
  const { user, role, isAuthenticated, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const isAdmin = role === 'ADMIN';
  const isHod = role === 'HOD';
  const isAdminOrHod = isAdmin || isHod;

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
          <div className="flex items-center gap-2">
            <NotificationBell />
            <button
              type="button"
              onClick={() => setMobileNavOpen((prev) => !prev)}
              aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileNavOpen}
              className="p-2 rounded-lg text-slate-200 hover:bg-slate-800 transition-colors"
            >
              {mobileNavOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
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

      {/* Grouped Sidebar */}
      {isAuthenticated && (
        <aside
          aria-label="Primary navigation"
          className={`fixed md:relative inset-y-0 left-0 z-40 w-64 bg-[#0F172A] border-r border-slate-800 flex flex-col shadow-2xl transform transition-transform duration-200 ease-out ${
            mobileNavOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
          }`}
        >
          <div className="p-6 pb-4">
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

          <nav className="mt-1 flex-1 overflow-y-auto space-y-1 px-3 custom-scrollbar pb-4">
            <NavLinkItem
              to="/"
              icon={LayoutDashboard}
              label="Dashboard"
              active={location.pathname === '/'}
            />

            {/* Setup (Master Data) */}
            {isAdminOrHod && (
              <>
                <div className="px-3 pt-5 pb-1 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                  Setup
                </div>
                <NavLinkItem
                  to="/master-data"
                  icon={Database}
                  label={isHod ? 'Master Data (View)' : 'Master Data'}
                  active={location.pathname === '/master-data'}
                />
              </>
            )}

            {/* Import (ADMIN) */}
            {isAdmin && (
              <>
                <div className="px-3 pt-5 pb-1 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                  Import
                </div>
                <NavLinkItem
                  to="/import"
                  icon={Layers}
                  label="Import Existing"
                  active={location.pathname === '/import'}
                />
              </>
            )}

            {/* Timetables (ADMIN & HOD) */}
            {isAdminOrHod ? (
              <>
                <div className="px-3 pt-5 pb-1 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                  Timetables
                </div>
                <NavLinkItem
                  to="/timetables/weekly/new"
                  icon={Calendar}
                  label="Weekly Timetable"
                  active={location.pathname.startsWith('/timetables/weekly')}
                />
                <NavLinkItem
                  to="/timetables/update"
                  icon={RefreshCw}
                  label="Update Existing"
                  active={location.pathname.startsWith('/timetables/update')}
                />
                <NavLinkItem
                  to="/timetables/exam/new"
                  icon={FileSpreadsheet}
                  label="Exam Timetable"
                  active={location.pathname.startsWith('/timetables/exam')}
                />
                <NavLinkItem
                  to="/timetables"
                  icon={ListChecks}
                  label="All Timetables"
                  active={location.pathname === '/timetables'}
                />
                <NavLinkItem
                  to="/impact-report"
                  icon={GitBranch}
                  label="Impact Report"
                  active={location.pathname === '/impact-report'}
                />

                <div className="px-3 pt-5 pb-1 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                  Approvals
                </div>
                <NavLinkItem
                  to="/approvals"
                  icon={CheckCircle2}
                  label="Approvals"
                  active={location.pathname === '/approvals'}
                />
              </>
            ) : (
              <>
                <div className="px-3 pt-5 pb-1 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                  Schedule
                </div>
                <NavLinkItem
                  to="/my-timetable"
                  icon={Calendar}
                  label="My Timetable"
                  active={location.pathname === '/my-timetable'}
                />
                <NavLinkItem
                  to="/notifications"
                  icon={Bell}
                  label="Notifications"
                  active={location.pathname === '/notifications'}
                />
                <NavLinkItem
                  to="/faculty/availability"
                  icon={Clock}
                  label="My Availability"
                  active={location.pathname === '/faculty/availability'}
                />
              </>
            )}

            {/* Admin */}
            {isAdmin && (
              <>
                <div className="px-3 pt-5 pb-1 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                  Admin
                </div>
                <NavLinkItem
                  to="/users"
                  icon={UserCheck}
                  label="User Management"
                  active={location.pathname === '/users'}
                />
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
        {isAuthenticated && (
          <div className="hidden md:flex items-center justify-end px-8 pt-5 max-w-7xl mx-auto">
            <NotificationBell />
          </div>
        )}
        <div className="p-4 sm:p-6 md:p-10 md:pt-4 max-w-7xl mx-auto">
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
