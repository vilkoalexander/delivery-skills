#!/usr/bin/env bash
here=$(cd "$(dirname "$0")" && pwd)
source "$here/../../../scripts/test-lib.sh"
layer="$here/layer.mjs"

new_repo app
mkdir -p .delivery-skills

field() {
  printf '%s' "$1" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const v=eval("("+process.argv[1]+")")(JSON.parse(s));console.log(typeof v==="string"?v:JSON.stringify(v))})' "$2"
}

write_verify() {
  cat > .delivery-skills/verify.md <<'MD'
# Verify recipe

## Launch

```bash
npm run dev
```

- Ready when: `GET http://localhost:3000/health` answers 200
- Staging is https://staging.example.test
MD
}

# write_layer JSON: a layer file with prose and one json block
write_layer() {
  {
    echo "# UI audit layer"
    echo
    echo "## Brand"
    echo
    echo "Blue."
    echo
    echo '```json'
    printf '%s\n' "$1"
    echo '```'
  } > .delivery-skills/ui-audit.md
}

valid='{
  "viewports": [1280],
  "i18nKeyPatterns": ["^[A-Z_]+$"],
  "instances": [{"name": "local", "url": "http://localhost:3000", "shared": false}],
  "seed": null,
  "accounts": [{"role": "admin", "instance": "local", "userEnv": "UI_AUDIT_ADMIN_USER", "passwordEnv": "UI_AUDIT_ADMIN_PASSWORD"}],
  "signIn": {"url": "/login", "fill": {"#user": "$USER", "#pass": "$PASSWORD"}, "submit": "button", "ready": "nav"},
  "exceptions": ["footer"],
  "brand": "Blue"
}'

write_verify

echo "# no layer file"
out=$(node "$layer" json 2>&1)
eq "defaults exit 0" "$(node "$layer" json > /dev/null 2>&1; echo $?)" 0
eq "default viewports" "$(field "$out" 'j=>j.viewports')" '[1440,1024,390]'
eq "one default instance" "$(field "$out" 'j=>j.instances.length')" 1
eq "default instance is shared" "$(field "$out" 'j=>j.instances[0].shared')" true
eq "default exceptions empty" "$(field "$out" 'j=>j.exceptions')" '[]'
eq "default instance url from verify.md" "$(field "$out" 'j=>j.instances[0].url')" 'http://localhost:3000'
sees "default i18n key patterns" '\[A-Z0-9_\]' "$out"

echo "# a valid layer"
write_layer "$valid"
has "check is silent" 0 '' node "$layer" check
out=$(node "$layer" json 2>&1)
eq "layer viewports win" "$(field "$out" 'j=>j.viewports')" '[1280]'
eq "layer exceptions kept" "$(field "$out" 'j=>j.exceptions')" '["footer"]'
has "check --env with vars set" 0 '' env UI_AUDIT_ADMIN_USER=u UI_AUDIT_ADMIN_PASSWORD=p node "$layer" check --env

echo "# UI_AUDIT_LAYER"
mkdir -p elsewhere
sed 's/1280/800/' .delivery-skills/ui-audit.md > elsewhere/layer.md
rm .delivery-skills/ui-audit.md
out=$(UI_AUDIT_LAYER="$PWD/elsewhere/layer.md" node "$layer" json 2>&1)
eq "path override read" "$(field "$out" 'j=>j.viewports')" '[800]'

echo "# bad layers"
write_layer "$valid"
printf '\n```json\n{}\n```\n' >> .delivery-skills/ui-audit.md
has "two json blocks" 2 'one json block' node "$layer" check

write_layer "${valid//passwordEnv/password}"
has "a password in the file" 2 'credentials go in env vars' node "$layer" check

write_layer "${valid//\"instance\": \"local\"/\"instance\": \"nowhere\"}"
has "an unknown instance" 2 'unknown instance' node "$layer" check

