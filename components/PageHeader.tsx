export function PageHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="mb-8">
      <h1 className="text-4xl font-bold tracking-tight text-slate-950">{title}</h1>
      <p className="mt-3 text-slate-500">{subtitle}</p>
    </div>
  );
}
