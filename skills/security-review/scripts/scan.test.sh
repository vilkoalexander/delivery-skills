#!/usr/bin/env bash
here=$(cd "$(dirname "$0")" && pwd)
source "$here/../../../scripts/test-lib.sh"
scan="$here/scan.sh"

flags()   { sees "$1" "^## $1" "$out"; }
unflags() { misses "no: $1" "^## $1" "$out"; }

mkdir -p "$tmp/app" && cd "$tmp/app"

echo "# a controller with most of it"
cat > files.controller.ts <<'TS'
@Controller('files')
export class FilesController {
  @Get(':name')
  read(@Param() params, @Res() res) {
    const rows = this.prisma.$queryRawUnsafe(`select * from f where n = '${params.name}'`);
    const other = this.db.query('select * from f where n = ' + params.name);
    exec(`convert ${params.name}`);
    return res.sendFile(path.join(root, params.name));
  }
  @Post('login')
  login(@Body() dto) {
    const claims = jwt.decode(dto.token);
    const resetToken = Math.random().toString(36);
    if (dto.signature === expected) {}
    return this.users.update({ where: { id: dto.id }, data: dto });
  }
  @Post('avatar')
  @UseInterceptors(FileInterceptor('file'))
  upload(@UploadedFile() file) { return file.originalname; }
  @Get('go')
  go(@Query() query, @Res() res) { res.redirect(query.next); }
}
TS
out=$(bash "$scan" files.controller.ts)
eq "exits 0" "$?" 0
flags "SQL built from a string"
sees  "the unsafe raw query is located"   '^5:.*queryRawUnsafe' "$out"
sees  "and the concatenated one"          '^6:.*select \* from f' "$out"
flags "Shell command"
flags "File path from outside input"
flags "Token decoded"
flags "Random that is predictable"
flags "Secret compared with an operator"
flags "Handlers and no guard or public marker in the file"
flags "Request body written as it came"
flags "Request or redirect to a URL from outside input"
flags "Sign-in, sign-up or reset route with no rate limit"
flags "Upload"
unflags "HTML written"
unflags "TLS"
unflags "Webhook"

echo "# a controller that does it right"
cat > orders.controller.ts <<'TS'
@Controller('orders')
@UseGuards(JwtAuthGuard)
export class OrdersController {
  @Get(':id')
  read(@Param('id') id: string) {
    return this.prisma.$queryRaw`select * from orders where id = ${id}`;
  }
  @Throttle({ default: { limit: 5 } })
  @Post('login')
  login(@Body() dto: LoginDto) {
    if (token == null) return;
    return this.auth.login(dto.email, dto.password);
  }
}
TS
has "is clean" 0 '^clean — no mechanical smells$' bash "$scan" orders.controller.ts

echo "# configuration and transport"
cat > main.ts <<'TS'
app.enableCors({ origin: true, credentials: true });
const agent = new https.Agent({ rejectUnauthorized: false });
app.useGlobalPipes(new ValidationPipe({ whitelist: false }));
res.cookie('sid', id, { httpOnly: false });
const h = createHash('md5').update(password).digest('hex');
const re = new RegExp(query.q);
eval(body.code);
TS
out=$(bash "$scan" main.ts)
flags "CORS open to every origin"
flags "TLS or certificate check turned off"
flags "Security control turned off"
sees  "both controls are listed" '^4:.*httpOnly: false' "$out"
flags "Fast or broken hash or cipher"
flags "Regular expression built from outside input"
flags "Code run from a string"

echo "# a webhook"
cat > stripe.webhook.ts <<'TS'
export async function handle(req) { await orders.markPaid(req.body.id); }
TS
out=$(bash "$scan" stripe.webhook.ts)
flags "Webhook with no signature check in the file"
cat > stripe.webhook.ts <<'TS'
export async function handle(req) { const event = stripe.webhooks.constructEvent(req.rawBody, sig, key); }
TS
out=$(bash "$scan" stripe.webhook.ts)
unflags "Webhook with no signature check"

echo "# a client file"
cat > Profile.tsx <<'TSX'
export function Profile({ bio }) {
  localStorage.setItem('accessToken', token);
  const key = process.env.NEXT_PUBLIC_STRIPE_SECRET;
  return <div dangerouslySetInnerHTML={{ __html: bio }} />;
}
TSX
out=$(bash "$scan" Profile.tsx)
flags "HTML written without escaping"
flags "Secret or token kept where script or another app can read it"
flags "Secret-named value compiled into the client bundle"
unflags "Handlers and no guard"

echo "# Java"
cat > ReportController.java <<'JAVA'
@RestController
public class ReportController {
    @GetMapping("/reports")
    public List<Report> find(@RequestParam String name) {
        return em.createNativeQuery("select * from report where name = '" + name + "'").getResultList();
    }
    @PermitAll
    @PostMapping("/import")
    public void load(InputStream in) throws Exception {
        Object o = new ObjectInputStream(in).readObject();
        MessageDigest md = MessageDigest.getInstance("MD5");
        e.printStackTrace();
    }
}
JAVA
out=$(bash "$scan" ReportController.java)
flags "SQL built from a string"
flags "Open to everyone"
flags "Deserialization of data that can come from outside"
flags "Fast or broken hash or cipher"
flags "Error detail sent to the caller"
unflags "Handlers and no guard"

