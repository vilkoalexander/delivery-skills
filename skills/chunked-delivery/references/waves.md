# Waves

Read at the cut, when the plan names the files of each chunk. A wave is a
group of chunks that share no file. Their test authors work at the same time,
then their implementers. The gate, the review, the fix rounds, the verify, the
report and the stop of the human stay one chunk at a time.

Script paths start at `skills/` of this plugin.

## 1. Find the waves

```bash
node chunked-delivery/scripts/waves.mjs <plan.json>
```

The plan is a JSON file with a `chunks` list in the order of the chunk list.
`chunks.json` and `areas.json` of `design-system` have this form. For a plan
in a different form, write `$WORKSPACE/chunks.json` before the cut.

| Field of a chunk | Meaning |
| --- | --- |
| `files` | each file that the chunk changes, from the root of the checkout. A path that ends with `/` is a directory |
| `id` | a name for `after`. The default is the number of the chunk |
| `after` | the ids of the chunks that must be complete before this one |
| `does` | the task lines |
| `alone` | `true`: the chunk is a wave by itself |

The script prints one line for each wave, such as `wave 2: 4 5 6`, and why
the wave ended. It does not change the order of the plan. A chunk starts the
next wave when:

- it and a chunk of the wave name the same file or directory;
- its `after` names a chunk of the wave;
- a `does` line of one names a file of the other;
- the wave has 4 chunks. `--max N` or `WAVE_MAX` changes this number.

A chunk is a wave by itself when it names no files, when `alone` is `true`,
or when it names a dependency file (`package.json`, a lockfile).

The script sees only what the plan names. Add `after` or `alone` when:

- a chunk uses the result of a different chunk, and no line says so;
- a criterion of the chunk compares the whole app ("no other story
  changed", "no other screen changed"). Such a check also sees the other
  chunks of the wave.

Show the wave of each chunk in the chunk list. The approval of the cut is
the approval of the waves.

## 2. Build a wave

A wave of one chunk is a normal chunk: do the loop as written, with no plan
in `snapshot.sh before`. For a wave of two or more chunks:

1. For each chunk of the wave, before a dispatch:

   ```bash
   bash chunked-delivery/scripts/snapshot.sh before "$N" <plan.json>
   bash chunked-delivery/scripts/mark.sh phase=<test|implement> chunk=N of=M wave=W name=<chunk name> risk=<class>
   ```

   `before` records the files of the chunk. `wave=W` on the first mark lets
   the chunks of the wave start together.
2. Step 2a, one time for the wave. Use one lock file: the number of the
   first chunk of the wave, in each `test-first.sh` call of each chunk of the
   wave. Dispatch all test authors in one message. After the lock, give each
   chunk its test files from the `wrote` lines:
   `bash chunked-delivery/scripts/snapshot.sh own "$N" <test files>`.
3. Step 2b. Dispatch all implementers of the wave in one message. Add this
   paragraph to each prompt:

   > Other implementers change other files of this checkout at the same
   > time. Change only these files: <the files of the chunk and its tests>.
   > If the task needs a different file, stop with status BLOCKED and name
   > the file. If a command fails in a file that is not yours, put the
   > failure below `not verified`. Do not correct that file.
4. When all implementers are back, do steps 3 to 9 for each chunk, in the
   order of the chunk list. Do not start the gate of a chunk before the
   human answers the report of the chunk before it. `mark.sh` refuses it. In
   long-run mode there is no stop, as for all chunks.

## 3. What keeps each chunk apart

- `snapshot.sh after`, `base` and `stat`, and `redo.sh`, use only the files
  of the chunk. Thus the diff, the gate, the review, the report and a `redo`
  are about that chunk alone. The other chunks of the wave stay in the tree.
- The commands of the gate run on the whole tree. A failure in a file of a
  different chunk of the wave is not a static round of this chunk. Send it
  to the implementer of that chunk, then run the gate again.
- The hook permits a commit only after the human accepts the last chunk of
  the wave. Before that, the tree holds work that nobody judged.

## 4. A file outside the files of the wave

`snapshot.sh after` exits 1 and writes no diff when a changed file is in the
files of no chunk of the wave. It prints one `outside:` line for each file.
Do not continue without a decision on each one:

1. Find the report that names the file. Give the file to that chunk:
   `bash chunked-delivery/scripts/snapshot.sh own "$N" <file>`. Write it on
   the `Rulings:` line of that chunk. The gate, the reviewer and the human
   then see it in the diff of that chunk.
2. If two reports name the file, or a report names a file of a different
   chunk of the wave, the two chunks are not apart. Give the file to the
   earlier chunk. Do not send the later chunk to a reviewer: report it with
   `mark.sh phase=report parked="wrote <file> of chunk K"`. After a `redo`
   of the human, build it again, alone.
3. If no report names the file, ask the human.
