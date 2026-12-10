# Terraform review — project layer

Loaded by `terraform-review` at step 2. Also the source for the scan env:
`PUBLIC_PORTS='<443>'`.
Everything in `<angle brackets>` is a placeholder — replace it or delete the row.

## Topology

```
<entry point and who may reach it>
  └── <compute>, <subnet kind>
        └── <data store>, <subnet kind>, ingress from <which security groups>
  <admin path to the data store>
```

Root: `<path to the root module>`. Modules: `<module names>`.
Environments switch by `<one variable | workspaces | one root per environment>`.

## Public on purpose

| Port | Source | Why |
| --- | --- | --- |
| `<port>` | `<source>` | `<reason>` |

## Deliberate gaps — never propose as fixes

- `<a cost or scope decision, and what it saves>`

## Secret pattern

`<where a secret is generated, where it is stored, how a workload reads it>`

## Deploy identity

`<the role a pipeline assumes, how its trust is pinned; any legacy identity not to widen>`

## Data guards

`<which resources keep deletion protection, final snapshots, prevent_destroy; which environments are disposable>`

## Known ceilings — do not recommend past these

- `<a limit the project accepts, raised once and not per review>`

## Not built yet — never propose as gaps

`<features out of scope for now>`
