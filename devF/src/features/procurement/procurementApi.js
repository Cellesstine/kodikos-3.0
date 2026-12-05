import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrapList } from '../../lib/api';
import { fetchProjectsAndResolve, formatDateTime, formatShortDate } from '../../lib/domainHelpers';

function invalidateFinancialQueries(qc) {
  qc.invalidateQueries({ queryKey: ['procurement'] });
  qc.invalidateQueries({ queryKey: ['deliveries'] });
  qc.invalidateQueries({ queryKey: ['materials'] });
  qc.invalidateQueries({ queryKey: ['budget-lines'] });
  qc.invalidateQueries({ queryKey: ['projects'] });
  qc.invalidateQueries({ queryKey: ['portfolio-intelligence'] });
  qc.invalidateQueries({ queryKey: ['project-intelligence'] });
  qc.invalidateQueries({ queryKey: ['alerts'] });
  qc.invalidateQueries({ queryKey: ['early-warnings'] });
  qc.invalidateQueries({ queryKey: ['dashboard'] });
}

function mapPrStatus(status, isConverted = false) {
  if (isConverted || status === 'converted') return 'converted';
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
  if (m === 'qty_mismatch') return 'qty_mismatch';
  if (m === 'price_mismatch') return 'price_mismatch';
  if (m === 'no_receipt') return 'no_receipt';
  if (inv.status === 'disputed') return 'qty_mismatch';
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
      const linkedPrItemIds = new Set();
      for (const po of rawPos) {
        for (const l of po.lines || []) {
          poLineMap[l.id] = { ...l, po };
          if (l.request_item) {
            linkedPrItemIds.add(l.request_item);
          }
        }
      }

      const quoteByMat = {};
      for (const q of quotations) {
        if (pid && q.project === pid) {
          quoteByMat[q.material] = Number(q.unit_price || 0);
        } else if (quoteByMat[q.material] === undefined) {
          quoteByMat[q.material] = Number(q.unit_price || 0);
        }
      }

      const deliveryReceivedByPoLine = {};
      for (const dv of rawDeliveries) {
        for (const dl of dv.lines || []) {
          const accepted = Number(dl.qty_received || 0) - Number(dl.qty_rejected || 0);
          deliveryReceivedByPoLine[dl.po_line] =
            (deliveryReceivedByPoLine[dl.po_line] || 0) + Math.max(0, accepted);
        }
      }

      const invoicedByPoLine = {};
      for (const inv of rawInvoices) {
        for (const il of inv.lines || []) {
          invoicedByPoLine[il.po_line] = (invoicedByPoLine[il.po_line] || 0) + Number(il.qty || 0);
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
        const isConverted =
          pr.status === 'converted' || items.some((it) => linkedPrItemIds.has(it.id));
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
          materialId: firstItem?.material || '',
          materialName: mat?.name || subject,
          requestItemId: firstItem?.id || '',
          costCode: mat?.sku || 'Matériaux',
          quantity: totalQty,
          unit: mat?.unit || 'u',
          status: mapPrStatus(pr.status, isConverted),
          rawStatus: pr.status,
          isConverted,
          value: estValue,
          neededBy: formatShortDate(pr.needed_by),
          rawNeededBy: pr.needed_by || '',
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
        const invoicedQty = lines.reduce(
          (s, l) => s + (invoicedByPoLine[l.id] || 0),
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
          supplierId: po.supplier,
          supplier: sup?.name || 'Fournisseur',
          materialId: firstLine?.material || '',
          materialName: mat?.name || 'Matériau',
          budgetLineId: firstLine?.budget_line || '',
          costCode: bl ? `${bl.code} ${bl.description}`.trim() : 'Budget',
          orderedQty,
          receivedQty,
          remainingQty: Math.max(0, orderedQty - receivedQty),
          invoicedQty,
          uninvoicedAcceptedQty: Math.max(0, receivedQty - invoicedQty),
          unitPrice: Number(firstLine?.unit_price || 0),
          firstPoLineId: firstLine?.id || '',
          lines,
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
            entityKind: 'invoice',
            invoiceNumber: inv.invoice_no,
            poReference: po?.number || '—',
            supplier: sup?.name || 'Fournisseur',
            billedAmount,
            poAmount,
            varianceAmount: Number((billedAmount - poAmount).toFixed(2)),
            matchStatus: mapInvoiceMatchStatus(inv),
            rawMatchStatus: inv.match_status || '',
            matchDetails: inv.match_details || [],
            dueDate: formatShortDate(inv.date),
          };
        });

      const q = search.trim().toLowerCase();
      const matchesStatus = (val) => !status || status === 'all' || val === status;

      return {
        allRequests: mappedRequests,
        allOrders: mappedOrders,
        allApprovals: mappedApprovals,
        allInvoices: mappedInvoices,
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
        budgetLines,
        suppliers,
        materials,
      };
    },
  });
}

