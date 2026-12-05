import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, isUuid, unwrapList } from '../../lib/api';
import { fetchProjectsAndResolve } from '../../lib/domainHelpers';

export function useEquipmentQuery({ projectId = '', status = '', search = '', page = 1 } = {}) {
  return useQuery({
    queryKey: ['equipment', { projectId, status, search, page }],
    queryFn: async () => {
      const { project } = await fetchProjectsAndResolve(projectId);
      const pid = project?.id || '';

      const [eqRes, rentRes, assignRes, usageRes, sitesRes, supsRes, alertsRes] =
        await Promise.all([
          api.get('/equipment/'),
          api.get('/equipment/rentals/').catch(() => ({ results: [] })),
          api
            .get(pid ? `/equipment/equipment-assignments/?project=${pid}` : '/equipment/equipment-assignments/')
            .catch(() => ({ results: [] })),
          api.get('/equipment/equipment-usage/').catch(() => ({ results: [] })),
          api.get('/projects/sites/').catch(() => ({ results: [] })),
          api.get('/suppliers/suppliers/').catch(() => ({ results: [] })),
          api
            .get(pid ? `/insights/alerts/?project=${pid}` : '/insights/alerts/')
            .catch(() => ({ results: [] })),
        ]);

      const rawEq = unwrapList(eqRes);
      const rentals = unwrapList(rentRes);
      const assignments = unwrapList(assignRes);
      const usageLogs = unwrapList(usageRes);
      const sites = unwrapList(sitesRes);
      const suppliers = unwrapList(supsRes);
      const alerts = unwrapList(alertsRes);

      const siteMap = Object.fromEntries(sites.map((s) => [s.id, s]));
      const supMap = Object.fromEntries(suppliers.map((s) => [s.id, s]));
      const eqMap = Object.fromEntries(rawEq.map((e) => [e.id, e]));

      // Compute utilization for active rentals
      const activeRentals = rentals.filter((r) => r.status === 'active');
      const rentalUtils = await Promise.all(
        activeRentals.map((r) =>
          api
            .get(`/equipment/rentals/${r.id}/utilization/`)
            .then((u) => [r.equipment, { rental: r, util: u }])
            .catch(() => [r.equipment, { rental: r, util: null }])
        )
      );
      const rentalByEq = Object.fromEntries(rentalUtils);

      const mappedItems = rawEq.map((eq) => {
        const eqAssign = assignments.find((a) => a.equipment === eq.id && !a.date_to) ||
          assignments.find((a) => a.equipment === eq.id);
        const site = eqAssign ? siteMap[eqAssign.site] : null;
        const rentInfo = rentalByEq[eq.id];
        const eqRentals = rentals.filter((r) => r.equipment === eq.id);
        const latestRental = rentInfo?.rental || eqRentals[0];
        const sup = latestRental ? supMap[latestRental.supplier] : null;
        const eqLogs = usageLogs.filter((u) => u.equipment === eq.id);
        const hoursLogged = eqLogs.reduce((s, u) => s + Number(u.hours || 0), 0);

        const latestLog = eqLogs[0];
        let uiStatus = 'in_use';
        let statusLabel = 'En service';
        if (latestRental?.status === 'returned') {
          uiStatus = 'returned';
          statusLabel = 'Restitué';
        } else if (latestLog?.status === 'down') {
          uiStatus = 'maintenance';
          statusLabel = 'Maintenance';
        } else if (
          latestLog?.status === 'idle' ||
          (rentInfo?.util && rentInfo.util.idle_streak >= 3)
        ) {
          uiStatus = 'idle';
          statusLabel = rentInfo?.util?.idle_streak
            ? `Inactif ${rentInfo.util.idle_streak} jours`
            : 'Inactif';
        }

        const utilPct =
          rentInfo?.util?.utilization !== null && rentInfo?.util?.utilization !== undefined
            ? Math.round(Number(rentInfo.util.utilization) * 100)
            : eqLogs.length > 0
              ? Math.round(
                  (eqLogs.filter((l) => l.status === 'working').length / eqLogs.length) * 100
                )
              : 80;

        return {
          id: eq.id,
          rentalId: latestRental?.id || null,
          code: (eq.code || eq.name || 'EQ').slice(0, 2).toUpperCase(),
          name: eq.name,
          projectId: eqAssign?.project || pid,
          site: site?.name || project?.name || 'Parc Central',
          ownership: eq.ownership === 'rented' ? 'Rented' : 'Owned',
          vendor: sup?.name || (eq.ownership === 'rented' ? 'Location BTP' : 'Parc Propre'),
          status: uiStatus,
          statusLabel,
          utilization: utilPct,
          dailyCost: latestRental ? Number(latestRental.daily_rate || 0) : 0,
          hoursLogged,
        };
      });

      const mappedUsage = usageLogs.map((u) => {
        const eq = eqMap[u.equipment];
        const eqAssign = assignments.find((a) => a.equipment === u.equipment);
        const site = eqAssign ? siteMap[eqAssign.site] : null;
        return {
          id: u.id,
          assetName: eq?.name || 'Engin',
          site: site?.name || project?.name || 'Chantier',
          shiftDate: u.date,
          hours: Number(u.hours || 0),
          operator: u.status === 'working' ? 'Opérateur poste' : u.status,
        };
      });

      const mappedProposals = alerts
        .filter((a) => a.type === 'idle_rental')
        .map((a) => ({
          id: a.id,
          reference: `ALT-${a.id.slice(0, 5).toUpperCase()}`,
          assetName: a.reason.split(':')[0] || 'Location engin',
          site: project?.name || 'Chantier',
          vendor: 'Location BTP',
          durationDays: 0,
          totalCost: -Math.abs(Number(a.impact_amount || 0)),
          status: a.status === 'open' ? 'pending' : a.status === 'resolved' ? 'approved' : 'rejected',
          reason: a.reason,
        }));

      const q = search.trim().toLowerCase();
      const items = mappedItems.filter((eq) => {
        const okStatus = !status || status === 'all' || eq.status === status;
        const okQ =
          !q ||
          eq.name.toLowerCase().includes(q) ||
          eq.site.toLowerCase().includes(q) ||
          eq.code.toLowerCase().includes(q);
        return okStatus && okQ;
      });

      return {
        items,
        proposals: mappedProposals,
        usageLog: mappedUsage,
        total: mappedItems.length,
      };
    },
  });
}

