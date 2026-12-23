import { Component } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { XDialogComponent } from './x-dialog.component';

@Component({ selector: 'app-people-list', templateUrl: './people-list.component.html' })
export class PeopleListComponent {
  constructor(private dialog: MatDialog) {}

  add(): void {
    this.dialog.open(XDialogComponent, { width: '400px' });
  }
}
