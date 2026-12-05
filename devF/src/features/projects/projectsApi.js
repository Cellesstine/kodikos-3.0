import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCompany } from '../core/CompanyContext';
import { api, isUuid, unwrapList } from '../../lib/api';
import {
  fetchProjectsAndResolve,
  formatDateTime,
  mapBackendProjectPhase,
  mapBackendProjectStatus,
} from '../../lib/domainHelpers';

function mapProjectToUi(p) {
  const shortCode = p.short_code || (p.code || 'PR').slice(0, 4).toUpperCase();
  const status = p.health_status || mapBackendProjectStatus(p.status, (p.open_high_alerts_count || 0) > 0);
  const phase = p.phase || mapBackendProjectPhase(p.status);

  return {
    id: p.id,
    code: p.code,
    shortCode,
    name: p.name,
    opportunityName: p.opportunity_name || `${p.code} · ${p.name}`,
    clientName: p.client_name || "Maître d'ouvrage",
    marketRef: p.market_ref || p.code,
    contractType: p.contract_type || 'Marché Public',
    wilaya: p.wilaya || 'Alger',
    commune: p.commune || '',
    startDate: p.start_date || '',
    endDate: p.end_date || '',
    status,
    backendStatus: p.status,
    statusReason: p.status_reason || '',
    phase,
    budget: Number(p.budget ?? p.contract_value ?? 0),
    committed: Number(p.committed ?? 0),
    actualSpend: Number(p.actual_spend ?? 0),
    progress: Number(p.progress ?? 0),
    activitiesCount: Number(p.activities_count ?? 0),
    completedActivitiesCount: Number(p.completed_activities_count ?? 0),
    sitesCount: Number(p.sites_count ?? 0),
    completedAt: p.completed_at ? formatDateTime(p.completed_at) : null,
    lead: p.lead || 'Chef de Projet',
    notes: p.notes || '',
    currency: p.currency || 'DZD',
  };
}

export function useProjectsQuery(params = {}) {
  const { companyId } = useCompany();
  const { status = '', search = '', health = '', page = 1 } = params;

  return useQuery({
    queryKey: ['projects', { companyId, status, search, health, page }],
    enabled: Boolean(companyId),
    queryFn: async () => {
      const qs = new URLSearchParams();
      if (status && status !== 'all') qs.set('status', status);
      if (search.trim()) qs.set('q', search.trim());
      if (health && health !== 'all') qs.set('health', health);
      if (page > 1) qs.set('page', String(page));
      const queryString = qs.toString();

      const res = await api.get(`/projects/projects/${queryString ? `?${queryString}` : ''}`);
      const items = unwrapList(res).map(mapProjectToUi);
      const portfolio = res?.portfolio || {};

      return {
        items,
        allItems: items,
        total: portfolio.total ?? res?.count ?? items.length,
        activeCount:
          portfolio.active_count ??
          items.filter((p) => p.status !== 'completed' && p.phase === 'Active').length,
        planningCount:
          portfolio.planning_count ??
          items.filter((p) => p.phase === 'Planning').length,
        completedCount:
          portfolio.completed_count ??
          items.filter((p) => p.status === 'completed').length,
        atRiskCount:
          portfolio.at_risk_count ??
          items.filter((p) => p.status === 'at_risk').length,
        totalBudget:
          portfolio.total_budget ??
          items.reduce((sum, p) => sum + Number(p.budget || 0), 0),
        avgProgress:
          portfolio.avg_progress ??
          (items.length > 0
            ? Math.round(items.reduce((sum, p) => sum + Number(p.progress || 0), 0) / items.length)
            : 0),
        page,
      };
    },
  });
}

export function useCreateProjectMutation() {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: async (payload) => {
      const created = await api.post('/projects/projects/create/', {
        code: payload.code || '',
        name: payload.name,
        opportunity_name: payload.opportunityName || '',
        client_name: payload.clientName || '',
        market_ref: payload.marketRef || '',
        contract_type: payload.contractType || 'Marché Public',
        wilaya: payload.wilaya || 'Alger',
        commune: payload.commune || '',
        lead: payload.lead || '',
        notes: payload.notes || '',
        health_status: payload.status || 'on_track',
        start_date: payload.startDate || null,
        end_date: payload.endDate || null,
        contract_value: payload.budget ? Number(payload.budget).toFixed(2) : null,
      });

      return mapProjectToUi(created);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['projects'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['portfolio-intelligence'] });
      qc.invalidateQueries({ queryKey: ['project-intelligence'] });
      qc.invalidateQueries({ queryKey: ['alerts'] });
      qc.invalidateQueries({ queryKey: ['early-warnings'] });
      qc.invalidateQueries({ queryKey: ['core', 'audit-logs'] });
    },
  });
}

