import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrapList } from '../../lib/api';
import { fetchProjectsAndResolve, formatDateTime, formatShortDate } from '../../lib/domainHelpers';

function mapPrStatus(status) {
  if (status === 'submitted') return 'awaiting_approval';
  return status;
}

function mapPoStatus(status) {
  if (status === 'pending_approval') return 'pending';
  if (status === 'partially_received') return 'part_received';
  return status;
}

function mapInvoiceMatchStatus(inv) {
  const m = inv.match_status;
  if (m === 'matched' || inv.status === 'matched') return 'matched';
  if (m === 'qty_mismatch' || m === 'price_mismatch' || m === 'no_receipt' || inv.status === 'disputed') {
    return 'price_variance';
  }
  return 'pending';
}

export function useProcurementQuery({ projectId = '', tab = 'requests', status = '', search = '', page = 1 } = {}) {
  return useQuery({
    queryKey: ['procurement', { projectId, tab, status, search, page }],
    queryFn: async () => {
      const { project } = await fetchProjectsAndResolve(projectId);
      const pid = project?.id || '';
      const pqs = pid ? `?project=${pid}` : '';

      const [prsRes, posRes, delRes, invRes, supRes, matRes, blRes, quoRes] = await Promise.all([
        api.get(`/procurement/purchase-requests/${pqs}`),
        api.get(`/procurement/purchase-orders/${pqs}`),
        api.get(`/procurement/deliveries/${pqs}`).catch(() => ({ results: [] })),
        api.get('/procurement/invoices/').catch(() => ({ results: [] })),
        api.get('/suppliers/suppliers/').catch(() => ({ results: [] })),
        api.get('/inventory/materials/').catch(() => ({ results: [] })),
        api.get(`/budgets/budget-lines/${pqs}`).catch(() => ({ results: [] })),
        api.get('/procurement/quotations/').catch(() => ({ results: [] })),
      ]);

      const rawPrs = unwrapList(prsRes);
      const rawPos = unwrapList(posRes);
      const rawDeliveries = unwrapList(delRes);
      const rawInvoices = unwrapList(invRes);
      const suppliers = unwrapList(supRes);
      const materials = unwrapList(matRes);
      const budgetLines = unwrapList(blRes);
      const quotations = unwrapList(quoRes);

      const supMap = Object.fromEntries(suppliers.map((s) => [s.id, s]));
      const matMap = Object.fromEntries(materials.map((m) => [m.id, m]));
      const blMap = Object.fromEntries(budgetLines.map((b) => [b.id, b]));
      const poMap = Object.fromEntries(rawPos.map((po) => [po.id, po]));
      const poLineMap = {};
      for (const po of rawPos) {
        for (const l of po.lines || []) {
          poLineMap[l.id] = { ...l, po };
        }
      }
      const quoteByMat = {};
      for (const q of quotations) {
        if (!quoteByMat[q.material]) quoteByMat[q.material] = Number(q.unit_price || 0);
      }

      const deliveryReceivedByPoLine = {};
      for (const dv of rawDeliveries) {
        for (const dl of dv.lines || []) {
          const accepted = Number(dl.qty_received || 0) - Number(dl.qty_rejected || 0);
          deliveryReceivedByPoLine[dl.po_line] =
            (deliveryReceivedByPoLine[dl.po_line] || 0) + Math.max(0, accepted);
        }
      }

      const mappedRequests = rawPrs.map((pr) => {
        const items = pr.items || [];
        const firstItem = items[0];
        const mat = firstItem ? matMap[firstItem.material] : null;
        const totalQty = items.reduce((s, it) => s + Number(it.qty || 0), 0);
        const estValue = items.reduce(
          (s, it) => s + Number(it.qty || 0) * (quoteByMat[it.material] || 0),
          0
        );
        const subject =
          items.length > 1
            ? `${mat?.name || 'Matériaux'} (+${items.length - 1})`
            : mat?.name || `Demande ${pr.id.slice(0, 6).toUpperCase()}`;

        return {
          id: pr.id,
          entityKind: 'pr',
          reference: `DA-${pr.id.slice(0, 6).toUpperCase()}`,
          docType: 'DA',
          projectId: pr.project,
          subject,
          costCode: mat?.sku || 'Matériaux',
          quantity: totalQty,
          unit: mat?.unit || 'u',
          status: mapPrStatus(pr.status),
          rawStatus: pr.status,
          value: estValue,
          neededBy: formatShortDate(pr.needed_by),
          requester: 'Chef de chantier',
        };
      });

      const mappedOrders = rawPos.map((po) => {
        const lines = po.lines || [];
        const firstLine = lines[0];
        const mat = firstLine ? matMap[firstLine.material] : null;
        const bl = firstLine ? blMap[firstLine.budget_line] : null;
        const sup = supMap[po.supplier];
        const orderedQty = lines.reduce((s, l) => s + Number(l.qty || 0), 0);
        const receivedQty = lines.reduce(
          (s, l) => s + (deliveryReceivedByPoLine[l.id] || 0),
          0
        );
        const value = lines.reduce(
          (s, l) => s + Number(l.qty || 0) * Number(l.unit_price || 0),
          0
        );

        return {
          id: po.id,
          entityKind: 'po',
          reference: po.number,
          projectId: po.project,
          supplier: sup?.name || 'Fournisseur',
          costCode: bl ? `${bl.code} ${bl.description}`.trim() : 'Budget',
          orderedQty,
          receivedQty,
          unit: mat?.unit || 'u',
          value,
          status: mapPoStatus(po.status),
          rawStatus: po.status,
          deliveryDate: formatShortDate(firstLine?.promised_date),
        };
      });

      const mappedApprovals = [
        ...mappedRequests
          .filter((r) => r.rawStatus === 'submitted')
          .map((r) => ({
            id: r.id,
            entityKind: 'pr',
            reference: r.reference,
            kind: "Demande d'achat",
            projectId: r.projectId,
            title: r.subject,
            costCode: r.costCode,
            requester: r.requester,
            amount: r.value,
            status: 'pending',
            submittedAt: r.neededBy,
          })),
        ...mappedOrders
          .filter((o) => o.rawStatus === 'pending_approval')
          .map((o) => ({
            id: o.id,
            entityKind: 'po',
            reference: o.reference,
            kind: 'Bon de commande',
            projectId: o.projectId,
            title: `${o.supplier} · ${o.costCode}`,
            costCode: o.costCode,
            requester: o.supplier,
            amount: o.value,
            status: 'pending',
            submittedAt: o.deliveryDate,
          })),
      ];

      const mappedReceipts = rawDeliveries.map((dv) => {
        const lines = dv.lines || [];
        const first = lines[0];
        const qtySum = lines.reduce(
          (s, l) => s + (Number(l.qty_received || 0) - Number(l.qty_rejected || 0)),
          0
        );
        return {
          id: dv.id,
          grnNumber: dv.note_no || `BR-${dv.id.slice(0, 6).toUpperCase()}`,
          poReference: dv.po_number,
          supplier: dv.supplier_name,
          material:
            lines.length > 1
              ? `${first?.material_name || 'Lot'} (+${lines.length - 1})`
              : first?.material_name || 'Livraison',
          receivedQty: qtySum,
          unit: first?.material_unit || 'u',
          receivedBy: dv.location_name || 'Site',
          receivedAt: formatDateTime(dv.received_at),
          status: 'verified',
        };
      });

      const mappedInvoices = rawInvoices
        .filter((inv) => {
          if (!pid) return true;
          const lines = inv.lines || [];
          return lines.some((il) => poLineMap[il.po_line]?.po?.project === pid);
        })
        .map((inv) => {
          const lines = inv.lines || [];
          const firstPoLine = lines[0] ? poLineMap[lines[0].po_line] : null;
          const po = firstPoLine?.po || (firstPoLine ? poMap[firstPoLine.po] : null);
          const billedAmount = Number(
            inv.billed_total ??
              lines.reduce((s, l) => s + Number(l.qty || 0) * Number(l.unit_price || 0), 0)
          );
          const poAmount = lines.reduce((s, l) => {
            const pl = poLineMap[l.po_line];
            return s + (pl ? Number(l.qty || 0) * Number(pl.unit_price || 0) : 0);
          }, 0);
          const sup = supMap[inv.supplier];

          return {
            id: inv.id,
            invoiceNumber: inv.invoice_no,
            poReference: po?.number || '—',
            supplier: sup?.name || 'Fournisseur',
            billedAmount,
            poAmount,
            varianceAmount: Number((billedAmount - poAmount).toFixed(2)),
            matchStatus: mapInvoiceMatchStatus(inv),
            dueDate: formatShortDate(inv.date),
          };
        });

      const q = search.trim().toLowerCase();
      const matchesStatus = (val) => !status || status === 'all' || val === status;

      return {
        requests: mappedRequests.filter((r) => {
          const okQ =
            !q ||
            r.reference.toLowerCase().includes(q) ||
            r.subject.toLowerCase().includes(q) ||
            r.costCode.toLowerCase().includes(q);
          return matchesStatus(r.status) && okQ;
        }),
        orders: mappedOrders.filter((o) => {
          const okQ =
            !q ||
            o.reference.toLowerCase().includes(q) ||
            o.supplier.toLowerCase().includes(q) ||
            o.costCode.toLowerCase().includes(q);
          return matchesStatus(o.status) && okQ;
        }),
        approvals: mappedApprovals.filter((a) => {
          const okQ =
            !q ||
            a.reference.toLowerCase().includes(q) ||
            a.title.toLowerCase().includes(q) ||
            a.requester.toLowerCase().includes(q);
          return matchesStatus(a.status) && okQ;
        }),
        receipts: mappedReceipts.filter(
          (g) =>
            !q ||
            g.grnNumber.toLowerCase().includes(q) ||
            g.poReference.toLowerCase().includes(q) ||
            g.material.toLowerCase().includes(q)
        ),
        invoices: mappedInvoices.filter((inv) => {
          const okQ =
            !q ||
            inv.invoiceNumber.toLowerCase().includes(q) ||
            inv.poReference.toLowerCase().includes(q) ||
            inv.supplier.toLowerCase().includes(q);
          return matchesStatus(inv.matchStatus) && okQ;
        }),
        requestsTotal: mappedRequests.length,
      };
    },
  });
}

export function useCreatePurchaseRequestMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload) => {
      const { project } = await fetchProjectsAndResolve(payload.projectId);
      if (!project) throw new Error('Aucun chantier actif trouvé.');

      // Resolve or create site for this project
      let sites = unwrapList(await api.get(`/projects/sites/?project=${project.id}`));
      let site = sites[0];
      if (!site) {
        site = await api.post('/projects/sites/create/', {
          project: project.id,
          name: `${project.name} · Site`,
          address: 'Alger',
        });
      }

      // Resolve or create material matching subject
      const materials = unwrapList(await api.get('/inventory/materials/'));
      const subj = (payload.subject || '').trim();
      let material = materials.find(
        (m) => m.name.toLowerCase() === subj.toLowerCase() || m.sku.toLowerCase() === subj.toLowerCase()
      );
      if (!material) {
        const sku = `MAT-${Date.now().toString().slice(-5)}`;
        material = await api.post('/inventory/materials/create/', {
          sku,
          name: subj || 'Matériau chantier',
          unit: payload.unit || 'u',
        });
      }

      const pr = await api.post('/procurement/purchase-requests/create/', {
        project: project.id,
        site: site.id,
        needed_by: /^\d{4}-\d{2}-\d{2}$/.test(payload.neededBy || '') ? payload.neededBy : null,
        items: [
          {
            material: material.id,
            qty: Number(payload.quantity || 1).toFixed(3),
          },
        ],
      });

      // Automatically submit so it enters approval workflow
      await api.post(`/procurement/purchase-requests/${pr.id}/submit/`, {});
      return pr;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['procurement'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useConfirmProcurementActionMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ itemId, reference, action, notes }) => {
      if (action === 'resolve_match') {
        return api.post(`/procurement/invoices/${itemId}/match/`, {});
      }

      if (action === 'record_receipt') {
        const po = await api.get(`/procurement/purchase-orders/${itemId}/`);
        const sites = unwrapList(await api.get(`/projects/sites/?project=${po.project}`));
        const locs = unwrapList(await api.get('/inventory/stock-locations/'));
        let location = locs.find((l) => sites.some((s) => s.id === l.site)) || locs[0];
        if (!location && sites[0]) {
          location = await api.post('/inventory/stock-locations/create/', {
            site: sites[0].id,
            name: 'Magasin Central',
          });
        }
        if (!location) throw new Error('Aucun emplacement de stock configuré pour ce chantier.');

        const lines = (po.lines || []).map((l) => ({
          po_line: l.id,
          qty_received: l.qty,
          qty_rejected: '0.000',
        }));

        return api.post(`/procurement/purchase-orders/${itemId}/deliveries/`, {
          location: location.id,
          note_no: `BR-${Date.now().toString().slice(-4)}`,
          lines,
        });
      }

      if (action === 'approve' || action === 'reject') {
        const isOrder =
          (reference && (reference.startsWith('BC') || reference.startsWith('PO'))) || false;
        if (isOrder) {
          const po = await api.get(`/procurement/purchase-orders/${itemId}/`);
          if (po.status === 'draft') {
            await api.post(`/procurement/purchase-orders/${itemId}/submit/`, {});
          }
          return api.post(`/procurement/purchase-orders/${itemId}/${action}/`, {
            comment: notes || '',
          });
        }

        try {
          const pr = await api.get(`/procurement/purchase-requests/${itemId}/`);
          if (pr.status === 'draft') {
            await api.post(`/procurement/purchase-requests/${itemId}/submit/`, {});
          }
          return api.post(`/procurement/purchase-requests/${itemId}/decision/`, {
            approve: action === 'approve',
            comment: notes || '',
          });
        } catch {
          const po = await api.get(`/procurement/purchase-orders/${itemId}/`);
          if (po.status === 'draft') {
            await api.post(`/procurement/purchase-orders/${itemId}/submit/`, {});
          }
          return api.post(`/procurement/purchase-orders/${itemId}/${action}/`, {
            comment: notes || '',
          });
        }
      }

      return { ok: true };
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['procurement'] });
      qc.invalidateQueries({ queryKey: ['deliveries'] });
      qc.invalidateQueries({ queryKey: ['materials'] });
      qc.invalidateQueries({ queryKey: ['budget-lines'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}
