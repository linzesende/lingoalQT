import { type ReactNode } from "react";

interface Props {
  title: string;
  description?: string;
  icon?: ReactNode;
  actions?: ReactNode;
}

export default function PageHeader({ title, description, icon, actions }: Props) {
  return (
    <div className="flex items-start justify-between px-8 pt-8 pb-4">
      <div className="flex items-center gap-3">
        {icon && <div className="flex items-center justify-center w-10 h-10 rounded-xl bg-primary/10 text-primary">{icon}</div>}
        <div>
          <h2 className="font-display text-xl font-bold text-foreground tracking-tight">{title}</h2>
          {description && <p className="text-sm text-muted-foreground mt-0.5">{description}</p>}
        </div>
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}
