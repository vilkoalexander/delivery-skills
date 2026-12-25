import { Component, Input, input } from '@angular/core';

@Component({
  selector: 'ui-button',
  templateUrl: './button.component.html',
  styleUrl: './button.component.scss',
})
export class ButtonComponent {
  variant = input<'primary' | 'secondary'>('primary');
  @Input() size: 'sm' | 'md' = 'md';
  disabled = input(false);
}
