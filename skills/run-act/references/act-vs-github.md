# Where act differs from GitHub

Checked with act 0.2.99. "Seen" means it happened in a real run; "docs" means https://nektosact.com/ says so.

## Failures that come from act

| Sign | Cause | What to do |
|---|---|---|
| `Couldn't get a valid docker connection` (seen) | act looks in the default place; OrbStack, Colima and others keep the socket elsewhere | The script sets `DOCKER_HOST` from `docker context inspect` |
| `command not found`, exit code 127 (seen with `shellcheck`) | act's image has fewer tools than GitHub's runner | `--with <package>`. Without a Debian package, install the tool the way its docs say, in a throwaway container |
| A test that checks a process is gone finds it alive (seen) | No init process in the container clears dead processes | The script passes `--init` to the container |
| A test about a read-only file or folder fails, sometimes only now and then (seen) | The job runs as root in act, and root ignores write permissions. GitHub uses a normal user | Skip such a test for root (`id -u` is 0) or run it several times in the same image with `docker run --rm --init -u 1001`, the repo mounted read-only. Passing there clears the code |
| `not located inside a git repository`, `does not support extension: worktreeconfig` (seen) | act cannot read the git details of a repo that used `git worktree` with its own config | Harmless unless a step needs the branch, tag or commit. Then run on a clean clone: `git clone <repo> <temp folder>` and `--dir <temp folder>`. A clone has committed work only |
| `Cannot connect to the Docker daemon` inside a step | The script keeps the Docker socket out of the job | `--docker`, after asking |
| An empty value or a 401 where a secret is used | The script passes no secrets and no `GITHUB_TOKEN` | Prefer to leave that job to GitHub. Otherwise `--secrets`, after asking |
| A binary or image for the wrong processor | On an Apple chip the container is arm64; GitHub's `ubuntu-latest` is x64 | Compare with the GitHub log before changing code |
| Slow or failing downloads on the first run | The image and the actions are fetched once | Run again |

## What act does not check

- `permissions`, `concurrency`, `timeout-minutes` and `continue-on-error` on a job are ignored (docs). A missing permission fails only on GitHub.
- Step summaries and annotations are not processed (docs).
- There is no OIDC token, so trusted publishing and cloud logins cannot be tried.
- macOS and Windows jobs do not run in containers.
- The job runs as root in act's image. GitHub uses a normal user, so a missing `sudo` shows only there.

## Trying a release workflow without releasing

Run the jobs the release waits for, one by one. For the publish job, run its harmless parts by hand instead: the version check, the build, and a dry run such as `npm publish --dry-run` or `cargo publish --dry-run`.
