import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  ChevronDown,
  Plus,
  Search,
  SlidersHorizontal,
  Upload,
} from 'lucide-react';
import ActionMenu from '../../components/ActionMenu';
import Badge from '../../components/Badge';
import Button from '../../components/Button';
import Input from '../../components/Input';
import Modal from '../../components/Modal';
import Table from '../../components/Table';
import { formatMoney, formatQuantity } from '../../lib/formatters';
import {
  useConfirmProcurementActionMutation,
  useCreateInvoiceMutation,
  useCreatePurchaseOrderMutation,
  useCreatePurchaseRequestMutation,
  useProcurementQuery,
} from './procurementApi';

function defaultFutureDate(days = 7) {
  const d = new Date(Date.now() + days * 86400000);
  return d.toISOString().slice(0, 10);
}

const PROCUREMENT_TABS = [
  { key: 'requests', label: 'Purchase requests' },
  { key: 'orders', label: 'Purchase orders' },
  { key: 'approvals', label: 'Approvals' },
  { key: 'receipts', label: 'Receipts' },
  { key: 'invoices', label: 'Invoices' },
];

const STATUS_CONFIG = {
  awaiting_approval: { tone: 'warning', label: 'Awaiting approval' },
  pending: { tone: 'warning', label: 'Pending approval' },
  part_received: { tone: 'blue', label: 'Part received' },
  draft: { tone: 'neutral', label: 'Draft' },
  approved: { tone: 'success', label: 'Approved' },
  converted: { tone: 'blue', label: 'PO Created' },
  sent: { tone: 'blue', label: 'Sent to supplier' },
  received: { tone: 'success', label: 'Received' },
  closed: { tone: 'success', label: 'Closed' },
  verified: { tone: 'success', label: 'Verified' },
  rejected: { tone: 'danger', label: 'Rejected' },
  matched: { tone: 'success', label: '3-Way Matched' },
  qty_mismatch: { tone: 'danger', label: 'Qty mismatch' },
  price_mismatch: { tone: 'danger', label: 'Price mismatch' },
  no_receipt: { tone: 'warning', label: 'No receipt' },
  price_variance: { tone: 'danger', label: 'Price variance' },
};

const FILTER_OPTIONS_BY_TAB = {
  requests: [
    { key: 'all', label: 'All' },
    { key: 'awaiting_approval', label: 'Awaiting approval' },
    { key: 'approved', label: 'Approved' },
    { key: 'converted', label: 'PO Created' },
    { key: 'rejected', label: 'Rejected' },
    { key: 'draft', label: 'Draft' },
  ],
  orders: [
    { key: 'all', label: 'All' },
    { key: 'pending', label: 'Pending approval' },
    { key: 'approved', label: 'Approved' },
    { key: 'sent', label: 'Sent' },
    { key: 'part_received', label: 'Part received' },
    { key: 'received', label: 'Received' },
  ],
  approvals: [
    { key: 'all', label: 'All' },
    { key: 'pending', label: 'Pending approval' },
  ],
  receipts: [{ key: 'all', label: 'All' }],
  invoices: [
    { key: 'all', label: 'All' },
    { key: 'matched', label: '3-Way Matched' },
    { key: 'qty_mismatch', label: 'Qty mismatch' },
    { key: 'price_mismatch', label: 'Price mismatch' },
    { key: 'no_receipt', label: 'No receipt' },
  ],
};

const SAMPLE_PROCUREMENT_ERROR = {
  error: {
    code: 'PROCUREMENT_LEDGER_UNAVAILABLE',
    message: 'Unable to synchronize source-to-pay ledger with ERP.',
    fields: {
      purchase_order: '3-way match validation service returned HTTP 503.',
    },
  },
};

