#!/usr/bin/env bash
here=$(cd "$(dirname "$0")" && pwd)
source "$here/../../../scripts/test-lib.sh"
scan="$here/scan.sh"

flags()   { sees "$1" "^## $1" "$out"; }
unflags() { misses "no: $1" "^## $1" "$out"; }

mkdir -p "$tmp/app" && cd "$tmp/app"
cat > cart.component.ts <<'TS'
import { Thing } from '../../shared/thing';
@Component({
  selector: 'app-cart',
  templateUrl: './cart.component.html',
  styleUrls: ['./cart.component.scss'],
  standalone: false,
  encapsulation: ViewEncapsulation.None,
})
export class CartComponent {
  @Input() items: any;
  total = input<number>();
  constructor(private http: HttpClient) {
    effect(() => {
      this.count.set(this.items.length);
    });
  }
  async ngOnInit() {
    this.http.get('/a').subscribe(a => {
      this.http.get('/b').subscribe(b => {
        console.log(a, b);
      });
    });
    setTimeout(() => this.cdr.detectChanges());
  }
  ngOnChanges() { this.first = this.items![0]; } // TODO
}
TS
cat > cart.component.html <<'HTML'
<div *ngIf="open" (click)="toggle()" [ngClass]="cls">
  @if (items) { <img src="a.png"> }
  @for (item of items; track $index) { <input [(ngModel)]="item.qty"> }
