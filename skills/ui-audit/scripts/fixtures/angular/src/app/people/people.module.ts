import { NgModule } from '@angular/core';
import { RouterModule } from '@angular/router';
import { PeopleListComponent } from './people-list.component';
import { PersonComponent } from './person.component';

@NgModule({
  declarations: [PeopleListComponent, PersonComponent],
  imports: [
    RouterModule.forChild([
      { path: '', component: PeopleListComponent },
      { path: ':id', component: PersonComponent },
    ]),
  ],
})
export class PeopleModule {}
