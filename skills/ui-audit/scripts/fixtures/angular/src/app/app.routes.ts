import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: 'people',
    loadChildren: () => import('./people/people.module').then(m => m.PeopleModule),
  },
  {
    path: 'settings',
    loadComponent: () => import('./settings/settings.component').then(m => m.SettingsComponent),
  },
  {
    path: 'bare',
    loadChildren: () => import('./bare/bare.module').then(m => m.BareModule),
  },
  {
    path: 'dynamic',
    loadChildren: () => loadRoutes(),
  },
  {
    path: 'feat',
    loadChildren: () => import('@feat/feat.routes').then(m => m.FEAT_ROUTES),
  },
];
