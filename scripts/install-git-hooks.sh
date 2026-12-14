#!/usr/bin/env bash
# Install the repo git hooks (runs automatically via npm prepare).
set -euo pipefail
cd "$(dirname "$0")/.."
[ -d .git ] || exit 0
mkdir -p .git/hooks
cat > .git/hooks/pre-commit <<'HOOK'
#!/usr/bin/env bash
# Format staged files with the project's installed prettier before committing.
# Never downloads anything and never blocks a commit for want of tooling: a
# checkout without the starter's dependencies installed (a client-only static
# site, a fresh clone) commits unformatted with a one-line note. Files listed
# in .prettierignore are left alone.
set -euo pipefail
staged=$(git diff --cached --name-only --diff-filter=ACM | grep -E '\.(ts|tsx|js|mjs|json|md|gql|css)$' || true)
[ -z "$staged" ] && exit 0
prettier=""
for candidate in node_modules/.bin/prettier web/app/node_modules/.bin/prettier; do
    if [ -x "$candidate" ]; then
        prettier="$candidate"
        break
    fi
done
if [ -z "$prettier" ]; then
    echo "pre-commit: prettier is not installed here (npm install adds it); committing without formatting."
    exit 0
fi
echo "$staged" | xargs "$prettier" --ignore-unknown --write
echo "$staged" | xargs git add
HOOK
chmod +x .git/hooks/pre-commit
