import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Table } from '../ui/Table';
import './people.css';

export function People() {
  return (
    <main>
      <h1>People</h1>
      <Table filterLabel="Filter">
        <tr><td><Badge label="New" /></td></tr>
      </Table>
      <button className="add">Add</button>
      <button>Remove</button>
      <Button variant="primary">Save</Button>
    </main>
  );
}
