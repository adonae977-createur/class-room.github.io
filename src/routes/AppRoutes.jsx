import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import DashboardLayout from '../layouts/DashboardLayout';
import FullScreenLoader from '../components/FullScreenLoader';

import Login from '../pages/Login';
import PendingApproval from '../pages/PendingApproval';
import DashboardAdmin from '../pages/DashboardAdmin';
import DashboardTeacher from '../pages/DashboardTeacher';
import DashboardStudent from '../pages/DashboardStudent';
import StudentList from '../pages/StudentList';
import AdminUsers from '../pages/AdminUsers';
import AdminPromotions from '../pages/AdminPromotions';
import QuizEngine from '../pages/QuizEngine';
import Library from '../pages/Library';

// Garde d'acces : session valide + compte valide par l'admin + role autorise.
// (Controle d'interface uniquement : la vraie securite est assuree par les regles RLS de la base.)
const Guard = ({ roles, children }) => {
  const { session, user, loading } = useAuth();
  if (loading) return <FullScreenLoader />;
  if (!session) return <Navigate to="/login" replace />;
  if (!user || user.status !== 'active') return <Navigate to="/en-attente" replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to={`/dashboard/${user.role}`} replace />;
  return <DashboardLayout>{children}</DashboardLayout>;
};

const HomeRedirect = () => {
  const { session, user, loading } = useAuth();
  if (loading) return <FullScreenLoader />;
  if (!session) return <Navigate to="/login" replace />;
  if (!user || user.status !== 'active') return <Navigate to="/en-attente" replace />;
  return <Navigate to={`/dashboard/${user.role}`} replace />;
};

export default function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/en-attente" element={<PendingApproval />} />

      <Route path="/dashboard/admin" element={<Guard roles={['admin']}><DashboardAdmin /></Guard>} />
      <Route path="/dashboard/teacher" element={<Guard roles={['teacher']}><DashboardTeacher /></Guard>} />
      <Route path="/dashboard/student" element={<Guard roles={['student']}><DashboardStudent /></Guard>} />

      <Route path="/admin/users" element={<Guard roles={['admin']}><AdminUsers /></Guard>} />
      <Route path="/admin/promotions" element={<Guard roles={['admin']}><AdminPromotions /></Guard>} />
      <Route path="/students" element={<Guard roles={['admin', 'teacher']}><StudentList /></Guard>} />
      <Route path="/library" element={<Guard><Library /></Guard>} />
      <Route path="/quiz" element={<Guard><QuizEngine /></Guard>} />

      <Route path="*" element={<HomeRedirect />} />
    </Routes>
  );
}