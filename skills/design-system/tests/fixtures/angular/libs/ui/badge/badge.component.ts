import { Component, Input } from '@angular/core';
import { Status } from '@app/api';

@Component({
  selector: 'ui-badge',
  template: `<span [class]="class">{{ label }}</span>`,
  styles: [`
    span { color: #c00; padding: 2px 6px; }
  `],
})
export class BadgeComponent {
  @Input() class = '';
  @Input() label = '';
  @Input() status?: Status;
}
