type PageHeaderProps = {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
};

export default function PageHeader({ title, subtitle, action }: PageHeaderProps) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
        {subtitle && (
          <p className="mt-1.5 text-sm text-slate-500 max-w-2xl leading-relaxed">{subtitle}</p>
        )}
      </div>
      {action && <div className="min-w-0 max-w-full sm:shrink-0 [&>*]:flex-wrap">{action}</div>}
    </div>
  );
}