export function useUpdateProjectMutation() {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: async ({ projectId, ...payload }) => {
      const body = {};
      if (payload.name !== undefined) body.name = payload.name;
      if (payload.opportunityName !== undefined) body.opportunity_name = payload.opportunityName;
      if (payload.clientName !== undefined) body.client_name = payload.clientName;
      if (payload.marketRef !== undefined) body.market_ref = payload.marketRef;
      if (payload.contractType !== undefined) body.contract_type = payload.contractType;
      if (payload.wilaya !== undefined) body.wilaya = payload.wilaya;
      if (payload.commune !== undefined) body.commune = payload.commune;
      if (payload.lead !== undefined) body.lead = payload.lead;
      if (payload.notes !== undefined) body.notes = payload.notes;
      if (payload.status !== undefined) body.health_status = payload.status;
      if (payload.startDate !== undefined) body.start_date = payload.startDate || null;
      if (payload.endDate !== undefined) body.end_date = payload.endDate || null;
      if (payload.budget !== undefined) body.contract_value = Number(payload.budget).toFixed(2);

      const updated = await api.patch(`/projects/projects/${projectId}/`, body);
      return mapProjectToUi(updated);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['projects'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['portfolio-intelligence'] });
      qc.invalidateQueries({ queryKey: ['project-intelligence'] });
      qc.invalidateQueries({ queryKey: ['alerts'] });
      qc.invalidateQueries({ queryKey: ['early-warnings'] });
      qc.invalidateQueries({ queryKey: ['core', 'audit-logs'] });
    },
  });
}

export function useUpdateProjectStatusMutation() {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: async ({ projectId, status, reason }) => {
      const updated = await api.post(`/projects/projects/${projectId}/status/`, {
        status,
        reason: reason || '',
      });
      return mapProjectToUi(updated);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['projects'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['portfolio-intelligence'] });
      qc.invalidateQueries({ queryKey: ['project-intelligence'] });
      qc.invalidateQueries({ queryKey: ['alerts'] });
      qc.invalidateQueries({ queryKey: ['early-warnings'] });
      qc.invalidateQueries({ queryKey: ['core', 'audit-logs'] });
    },
  });
}

