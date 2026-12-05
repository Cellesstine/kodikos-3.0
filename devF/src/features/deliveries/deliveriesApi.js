import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrapList } from '../../lib/api';
import { fetchProjectsAndResolve, formatDateTime, formatShortDate } from '../../lib/domainHelpers';

export function useDeliveriesQuery({ projectId = '', status = '', search = '', page = 1 } = {}) {
  return useQuery({
    queryKey: ['deliveries', { projectId, status, search, page }],
    queryFn: async () => {
      const { project } = await fetchProjectsAndResolve(projectId);
      const pid = project?.id || '';
      const pqs = pid ? `?project=${pid}` : '';

      const [delRes, posRes, supsRes, matsRes] = await Promise.all([
        api.get(`/procurement/deliveries/${pqs}`),
        api.get(`/procurement/purchase-orders/${pqs}`),
        api.get('/suppliers/suppliers/').catch(() => ({ results: [] })),
        api.get('/inventory/materials/').catch(() => ({ results: [] })),
      ]);

      const rawDeliveries = unwrapList(delRes);
      const pos = unwrapList(posRes);
      const suppliers = unwrapList(supsRes);
      const materials = unwrapList(matsRes);

      const supMap = Object.fromEntries(suppliers.map((s) => [s.id, s]));
      const matMap = Object.fromEntries(materials.map((m) => [m.id, m]));

      const acceptedByPoLine = {};
      for (const dv of rawDeliveries) {
        for (const l of dv.lines || []) {
          const acc = Math.max(0, Number(l.qty_received || 0) - Number(l.qty_rejected || 0));
          acceptedByPoLine[l.po_line] = (acceptedByPoLine[l.po_line] || 0) + acc;
        }
      }

      const deliveredItems = rawDeliveries.map((dv) => {
        const lines = dv.lines || [];
        const first = lines[0];
        const orderedQty = lines.reduce((s, l) => s + Number(l.ordered_qty || 0), 0);
        const receivedQty = lines.reduce((s, l) => s + Number(l.qty_received || 0), 0);
        const rejectedQty = lines.reduce((s, l) => s + Number(l.qty_rejected || 0), 0);
        const totalAccepted = lines.reduce((s, l) => s + (acceptedByPoLine[l.po_line] || 0), 0);
        const remainingQty = Math.max(0, orderedQty - totalAccepted);
        const valueDzd = lines.reduce(
          (s, l) => s + Number(l.qty_received || 0) * Number(l.unit_price || 0),
          0
        );
        const hasDiscrepancy = (rejectedQty > 0 || (orderedQty > 0 && totalAccepted < orderedQty)) && remainingQty > 0;

        return {
          id: dv.id,
          poId: dv.po,
          blNumber: dv.note_no || `BL-${dv.id.slice(0, 6).toUpperCase()}`,
          poReference: dv.po_number,
          projectId: dv.project,
          supplier: dv.supplier_name,
          material:
            lines.length > 1
              ? `${first?.material_name || 'Matériaux'} (+${lines.length - 1})`
              : first?.material_name || 'Livraison chantier',
          orderedQty,
          deliveredQty: receivedQty - rejectedQty,
          remainingQty,
          unit: first?.material_unit || 'u',
          valueDzd,
          vehiclePlate: dv.location_name || 'Portail Site',
          gateWindow: formatDateTime(dv.received_at),
          status: hasDiscrepancy ? 'discrepancy' : 'verified',
        };
      });

      const deliveredPoIds = new Set(rawDeliveries.map((d) => d.po));
      const scheduledItems = pos
        .filter(
          (po) =>
            ['approved', 'sent', 'partially_received'].includes(po.status) &&
            !deliveredPoIds.has(po.id)
        )
        .map((po) => {
          const lines = po.lines || [];
          const first = lines[0];
          const mat = first ? matMap[first.material] : null;
          const sup = supMap[po.supplier];
          const orderedQty = lines.reduce((s, l) => s + Number(l.qty || 0), 0);
          const valueDzd = lines.reduce(
            (s, l) => s + Number(l.qty || 0) * Number(l.unit_price || 0),
            0
          );

          return {
            id: `po-${po.id}`,
            poId: po.id,
            blNumber: `ATT-${po.number}`,
            poReference: po.number,
            projectId: po.project,
            supplier: sup?.name || 'Fournisseur',
            material:
              lines.length > 1
                ? `${mat?.name || 'Commande'} (+${lines.length - 1})`
                : mat?.name || `Commande ${po.number}`,
            orderedQty,
            deliveredQty: 0,
            unit: mat?.unit || 'u',
            valueDzd,
            vehiclePlate: 'En attente de réception',
            gateWindow: formatShortDate(first?.promised_date),
            status: po.status === 'sent' ? 'in_transit' : 'scheduled',
          };
        });

      const allItems = [...scheduledItems, ...deliveredItems];
      const q = search.trim().toLowerCase();
      const items = allItems.filter((d) => {
        const okStatus = !status || status === 'all' || d.status === status;
        const okQ =
          !q ||
          d.blNumber.toLowerCase().includes(q) ||
          d.poReference.toLowerCase().includes(q) ||
          d.supplier.toLowerCase().includes(q) ||
          d.material.toLowerCase().includes(q);
        return okStatus && okQ;
      });

      return {
        items,
        total: allItems.length,
      };
    },
  });
}

