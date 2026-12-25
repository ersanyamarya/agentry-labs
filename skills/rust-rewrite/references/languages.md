# What changes silently, by source language

Read the section for the source language. Each line compiles in Rust and gives a different answer.

## Rust side

- `as` never fails: `1e20 as i32` is `2147483647`, `NaN as i32` is `0`, `300_i32 as u8` is `44`. Use `try_from` for integers.
- Integer overflow stops a debug build but wraps in release, unless `overflow-checks = true` is set.
- `HashMap` order is random on every run. Use `indexmap::IndexMap`, `BTreeMap` or sort.
- `"👍".len()` is 4 (bytes). Slicing inside a character panics.
- `" 5 ".parse::<i32>()` and `"1_000".parse::<i32>()` are errors. Trim or clean first if the old code accepted them.
- The `regex` crate has no lookahead, lookbehind or backreferences. Use `fancy-regex` for those patterns.

## TypeScript and JavaScript

| JavaScript | Trap in Rust |
| --- | --- |
| `number` | `f64`. Use an integer type only for values that are always whole, such as ids and counts |
| `[10, 9, 1].sort()` is `[1, 10, 9]` | Default sort compares text. Compare as strings to match, or confirm it is a bug |
| `Math.round(-2.5)` is `-2` | `(-2.5).round()` is `-3`. Use `(if x.fract() == -0.5 { x.ceil() } else { x.round() }) + 0.0`; the `+ 0.0` avoids printing `-0` |
| `(2.5).toFixed(0)` is `"3"` | `format!("{:.0}", 2.5)` is `"2"` |
| `"👍".length` is 2 | Counts UTF-16 units: `s.encode_utf16().count()` |
| `{b, 2, a, 1}` lists keys `1, 2, b, a` | Whole-number keys come first in ascending order, then insertion order |
| `groups["constructor"]` on a plain `{}` finds a built-in | A Rust map has no built-in keys, so data named `constructor` or `__proto__` behaves differently |
| `Map`, `Set` keep insertion order | `IndexMap`, `IndexSet` |
| `parseInt("12abc")` is `12` | `parse` fails. Read the leading digits |
| `x \|\| y` replaces `0`, `""` and `NaN` too | `unwrap_or` replaces only `None`. `??` is the one that matches |
| `JSON.stringify` drops `undefined`, writes `NaN` as `null` | `#[serde(skip_serializing_if = "Option::is_none")]`; `serde_json` also writes `NaN` as `null` |
| `1 << 31` is negative | Bit operations work on `i32` |
| `String(1e21)` is `1e+21` | Rust prints all the digits |
| `a[10]` past the end is `undefined` | Panics. Use `.get(10)` |

`Promise.all` runs its work at the same time: use `futures::future::try_join_all`, not a loop with `.await`.

## Python

| Python | Trap in Rust |
| --- | --- |
| `-7 // 3` is `-3`, `-7 % 3` is `2` | `/` gives `-2`, `%` gives `-1`. With a positive divisor use `div_euclid`, `rem_euclid` |
| `7 // -3` is `-3` | `7_i32.div_euclid(-3)` is `-2`. For a negative divisor write floor division by hand |
| `round(2.5)` is `2` | `round()` gives `3`. Use `round_ties_even()` |
| `int` has no size limit, and `int("٣")` is `3` | Rust reads only ASCII digits. Choose `i64`, `i128` or `num-bigint` from real values, and use `checked_*` |
| `json.loads("100000000000000000000")` is exact | `serde_json` turns whole numbers beyond 64 bits into floats. Turn on its `arbitrary_precision` feature |
| `len("👍")` is 1 | `s.chars().count()` |
| `items[-1]`, `items[0:99]` | No negative index, and a slice past the end panics. Use `.last()`, `.get(..)`, `.min(len)` |
| `str(1.0)` is `1.0` | `{}` prints `1`; `{:?}` prints `1.0` |
| `int(" 5 ")` and `int("1_000")` work | Both fail in Rust |
| `json.dumps` writes `{"a": 1}` and escapes non-ASCII | `serde_json` writes `{"a":1}` and keeps characters as they are |
| `dict` keeps insertion order | `IndexMap` |
| `if items:` is false for `0`, `""`, `[]`, `None` | Write the exact check |

A mutable default argument or a module-level variable is shared between calls; make that state explicit.
Pandas and NumPy have no drop-in equal: `polars` and `ndarray` differ in types, missing values and rounding. Compare numbers closely.

## Swift

| Swift | Trap in Rust |
| --- | --- |
| Overflow stops the program, also in release | Wraps in release. Set `overflow-checks = true`. `&+` is `wrapping_add` |
| `Int(1e20)` stops the program | `as` clamps it. Check the range first |
| `"👨‍👩‍👧".count` is 1 | Counts visible characters: `unicode-segmentation`, `s.graphemes(true).count()` |
| `"é" == "e\u{301}"` is true | False in Rust. Normalize both with `unicode-normalization` |
| `print(1.0)` is `1.0` | `{}` prints `1` |
| `JSONDecoder` reads `60.0` as an `Int`, and the first of two equal keys wins | `serde_json` rejects both |
| `JSONEncoder` writes `8.0` as `8` | `serde_json` writes `8.0` |
| `Dictionary` order changes on every run | Same as `HashMap`, so do not compare unsorted output |

`struct` values are copied on assignment: use a move, or `clone()` when both copies are used. `class` objects are shared: see the shared
state table in the skill. `[weak self]` usually disappears once one struct owns the data. An `actor` becomes a task that owns
its state and receives messages, or a `Mutex`.
Apple frameworks: `objc2` crates reach AppKit and Foundation, but SwiftUI, widgets and app extensions stay in Swift. Port the logic and
call it from Swift with `uniffi`, unless the user wants the UI replaced too.
