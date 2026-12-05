import { api, isUuid, unwrapList } from './api';

export function mapBackendProjectStatus(backendStatus, hasHighAlerts = false) {
  if (backendStatus === 'closed') return 'completed';
  if (backendStatus === 'planning') return 'planning';
  if (hasHighAlerts) return 'at_risk';
  return 'on_track';
}

export function mapUiStatusToBackend(uiStatus) {
  if (uiStatus === 'completed' || uiStatus === 'closed') return 'closed';
  if (uiStatus === 'planning') return 'planning';
  return 'active';
}

export function mapBackendProjectPhase(backendStatus) {
  if (backendStatus === 'closed') return 'Completed';
  if (backendStatus === 'planning') return 'Planning';
  return 'Active';
}

export async function fetchProjectsAndResolve(requestedProjectId) {
  const res = await api.get('/projects/projects/');
  const projects = unwrapList(res);
  if (projects.length === 0) {
    return { projects: [], project: null };
  }
  let target = null;
  if (isUuid(requestedProjectId)) {
    target = projects.find((p) => p.id === requestedProjectId) || null;
  }
  if (!target) {
    target =
      projects.find((p) => p.status === 'active') ||
      projects.find((p) => p.status !== 'closed') ||
      projects[0];
  }
  return { projects, project: target };
}

export function formatShortDate(isoStr) {
  if (!isoStr) return '—';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return String(isoStr);
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });
}

export function formatDateTime(isoStr) {
  if (!isoStr) return '—';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return String(isoStr);
  return d.toLocaleString('fr-FR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getMonthAbbrev(isoStr) {
  if (!isoStr) return { day: '--', month: '---' };
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return { day: '--', month: '---' };
  return {
    day: String(d.getDate()).padStart(2, '0'),
    month: d
      .toLocaleDateString('fr-FR', { month: 'short' })
      .replace('.', '')
      .toUpperCase(),
  };
}