write_layer "${valid//\"\^\[A-Z_\]+\$\"/\"([unclosed\"}"
has "a bad regex names the pattern" 2 '\(\[unclosed' node "$layer" check

echo "# ignoreHosts and safe roles"
write_layer "$valid"
eq "ignoreHosts defaults to empty" "$(field "$(node "$layer" json 2>&1)" 'j=>j.ignoreHosts')" '[]'
write_layer "${valid//\"exceptions\": \[\"footer\"\],/\"exceptions\": [\"footer\"], \"ignoreHosts\": [\"analytics.example.test\"],}"
has "ignoreHosts accepted" 0 '' node "$layer" check
eq "ignoreHosts in json" "$(field "$(node "$layer" json 2>&1)" 'j=>j.ignoreHosts')" '["analytics.example.test"]'
write_layer "${valid//\"role\": \"admin\"/\"role\": \"../x\"}"
has "account role with a path" 2 '\.\./x' node "$layer" check
write_layer "${valid//\"role\": \"admin\"/\"role\": \"a b\"}"
has "account role with a space" 2 'a b' node "$layer" check
write_layer "$valid"

echo "# env vars"
write_layer "$valid"
has "check without --env ignores unset vars" 0 '' env -u UI_AUDIT_ADMIN_PASSWORD node "$layer" check
has "an unset password var" 2 'UI_AUDIT_ADMIN_PASSWORD is not set' env -u UI_AUDIT_ADMIN_PASSWORD UI_AUDIT_ADMIN_USER=u node "$layer" check --env

echo "# no instance url"
rm -f .delivery-skills/ui-audit.md
printf '# Verify recipe\n\n## Launch\n\nnpm run dev\n' > .delivery-skills/verify.md
has "no url in verify.md" 2 'no instance url' node "$layer" check
write_verify

echo "# malformed layers"
write_layer "$valid"
node -e 'const fs=require("fs");const p=".delivery-skills/ui-audit.md";const t=fs.readFileSync(p,"utf8");const m=t.match(/```json\n([\s\S]*?)```/);const j=JSON.parse(m[1]);j.accounts="x";fs.writeFileSync(p,t.replace(m[1],JSON.stringify(j)+"\n"))'
has "accounts that is not an array" 2 '.' env UI_AUDIT_ADMIN_USER=u UI_AUDIT_ADMIN_PASSWORD=p node "$layer" check --env
lacks "accounts error has no stack trace" 'TypeError' env UI_AUDIT_ADMIN_USER=u node "$layer" check --env

write_layer '{"signIn": {"url": "/l"}}'
out=$(node "$layer" json 2>&1)
eq "signIn url kept" "$(field "$out" 'j=>j.signIn.url')" '/l'
eq "signIn fill defaults to empty" "$(field "$out" 'j=>j.signIn.fill')" '{}'
eq "signIn submit defaults to null" "$(field "$out" 'j=>j.signIn.submit')" 'null'
eq "signIn ready defaults to null" "$(field "$out" 'j=>j.signIn.ready')" 'null'

has "a layer path that is not there" 2 "$tmp/app/missing/layer.md" env UI_AUDIT_LAYER="$tmp/app/missing/layer.md" node "$layer" check

rm .delivery-skills/verify.md
has "no verify recipe" 1 'UI AUDIT: no verify recipe — run verify-recipe first' node "$layer" json
write_verify

write_layer '{"signIn": "x"}'
has "signIn that is not an object" 2 'signIn must be an object' node "$layer" check

echo "# round 3"
cp "$here/../../../templates/ui-audit.md" .delivery-skills/ui-audit.md
cp "$here/../../../templates/ui-audit.json" .delivery-skills/ui-audit.json
has "an unedited template" 2 'placeholder' node "$layer" check
rm .delivery-skills/ui-audit.json

write_layer "$valid"
has "an unknown flag" 2 'usage' node "$layer" check --evn

rm .delivery-skills/ui-audit.md
cat > .delivery-skills/verify.md <<'MD'
# Verify recipe

