import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCompany } from '../core/CompanyContext';
import { api, isUuid, unwrapList } from '../../lib/api';
import { formatDateTime } from '../../lib/domainHelpers';

function mapAlertStatusToTab(status) {
  if (status === 'open') return 'inbox';
  return status;
}

export function useEarlyWarningsQuery({
  projectId = '',
  tab = 'inbox',
  category = 'all',
  severity = 'all',
  search = '',
  page = 1,
} = {}) {
  const { companyId } = useCompany();
  return useQuery({
    queryKey: ['early-warnings', { companyId, projectId, tab, category, severity, search, page }],
    enabled: Boolean(companyId),
    refetchInterval: 20000,
    queryFn: async () => {
      const qs = new URLSearchParams();
      if (isUuid(projectId)) qs.set('project', projectId);

      const [alertsRes, projectsRes] = await Promise.all([
        api.get(`/insights/alerts/?${qs.toString()}`),
        api.get('/projects/projects/?status=all').catch(() => ({ results: [] })),
      ]);

      const rawAlerts = unwrapList(alertsRes);
      const projects = unwrapList(projectsRes);
      const projMap = Object.fromEntries(projects.map((p) => [p.id, p]));

      const allItems = rawAlerts.map((a) => {
        const proj = projMap[a.project];
        const uiStatus = mapAlertStatusToTab(a.status);
        const cat = a.category || a.type || 'insight';
        return {
          id: a.id,
          code: cat.slice(0, 2).toUpperCase(),
          projectId: a.project,
          projectName: a.project_name || proj?.name || 'Chantier',
          category: cat,
          costCode: cat.replace(/_/g, ' '),
          severity: a.severity || 'medium',
          title: a.title || a.reason.split(':')[0] || a.type,
          reason: a.reason,
          impactDays: Number(a.impact_days || 0),
          impactAmount: Number(a.impact_amount || 0),
          recommendedAction: a.recommendation || 'Analyser et traiter',
          ownerRole: a.owner_role || 'pm',
          payload: a.payload || {},
          raisedAt: formatDateTime(a.created_at),
          acknowledgedAt: a.acknowledged_at ? formatDateTime(a.acknowledged_at) : null,
          resolvedAt: a.resolved_at ? formatDateTime(a.resolved_at) : null,
          dismissReason: a.dismiss_reason || '',
          status: uiStatus,
          backendStatus: a.status,
        };
      });

      const q = search.trim().toLowerCase();
      const items = allItems.filter((a) => {
        const okTab =
          tab === 'all'
            ? true
            : tab === 'inbox'
              ? a.backendStatus === 'open'
              : tab === 'critical'
                ? (a.severity === 'critical' || a.severity === 'high') &&
                  ['open', 'acknowledged'].includes(a.backendStatus)
                : a.backendStatus === tab;
        const okCat = !category || category === 'all' || a.category === category;
        const okSev = !severity || severity === 'all' || a.severity === severity;
        const okQ =
          !q ||
          a.title.toLowerCase().includes(q) ||
          a.reason.toLowerCase().includes(q) ||
          a.projectName.toLowerCase().includes(q) ||
          a.recommendedAction.toLowerCase().includes(q) ||
          a.costCode.toLowerCase().includes(q);
        return okTab && okCat && okSev && okQ;
      });

      const inboxCount = allItems.filter((a) => a.backendStatus === 'open').length;
      return {
        items,
        allItems,
        projects,
        inboxCount,
      };
    },
  });
}

export function useAlertHistoryQuery(alertId) {
  const { companyId } = useCompany();
  return useQuery({
    queryKey: ['alert-history', companyId, alertId],
    enabled: Boolean(companyId) && isUuid(alertId),
    queryFn: () => api.get(`/insights/alerts/${alertId}/history/`),
  });
}

export function useAllAlertsHistoryQuery(enabled = true) {
  const { companyId } = useCompany();
  return useQuery({
    queryKey: ['alerts-history-all', companyId],
    enabled: Boolean(companyId) && enabled,
    queryFn: () => api.get('/insights/alerts/history/'),
  });
}

export function useCreateEarlyWarningMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload = {}) => {
      return api.post('/insights/run/', payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['early-warnings'] });
      qc.invalidateQueries({ queryKey: ['alerts'] });
      qc.invalidateQueries({ queryKey: ['alerts-history-all'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['portfolio-intelligence'] });
      qc.invalidateQueries({ queryKey: ['project-intelligence'] });
    },
  });
}

export function useUpdateEarlyWarningMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ alertId, action, notes }) => {
      const endpoint =
        action === 'acknowledge'
          ? 'acknowledge'
          : action === 'dismiss'
            ? 'dismiss'
            : 'resolve';
      return api.post(`/insights/alerts/${alertId}/${endpoint}/`, {
        reason: notes || '',
        notes: notes || '',
      });
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ['early-warnings'] });
      qc.invalidateQueries({ queryKey: ['alerts'] });
      qc.invalidateQueries({ queryKey: ['alert-history', vars.alertId] });
      qc.invalidateQueries({ queryKey: ['alerts-history-all'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['portfolio-intelligence'] });
    },
  });
}
