import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrapList } from '../../lib/api';
import { fetchProjectsAndResolve, formatDateTime } from '../../lib/domainHelpers';

export function useMaterialsQuery({ projectId = '', status = '', search = '', page = 1 } = {}) {
  return useQuery({
    queryKey: ['materials', { projectId, status, search, page }],
    queryFn: async () => {
      const { project } = await fetchProjectsAndResolve(projectId);
      const pid = project?.id || '';

      const [matsRes, movsRes, locsRes, sitesRes, forecastRes, quotesRes] = await Promise.all([
        api.get('/inventory/materials/'),
        api.get('/inventory/stock-movements/').catch(() => ({ results: [] })),
        api.get('/inventory/stock-locations/').catch(() => ({ results: [] })),
        api.get(pid ? `/projects/sites/?project=${pid}` : '/projects/sites/').catch(() => ({ results: [] })),
        pid
          ? api.get(`/insights/projects/${pid}/forecast/materials/`).catch(() => [])
          : Promise.resolve([]),
        api.get('/procurement/quotations/').catch(() => ({ results: [] })),
      ]);

      const rawMaterials = unwrapList(matsRes);
      const rawMovements = unwrapList(movsRes);
      const locations = unwrapList(locsRes);
      const sites = unwrapList(sitesRes);
      const forecasts = Array.isArray(forecastRes) ? forecastRes : [];
      const quotations = unwrapList(quotesRes);

      const siteIds = new Set(sites.map((s) => s.id));
      const projectLocIds = new Set(
        locations.filter((l) => siteIds.size === 0 || siteIds.has(l.site)).map((l) => l.id)
      );
      const matMap = Object.fromEntries(rawMaterials.map((m) => [m.id, m]));
      const locMap = Object.fromEntries(locations.map((l) => [l.id, l]));
      const forecastMap = Object.fromEntries(forecasts.map((f) => [f.material, f]));
      const quoteMap = {};
      for (const q of quotations) {
        if (!quoteMap[q.material]) quoteMap[q.material] = Number(q.unit_price || 0);
      }

      // Compute onHand and latest unitCost from movements
      const balanceByMat = {};
      const lastCostByMat = {};
      const siteMovedMatIds = new Set();
      for (const mv of rawMovements) {
        if (projectLocIds.size > 0 && !projectLocIds.has(mv.location)) {
          // still include if location wasn't filtered by site, otherwise scope to project
          continue;
        }
        siteMovedMatIds.add(mv.material);
        balanceByMat[mv.material] = (balanceByMat[mv.material] || 0) + Number(mv.qty || 0);
        if (mv.unit_cost && !lastCostByMat[mv.material]) {
          lastCostByMat[mv.material] = Number(mv.unit_cost);
        }
      }

      const mappedStock = rawMaterials.map((m) => {
        const onHand = Number((balanceByMat[m.id] || 0).toFixed(3));
        const safety = Number(m.safety_stock || 0);
        const allocated = Number(Math.min(onHand, safety * 0.5).toFixed(3));
        const available = Number(Math.max(0, onHand - allocated).toFixed(3));
        const fc = forecastMap[m.id];

        let forecastStatus = 'healthy';
        let forecastLabel = 'Disponible';
        if (fc) {
          forecastStatus = fc.severity === 'high' ? 'shortage_risk' : 'order_soon';
          forecastLabel = `Rupture prévue ${fc.first_shortage_date}`;
        } else if (onHand <= safety && safety > 0) {
          forecastStatus = 'shortage_risk';
          forecastLabel = 'Sous le seuil critique';
        } else if (onHand <= safety * 1.3 && safety > 0) {
          forecastStatus = 'order_soon';
          forecastLabel = 'Réappro recommandée';
        }

        const dailyBurn = fc ? Number(fc.shortfall_qty || 0) / 14 : 0;
        const daysCover = dailyBurn > 0 ? Math.max(0, Math.round(onHand / dailyBurn)) : 30;
        const reorderQty = fc
          ? Number(fc.recommended_qty || m.pack_size || 1)
          : Math.max(Number(m.pack_size || 1), safety);

        return {
          id: m.id,
          code: (m.sku || m.name || 'MA').slice(0, 2).toUpperCase(),
          sku: m.sku,
          projectId: pid,
          name: m.name,
          category: m.sku,
          onHand,
          allocated,
          available,
          unit: m.unit,
          unitCost: lastCostByMat[m.id] || quoteMap[m.id] || 0,
          dailyBurn: Number(dailyBurn.toFixed(3)),
          daysCover,
          reorderQty,
          forecastStatus,
          forecastLabel,
        };
      });

      const mappedMovements = rawMovements
        .filter((mv) => projectLocIds.size === 0 || projectLocIds.has(mv.location))
        .map((mv) => {
          const mat = matMap[mv.material];
          const loc = locMap[mv.location];
          const uiType =
            mv.kind === 'transfer_in' || mv.kind === 'transfer_out'
              ? 'transfer'
              : mv.kind === 'receipt' || mv.kind === 'return'
                ? 'receipt'
                : 'issue';
          return {
            id: mv.id,
            reference: `MOV-${mv.id.slice(0, 6).toUpperCase()}`,
            type: uiType,
            materialId: mv.material,
            materialName: mat?.name || 'Matériau',
            quantity: Math.abs(Number(mv.qty || 0)),
            unit: mat?.unit || 'u',
            zone: loc?.name || 'Magasin Central',
            recordedBy: mv.ref_type || 'Magasinier',
            timestamp: formatDateTime(mv.occurred_at),
          };
        });

      const q = search.trim().toLowerCase();
      const matchesFilter = (item) => {
        const okStatus = !status || status === 'all' || item.forecastStatus === status;
        const okQ =
          !q ||
          item.name.toLowerCase().includes(q) ||
          item.code.toLowerCase().includes(q) ||
          (item.sku || '').toLowerCase().includes(q);
        return okStatus && okQ;
      };

      const siteStockAll = mappedStock.filter(
        (item) => siteMovedMatIds.has(item.id) || item.onHand > 0
      );
      const stock = siteStockAll.filter(matchesFilter);
      const catalog = mappedStock.filter(matchesFilter);

      const movements = mappedMovements.filter(
        (m) =>
          !q ||
          m.materialName.toLowerCase().includes(q) ||
          m.reference.toLowerCase().includes(q) ||
          m.zone.toLowerCase().includes(q)
      );

      return {
        stock,
        catalog,
        movements,
        total: siteStockAll.length,
      };
    },
  });
}