## Launch

- Ready when: `GET http://localhost:<port>/health` answers 200
- Then open http://localhost:4200/x
MD
out=$(node "$layer" json 2>&1)
eq "a placeholder url is skipped" "$(field "$out" 'j=>j.instances[0].url')" 'http://localhost:4200'
write_verify

write_layer '{"accounts": [null]}'
has "a null account" 2 '.' env UI_AUDIT_ADMIN_USER=u node "$layer" check --env
lacks "a null account has no stack trace" 'TypeError' node "$layer" check --env

named_group='{
  "viewports": [1280],
  "i18nKeyPatterns": ["(?<year>\\d{4})"],
  "instances": [{"name": "local", "url": "http://localhost:3000", "shared": false}],
  "seed": null,
  "accounts": [{"role": "admin", "instance": "local", "userEnv": "UI_AUDIT_ADMIN_USER", "passwordEnv": "UI_AUDIT_ADMIN_PASSWORD"}],
  "signIn": {"url": "/login", "fill": {"#user": "$USER", "#pass": "$PASSWORD"}, "submit": "button", "ready": "nav"},
  "exceptions": ["footer"],
  "brand": "Blue"
}'
write_layer "$named_group"
has "a regex named group is not a placeholder" 0 '' node "$layer" check

echo "# palette"
write_layer "$valid"
eq "palette defaults to empty" "$(field "$(node "$layer" json 2>&1)" 'j=>j.palette')" '[]'
write_layer "${valid//\"exceptions\": \[\"footer\"\],/\"exceptions\": [\"footer\"], \"palette\": [\"#55679c\"],}"
has "palette accepted" 0 '' node "$layer" check
eq "palette in json" "$(field "$(node "$layer" json 2>&1)" 'j=>j.palette')" '["#55679c"]'
write_layer "${valid//\"exceptions\": \[\"footer\"\],/\"exceptions\": [\"footer\"], \"palette\": [\"blue\"],}"
has "palette entry that is not a hex colour" 2 'palette\[0\]' node "$layer" check
write_layer "$valid"

echo "# components and design"
eq "components default to empty" "$(field "$(node "$layer" json 2>&1)" 'j=>j.components')" '[]'
eq "design defaults" "$(field "$(node "$layer" json 2>&1)" 'j=>j.design')" '{"users":null,"references":[],"principles":[]}'
with_key() { write_layer "${valid//\"exceptions\": \[\"footer\"\],/\"exceptions\": [\"footer\"], $1,}"; }
with_key '"components": [{"use": "ui-button", "replaces": ["button", "[mat-button]", "input[type=checkbox]"]}]'
has "components accepted" 0 '' node "$layer" check
eq "components in json" "$(field "$(node "$layer" json 2>&1)" 'j=>j.components[0].replaces.length')" '3'
with_key '"components": [{"use": "ui-button"}]'
has "a component with nothing to replace" 2 'components\[0\].replaces' node "$layer" check
with_key '"components": [{"use": "ui-button", "replaces": ["button.primary"]}]'
has "a matcher that is not tag or attribute" 2 'button.primary' node "$layer" check
with_key '"design": {"users": "Coaches on a phone", "references": ["Linear"], "principles": ["One filled button for each screen"]}'
has "design accepted" 0 '' node "$layer" check
eq "design in json" "$(field "$(node "$layer" json 2>&1)" 'j=>j.design.references')" '["Linear"]'
with_key '"design": {"mood": "calm"}'
has "an unknown design key" 2 'design: unknown key "mood"' node "$layer" check
with_key '"design": {"principles": "clean"}'
has "design principles that are not a list" 2 'design.principles' node "$layer" check
write_layer "$valid"

