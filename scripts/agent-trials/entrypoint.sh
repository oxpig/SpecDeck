#!/bin/sh
set -eu
mkdir -p /root/.codex /results/library /results/state /results/mcp /root/.local/share/SpecDeck2
# MCP children may receive a filtered environment; map the normal Linux paths too.
ln -s /results/library /root/.local/share/SpecDeck2/library
ln -s /results/state /root/.local/share/SpecDeck2/reports
ln -s /results/mcp /root/.local/share/SpecDeck2/mcp-runtimes
ln -s /opt/specdeck-science /root/.local/share/SpecDeck2/science
cp /run/codex-auth.json /root/.codex/auth.json
chmod 600 /root/.codex/auth.json
cat > /root/.codex/config.toml <<'CONFIG'
[features]
apps = false
remote_plugin = false
CONFIG
# Install the snapshot through the normal plugin mechanism; do not inject skills.
codex plugin marketplace add /snapshot --json > /results/marketplace.json
codex plugin add specdeck@specdeck --json > /results/installation.json
codex plugin list --marketplace specdeck --json > /results/plugins.json
node <<'JSVERIFY'
const fs = require('node:fs');
const path = require('node:path');
const installed = JSON.parse(fs.readFileSync('/results/installation.json')).installedPath;
let files = 0;
function verify(relative = '') {
  const source = path.join('/snapshot/plugins/specdeck', relative);
  for (const entry of fs.readdirSync(source, {withFileTypes: true})) {
    const name = path.join(relative, entry.name);
    if (entry.isDirectory()) verify(name);
    else {
      if (!fs.readFileSync(path.join('/snapshot/plugins/specdeck', name)).equals(fs.readFileSync(path.join(installed, name)))) throw Error('Installed plugin differs: ' + name);
      files++;
    }
  }
}
verify();
fs.writeFileSync('/results/plugin-verification.json', JSON.stringify({installedPath: installed, matched_files: files}));
JSVERIFY
node /snapshot/plugins/specdeck/scripts/science.mjs runtime doctor > /results/runtime.json
# No host config, history, reports, project instructions or benchmark answers.
set --
if [ "$TRIAL_SPEED" = fast ]; then
  set -- -c 'service_tier="fast"' -c 'features.fast_mode=true'
fi
exec codex exec "$@" --json --skip-git-repo-check --sandbox danger-full-access \
  --model "$TRIAL_MODEL" -c "model_reasoning_effort=\"$TRIAL_EFFORT\"" \
  -c 'web_search="disabled"' -C /workspace \
  --output-last-message /results/final.txt - < /run/prompt.txt