export function useBudgetLinesQuery({ projectId, search = '', status = '' }) {
  return useQuery({
    queryKey: ['budget-lines', { projectId, search, status }],
    queryFn: async () => {
      const { project } = await fetchProjectsAndResolve(projectId);
      if (!project) {
        return { items: [], total: 0, boqItems: [], imports: [] };
      }

      const [linesRes, entriesRes, posRes, invRes, matsRes] = await Promise.all([
        api.get(`/budgets/budget-lines/?project=${project.id}`),
        api.get(`/budgets/cost-entries/?project=${project.id}`).catch(() => ({ results: [] })),
        api.get(`/procurement/purchase-orders/?project=${project.id}`).catch(() => ({ results: [] })),
        api.get('/procurement/invoices/').catch(() => ({ results: [] })),
        api.get('/inventory/materials/').catch(() => ({ results: [] })),
      ]);

      const rawLines = unwrapList(linesRes);
      const costEntries = unwrapList(entriesRes);
      const pos = unwrapList(posRes);
      const invoices = unwrapList(invRes);
      const materials = unwrapList(matsRes);
      const materialMap = Object.fromEntries(materials.map((m) => [m.id, m]));
      const lineMap = Object.fromEntries(rawLines.map((l) => [l.id, l]));

      const mappedLines = rawLines.map((line) => {
        const budget = Number(line.amount || 0);
        const committed = Number(line.committed || 0);
        const actual = Number(line.actual || 0);
        const eac = Math.max(budget, committed + actual);
        const lineStatus =
          committed + actual > budget
            ? 'over_budget'
            : committed > budget * 0.85
              ? 'review_required'
              : 'approved';
        const costCode = line.description ? `${line.code} ${line.description}` : line.code;

        return {
          id: line.id,
          projectId: line.project,
          codePrefix: (line.code || '00').slice(0, 2),
          code: line.code,
          costCode,
          budget,
          committed,
          actual,
          eac,
          status: lineStatus,
          quantity: 1,
          unit: 'lot',
        };
      });

      const q = search.trim().toLowerCase();
      const filtered = mappedLines.filter((item) => {
        const matchesStatus = !status || status === 'all' || item.status === status;
        const matchesQuery =
          !q ||
          item.costCode.toLowerCase().includes(q) ||
          item.codePrefix.toLowerCase().includes(q);
        return matchesStatus && matchesQuery;
      });

      // Map PO lines + invoices into BOQ items view
      const invoiceByPoLine = {};
      for (const inv of invoices) {
        for (const il of inv.lines || []) {
          invoiceByPoLine[il.po_line] = inv;
        }
      }

      const boqItems = [];
      for (const po of pos) {
        for (const pl of po.lines || []) {
          const mat = materialMap[pl.material];
          const bl = lineMap[pl.budget_line];
          const inv = invoiceByPoLine[pl.id];
          const qty = Number(pl.qty || 0);
          const unitRate = Number(pl.unit_price || 0);
          let matchStatus = 'pending_approval';
          if (inv) {
            matchStatus = inv.match_status === 'matched' ? 'matched' : 'variance_flagged';
          } else if (po.status === 'approved' || po.status === 'sent' || po.status === 'received') {
            matchStatus = 'matched';
          }
          boqItems.push({
            id: inv?.id || pl.id,
            invoiceId: inv?.id || null,
            projectId: project.id,
            itemCode: po.number,
            description: mat ? `${mat.name} (${mat.sku})` : `Ligne ${po.number}`,
            costCode: bl ? `${bl.code} ${bl.description}`.trim() : '—',
            quantity: qty,
            unit: mat?.unit || 'u',
            unitRate,
            totalAmount: qty * unitRate,
            matchStatus,
          });
        }
      }

      const imports = costEntries.map((ce) => {
        const bl = lineMap[ce.budget_line];
        return {
          id: ce.id,
          filename: `${ce.source_type.toUpperCase()} · ${bl ? bl.code : 'Budget'} (${ce.kind})`,
          importedAt: formatDateTime(ce.created_at),
          uploadedBy: 'Cost Ledger',
          rowsCount: 1,
          totalValue: Number(ce.amount || 0),
          status: 'completed',
        };
      });

      return {
        items: filtered,
        total: mappedLines.length,
        boqItems,
        imports,
      };
    },
  });
}

export function useAddBudgetLineMutation() {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: async (payload) => {
      const { project } = await fetchProjectsAndResolve(payload.projectId);
      if (!project) throw new Error('No active project found.');

      const raw = (payload.costCode || '').trim();
      const firstSpace = raw.indexOf(' ');
      const code = (firstSpace > 0 ? raw.slice(0, firstSpace) : raw).slice(0, 40);
      const description = firstSpace > 0 ? raw.slice(firstSpace + 1).trim() : raw;

      return api.post('/budgets/budget-lines/create/', {
        project: project.id,
        code,
        description,
        amount: Number(payload.budget || 0).toFixed(2),
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['budget-lines'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useConfirmFinancialActionMutation() {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: async ({ lineId, action, adjustedBudget }) => {
      if (action === 'approve_revision') {
        return api.patch(`/budgets/budget-lines/${lineId}/`, {
          amount: Number(adjustedBudget || 0).toFixed(2),
        });
      }
      if (action === 'resolve_match') {
        return api.post(`/procurement/invoices/${lineId}/match/`, {});
      }
      return { ok: true };
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['budget-lines'] });
      qc.invalidateQueries({ queryKey: ['procurement'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useAlertsQuery({ projectId = '' } = {}) {
  const { companyId } = useCompany();
  return useQuery({
    queryKey: ['alerts', { companyId, projectId }],
    enabled: Boolean(companyId),
    refetchInterval: 20000,
    queryFn: async () => {
      const qs = new URLSearchParams();
      if (isUuid(projectId)) qs.set('project', projectId);
      const res = await api.get(`/insights/alerts/?${qs.toString()}`);
      const items = unwrapList(res);
      return {
        items,
        openCount: items.filter((a) => a.status === 'open').length,
      };
    },
  });
}

export function useResolveAlertMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ alertId, notes }) => {
      return api.post(`/insights/alerts/${alertId}/resolve/`, { notes });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['alerts'] });
      qc.invalidateQueries({ queryKey: ['early-warnings'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}
