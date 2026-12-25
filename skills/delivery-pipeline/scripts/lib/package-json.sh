# shellcheck shell=bash
#   has_dep NAME   is NAME a dependency or a dev dependency in $root/package.json

has_dep() {
  node -e '
    const pkg = require(process.argv[1] + "/package.json");
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    process.exit(deps[process.argv[2]] ? 0 : 1);
  ' "$root" "$1" 2>/dev/null
}