echo "# exceptions with a reason"
eq "a text exception has no reason" "$(field "$(node "$layer" json 2>&1)" 'j=>j.waivers')" '[{"match":"footer","reason":null}]'
with_exceptions() { write_layer "${valid//\"exceptions\": \[\"footer\"\],/\"exceptions\": $1,}"; }
with_exceptions '[{"match": "chat widget", "reason": "The vendor draws it; we cannot change its markup"}]'
has "an exception with a reason" 0 '' node "$layer" check
eq "exceptions stay a list of text" "$(field "$(node "$layer" json 2>&1)" 'j=>j.exceptions')" '["chat widget"]'
eq "the reason is kept" "$(field "$(node "$layer" json 2>&1)" 'j=>j.waivers[0].reason')" 'The vendor draws it; we cannot change its markup'
with_exceptions '[{"match": "chat widget", "reason": "vendor"}]'
has "a reason that is too short" 2 '24 characters' node "$layer" check
with_exceptions '[{"match": "chat widget", "reason": "This is intentionally by design."}, {"match": "x", "reason": "by design"}]'
has "a short boilerplate reason" 2 'exceptions\[1\]' node "$layer" check
with_exceptions '[{"match": "a", "reason": "It is intentional"}]'
has "boilerplate is not a reason" 2 '24 characters' node "$layer" check
with_exceptions '[{"match": "a", "reason": "The vendor draws it; we cannot change its markup"}, {"match": "b", "reason": "the vendor draws it; we cannot change its markup"}]'
with_exceptions '[{"match": "a", "reason": "it is expected behaviour!!"}]'
has "boilerplate of 24 characters is still not a reason" 2 'is not a reason' node "$layer" check
with_exceptions '[{"match": "a", "reason": "The vendor draws it; we cannot change its markup"}, {"match": "b", "reason": "the vendor draws it; we cannot change its markup"}]'
has "a reason used twice" 2 'repeats another exception' node "$layer" check
with_exceptions '[{"reason": "The vendor draws it; we cannot change its markup"}]'
has "an exception with no match" 2 'exceptions\[0\] must be text' node "$layer" check
write_layer "$valid"

echo "# settings in ui-audit.json"
printf '%s\n' "$valid" > .delivery-skills/ui-audit.json
has "settings in two places" 2 'remove the json block' node "$layer" check
printf '# UI audit layer\n\n## Brand\n\nBlue.\n' > .delivery-skills/ui-audit.md
has "ui-audit.json is the layer, ui-audit.md is prose" 0 '' node "$layer" check
eq "ui-audit.json is read" "$(field "$(node "$layer" json 2>&1)" 'j=>j.exceptions')" '["footer"]'
rm .delivery-skills/ui-audit.md
has "ui-audit.json with no ui-audit.md" 0 '' node "$layer" check
echo '{"viewports": "wide"}' > .delivery-skills/ui-audit.json
has "a bad value names the json file" 2 'ui-audit.json: viewports' node "$layer" check
echo '{' > .delivery-skills/ui-audit.json
has "a file that does not parse" 2 'ui-audit.json: file does not parse' node "$layer" check
echo '[]' > .delivery-skills/ui-audit.json
has "a file that is not an object" 2 'file must be an object' node "$layer" check
printf '%s\n' "$valid" > "$tmp/elsewhere.json"
has "UI_AUDIT_LAYER can name a json file" 0 '' env UI_AUDIT_LAYER="$tmp/elsewhere.json" node "$layer" check
rm .delivery-skills/ui-audit.json