async function resolveApprovedSupplier(preferredName = '') {
  const suppliers = unwrapList(await api.get('/suppliers/suppliers/'));
  if (preferredName.trim()) {
    const match = suppliers.find(
      (s) => s.name.toLowerCase() === preferredName.trim().toLowerCase()
    );
    if (match) {
      if (match.status !== 'approved') {
        await api.patch(`/suppliers/suppliers/${match.id}/`, { status: 'approved' }).catch(() => null);
      }
      return match;
    }
    return api.post('/suppliers/suppliers/create/', {
      name: preferredName.trim(),
      tax_id: `NIF-${Date.now().toString().slice(-6)}`,
      status: 'approved',
    });
  }
  const approved = suppliers.find((s) => s.status === 'approved') || suppliers[0];
  if (approved) {
    if (approved.status !== 'approved') {
      await api.patch(`/suppliers/suppliers/${approved.id}/`, { status: 'approved' }).catch(() => null);
    }
    return approved;
  }
  return api.post('/suppliers/suppliers/create/', {
    name: 'Fournisseur Standard BTP',
    tax_id: `NIF-${Date.now().toString().slice(-6)}`,
    status: 'approved',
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

      const qty = Math.max(0.001, Number(payload.quantity || 1));
      const estTotal = Math.max(0, Number(payload.value || 0));
      if (estTotal > 0) {
        const unitPrice = estTotal / qty;
        const quotations = unwrapList(await api.get('/procurement/quotations/'));
        const existingQuote =
          quotations.find((q) => q.material === material.id && q.project === project.id) ||
          quotations.find((q) => q.material === material.id);

        if (existingQuote) {
          await api.patch(`/procurement/quotations/${existingQuote.id}/`, {
            unit_price: unitPrice.toFixed(2),
          });
        } else {
          const sup = await resolveApprovedSupplier();
          await api.post('/procurement/quotations/create/', {
            supplier: sup.id,
            material: material.id,
            project: project.id,
            unit_price: unitPrice.toFixed(2),
          });
        }
      }

      const pr = await api.post('/procurement/purchase-requests/create/', {
        project: project.id,
        site: site.id,
        needed_by: /^\d{4}-\d{2}-\d{2}$/.test(payload.neededBy || '') ? payload.neededBy : null,
        items: [
          {
            material: material.id,
            qty: qty.toFixed(3),
          },
        ],
      });

      // Automatically submit so it enters approval workflow
      await api.post(`/procurement/purchase-requests/${pr.id}/submit/`, {});
      return pr;
    },
    onSuccess: () => {
      invalidateFinancialQueries(qc);
    },
  });
}

export function useCreatePurchaseOrderMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload) => {
      const { project } = await fetchProjectsAndResolve(payload.projectId);
      if (!project) throw new Error('Aucun chantier actif trouvé.');

      const supplier = payload.supplierId
        ? await api.get(`/suppliers/suppliers/${payload.supplierId}/`)
        : await resolveApprovedSupplier(payload.supplierName || '');
      if (supplier.status !== 'approved') {
        await api.patch(`/suppliers/suppliers/${supplier.id}/`, { status: 'approved' });
      }

      let materialId = payload.materialId;
      if (!materialId) {
        const mats = unwrapList(await api.get('/inventory/materials/'));
        const matName = (payload.materialName || '').trim();
        let mat = mats.find((m) => m.name.toLowerCase() === matName.toLowerCase());
        if (!mat) {
          mat = await api.post('/inventory/materials/create/', {
            sku: `MAT-${Date.now().toString().slice(-5)}`,
            name: matName || 'Matériau chantier',
            unit: payload.unit || 'u',
          });
        }
        materialId = mat.id;
      }

      const qty = Math.max(0.001, Number(payload.quantity || 1));
      const unitPrice = Math.max(0, Number(payload.unitPrice || 0));
      const totalAmount = qty * unitPrice;

      let budgetLineId = payload.budgetLineId;
      if (!budgetLineId) {
        const bls = unwrapList(await api.get(`/budgets/budget-lines/?project=${project.id}`));
        const suitable = bls.find((b) => Number(b.available ?? b.amount) >= totalAmount) || bls[0];
        if (suitable) {
          budgetLineId = suitable.id;
        } else {
          const createdBl = await api.post('/budgets/budget-lines/create/', {
            project: project.id,
            code: `LOT-${Date.now().toString().slice(-4)}`,
            description: `Approvisionnement ${(payload.materialName || 'Matériaux').slice(0, 120)}`,
            amount: Math.max(totalAmount, 1000).toFixed(2),
          });
          budgetLineId = createdBl.id;
        }
      }

      const poNumber =
        (payload.poNumber || '').trim() || `BC-${Date.now().toString().slice(-5)}`;
      const promisedDate = /^\d{4}-\d{2}-\d{2}$/.test(payload.promisedDate || '')
        ? payload.promisedDate
        : new Date().toISOString().slice(0, 10);

      const po = await api.post('/procurement/purchase-orders/create/', {
        number: poNumber,
        project: project.id,
        supplier: supplier.id,
        lines: [
          {
            material: materialId,
            budget_line: budgetLineId,
            request_item: payload.requestItemId || null,
            qty: qty.toFixed(3),
            unit_price: unitPrice.toFixed(2),
            promised_date: promisedDate,
          },
        ],
      });

      await api.post(`/procurement/purchase-orders/${po.id}/submit/`, {});
      if (payload.approveImmediately) {
        await api.post(`/procurement/purchase-orders/${po.id}/approve/`, {
          comment: payload.notes || 'Approved on creation',
        });
      }
      return po;
    },
    onSuccess: () => {
      invalidateFinancialQueries(qc);
    },
  });
}

