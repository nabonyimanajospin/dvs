type PageHeaderProps = {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  /** "h2" where the page already has its main heading, such as inside the admin console. */
  as?: "h1" | "h2";
};

export default function PageHeader({ title, subtitle, action, as: Heading = "h1" }: PageHeaderProps) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <Heading className="text-2xl font-bold tracking-tight text-slate-900">{title}</Heading>
        {subtitle && (
          <p className="mt-1.5 text-sm text-slate-500 max-w-2xl leading-relaxed">{subtitle}</p>
        )}
      </div>
      {action && <div className="min-w-0 max-w-full sm:shrink-0 [&>*]:flex-wrap">{action}</div>}
    </div>
  );
}