</div>
HTML
cat > cart.component.scss <<'CSS'
:host ::ng-deep .row { color: #ff0000 !important; }
CSS

out=$(bash "$scan" cart.component.ts)
eq   "exits 0" "$?" 0
sees "names the companion files" '^scanning: cart.component.ts \+ cart.component.html \+ cart.component.scss$' "$out"

echo "# class"
flags "Decorator inputs/outputs"
flags "Constructor parameter injection"
flags "standalone: false or NgModule declarations"
flags "Mixed input generations in one class"
flags "effect\(\)"
flags "Signal written inside an effect"
eq    "the write is located" "$(under 'Signal written inside an effect' | cut -d: -f1)" 14
flags "ngOnChanges"
flags "No OnPush"
flags "detectChanges\(\)/setTimeout"
flags "Manual subscribe with no teardown"
flags "Nested subscribe"
eq    "the inner subscribe is located" "$(under 'Nested subscribe' | cut -d: -f1)" 19
flags "async ngOnInit"
flags "ViewEncapsulation.None"
flags "any / as any"
flags "Non-null assertion"
flags "console.\* left in"
flags "Deep relative import"
flags "TODO/FIXME"

echo "# template"
flags "Structural directives"
sees  "template hits name the file" '^(\./)?cart.component.html:1:' "$(under 'Structural directives')"
flags "ngClass/ngStyle"
flags "Mixed control flow in one template"
flags "track \\\$index"
flags "\(click\) on a div/span"
flags "<img> without alt"
flags "Form control with no label hook"
flags "ngModel"

echo "# styles"
flags "::ng-deep"
flags "!important"
flags "Raw hex colors"

echo "# a tidy component"
cat > tidy.component.ts <<'TS'
@Component({
  selector: 'app-tidy',
  template: '<button (click)="go()">Go</button>',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TidyComponent {
  private readonly http = inject(HttpClient);
  readonly label = input<string>();
}
TS
has "is clean" 0 '^clean — no mechanical smells$' bash "$scan" tidy.component.ts

echo "# teardown anywhere in the file is enough"
cat > sub.component.ts <<'TS'
@Component({ changeDetection: ChangeDetectionStrategy.OnPush })
export class SubComponent {
  load() { this.http.get('/a').pipe(takeUntilDestroyed()).subscribe(); }
}
TS
out=$(bash "$scan" sub.component.ts)
unflags "Manual subscribe with no teardown"

echo "# signals without a type argument, double quotes, a spaced directory"
mkdir -p "my app" && cd "my app" || exit 1
cat > row.component.ts <<'TS'
import { Thing } from "../../shared/thing";
@Component({
  templateUrl: "./row.component.html",
  styleUrl: "./row.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RowComponent {
  @Input() items = [];
  readonly count = input(0);
  readonly picked = output();
}
TS
echo '<p *ngIf="open">a</p>'    > row.component.html
echo '.row { color: #ff0000; }' > row.component.scss
cd .. || exit 1
out=$(bash "$scan" "my app/row.component.ts")
sees  "companions in a spaced directory"       '^scanning: row.component.ts \+ row.component.html \+ row.component.scss$' "$out"
flags "Structural directives"
sees  "the template hit names the file"        '^row.component.html:1:' "$(under 'Structural directives')"
flags "Raw hex colors"
flags "Mixed input generations in one class"
flags "Deep relative import"
cat > plain.component.ts <<'TS'
@Component({ template: '', changeDetection: ChangeDetectionStrategy.OnPush })
export class PlainComponent {
  @Input() label = '';
  save(form) { this.api.input(form); return output(form); }
}
TS
out=$(bash "$scan" plain.component.ts)
unflags "Mixed input generations in one class"

echo "# template: comments skipped, wrapped tags joined"
cat > wrap.component.ts <<'TS'
@Component({ templateUrl: './wrap.component.html', changeDetection: ChangeDetectionStrategy.OnPush })
export class WrapComponent {}
TS
cat > wrap.component.html <<'HTML'
<!-- was <div *ngIf="x"> before the move -->
<img
  src="a.png"
  alt="A">
<input
  aria-label="Qty">
<img src="b.png">
HTML
out=$(bash "$scan" wrap.component.ts)
unflags "Structural directives"
unflags "Form control with no label hook"
flags "<img> without alt"
eq    "only the image without alt, on its own line" "$(under '<img> without alt')" "wrap.component.html:7:<img src=\"b.png\">"

echo "# mode line"
out=$(SCAN_TEXT_ONLY=1 bash "$scan" tidy.component.ts)
sees "text mode says so" '^mode: text — SCAN_TEXT_ONLY is set$' "$out"
out=$(env -u SCAN_TEXT_ONLY AST_GREP=/nonexistent/ast-grep bash "$scan" tidy.component.ts)
sees "a broken ast-grep falls back to text" '^mode: text — ast-grep failed' "$out"
sees "and still scans" '^clean — no mechanical smells$' "$out"

if [ -n "${AST_GREP:-$(command -v ast-grep 2>/dev/null)}" ] && [ -z "${SCAN_TEXT_ONLY:-}" ]; then
  echo "# ast mode: wrapped code and comments"
  cat > ast.component.ts <<'TS'
// TODO: drop @Input() once we move to signals; no console.log here
@Component({ template: '' })
export class AstComponent {
  label = 'take(1) as any';
  constructor(
    private readonly http: HttpClient,
  ) {
    effect(() => {
      if (this.on()) {
        this.count
          .set(1);
      }
    });
  }
  load() {
    this.http
      .get('/a')
      .subscribe((a) => {
        this.http.get('/b').subscribe();
      });
  }
}
TS
  out=$(bash "$scan" ast.component.ts)
  sees  "names the mode" '^mode: ast \(ast-grep ' "$out"
  unflags "Decorator inputs/outputs"
  unflags "console.\* left in"
  unflags "any / as any"
  flags "Constructor parameter injection"
  eq    "the wrapped parameter is located" "$(under 'Constructor parameter injection' | cut -d: -f2)" 6
  flags "Signal written inside an effect"
  eq    "the chained write is located" "$(under 'Signal written inside an effect' | cut -d: -f1)" 10
  flags "Manual subscribe with no teardown"
  flags "Nested subscribe"
  eq    "the inner subscribe is located" "$(under 'Nested subscribe' | cut -d: -f1)" 19
  flags "No OnPush"
  flags "TODO/FIXME"
else
  echo "# skip ast mode: ast-grep not installed"
fi

echo "# input"
has "no argument"  1 '^usage: scan.sh <component.ts>$' bash "$scan"
has "missing file" 1 '^not found: nope.ts$'            bash "$scan" nope.ts

finish