export function useCreateInvoiceMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload) => {
      const po = await api.get(`/procurement/purchase-orders/${payload.poId}/`);
      const firstLine = (po.lines || [])[0];
      if (!firstLine) throw new Error('Aucune ligne sur ce bon de commande.');

      const invDate = /^\d{4}-\d{2}-\d{2}$/.test(payload.date || '')
        ? payload.date
        : new Date().toISOString().slice(0, 10);

      const invoice = await api.post('/procurement/invoices/create/', {
        supplier: po.supplier,
        invoice_no: payload.invoiceNo.trim(),
        date: invDate,
        lines: [
          {
            po_line: payload.poLineId || firstLine.id,
            qty: Number(payload.quantity || 0).toFixed(3),
            unit_price: Number(payload.unitPrice || firstLine.unit_price || 0).toFixed(2),
          },
        ],
      });

      const matchRes = await api.post(`/procurement/invoices/${invoice.id}/match/`, {});
      return { invoice, matchRes };
    },
    onSuccess: () => {
      invalidateFinancialQueries(qc);
    },
  });
}

export function useConfirmProcurementActionMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ itemId, entityKind, reference, action, notes }) => {
      if (action === 'resolve_match') {
        const res = await api.post(`/procurement/invoices/${itemId}/match/`, {});
        if (res?.status && res.status !== 'matched') {
          const detail = (res.details || [])[0];
          const extra = detail
            ? ` (invoiced ${detail.invoiced_qty} vs accepted ${detail.accepted_qty}, price diff ${detail.price_diff})`
            : '';
          throw new Error(
            `3-way match failed (${res.status})${extra}. Log remaining receipt or fix discrepancy first.`
          );
        }
        return res;
      }

      if (action === 'record_receipt') {
        const po = await api.get(`/procurement/purchase-orders/${itemId}/`);
        const [sitesRes, locsRes, delRes] = await Promise.all([
          api.get(`/projects/sites/?project=${po.project}`),
          api.get('/inventory/stock-locations/'),
          api.get(`/procurement/deliveries/?project=${po.project}`).catch(() => ({ results: [] })),
        ]);
        const sites = unwrapList(sitesRes);
        const locs = unwrapList(locsRes);
        const deliveries = unwrapList(delRes);

        let location = locs.find((l) => sites.some((s) => s.id === l.site)) || locs[0];
        if (!location && sites[0]) {
          location = await api.post('/inventory/stock-locations/create/', {
            site: sites[0].id,
            name: 'Magasin Central',
          });
        }
        if (!location) throw new Error('Aucun emplacement de stock configuré pour ce chantier.');

        const acceptedByPoLine = {};
        for (const dv of deliveries) {
          for (const dl of dv.lines || []) {
            const acc = Math.max(0, Number(dl.qty_received || 0) - Number(dl.qty_rejected || 0));
            acceptedByPoLine[dl.po_line] = (acceptedByPoLine[dl.po_line] || 0) + acc;
          }
        }

        const lines = (po.lines || [])
          .map((l) => {
            const remaining = Math.max(0, Number(l.qty || 0) - (acceptedByPoLine[l.id] || 0));
            return {
              po_line: l.id,
              qty_received: remaining.toFixed(3),
              qty_rejected: '0.000',
              remaining,
            };
          })
          .filter((l) => l.remaining > 0)
          .map(({ po_line, qty_received, qty_rejected }) => ({
            po_line,
            qty_received,
            qty_rejected,
          }));

        if (lines.length === 0) {
          throw new Error('Toutes les quantités de ce bon de commande ont déjà été réceptionnées.');
        }

        return api.post(`/procurement/purchase-orders/${itemId}/deliveries/`, {
          location: location.id,
          note_no: `BR-${Date.now().toString().slice(-4)}`,
          lines,
        });
      }

      if (action === 'approve' || action === 'reject') {
        const isOrder =
          entityKind === 'po' ||
          (!entityKind && reference && (reference.startsWith('BC') || reference.startsWith('PO')));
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
      invalidateFinancialQueries(qc);
    },
  });
}
