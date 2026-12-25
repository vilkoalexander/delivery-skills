import { Component, Input } from '@angular/core';
import { ButtonComponent } from '../button/button.component';

@Component({
  selector: 'ui-table',
  imports: [ButtonComponent],
  template: `
    <input type="search" [placeholder]="filterLabel">
    <table><ng-content /></table>
    <ui-button variant="secondary">Next</ui-button>
  `,
})
export class TableComponent {
  @Input() rows: unknown[] = [];
  @Input() filterLabel = '';
}
