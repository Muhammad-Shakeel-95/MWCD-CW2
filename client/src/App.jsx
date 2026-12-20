import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import Layout from './components/Layout.jsx';
import LoginPage from './pages/LoginPage.jsx';
import HomePage from './pages/HomePage.jsx';
import ProjectPage from './pages/ProjectPage.jsx';
import DiscoverResources from './pages/knowledge/DiscoverResources.jsx';
import ResourceDetail from './pages/knowledge/ResourceDetail.jsx';
import SubmitRevision from './pages/knowledge/SubmitRevision.jsx';
import ReviewQueue from './pages/knowledge/ReviewQueue.jsx';
import Publishing from './pages/knowledge/Publishing.jsx';
import Variants from './pages/knowledge/Variants.jsx';
import SpecialistRequests from './pages/assignment/SpecialistRequests.jsx';
import Candidates from './pages/assignment/Candidates.jsx';
import MySchedule from './pages/assignment/MySchedule.jsx';
import Inspections from './pages/inspection/Inspections.jsx';
import InspectionDetail from './pages/inspection/InspectionDetail.jsx';
import Outbox from './pages/inspection/Outbox.jsx';
import ClientPortal from './pages/client/ClientPortal.jsx';
import EmergencyAccess from './pages/access/EmergencyAccess.jsx';
import Evidence from './pages/access/Evidence.jsx';
import AuditLog from './pages/access/AuditLog.jsx';
import Dashboard from './pages/access/Dashboard.jsx';
import NotificationsPage from './pages/NotificationsPage.jsx';

export default function App() {
  const { user, loading } = useAuth();
  if (loading) return <p className="center muted">Loading…</p>;
  if (!user) return <LoginPage />;
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="projects/:id" element={<ProjectPage />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="resources" element={<DiscoverResources />} />
        <Route path="resources/:id" element={<ResourceDetail />} />
        <Route path="revisions/new" element={<SubmitRevision />} />
        <Route path="reviews" element={<ReviewQueue />} />
        <Route path="publishing" element={<Publishing />} />
        <Route path="variants" element={<Variants />} />
        <Route path="specialist-requests" element={<SpecialistRequests />} />
        <Route path="specialist-requests/:id" element={<Candidates />} />
        <Route path="my-schedule" element={<MySchedule />} />
        <Route path="inspections" element={<Inspections />} />
        <Route path="inspections/:id" element={<InspectionDetail />} />
        <Route path="outbox" element={<Outbox />} />
        <Route path="client" element={<ClientPortal />} />
        <Route path="emergency-access" element={<EmergencyAccess />} />
        <Route path="evidence" element={<Evidence />} />
        <Route path="evidence/:id" element={<Evidence />} />
        <Route path="audit" element={<AuditLog />} />
        <Route path="dashboard" element={<Dashboard />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
