import type { Status } from '@app/api';

interface BadgeProps {
  className?: string;
  label: string;
  status?: Status;
}

export function Badge({ className, label }: BadgeProps) {
  return <span className={className} style={{ color: '#c00', padding: '2px 6px' }}>{label}</span>;
}
