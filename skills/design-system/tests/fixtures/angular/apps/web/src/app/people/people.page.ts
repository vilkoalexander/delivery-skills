import { Component } from '@angular/core';
import { BadgeComponent } from '@ui/badge/badge.component';
import { ButtonComponent } from '@ui/button/button.component';
import { TableComponent } from '@ui/table/table.component';

@Component({
  selector: 'app-people',
  imports: [BadgeComponent, ButtonComponent, TableComponent],
  templateUrl: './people.page.html',
  styleUrl: './people.page.scss',
})
export class PeoplePage {
  add(): void {}
}