echo "# project settings"
cat > hooks.controller.ts <<'TS'
@Controller() export class C { @Get() a(@Body() dto) { return fs.readFile(upload.name); } }
TS
out=$(bash "$scan" hooks.controller.ts)
unflags "File path from outside input"
flags   "Handlers and no guard"
out=$(INPUT=upload GUARD= bash "$scan" hooks.controller.ts)
flags   "File path from outside input"
unflags "Handlers and no guard"

echo "# INPUT reaches the write and privilege checks"
cat > form.service.ts <<'TS'
await prisma.user.update({ where: { id }, data: form });
const next = { role: form.role, ownerId: ctx.user };
TS
out=$(bash "$scan" form.service.ts)
unflags "Request body written as it came"
sees    "ctx is outside input by default"    'ownerId: ctx' "$(under 'Privilege field set from a variable')"
out=$(INPUT=form bash "$scan" form.service.ts)
flags   "Request body written as it came"
sees    "a project input name sets a privilege field" 'role: form' "$(under 'Privilege field set from a variable')"

echo "# error detail"
cat > reply.ts <<'TS'
res.json(response);
res.status(200).send(state);
reply.send(err);
TS
out=$(bash "$scan" reply.ts)
detail=$(under 'Error detail sent to the caller')
sees   "an error object sent"                '^3:' "$detail"
misses "a response object is not an error"   '^1:' "$detail"
misses "a word that ends in e"               '^2:' "$detail"

echo "# mode line"
out=$(SCAN_TEXT_ONLY=1 bash "$scan" reply.ts)
sees "names the file"     '^scanning: reply.ts$' "$out"
sees "text mode says so"  '^mode: text — SCAN_TEXT_ONLY is set$' "$out"
eq   "mode is line 2"     "$(sed -n 2p <<< "$out" | cut -c1-5)" "mode:"
out=$(env -u SCAN_TEXT_ONLY AST_GREP=/nonexistent/ast-grep bash "$scan" orders.controller.ts)
sees "a broken ast-grep falls back to text" '^mode: text — ast-grep failed' "$out"
sees "and still scans" '^clean — no mechanical smells$' "$out"

cat > audit.controller.ts <<'TS'
// TODO: add @UseGuards(JwtAuthGuard) once auth lands
@Controller('audit')
export class AuditController {
  @Get(':name')
  read(@Param() params) {
    const hint = 'never call eval( on input';
    const m = /x/.exec(params.name);
    return this.db.query(
      `select * from audit where n = '${params.name}'`,
    );
  }
  @UseGuards(AdminGuard)
  @Post()
  write() {}
}
TS
cat > AuditRepo.java <<'JAVA'
class AuditRepo {
    List<Row> find(String name) throws Exception {
        Runtime.getRuntime()
            .exec(name);
        return jdbc.query("select * from audit where n = '"
            + name + "'", mapper);
    }
}
JAVA

if [ -n "${AST_GREP:-$(command -v ast-grep 2>/dev/null)}" ] && [ -z "${SCAN_TEXT_ONLY:-}" ]; then
  echo "# ast mode: wrapped code, comments and strings"
  out=$(bash "$scan" audit.controller.ts)
  sees    "names the mode" '^mode: ast \(ast-grep ' "$out"
  flags   "SQL built from a string"
  eq      "the wrapped query is located" "$(under 'SQL built from a string' | cut -d: -f1)" 8
  unflags "Code run from a string"
  unflags "Shell command"
  flags   "Handlers and no guard or public marker in the file"
  eq      "only the unguarded handler, despite the comment" "$(under 'Handlers and no guard')" "5:  read(@Param() params) {"
  out=$(GUARD='@UseGuards' bash "$scan" audit.controller.ts)
  unflags "Handlers and no guard"
  out=$(bash "$scan" AuditRepo.java)
  eq      "the wrapped Java query is located" "$(under 'SQL built from a string' | cut -d: -f1)" 5
  eq      "the wrapped exec is located" "$(under 'Shell command' | cut -d: -f1)" 3
  echo 'fun run() = Runtime.getRuntime().exec("ls")' > Run.kt
  has     "a language with no rules is text" 0 '^mode: text — no ast-grep rules for \.kt$' bash "$scan" Run.kt
  printf '%s\n' 'const id = <string>req.query.id;' 'db.query(`SELECT * FROM t WHERE id = ${req.params.id}`);' > cast.ts
  out=$(bash "$scan" cast.ts)
  eq      "an angle-bracket cast does not hide the next line" "$(under 'SQL built from a string' | cut -d: -f1)" 2
else
  echo "# skip ast mode: ast-grep not installed"
fi

echo "# input"
has "no argument"  1 '^usage: scan.sh <source file>$' bash "$scan"
has "missing file" 1 '^not found: nope.ts$'           bash "$scan" nope.ts

finish
