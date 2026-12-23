import { Component } from '@angular/core';

@Component({ selector: 'app-dialog-callers', template: '' })
export class DialogCallersComponent {
  openEp(data: unknown): void {
    this.epDialogService.open({ data });
  }

  openUnit(): void {
    this._createUnitDialogService.open();
  }

  openFoo(): void {
    this.dialog.open(
      FooDialogComponent,
      { width: '300px' },
    );
  }

  openBar(): void {
    this.modal.open(BarModalComponent);
  }

  openBaz(): void {
    this.bottomSheet.open(BazSheetComponent);
  }

  openChained(): void {
    this.someDialogService
      .open({ data: 1 });
  }

  openTwo(): void {
    this.aDialog.open(ADialogComponent); this.bDialog.open(BDialogComponent);
  }

  openChainedClass(): void {
    this.dialog
      .open(ChainedDialogComponent, { width: 1 });
  }

  openGeneric(): void {
    this.dialog
      .open<FooDialogComponent, FooData, boolean>(GenericDialogComponent, { data });
  }

  openSameLineGeneric(): void {
    this.dialog.open<A, B>(SameLineGenericComponent);
  }
}
