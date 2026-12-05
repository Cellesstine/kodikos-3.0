import { createBrowserRouter, Navigate } from 'react-router-dom';
import Layout from './components/Layout';
import AlertsPage from './features/alerts/AlertsPage';
import DashboardPage from './features/dashboard/DashboardPage';
import DeliveriesPage from './features/deliveries/DeliveriesPage';
import EquipmentPage from './features/equipment/EquipmentPage';
import MaterialsPage from './features/materials/MaterialsPage';
import ProcurementPage from './features/procurement/ProcurementPage';
import ProgressPage from './features/progress/ProgressPage';
import BoqBudgetPage from './features/projects/BoqBudgetPage';
import ProjectsPage from './features/projects/ProjectsPage';
import SuppliersPage from './features/suppliers/SuppliersPage';

export const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: '/', element: <Navigate to="/dashboard" replace /> },
      { path: '/dashboard', element: <DashboardPage /> },
      { path: '/projects', element: <ProjectsPage /> },
      { path: '/completed-projects', element: <Navigate to="/projects?status=completed" replace /> },
      { path: '/boq-budget', element: <BoqBudgetPage /> },
      { path: '/procurement', element: <ProcurementPage /> },
      { path: '/deliveries', element: <DeliveriesPage /> },
      { path: '/materials', element: <MaterialsPage /> },
      { path: '/progress', element: <ProgressPage /> },
      { path: '/suppliers', element: <SuppliersPage /> },
      { path: '/equipment', element: <EquipmentPage /> },
      { path: '/alerts', element: <AlertsPage /> },
    ],
  },
  {
    path: '*',
    element: <Navigate to="/dashboard" replace />,
  },
]);