export function useRecordMovementMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload) => {
      const { project } = await fetchProjectsAndResolve(payload.projectId);
      const mats = unwrapList(await api.get('/inventory/materials/'));
      const material = mats.find((m) => m.id === payload.materialId) || mats[0];
      if (!material) throw new Error('Aucun matériau trouvé.');

      let sites = project
        ? unwrapList(await api.get(`/projects/sites/?project=${project.id}`))
        : unwrapList(await api.get('/projects/sites/'));
      if (!sites[0] && project) {
        const createdSite = await api.post('/projects/sites/create/', {
          project: project.id,
          name: `${project.name} · Site`,
          address: 'Alger',
        });
        sites = [createdSite];
      }

      const locs = unwrapList(await api.get('/inventory/stock-locations/'));
      const siteIds = new Set(sites.map((s) => s.id));
      let location = locs.find((l) => siteIds.has(l.site)) || locs[0];
      if (!location && sites[0]) {
        location = await api.post('/inventory/stock-locations/create/', {
          site: sites[0].id,
          name: payload.zone || 'Magasin Central',
        });
      }
      if (!location) throw new Error('Aucun emplacement de stock trouvé.');

      const backendKind =
        payload.type === 'transfer'
          ? 'transfer_out'
          : payload.type === 'receipt'
            ? 'receipt'
            : 'issue';

      return api.post('/inventory/stock-movements/create/', {
        material: material.id,
        location: location.id,
        kind: backendKind,
        qty: Number(payload.quantity || 0).toFixed(3),
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['materials'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useReorderMaterialMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ materialId, quantity, projectId }) => {
      const { project } = await fetchProjectsAndResolve(projectId);
      if (!project) throw new Error('Aucun chantier actif trouvé.');

      let sites = unwrapList(await api.get(`/projects/sites/?project=${project.id}`));
      if (!sites[0]) {
        sites = [
          await api.post('/projects/sites/create/', {
            project: project.id,
            name: `${project.name} · Site`,
            address: 'Alger',
          }),
        ];
      }

      const pr = await api.post('/procurement/purchase-requests/create/', {
        project: project.id,
        site: sites[0].id,
        items: [
          {
            material: materialId,
            qty: Math.max(0.001, Number(quantity || 1)).toFixed(3),
          },
        ],
      });
      await api.post(`/procurement/purchase-requests/${pr.id}/submit/`, {});
      return pr;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['materials'] });
      qc.invalidateQueries({ queryKey: ['procurement'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['portfolio-intelligence'] });
      qc.invalidateQueries({ queryKey: ['early-warnings'] });
      qc.invalidateQueries({ queryKey: ['alerts'] });
    },
  });
}
