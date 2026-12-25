#!/usr/bin/env bash
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
source "$here/../../../scripts/test-lib.sh"

scan() {
  (
    source "$here/ast-scan.sh"
    file=$tmp/source
    mode=text
    "$@"
  )
}

printf '%s\n' 'const a = 1' '--force is passed' '@Entity' 'class A {' '  @Id' '  private Long id;' > "$tmp/source"

has "report takes a pattern that starts with a dash" 0 '^2:--force is passed$' scan report "Dash" '--force'
has "report prints the label as a heading" 0 '^## Dash$' scan report "Dash" '--force'
has "report says nothing without a match" 1 '' scan report "Absent" 'never-there'
has "has takes a pattern that starts with a dash" 0 '' scan has '-force'
has "has is false without a match" 1 '' scan has 'never-there'
has "flag prints the label alone when there are no lines" 0 '^## Only a label$' scan flag "Only a label"
has "check reads the line pattern in text mode" 0 '^1:const a = 1$' scan check "Const" no-such-rule '^const'
has "annotated_declarations joins the annotations and the declaration" 0 "^6	@Id	private Long id;$" scan annotated_declarations

has "scan_one_file asks for a file" 1 '^usage: scan.sh <file>$' scan scan_one_file '<file>'
has "scan_one_file refuses a missing file" 1 '^not found: ' scan scan_one_file '<file>' "$tmp/absent"

finish