export function useAddEquipmentMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload) => {
      const { project } = await fetchProjectsAndResolve(payload.projectId);
      const code = `EQ-${Date.now().toString().slice(-5)}`;
      const ownership = (payload.ownership || 'rented').toLowerCase() === 'owned' ? 'owned' : 'rented';

      const eq = await api.post('/equipment/create/', {
        code,
        name: payload.name,
        ownership,
      });

      if (project) {
        let sites = unwrapList(await api.get(`/projects/sites/?project=${project.id}`));
        if (!sites[0]) {
          sites = [
            await api.post('/projects/sites/create/', {
              project: project.id,
              name: payload.site || `${project.name} · Site`,
              address: 'Alger',
            }),
          ];
        }
        const today = new Date().toISOString().slice(0, 10);
        await api.post('/equipment/equipment-assignments/create/', {
          equipment: eq.id,
          project: project.id,
          site: sites[0].id,
          date_from: today,
        });

        if (ownership === 'rented' && Number(payload.dailyCost || 0) > 0) {
          const sups = unwrapList(await api.get('/suppliers/suppliers/'));
          let sup = sups[0];
          if (!sup) {
            sup = await api.post('/suppliers/suppliers/create/', {
              name: 'Cosider Location Engins',
              tax_id: `NIF-${Date.now().toString().slice(-6)}`,
              status: 'approved',
            });
          }
          const endDate = new Date();
          endDate.setDate(endDate.getDate() + 30);
          await api.post('/equipment/rentals/create/', {
            equipment: eq.id,
            supplier: sup.id,
            start_date: today,
            end_date: endDate.toISOString().slice(0, 10),
            daily_rate: Number(payload.dailyCost).toFixed(2),
          });
        }
      }

      return eq;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['equipment'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useConfirmEquipmentActionMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ targetId, action, hours, notes }) => {
      if (action === 'off_hire') {
        const rentals = unwrapList(await api.get('/equipment/rentals/'));
        const activeRental = rentals.find(
          (r) => r.equipment === targetId && r.status === 'active'
        );
        if (activeRental) {
          return api.post(`/equipment/rentals/${activeRental.id}/return/`, {});
        }
        return { ok: true };
      }

      if (action === 'log_usage') {
        const today = new Date().toISOString().slice(0, 10);
        const existingLogs = unwrapList(await api.get('/equipment/equipment-usage/'));
        const todayLog = existingLogs.find(
          (l) => l.equipment === targetId && l.date === today
        );
        if (todayLog) {
          return api.patch(`/equipment/equipment-usage/${todayLog.id}/`, {
            status: 'working',
            hours: (Number(todayLog.hours || 0) + Number(hours || 0)).toFixed(1),
          });
        }
        return api.post('/equipment/equipment-usage/create/', {
          equipment: targetId,
          date: today,
          status: 'working',
          hours: Number(hours || 8).toFixed(1),
        });
      }

      if (action === 'approve_proposal' || action === 'reject_proposal') {
        if (isUuid(targetId)) {
          const endpoint = action === 'approve_proposal' ? 'resolve' : 'dismiss';
          return api.post(`/insights/alerts/${targetId}/${endpoint}/`, {
            reason: notes || '',
          });
        }
      }

      return { ok: true };
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['equipment'] });
      qc.invalidateQueries({ queryKey: ['alerts'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}
