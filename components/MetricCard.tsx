export function MetricCard({ title, value, note }: { title: string; value: string; note?: string }) {
  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="text-sm font-medium text-slate-500">{title}</div>
      <div className="mt-3 text-4xl font-bold text-slate-950">{value}</div>
      {note && <div className="mt-2 text-sm text-brand-700">{note}</div>}
    </div>
  );
}