export function useScheduleDeliveryMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload) => {
      const { project } = await fetchProjectsAndResolve(payload.projectId);
      if (!project) throw new Error('Aucun chantier actif trouvé.');

      // Resolve supplier
      const sups = unwrapList(await api.get('/suppliers/suppliers/'));
      let supplier = sups.find(
        (s) => s.name.toLowerCase() === (payload.supplier || '').trim().toLowerCase()
      );
      if (!supplier) {
        supplier = await api.post('/suppliers/suppliers/create/', {
          name: (payload.supplier || 'Fournisseur BTP').trim(),
          tax_id: `NIF-${Date.now().toString().slice(-6)}`,
          status: 'approved',
        });
      }

      // Resolve material
      const mats = unwrapList(await api.get('/inventory/materials/'));
      const matName = (payload.material || '').trim();
      let material = mats.find((m) => m.name.toLowerCase() === matName.toLowerCase());
      if (!material) {
        material = await api.post('/inventory/materials/create/', {
          sku: `MAT-${Date.now().toString().slice(-5)}`,
          name: matName || 'Matériau',
          unit: payload.unit || 't',
        });
      }

      // Resolve budget line (ensure enough budget)
      const qty = Math.max(0.001, Number(payload.orderedQty || 1));
      const totalVal = Math.max(0, Number(payload.valueDzd || 0));
      const unitPrice = totalVal / qty;

      const bls = unwrapList(await api.get(`/budgets/budget-lines/?project=${project.id}`));
      let budgetLine = bls.find((b) => Number(b.available ?? b.amount) >= totalVal);
      if (!budgetLine) {
        budgetLine = await api.post('/budgets/budget-lines/create/', {
          project: project.id,
          code: `BL-${Date.now().toString().slice(-4)}`,
          description: `Approvisionnement ${material.name}`.slice(0, 180),
          amount: Math.max(totalVal, 1000).toFixed(2),
        });
      }

      const poNumber = `${(payload.poReference || 'BC').trim()}-${Date.now().toString().slice(-4)}`;
      const today = new Date().toISOString().slice(0, 10);
      const po = await api.post('/procurement/purchase-orders/create/', {
        number: poNumber,
        project: project.id,
        supplier: supplier.id,
        lines: [
          {
            material: material.id,
            budget_line: budgetLine.id,
            qty: qty.toFixed(3),
            unit_price: unitPrice.toFixed(2),
            promised_date: today,
          },
        ],
      });

      await api.post(`/procurement/purchase-orders/${po.id}/submit/`, {});
      await api.post(`/procurement/purchase-orders/${po.id}/approve/`, {
        comment: 'Scheduled delivery PO',
      });
      await api.post(`/procurement/purchase-orders/${po.id}/send/`, {});
      return po;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['deliveries'] });
      qc.invalidateQueries({ queryKey: ['procurement'] });
      qc.invalidateQueries({ queryKey: ['budget-lines'] });
      qc.invalidateQueries({ queryKey: ['projects'] });
      qc.invalidateQueries({ queryKey: ['portfolio-intelligence'] });
      qc.invalidateQueries({ queryKey: ['project-intelligence'] });
      qc.invalidateQueries({ queryKey: ['alerts'] });
      qc.invalidateQueries({ queryKey: ['early-warnings'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useConfirmDeliveryMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ deliveryId, action, deliveredQty, notes }) => {
      const poId = String(deliveryId).startsWith('po-')
        ? String(deliveryId).slice(3)
        : deliveryId;

      // Check if deliveryId is already a PO or a Delivery record
      let po;
      try {
        po = await api.get(`/procurement/purchase-orders/${poId}/`);
      } catch {
        const dv = await api.get(`/procurement/deliveries/${deliveryId}/`);
        po = await api.get(`/procurement/purchase-orders/${dv.po}/`);
      }

      const sites = unwrapList(await api.get(`/projects/sites/?project=${po.project}`));
      const locs = unwrapList(await api.get('/inventory/stock-locations/'));
      let location = locs.find((l) => sites.some((s) => s.id === l.site)) || locs[0];
      if (!location && sites[0]) {
        location = await api.post('/inventory/stock-locations/create/', {
          site: sites[0].id,
          name: 'Magasin Central',
        });
      }
      if (!location) throw new Error('Aucun emplacement de stock configuré.');

      const firstLine = (po.lines || [])[0];
      if (!firstLine) throw new Error('Aucune ligne sur ce bon de commande.');
      if (po.status === 'received' || po.status === 'closed') {
        throw new Error('Ce bon de commande a déjà été entièrement réceptionné.');
      }

      const ordered = Number(firstLine.qty || 0);
      const qtyRec = Number(deliveredQty ?? ordered);
      const rejected =
        action === 'flag_discrepancy' && qtyRec < ordered
          ? Math.max(0, ordered - qtyRec)
          : 0;

      return api.post(`/procurement/purchase-orders/${po.id}/deliveries/`, {
        location: location.id,
        note_no: `BL-${Date.now().toString().slice(-4)}`,
        lines: [
          {
            po_line: firstLine.id,
            qty_received: (action === 'flag_discrepancy' ? ordered : qtyRec).toFixed(3),
            qty_rejected: rejected.toFixed(3),
            reason: notes || '',
          },
        ],
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['deliveries'] });
      qc.invalidateQueries({ queryKey: ['materials'] });
      qc.invalidateQueries({ queryKey: ['procurement'] });
      qc.invalidateQueries({ queryKey: ['budget-lines'] });
      qc.invalidateQueries({ queryKey: ['projects'] });
      qc.invalidateQueries({ queryKey: ['portfolio-intelligence'] });
      qc.invalidateQueries({ queryKey: ['project-intelligence'] });
      qc.invalidateQueries({ queryKey: ['alerts'] });
      qc.invalidateQueries({ queryKey: ['early-warnings'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}
