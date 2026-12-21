// Validate the source before subtraction, defaults or deduplication can hide a bad read.
export const codexFields = ['total_tokens','input_tokens','output_tokens','cached_input_tokens','cache_write_input_tokens','reasoning_output_tokens']
export const claudeFields = ['input_tokens','output_tokens','cache_read_input_tokens','cache_creation_input_tokens']
const details = {
  output_tokens_details: ['thinking_tokens'],
  cache_creation: ['ephemeral_1h_input_tokens','ephemeral_5m_input_tokens']
}

export const validCount = n => Number.isSafeInteger(n) && n >= 0
export const validId = id => typeof id === 'string' && id.trim().length > 0

export function checkUsage(u, provider, report) {
  let ok = true
  function fail(rule, field) {
    report(rule, field)
    ok = false
  }
  function inspect(value, fields, prefix = '') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      fail('invalid-usage', prefix || 'usage')
      return
    }
    for (const [k,n] of Object.entries(value)) {
      if (fields.includes(k)) {
        if (!validCount(n)) fail('invalid-count', prefix+k)
      } else if (provider === 'Claude Code' && Object.hasOwn(details,k)) {
        inspect(n, details[k], prefix+k+'.')
      } else if (provider === 'Claude Code' && k === 'iterations' && Array.isArray(n)) {
        n.forEach((v,i) => inspect(v, claudeFields, prefix+'iterations.'+i+'.'))
      } else if (/token/i.test(k)) {
        // Keep known counts available but never treat an unfamiliar split as proven.
        report('unknown-token-field', prefix+k)
      }
    }
  }
  const isCodex = provider === 'Codex'
  inspect(u, isCodex ? codexFields : claudeFields)
  if (ok) {
    for (const k of isCodex ? ['input_tokens','output_tokens','total_tokens'] : ['input_tokens','output_tokens']) {
      if (!Object.hasOwn(u,k)) fail('missing-count', k)
    }
  }
  return ok
}
