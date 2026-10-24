// Optional presentation metadata; scientific schemas and handlers are shared.
export function entrypointMetadata(type, extra = {}, env = process.env) {
  return env.SPECDECK_HOST === 'claude' ? {} : {'openai/ui': {entrypoints:[{type, ...extra}]}};
}
export function displayMetadata(env = process.env) {
  return env.SPECDECK_HOST === 'claude' ? {} : {'openai/ui': {preferredDisplayMode:'fullscreen', availableDisplayModes:['inline','fullscreen']}};
}