echo "# more sign-in steps"
# with_sign_in JSON: the valid layer with these keys added to signIn
with_sign_in() {
  write_layer "${valid//\"ready\": \"nav\"/\"ready\": \"nav\", $1}"
}
write_layer "$valid"
out=$(node "$layer" json 2>&1)
eq "signIn steps default to empty" "$(field "$out" 'j=>j.signIn.steps')" '[]'
eq "signIn before defaults to null" "$(field "$out" 'j=>j.signIn.before')" 'null'
with_sign_in '"before": ["psql", "-c", "delete from codes where phone = $USER"], "steps": [{"wait": "#code"}, {"fill": "#code", "command": ["psql", "-Atc", "select code from codes where phone = $USER"]}, {"fill": "#org", "value": "$USER"}, {"press": "Enter"}, {"click": "text=Main office", "optional": true}]'
has "each kind of step" 0 '' node "$layer" check
with_sign_in '"steps": {"wait": "#code"}'
has "steps that are not a list" 2 'signIn.steps must be a list' node "$layer" check
with_sign_in '"steps": [{"wait": "#code"}, {"hover": "#code"}]'
has "an unknown step key" 2 'signIn.steps\[1\]: unknown key "hover"' node "$layer" check
with_sign_in '"steps": [{"wait": "#code", "click": "#go"}]'
has "a step with two kinds" 2 'needs one of wait, fill, click, press' node "$layer" check
with_sign_in '"steps": [{"fill": "#code"}]'
has "a fill with no value" 2 'fill needs value or command' node "$layer" check
with_sign_in '"steps": [{"fill": "#code", "value": "1", "command": ["true"]}]'
has "a fill with a value and a command" 2 'fill needs value or command' node "$layer" check
with_sign_in '"steps": [{"click": "#go", "value": "1"}]'
has "a value on a click" 2 'go with fill only' node "$layer" check
with_sign_in '"steps": [{"fill": "#code", "command": "psql -c select"}]'
has "a command as one shell text" 2 'signIn.steps\[0\]: command must be a command as a list of words' node "$layer" check
with_sign_in '"steps": [{"fill": "#code", "command": []}]'
has "a command with no word" 2 'list of words' node "$layer" check
with_sign_in '"steps": [{"fill": "#code", "command": ["otp", "$PASSWORD"]}]'
has "the password on a command line" 2 'must not hold \$PASSWORD' node "$layer" check
with_sign_in '"steps": [{"press": "Enter", "optional": true}]'
has "an optional step with no selector" 2 'optional must be true or false, on a step with a selector' node "$layer" check
with_sign_in '"before": "rm codes"'
has "before as one shell text" 2 'signIn.before must be a command as a list of words' node "$layer" check
rm .delivery-skills/ui-audit.md

echo "# --app"
printf '%s\n' "$valid" > .delivery-skills/ui-audit.json
printf '%s\n' "${valid//1280/390}" > .delivery-skills/ui-audit.site.json
eq "with no --app: the unnamed layer" "$(field "$(node "$layer" json 2>&1)" 'j=>j.viewports')" '[1280]'
eq "--app reads the layer of that app" "$(field "$(node "$layer" json --app site 2>&1)" 'j=>j.viewports')" '[390]'
eq "--app can go first" "$(field "$(node "$layer" --app site json 2>&1)" 'j=>j.viewports')" '[390]'
eq "UI_AUDIT_APP names the app for a script that another one started" "$(field "$(UI_AUDIT_APP=site node "$layer" json 2>&1)" 'j=>j.viewports')" '[390]'
has "check --env --app" 0 '' env UI_AUDIT_ADMIN_USER=u UI_AUDIT_ADMIN_PASSWORD=p node "$layer" check --env --app site
echo '{"viewports": "wide"}' > .delivery-skills/ui-audit.site.json
has "a problem names the file of the app" 2 'ui-audit.site.json: viewports' node "$layer" check --app site
has "an app with no layer file" 2 'no layer file at .*ui-audit.shop.json' node "$layer" check --app shop
has "an app name with a path" 2 'APP: --app needs a name' node "$layer" check --app ../x
has "--app with no name" 2 'APP: --app needs a name' node "$layer" check --app
echo '{"instances": [{"name": "local", "url": "http://localhost:4201", "shared": false}]}' > .delivery-skills/ui-audit.site.json
has "an app with no account and no sign-in" 0 '' node "$layer" check --env --app site
rm .delivery-skills/ui-audit.json .delivery-skills/ui-audit.site.json
write_layer "$valid"

finish