export default function ProcurementPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const projectId = searchParams.get('project_id') || 'proj-riverside-quarter';
  const activeTab = searchParams.get('tab') || 'requests';
  const statusFilter = searchParams.get('status') || 'all';
  const searchQuery = searchParams.get('q') || '';
  const page = Number(searchParams.get('page') || '1');

  const [previewState, setPreviewState] = useState('list');
  const [showFilters, setShowFilters] = useState(false);

  // Create request modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [newRequest, setNewRequest] = useState({
    subject: '',
    costCode: '03-100 Concrete',
    quantity: '',
    unit: 't',
    value: '',
    neededBy: defaultFutureDate(7),
  });
  const [formError, setFormError] = useState('');

  // Create PO modal state
  const [poModalOpen, setPoModalOpen] = useState(false);
  const [newPo, setNewPo] = useState({
    poNumber: '',
    requestItemId: '',
    materialId: '',
    materialName: '',
    supplierId: '',
    supplierName: '',
    budgetLineId: '',
    quantity: '',
    unit: 't',
    unitPrice: '',
    promisedDate: defaultFutureDate(5),
    approveImmediately: true,
    notes: '',
  });
  const [poError, setPoError] = useState('');

  // Log Invoice modal state
  const [invoiceModalTarget, setInvoiceModalTarget] = useState(null);
  const [newInvoice, setNewInvoice] = useState({
    invoiceNo: '',
    quantity: '',
    unitPrice: '',
    date: defaultFutureDate(0),
  });
  const [invoiceError, setInvoiceError] = useState('');

  // Human-confirmed financial modal state
  const [confirmTarget, setConfirmTarget] = useState(null);
  const [confirmNotes, setConfirmNotes] = useState('');
  const [confirmError, setConfirmError] = useState('');

  const { data, isLoading, error, refetch } = useProcurementQuery({
    projectId,
    tab: activeTab,
    status: statusFilter,
    search: searchQuery,
    page,
  });

  const createRequest = useCreatePurchaseRequestMutation();
  const createPo = useCreatePurchaseOrderMutation();
  const createInvoice = useCreateInvoiceMutation();
  const confirmAction = useConfirmProcurementActionMutation();

  const requests = data?.requests || [];
  const orders = data?.orders || [];
  const approvals = data?.approvals || [];
  const receipts = data?.receipts || [];
  const invoices = data?.invoices || [];
  const allRequests = data?.allRequests || requests;
  const allOrders = data?.allOrders || orders;
  const allApprovals = data?.allApprovals || approvals;
  const allInvoices = data?.allInvoices || invoices;
  const budgetLines = data?.budgetLines || [];
  const suppliers = data?.suppliers || [];

  const kpis = useMemo(() => {
    const poPipeline = allOrders
      .filter((o) => o.rawStatus !== 'cancelled')
      .reduce((sum, o) => sum + Number(o.value || 0), 0);
    const openPrPipeline = allRequests
      .filter((r) => r.rawStatus !== 'rejected' && !r.isConverted)
      .reduce((sum, r) => sum + Number(r.value || 0), 0);
    const openCommitments = poPipeline + openPrPipeline;
    const awaitingCount = allApprovals.filter((a) => a.status === 'pending').length;
    const partReceivedCount = allOrders.filter((o) => o.status === 'part_received').length;
    const varianceExposure = allInvoices.reduce(
      (sum, inv) => sum + Number(inv.varianceAmount || 0),
      0
    );
    return { openCommitments, awaitingCount, partReceivedCount, varianceExposure };
  }, [allRequests, allApprovals, allOrders, allInvoices]);

  function updateParam(key, value) {
    const next = new URLSearchParams(searchParams);
    if (!value || value === 'all') {
      next.delete(key);
    } else {
      next.set(key, value);
    }
    if (key === 'tab') {
      next.delete('status');
    }
    if (key !== 'page') next.delete('page');
    setSearchParams(next);
  }

  function openConfirmation(row, actionType, title, amount) {
    setConfirmTarget({ row, actionType, title, amount });
    setConfirmNotes('');
    setConfirmError('');
  }

  function openCreatePoModal(prRow = null) {
    const approvedSup = suppliers.find((s) => s.status === 'approved') || suppliers[0];
    const defaultBl = budgetLines[0];
    const qty = prRow ? Number(prRow.quantity || 1) : '';
    const unitPrice =
      prRow && Number(prRow.quantity) > 0 && Number(prRow.value) > 0
        ? (Number(prRow.value) / Number(prRow.quantity)).toFixed(2)
        : '';

    setPoError('');
    setNewPo({
      poNumber: `BC-${Date.now().toString().slice(-4)}`,
      requestItemId: prRow?.requestItemId || '',
      materialId: prRow?.materialId || '',
      materialName: prRow?.materialName || '',
      supplierId: approvedSup?.id || '',
      supplierName: '',
      budgetLineId: defaultBl?.id || '',
      quantity: qty ? String(qty) : '',
      unit: prRow?.unit || 't',
      unitPrice,
      promisedDate: prRow?.rawNeededBy || defaultFutureDate(5),
      approveImmediately: true,
      notes: prRow ? `Converted from ${prRow.reference}` : '',
    });
    setPoModalOpen(true);
  }

  function openLogInvoiceModal(poRow) {
    setInvoiceError('');
    const defaultQty =
      poRow.uninvoicedAcceptedQty > 0 ? poRow.uninvoicedAcceptedQty : poRow.receivedQty || poRow.orderedQty;
    setNewInvoice({
      invoiceNo: `FAC-${Date.now().toString().slice(-4)}`,
      quantity: Number(defaultQty || 0).toFixed(3),
      unitPrice: Number(poRow.unitPrice || 0).toFixed(2),
      date: defaultFutureDate(0),
    });
    setInvoiceModalTarget(poRow);
  }

  async function handleConfirmSubmit() {
    if (!confirmTarget) return;
    setConfirmError('');
    try {
      await confirmAction.mutateAsync({
        itemId: confirmTarget.row.id,
        entityKind: confirmTarget.row.entityKind,
        reference: confirmTarget.row.reference || confirmTarget.row.invoiceNumber,
        action: confirmTarget.actionType,
        notes: confirmNotes,
      });
      setConfirmTarget(null);
      setConfirmNotes('');
    } catch (err) {
      setConfirmError(err?.message || 'Unable to complete procurement action.');
    }
  }

  async function handleCreatePoSubmit(e) {
    e.preventDefault();
    setPoError('');
    const qty = Number(newPo.quantity);
    const unitPrice = Number(newPo.unitPrice);
    if (!newPo.materialId && !newPo.materialName.trim()) {
      setPoError('Material description is required.');
      return;
    }
    if (!newPo.supplierId && !newPo.supplierName.trim()) {
      setPoError('Supplier is required.');
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      setPoError('Quantity must be greater than 0.');
      return;
    }
    if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
      setPoError('Unit price must be greater than 0.');
      return;
    }
    try {
      await createPo.mutateAsync({
        projectId,
        poNumber: newPo.poNumber,
        requestItemId: newPo.requestItemId || null,
        materialId: newPo.materialId || '',
        materialName: newPo.materialName.trim(),
        supplierId: newPo.supplierId || '',
        supplierName: newPo.supplierName.trim(),
        budgetLineId: newPo.budgetLineId || '',
        quantity: qty,
        unit: newPo.unit || 'u',
        unitPrice,
        promisedDate: newPo.promisedDate,
        approveImmediately: newPo.approveImmediately,
        notes: newPo.notes,
      });
      setPoModalOpen(false);
    } catch (err) {
      setPoError(err?.message || 'Unable to create purchase order.');
    }
  }

  async function handleCreateInvoiceSubmit(e) {
    e.preventDefault();
    if (!invoiceModalTarget) return;
    setInvoiceError('');
    const qty = Number(newInvoice.quantity);
    const unitPrice = Number(newInvoice.unitPrice);
    if (!newInvoice.invoiceNo.trim()) {
      setInvoiceError('Invoice number is required.');
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      setInvoiceError('Billed quantity must be greater than 0.');
      return;
    }
    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      setInvoiceError('Unit price must be valid.');
      return;
    }
    try {
      const { matchRes } = await createInvoice.mutateAsync({
        poId: invoiceModalTarget.id,
        poLineId: invoiceModalTarget.firstPoLineId,
        invoiceNo: newInvoice.invoiceNo.trim(),
        quantity: qty,
        unitPrice,
        date: newInvoice.date,
      });
      setInvoiceModalTarget(null);
      if (matchRes?.status && matchRes.status !== 'matched') {
        updateParam('tab', 'invoices');
      }
    } catch (err) {
      setInvoiceError(err?.message || 'Unable to create invoice.');
    }
  }

  async function handleCreateSubmit(e) {
    e.preventDefault();
    setFormError('');
    const parsedVal = Number(newRequest.value);
    const parsedQty = Number(newRequest.quantity);
    if (!newRequest.subject.trim()) {
      setFormError('Package / supplier description is required.');
      return;
    }
    if (!Number.isFinite(parsedVal) || parsedVal <= 0) {
      setFormError('Estimated value must be a positive numeric(14,2) amount.');
      return;
    }
    if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
      setFormError('Quantity must be a positive numeric(14,3) value.');
      return;
    }
    try {
      await createRequest.mutateAsync({
        projectId,
        subject: newRequest.subject.trim(),
        costCode: newRequest.costCode,
        quantity: Number(parsedQty.toFixed(3)),
        unit: newRequest.unit || 't',
        value: Number(parsedVal.toFixed(2)),
        neededBy: newRequest.neededBy || defaultFutureDate(7),
      });
    } catch (err) {
      setFormError(err?.message || 'Unable to create purchase request.');
      return;
    }
    setCreateOpen(false);
    setNewRequest({
      subject: '',
      costCode: '03-100 Concrete',
      quantity: '',
      unit: 't',
      value: '',
      neededBy: defaultFutureDate(7),
    });
  }

  function handleExportCsv() {
    const headers = ['Reference', 'Supplier / Request', 'Status', 'Value', 'Needed By'];
    const rows = requests.map((r) => [
      r.reference,
      r.subject,
      STATUS_CONFIG[r.status]?.label || r.status,
      formatMoney(r.value),
      r.neededBy,
    ]);
    const csv = [headers, ...rows]
      .map((line) => line.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `procurement-${activeTab}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const requestColumns = [
    {
      key: 'reference',
      label: 'Reference',
      render: (row) => (
        <div className="flex items-center gap-3.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-900 font-mono text-xs font-bold text-teal-400">
            {row.docType}
          </span>
          <span className="font-semibold text-slate-900 tabular-nums">{row.reference}</span>
        </div>
      ),
    },
    {
      key: 'subject',
      label: 'Supplier / Request',
      render: (row) => (
        <Badge tone="neutral" dot>
          {row.subject}
        </Badge>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (row) => {
        const cfg = STATUS_CONFIG[row.status] || STATUS_CONFIG.draft;
        return (
          <Badge tone={cfg.tone} dot>
            {cfg.label}
          </Badge>
        );
      },
    },
    {
      key: 'value',
      label: 'Value',
      render: (row) => (
        <span className="font-semibold text-slate-900 tabular-nums">{formatMoney(row.value)}</span>
      ),
    },
    {
      key: 'neededBy',
      label: 'Needed by',
      render: (row) => <span className="text-slate-600 tabular-nums">{row.neededBy}</span>,
    },
    {
      key: 'actions',
      label: '',
      align: 'right',
      render: (row) =>
        ['awaiting_approval', 'draft'].includes(row.status) ? (
          <ActionMenu
            ariaLabel={`Actions for ${row.reference}`}
            items={[
              {
                label: 'Approve request',
                tone: 'success',
                onClick: () =>
                  openConfirmation(row, 'approve', `Approve ${row.reference}`, row.value),
              },
              {
                label: 'Reject request',
                tone: 'danger',
                onClick: () =>
                  openConfirmation(row, 'reject', `Reject ${row.reference}`, row.value),
              },
            ]}
          />
        ) : row.status === 'approved' && !row.isConverted ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => openCreatePoModal(row)}
          >
            Create PO
          </Button>
        ) : (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 capitalize">
            {STATUS_CONFIG[row.status]?.label || row.status}
          </span>
        ),
    },
  ];

  const orderColumns = [
    {
      key: 'reference',
      label: 'PO Reference',
      render: (row) => (
        <div className="flex items-center gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 font-mono text-xs font-bold text-slate-800">
            PO
          </span>
          <div>
            <div className="font-semibold text-slate-900 tabular-nums">{row.reference}</div>
            <div className="text-xs text-slate-500">{row.costCode}</div>
          </div>
        </div>
      ),
    },
    {
      key: 'supplier',
      label: 'Supplier',
      render: (row) => <span className="font-medium text-slate-800">{row.supplier}</span>,
    },
    {
      key: 'qty',
      label: 'Ordered / Received',
      render: (row) => (
        <span className="text-xs text-slate-700 tabular-nums">
          {formatQuantity(row.receivedQty, row.unit)} / {formatQuantity(row.orderedQty, row.unit)}
        </span>
      ),
    },
    {
      key: 'value',
      label: 'PO Value',
      render: (row) => (
        <span className="font-semibold text-slate-900 tabular-nums">{formatMoney(row.value)}</span>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (row) => {
        const cfg = STATUS_CONFIG[row.status] || STATUS_CONFIG.approved;
        return (
          <Badge tone={cfg.tone} dot>
            {cfg.label}
          </Badge>
        );
      },
    },
    {
      key: 'action',
      label: '',
      align: 'right',
      render: (row) =>
        row.status === 'received' || row.status === 'closed' ? (
          row.uninvoicedAcceptedQty > 0 ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => openLogInvoiceModal(row)}
            >
              Log invoice
            </Button>
          ) : (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Complete
            </span>
          )
        ) : row.status === 'pending' || row.status === 'draft' ? (
          <ActionMenu
            ariaLabel={`Actions for ${row.reference}`}
            items={[
              {
                label: 'Approve PO (Commit budget)',
                tone: 'success',
                onClick: () =>
                  openConfirmation(row, 'approve', `Approve PO ${row.reference}`, row.value),
              },
              {
                label: 'Reject PO',
                tone: 'danger',
                onClick: () =>
                  openConfirmation(row, 'reject', `Reject PO ${row.reference}`, row.value),
              },
            ]}
          />
        ) : ['approved', 'sent', 'part_received'].includes(row.status) ? (
          <ActionMenu
            ariaLabel={`Actions for ${row.reference}`}
            items={[
              {
                label:
                  row.remainingQty > 0
                    ? `Log receipt (${formatQuantity(row.remainingQty, row.unit)} left)`
                    : 'Log receipt',
                tone: 'success',
                onClick: () =>
                  openConfirmation(
                    row,
                    'record_receipt',
                    `Confirm receipt for ${row.reference}`,
                    row.value
                  ),
              },
              {
                label: 'Log invoice (3-way match)',
                hidden: row.receivedQty <= 0 || row.uninvoicedAcceptedQty <= 0,
                onClick: () => openLogInvoiceModal(row),
              },
            ]}
          />
        ) : (
          <span className="text-xs font-medium text-slate-500 capitalize">
            {STATUS_CONFIG[row.status]?.label || row.status}
          </span>
        ),
    },
  ];

  const approvalColumns = [
    {
      key: 'reference',
      label: 'Item',
      render: (row) => (
        <div>
          <div className="font-semibold text-slate-900">
            {row.reference} · {row.title}
          </div>
          <div className="text-xs text-slate-500">
            {row.kind} · {row.costCode} · Requested by {row.requester}
          </div>
        </div>
      ),
    },
    {
      key: 'amount',
      label: 'Commitment',
      render: (row) => (
        <span className="font-semibold text-slate-900 tabular-nums">{formatMoney(row.amount)}</span>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (row) => {
        const cfg = STATUS_CONFIG[row.status] || STATUS_CONFIG.pending;
        return (
          <Badge tone={cfg.tone} dot>
            {cfg.label}
          </Badge>
        );
      },
    },
    {
      key: 'actions',
      label: '',
      align: 'right',
      render: (row) =>
        row.status === 'pending' ? (
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                openConfirmation(row, 'reject', `Reject ${row.reference}`, row.amount)
              }
            >
              Reject
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() =>
                openConfirmation(row, 'approve', `Approve ${row.reference}`, row.amount)
              }
            >
              Approve
            </Button>
          </div>
        ) : (
          <span className="text-xs text-slate-500 capitalize">{row.status}</span>
        ),
    },
  ];

  const receiptColumns = [
    {
      key: 'grn',
      label: 'GRN Docket',
      render: (row) => (
        <div>
          <div className="font-semibold text-slate-900 tabular-nums">{row.grnNumber}</div>
          <div className="text-xs text-slate-500">PO: {row.poReference}</div>
        </div>
      ),
    },
    {
      key: 'material',
      label: 'Material & Supplier',
      render: (row) => (
        <div>
          <div className="font-medium text-slate-900">{row.material}</div>
          <div className="text-xs text-slate-500">{row.supplier}</div>
        </div>
      ),
    },
    {
      key: 'qty',
      label: 'Received Qty',
      align: 'right',
      render: (row) => (
        <span className="font-semibold text-slate-900 tabular-nums">
          {formatQuantity(row.receivedQty, row.unit)}
        </span>
      ),
    },
    {
      key: 'receivedAt',
      label: 'Logged',
      render: (row) => (
        <span className="text-xs text-slate-500 tabular-nums">
          {row.receivedAt} ({row.receivedBy})
        </span>
      ),
    },
  ];

  const invoiceColumns = [
    {
      key: 'invoice',
      label: 'Invoice',
      render: (row) => (
        <div>
          <div className="font-semibold text-slate-900 tabular-nums">{row.invoiceNumber}</div>
          <div className="text-xs text-slate-500">
            {row.poReference} · {row.supplier}
          </div>
        </div>
      ),
    },
    {
      key: 'billed',
      label: 'Billed Amount',
      align: 'right',
      render: (row) => (
        <span className="font-semibold text-slate-900 tabular-nums">
          {formatMoney(row.billedAmount)}
        </span>
      ),
    },
    {
      key: 'variance',
      label: 'Variance vs PO',
      align: 'right',
      render: (row) => (
        <span
          className={`font-semibold tabular-nums ${
            row.varianceAmount > 0 ? 'text-rose-600' : 'text-emerald-700'
          }`}
        >
          {formatMoney(row.varianceAmount)}
        </span>
      ),
    },
    {
      key: 'matchStatus',
      label: '3-Way Match',
      render: (row) => {
        const cfg = STATUS_CONFIG[row.matchStatus] || STATUS_CONFIG.matched;
        return (
          <Badge tone={cfg.tone} dot>
            {cfg.label}
          </Badge>
        );
      },
    },
    {
      key: 'resolve',
      label: '',
      align: 'right',
      render: (row) =>
        row.matchStatus !== 'matched' ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              openConfirmation(
                row,
                'resolve_match',
                `Resolve 3-way match for ${row.invoiceNumber}`,
                row.billedAmount
              )
            }
          >
            Resolve match
          </Button>
        ) : (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Cleared
          </span>
        ),
    },
  ];

  const activeConfig = (() => {
    if (activeTab === 'orders') return { columns: orderColumns, rows: orders };
    if (activeTab === 'approvals') return { columns: approvalColumns, rows: approvals };
    if (activeTab === 'receipts') return { columns: receiptColumns, rows: receipts };
    if (activeTab === 'invoices') return { columns: invoiceColumns, rows: invoices };
    return { columns: requestColumns, rows: requests };
  })();

  const effectiveLoading = previewState === 'loading' || (previewState === 'list' && isLoading);
  const effectiveError =
    previewState === 'error' ? SAMPLE_PROCUREMENT_ERROR : previewState === 'list' ? error : null;
  const effectiveRows = previewState === 'empty' ? [] : activeConfig.rows;

  return (
    <div className="mx-auto max-w-[1280px]">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[26px] font-bold tracking-tight text-slate-900">Procurement</h1>
          <p className="mt-1 text-sm text-slate-500">
            Move requests through approval, purchasing, receipt, and invoice matching.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-col">
            <span className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Preview State
            </span>
            <div className="relative">
              <select
                aria-label="Preview state"
                value={previewState}
                onChange={(e) => setPreviewState(e.target.value)}
                className="h-10 min-w-[124px] appearance-none rounded-xl border border-[#CBD5E1] bg-white pl-3.5 pr-9 text-sm font-medium text-slate-700 shadow-2xs focus:border-teal-700 focus:outline-none cursor-pointer"
              >
                <option value="list">List</option>
                <option value="loading">Loading</option>
                <option value="empty">Empty</option>
                <option value="error">Error</option>
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            </div>
          </div>

          <Button
            variant="secondary"
            className="mt-4 sm:mt-0 min-h-[48px] sm:min-h-[40px]"
            onClick={() => openCreatePoModal(null)}
          >
            <Plus className="h-4 w-4" />
            Create PO
          </Button>

          <Button
            variant="primary"
            className="mt-4 sm:mt-0 min-h-[48px] sm:min-h-[40px]"
            onClick={() => {
              setFormError('');
              setCreateOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Create request
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="mt-6 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#E2E8F0]  bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Source-to-Pay Pipeline
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {formatMoney(kpis.openCommitments)}
          </div>
        </div>
        <div className="rounded-2xl border border-[#E2E8F0]  bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Awaiting Approval
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {kpis.awaitingCount}
          </div>
        </div>
        <div className="rounded-2xl border border-[#E2E8F0]  bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Part Received POs
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {kpis.partReceivedCount}
          </div>
        </div>
        <div className="rounded-2xl border border-[#E2E8F0]  bg-white px-5 py-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            3-Way Match Variance
          </div>
          <div className="mt-1.5 text-xl font-bold text-rose-600 tabular-nums">
            {formatMoney(kpis.varianceExposure)}
          </div>
        </div>
      </div>

      {/* Main Card */}
      <div className="mt-5 overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-2xs">
        <div className="flex items-center gap-6 overflow-x-auto border-b border-slate-100 px-6">
          {PROCUREMENT_TABS.map((tab) => {
            const isActive = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => updateParam('tab', tab.key)}
                className={`relative flex min-h-[48px] shrink-0 items-center gap-2 border-b-2 py-3.5 text-sm transition-colors cursor-pointer ${
                  isActive
                    ? 'border-slate-900 font-semibold text-slate-900'
                    : 'border-transparent font-medium text-slate-500 hover:text-slate-800'
                }`}
              >
                <span>{tab.label}</span>
                {tab.key === 'requests' && (
                  <span className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-900 tabular-nums">
                    {data?.requestsTotal ?? requests.length}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-3 border-b border-slate-100 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="w-full sm:max-w-xs">
            <Input
              icon={Search}
              placeholder="Search source to pay..."
              value={searchQuery}
              onChange={(e) => updateParam('q', e.target.value)}
              aria-label="Search source to pay"
            />
          </div>

          <div className="flex items-center gap-2.5">
            <Button
              variant="secondary"
              className="min-h-[44px] sm:min-h-[40px]"
              onClick={() => setShowFilters((v) => !v)}
            >
              <SlidersHorizontal className="h-4 w-4 text-slate-500" />
              Filters
            </Button>
            <Button
              variant="secondary"
              size="icon"
              aria-label="Export procurement CSV"
              className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px]"
              onClick={handleExportCsv}
            >
              <Upload className="h-4 w-4 text-slate-500" />
            </Button>
          </div>
        </div>

        {showFilters && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-[#F8FAFC] px-6 py-3">
            <span className="text-xs font-medium text-slate-500">Workflow status:</span>
            {(FILTER_OPTIONS_BY_TAB[activeTab] || FILTER_OPTIONS_BY_TAB.requests).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => updateParam('status', opt.key)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  statusFilter === opt.key
                    ? 'bg-slate-900 text-white'
                    : 'bg-white text-slate-600 border border-[#CBD5E1] hover:bg-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        <Table
          columns={activeConfig.columns}
          data={effectiveRows}
          isLoading={effectiveLoading}
          error={effectiveError}
          onRetry={() => {
            setPreviewState('list');
            refetch();
          }}
          emptyTitle="No procurement records match your filters"
          emptyDescription="Adjust your search query or create a new purchase request to initiate sourcing."
          emptyAction={
            <Button
              variant="primary"
              onClick={() => {
                setPreviewState('list');
                updateParam('q', '');
                updateParam('status', 'all');
              }}
            >
              Reset procurement view
            </Button>
          }
          renderMobileCard={(row) => {
            const label = row.reference || row.grnNumber || row.invoiceNumber;
            const amount = row.value ?? row.amount ?? row.billedAmount;
            const cfg = STATUS_CONFIG[row.status || row.matchStatus] || STATUS_CONFIG.draft;
            return (
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-slate-900 tabular-nums">{label}</div>
                    <div className="text-xs text-slate-500">
                      {row.subject || row.supplier || row.title || row.material}
                    </div>
                  </div>
                  <Badge tone={cfg.tone} dot>
                    {cfg.label}
                  </Badge>
                </div>

                {amount !== undefined && (
                  <div className="flex items-center justify-between rounded-xl bg-[#F8FAFC] px-3 py-2.5 text-xs">
                    <span className="text-slate-500">Financial Value</span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {formatMoney(amount)}
                    </span>
                  </div>
                )}

                {activeTab === 'approvals' && row.status === 'pending' && (
                  <div className="flex gap-2">
                    <Button
                      variant="secondary"
                      className="flex-1 min-h-[48px]"
                      onClick={() =>
                        openConfirmation(row, 'reject', `Reject ${row.reference}`, row.amount)
                      }
                    >
                      Reject
                    </Button>
                    <Button
                      variant="primary"
                      className="flex-1 min-h-[48px]"
                      onClick={() =>
                        openConfirmation(row, 'approve', `Approve ${row.reference}`, row.amount)
                      }
                    >
                      Approve
                    </Button>
                  </div>
                )}

                {activeTab === 'requests' && ['awaiting_approval', 'draft'].includes(row.status) && (
                  <Button
                    variant="secondary"
                    className="w-full min-h-[48px]"
                    onClick={() =>
                      openConfirmation(row, 'approve', `Approve ${row.reference}`, row.value)
                    }
                  >
                    Review &amp; Confirm Approval
                  </Button>
                )}

                {activeTab === 'requests' && row.status === 'approved' && !row.isConverted && (
                  <Button
                    variant="primary"
                    className="w-full min-h-[48px]"
                    onClick={() => openCreatePoModal(row)}
                  >
                    Create PO (Commit Budget)
                  </Button>
                )}

                {activeTab === 'orders' && (row.status === 'pending' || row.status === 'draft') && (
                  <Button
                    variant="primary"
                    className="w-full min-h-[48px]"
                    onClick={() =>
                      openConfirmation(row, 'approve', `Approve PO ${row.reference}`, row.value)
                    }
                  >
                    Approve PO (Commit Budget)
                  </Button>
                )}

                {activeTab === 'orders' &&
                  ['approved', 'sent', 'part_received'].includes(row.status) && (
                    <Button
                      variant="secondary"
                      className="w-full min-h-[48px]"
                      onClick={() =>
                        openConfirmation(
                          row,
                          'record_receipt',
                          `Confirm receipt for ${row.reference}`,
                          row.value
                        )
                      }
                    >
                      Log receipt
                    </Button>
                  )}

                {activeTab === 'orders' &&
                  ['part_received', 'received', 'closed'].includes(row.status) &&
                  row.uninvoicedAcceptedQty > 0 && (
                    <Button
                      variant="secondary"
                      className="w-full min-h-[48px]"
                      onClick={() => openLogInvoiceModal(row)}
                    >
                      Log invoice
                    </Button>
                  )}

                {activeTab === 'invoices' && row.matchStatus !== 'matched' && (
                  <Button
                    variant="secondary"
                    className="w-full min-h-[48px]"
                    onClick={() =>
                      openConfirmation(
                        row,
                        'resolve_match',
                        `Resolve 3-way match for ${row.invoiceNumber}`,
                        row.billedAmount
                      )
                    }
                  >
                    Resolve match
                  </Button>
                )}
              </div>
            );
          }}
        />
      </div>

      {/* Create Purchase Request Modal */}
      <Modal
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create purchase request"
        subtitle="Submit a material or subcontract package for BOQ-linked approval."
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="create-pr-form"
              variant="primary"
              loading={createRequest.isPending}
            >
              Confirm &amp; submit request
            </Button>
          </>
        }
      >
        <form id="create-pr-form" onSubmit={handleCreateSubmit} className="space-y-4">
          {formError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {formError}
            </div>
          )}
          <Input
            label="Package / Supplier description"
            required
            placeholder="e.g. Post-tensioned slab tendons - Level 4"
            value={newRequest.subject}
            onChange={(e) => setNewRequest((p) => ({ ...p, subject: e.target.value }))}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {budgetLines.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="pr-cost-code" className="text-xs font-medium text-slate-700">
                  Cost code
                </label>
                <select
                  id="pr-cost-code"
                  value={newRequest.costCode}
                  onChange={(e) => setNewRequest((p) => ({ ...p, costCode: e.target.value }))}
                  className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                >
                  {budgetLines.map((bl) => (
                    <option key={bl.id} value={`${bl.code} ${bl.description}`.trim()}>
                      {bl.code} · {bl.description}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <Input
                label="Cost code"
                required
                value={newRequest.costCode}
                onChange={(e) => setNewRequest((p) => ({ ...p, costCode: e.target.value }))}
              />
            )}
            <Input
              label="Needed by"
              type="date"
              value={newRequest.neededBy}
              onChange={(e) => setNewRequest((p) => ({ ...p, neededBy: e.target.value }))}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Input
              label="Quantity"
              type="number"
              step="0.001"
              min="0"
              required
              placeholder="24.000"
              inputClassName="tabular-nums"
              value={newRequest.quantity}
              onChange={(e) => setNewRequest((p) => ({ ...p, quantity: e.target.value }))}
            />
            <Input
              label="Unit"
              value={newRequest.unit}
              onChange={(e) => setNewRequest((p) => ({ ...p, unit: e.target.value }))}
            />
            <Input
              label="Estimated value (DZD)"
              type="number"
              step="0.01"
              min="0"
              required
              placeholder="48500.00"
              inputClassName="tabular-nums"
              value={newRequest.value}
              onChange={(e) => setNewRequest((p) => ({ ...p, value: e.target.value }))}
            />
          </div>
        </form>
      </Modal>

      {/* Create Purchase Order Modal */}
      <Modal
        isOpen={poModalOpen}
        onClose={() => setPoModalOpen(false)}
        title="Create purchase order (BC)"
        subtitle="Issue a commercial PO linked to a DQE budget line to commit funds."
        footer={
          <>
            <Button variant="secondary" onClick={() => setPoModalOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="create-po-form"
              variant="primary"
              loading={createPo.isPending}
            >
              {newPo.approveImmediately ? 'Create & commit budget' : 'Submit PO for approval'}
            </Button>
          </>
        }
      >
        <form id="create-po-form" onSubmit={handleCreatePoSubmit} className="space-y-4">
          {poError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {poError}
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="PO Reference"
              required
              value={newPo.poNumber}
              onChange={(e) => setNewPo((p) => ({ ...p, poNumber: e.target.value }))}
            />
            <Input
              label="Promised date"
              type="date"
              value={newPo.promisedDate}
              onChange={(e) => setNewPo((p) => ({ ...p, promisedDate: e.target.value }))}
            />
          </div>
          <Input
            label="Material / Package"
            required
            placeholder="e.g. Rond à Béton HA12"
            value={newPo.materialName}
            onChange={(e) =>
              setNewPo((p) => ({ ...p, materialId: '', materialName: e.target.value }))
            }
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="po-supplier" className="text-xs font-medium text-slate-700">
                Supplier
              </label>
              <select
                id="po-supplier"
                value={newPo.supplierId}
                onChange={(e) => setNewPo((p) => ({ ...p, supplierId: e.target.value }))}
                className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                <option value="">-- New / Custom supplier --</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.status})
                  </option>
                ))}
              </select>
            </div>
            {!newPo.supplierId ? (
              <Input
                label="New supplier name"
                required
                placeholder="e.g. Tosyali Algérie"
                value={newPo.supplierName}
                onChange={(e) => setNewPo((p) => ({ ...p, supplierName: e.target.value }))}
              />
            ) : (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="po-budget-line" className="text-xs font-medium text-slate-700">
                  Budget line (DQE)
                </label>
                <select
                  id="po-budget-line"
                  value={newPo.budgetLineId}
                  onChange={(e) => setNewPo((p) => ({ ...p, budgetLineId: e.target.value }))}
                  className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                >
                  {budgetLines.length === 0 ? (
                    <option value="">Auto-create budget line</option>
                  ) : (
                    budgetLines.map((bl) => (
                      <option key={bl.id} value={bl.id}>
                        {bl.code} · {bl.description} (Avail: {formatMoney(bl.available)})
                      </option>
                    ))
                  )}
                </select>
              </div>
            )}
          </div>
          {!newPo.supplierId && budgetLines.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="po-budget-line-alt" className="text-xs font-medium text-slate-700">
                Budget line (DQE)
              </label>
              <select
                id="po-budget-line-alt"
                value={newPo.budgetLineId}
                onChange={(e) => setNewPo((p) => ({ ...p, budgetLineId: e.target.value }))}
                className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                {budgetLines.map((bl) => (
                  <option key={bl.id} value={bl.id}>
                    {bl.code} · {bl.description} (Avail: {formatMoney(bl.available)})
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Input
              label="Quantity"
              type="number"
              step="0.001"
              min="0"
              required
              inputClassName="tabular-nums"
              value={newPo.quantity}
              onChange={(e) => setNewPo((p) => ({ ...p, quantity: e.target.value }))}
            />
            <Input
              label="Unit"
              value={newPo.unit}
              onChange={(e) => setNewPo((p) => ({ ...p, unit: e.target.value }))}
            />
            <Input
              label="Unit price (DZD)"
              type="number"
              step="0.01"
              min="0"
              required
              inputClassName="tabular-nums"
              value={newPo.unitPrice}
              onChange={(e) => setNewPo((p) => ({ ...p, unitPrice: e.target.value }))}
            />
          </div>
          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
            <span className="text-slate-600">Total PO Commitment</span>
            <span className="font-bold text-slate-900 tabular-nums">
              {formatMoney(Number(newPo.quantity || 0) * Number(newPo.unitPrice || 0))}
            </span>
          </div>
          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={newPo.approveImmediately}
              onChange={(e) =>
                setNewPo((p) => ({ ...p, approveImmediately: e.target.checked }))
              }
              className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            Approve &amp; commit budget immediately
          </label>
        </form>
      </Modal>

      {/* Log Invoice Modal */}
      <Modal
        isOpen={Boolean(invoiceModalTarget)}
        onClose={() => setInvoiceModalTarget(null)}
        title={`Log supplier invoice · ${invoiceModalTarget?.reference || ''}`}
        subtitle="Creates invoice and runs 3-way match (PO + Receipt + Invoice) to post actual spend."
        footer={
          <>
            <Button variant="secondary" onClick={() => setInvoiceModalTarget(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="create-invoice-form"
              variant="primary"
              loading={createInvoice.isPending}
            >
              Submit &amp; 3-way match
            </Button>
          </>
        }
      >
        {invoiceModalTarget && (
          <form id="create-invoice-form" onSubmit={handleCreateInvoiceSubmit} className="space-y-4">
            {invoiceError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {invoiceError}
              </div>
            )}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-500">Supplier</span>
                <span className="font-semibold text-slate-900">{invoiceModalTarget.supplier}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Accepted / Uninvoiced Qty</span>
                <span className="font-semibold text-slate-900 tabular-nums">
                  {formatQuantity(invoiceModalTarget.receivedQty, invoiceModalTarget.unit)} /{' '}
                  {formatQuantity(invoiceModalTarget.uninvoicedAcceptedQty, invoiceModalTarget.unit)}
                </span>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input
                label="Invoice number"
                required
                value={newInvoice.invoiceNo}
                onChange={(e) => setNewInvoice((p) => ({ ...p, invoiceNo: e.target.value }))}
              />
              <Input
                label="Invoice date"
                type="date"
                value={newInvoice.date}
                onChange={(e) => setNewInvoice((p) => ({ ...p, date: e.target.value }))}
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input
                label={`Billed quantity (${invoiceModalTarget.unit})`}
                type="number"
                step="0.001"
                min="0"
                required
                inputClassName="tabular-nums"
                value={newInvoice.quantity}
                onChange={(e) => setNewInvoice((p) => ({ ...p, quantity: e.target.value }))}
              />
              <Input
                label="Billed unit price (DZD)"
                type="number"
                step="0.01"
                min="0"
                required
                inputClassName="tabular-nums"
                value={newInvoice.unitPrice}
                onChange={(e) => setNewInvoice((p) => ({ ...p, unitPrice: e.target.value }))}
              />
            </div>
            <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
              <span className="text-slate-600">Total Billed Amount</span>
              <span className="font-bold text-slate-900 tabular-nums">
                {formatMoney(Number(newInvoice.quantity || 0) * Number(newInvoice.unitPrice || 0))}
              </span>
            </div>
          </form>
        )}
      </Modal>

      {/* Human-Confirmed Financial Action Modal */}
      <Modal
        isOpen={Boolean(confirmTarget)}
        onClose={() => setConfirmTarget(null)}
        title={confirmTarget?.title || 'Confirm financial action'}
        subtitle="Human confirmation is required before committing or matching procurement funds."
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmTarget(null)}>
              Cancel
            </Button>
            <Button
              variant={confirmTarget?.actionType === 'reject' ? 'danger' : 'primary'}
              loading={confirmAction.isPending}
              onClick={handleConfirmSubmit}
            >
              Confirm action
            </Button>
          </>
        }
      >
        {confirmTarget && (
          <div className="space-y-4">
            {confirmError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {confirmError}
              </div>
            )}
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-500">Reference</span>
                <span className="font-semibold text-slate-900 tabular-nums">
                  {confirmTarget.row.reference || confirmTarget.row.invoiceNumber}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Financial Amount</span>
                <span className="font-bold text-slate-900 tabular-nums">
                  {formatMoney(confirmTarget.amount || 0)}
                </span>
              </div>
            </div>

            <Input
              label="Approval / Match audit note"
              placeholder="Enter commercial sign-off or variance note..."
              value={confirmNotes}
              onChange={(e) => setConfirmNotes(e.target.value)}
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
