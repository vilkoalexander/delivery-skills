import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: 'people', loadComponent: () => import('./people/people.page').then((m) => m.PeoplePage) },
];
