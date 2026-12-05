import { AlertCircle, Inbox, RefreshCw } from 'lucide-react';
import Button from './Button';

function ErrorBanner({ error, onRetry }) {
  const errObj = error?.error || error;
  const code = errObj?.code;
  const message = errObj?.message || 'Unable to load records from the server.';
  const fields = errObj?.fields || {};
  const fieldEntries = Object.entries(fields);

  return (
    <div
      role="alert"
      className="m-4 rounded-xl border border-red-200 bg-red-50/90 p-4 text-red-900"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold">Request failed</span>
              {code && (
                <span className="rounded-md bg-red-100 px-2 py-0.5 font-mono text-[11px] font-medium text-red-700">
                  {code}
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-red-700">{message}</p>
            {fieldEntries.length > 0 && (
              <ul className="mt-2 list-disc space-y-0.5 pl-4 text-xs text-red-700">
                {fieldEntries.map(([field, detail]) => (
                  <li key={field}>
                    <span className="font-semibold">{field}:</span> {String(detail)}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        {onRetry && (
          <Button variant="secondary" size="sm" onClick={onRetry} className="min-h-[40px]">
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </Button>
        )}
      </div>
    </div>
  );
}

function SkeletonRows({ columnsCount = 5, rows = 4 }) {
  return (
    <div className="divide-y divide-slate-100">
      {Array.from({ length: rows }).map((_, idx) => (
        <div key={idx} className="flex items-center gap-4 px-6 py-4">
          <div className="h-8 w-8 shrink-0 animate-pulse rounded-lg bg-slate-100" />
          <div className="grid flex-1 grid-cols-2 gap-4 sm:grid-cols-4">
            {Array.from({ length: Math.min(columnsCount, 4) }).map((__, colIdx) => (
              <div
                key={colIdx}
                className="h-4 animate-pulse rounded-md bg-slate-100"
                style={{ width: `${65 + ((idx + colIdx) % 3) * 12}%` }}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export default function Table({
  columns,
  data = [],
  rowKey = (row) => row.id,
  isLoading = false,
  error = null,
  onRetry,
  onRowClick,
  emptyTitle = 'No records found',
  emptyDescription = 'Try adjusting your search query or active filters.',
  emptyAction,
  renderMobileCard,
}) {
  if (error) {
    return <ErrorBanner error={error} onRetry={onRetry} />;
  }

  if (isLoading) {
    return <SkeletonRows columnsCount={columns.length} rows={4} />;
  }

  if (!data || data.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
          <Inbox className="h-6 w-6" />
        </div>
        <h3 className="mt-3 text-sm font-semibold text-slate-900">{emptyTitle}</h3>
        <p className="mt-1 max-w-sm text-xs text-slate-500">{emptyDescription}</p>
        {emptyAction && <div className="mt-4">{emptyAction}</div>}
      </div>
    );
  }

  return (
    <>
      {/* Desktop Table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-slate-100 bg-slate-50/80">
              {columns.map((col) => (
                <th
                  key={col.key}
                  className={`px-6 py-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400 ${
                    col.align === 'right' ? 'text-right' : 'text-left'
                  } ${col.headerClassName || ''}`}
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.map((row) => {
              const key = typeof rowKey === 'function' ? rowKey(row) : row[rowKey];
              return (
                <tr
                  key={key}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={`transition-colors hover:bg-slate-50/80 ${
                    onRowClick ? 'cursor-pointer' : ''
                  }`}
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={`px-6 py-4 text-sm text-slate-700 ${
                        col.align === 'right' ? 'text-right' : 'text-left'
                      } ${col.cellClassName || ''}`}
                    >
                      {col.render ? col.render(row) : row[col.key]}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile Stacked Cards (< 768px) */}
      <div className="divide-y divide-slate-100 md:hidden">
        {data.map((row) => {
          const key = typeof rowKey === 'function' ? rowKey(row) : row[rowKey];
          if (renderMobileCard) {
            return (
              <div key={key} className="p-4">
                {renderMobileCard(row)}
              </div>
            );
          }

          return (
            <div
              key={key}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              className="flex min-h-[48px] flex-col gap-2.5 p-4 active:bg-slate-50"
            >
              {columns.map((col) => (
                <div key={col.key} className="flex items-center justify-between gap-3">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    {col.label}
                  </span>
                  <div className="text-right text-sm text-slate-800">
                    {col.render ? col.render(row) : row[col.key]}
                  </div>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </>
  );
}
