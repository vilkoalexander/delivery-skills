import { createBrowserRouter } from 'react-router-dom';
import { Order } from './Order';

export const router = createBrowserRouter([
  {
    path: '/orders',
    children: [{ path: ':orderId', element: <Order /> }],
  },
]);
