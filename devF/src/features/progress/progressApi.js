import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, isUuid, unwrapList } from '../../lib/api';
import { fetchProjectsAndResolve, formatDateTime } from '../../lib/domainHelpers';

const SITUATION_STATUS_KEY = 'constructly_situation_status_v1';

function readSituationStatusMap() {
  try {
    const raw = localStorage.getItem(SITUATION_STATUS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveSituationStatus(id, status, notes) {
  const cur = readSituationStatusMap();
  cur[id] = { status, notes };
  localStorage.setItem(SITUATION_STATUS_KEY, JSON.stringify(cur));
}

export function useProgressQuery({ projectId = '', status = '', search = '', page = 1 } = {}) {
  return useQuery({
    queryKey: ['progress', { projectId, status, search, page }],
    queryFn: async () => {
      const { project } = await fetchProjectsAndResolve(projectId);
      const pid = project?.id || '';
      const pqs = pid ? `?project=${pid}` : '';

      const [actsRes, updatesRes, budgetsRes] = await Promise.all([
        api.get(`/progress/activities/${pqs}`),
        api.get(`/progress/progress-updates/${pqs}`).catch(() => ({ results: [] })),
        api.get(`/budgets/budget-lines/${pqs}`).catch(() => ({ results: [] })),
      ]);

      const activities = unwrapList(actsRes);
      const updates = unwrapList(updatesRes);
      const budgetLines = unwrapList(budgetsRes);

      const actMap = Object.fromEntries(activities.map((a) => [a.id, a]));
      const totalBudget = budgetLines.reduce((s, b) => s + Number(b.amount || 0), 0);
      const perActivityValue =
        activities.length > 0 && totalBudget > 0 ? totalBudget / activities.length : 0;

      const mappedLots = activities.map((a, idx) => {
        const plannedQty = Number(a.planned_qty || 0);
        const executedQty = Number(a.completed_qty || 0);
        const progressPct =
          plannedQty > 0 ? Math.min(100, Math.round((executedQty / plannedQty) * 100)) : 0;
        const contractAmount = perActivityValue;
        const executedAmount = Number(((contractAmount * progressPct) / 100).toFixed(2));
        const uiStatus = a.status === 'blocked' ? 'at_risk' : 'on_track';

        return {
          id: a.id,
          code: `L${idx + 1}`,
          name: a.name,
          projectId: a.project,
          contractAmount,
          executedAmount,
          executedQty,
          plannedQty,
          unit: a.unit,
          progressPct,
          status: uiStatus,
          backendStatus: a.status,
          lead: 'Chef de lot',
        };
      });

      const statusMap = readSituationStatusMap();
      const totalExecuted = mappedLots.reduce((s, l) => s + l.executedAmount, 0);
      const mappedSituations =
        mappedLots.length > 0
          ? [
              {
                id: `sit-${pid}`,
                reference: `SIT-${new Date().getFullYear()}-01`,
                period: new Date().toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }),
                lotName: `${project?.name || 'Chantier'} (${mappedLots.length} lots)`,
                grossHt: totalExecuted,
                retenueGarantie: Number((totalExecuted * 0.1).toFixed(2)),
                tva19: Number((totalExecuted * 0.9 * 0.19).toFixed(2)),
                netPayableDzd: Number((totalExecuted * 0.9 * 1.19).toFixed(2)),
                status: statusMap[`sit-${pid}`]?.status || 'pending_certification',
              },
            ]
          : [];

      const mappedLogs = updates.map((u) => {
        const act = actMap[u.activity];
        return {
          id: u.id,
          date: formatDateTime(u.reported_at),
          lotName: act?.name || 'Activité chantier',
          crewCount: 20,
          quantityDone: Number(u.cum_qty || 0),
          unit: act?.unit || 'u',
          note: u.note || `Statut: ${u.status}`,
          supervisor: 'Chef de chantier',
        };
      });

      const q = search.trim().toLowerCase();
      const lots = mappedLots.filter((l) => {
        const okStatus = !status || status === 'all' || l.status === status;
        const okQ =
          !q ||
          l.name.toLowerCase().includes(q) ||
          l.lead.toLowerCase().includes(q) ||
          l.code.toLowerCase().includes(q);
        return okStatus && okQ;
      });

      const situations = mappedSituations.filter(
        (s) =>
          !q ||
          s.reference.toLowerCase().includes(q) ||
          s.period.toLowerCase().includes(q) ||
          s.lotName.toLowerCase().includes(q)
      );

      const logs = mappedLogs.filter(
        (g) =>
          !q ||
          g.lotName.toLowerCase().includes(q) ||
          g.note.toLowerCase().includes(q) ||
          g.supervisor.toLowerCase().includes(q)
      );

      return {
        lots,
        situations,
        logs,
        total: mappedLots.length,
      };
    },
  });
}

export function useLogSiteProgressMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload) => {
      let activity = null;
      if (isUuid(payload.lotId)) {
        activity = await api.get(`/progress/activities/${payload.lotId}/`);
      } else {
        const { project } = await fetchProjectsAndResolve(payload.projectId);
        const acts = unwrapList(
          await api.get(project ? `/progress/activities/?project=${project.id}` : '/progress/activities/')
        );
        activity = acts[0];
      }
      if (!activity) throw new Error('Aucune activité WBS trouvée pour ce chantier.');

      const currentCompleted = Number(activity.completed_qty || 0);
      const nextCum = currentCompleted + Number(payload.quantityDone || 0);
      const planned = Number(activity.planned_qty || 0);
      const nextStatus = planned > 0 && nextCum >= planned ? 'done' : 'in_progress';

      return api.post(`/progress/activities/${activity.id}/progress/`, {
        cum_qty: nextCum.toFixed(3),
        status: nextStatus,
        note: payload.note || '',
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['progress'] });
      qc.invalidateQueries({ queryKey: ['projects'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useConfirmSituationMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ situationId, action, notes }) => {
      const nextStatus = action === 'certify' ? 'certified' : 'rejected';
      saveSituationStatus(situationId, nextStatus, notes);
      await api.post('/insights/run/', {}).catch(() => null);
      return { ok: true, status: nextStatus };
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['progress'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}
