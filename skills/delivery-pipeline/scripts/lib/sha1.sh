# shellcheck shell=bash
#   sha1   the SHA-1 line of stdin, as shasum prints it

sha1() {
  if command -v shasum > /dev/null 2>&1; then shasum; else sha1sum; fi
}
