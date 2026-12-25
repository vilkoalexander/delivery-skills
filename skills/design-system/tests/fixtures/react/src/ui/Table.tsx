import type { ReactNode } from 'react';
import { Button } from './Button';

type TableProps = {
  filterLabel: string;
  children: ReactNode;
};

export const Table = ({ filterLabel, children }: TableProps) => (
  <div>
    <input type="search" placeholder={filterLabel} />
    <table>{children}</table>
    <Button variant="secondary">Next</Button>
  </div>
);
