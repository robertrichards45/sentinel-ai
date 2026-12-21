const providers = ['auto', 'codex', 'claude'];
const clean = (v, max = 40) => String(v ?? '').slice(0, max);

/** Describes the approved repair bridges. It never treats a configured key as proof of a live device connection. */
export function createRepairIntegrationRuntime({ env = process.env, now = () => Date.now() } = {}) {
  const selected = new Map();
  const last = new Map();
  const configured = (provider) => provider === 'codex'
    ? env.CODEX_REPAIR_ENABLED === 'true' && !!env.OPENAI_API_KEY
    : provider === 'claude' ? env.CLAUDE_REPAIR_ENABLED === 'true' : false;
  const describe = (provider) => {
    if (provider === 'codex') return {
      id: 'codex', provider, connection: configured(provider) ? 'configured' : 'not_authorized', authentication: configured(provider) ? 'GitHub OIDC + short-lived server repair session' : 'not connected',
      permissions: configured(provider) ? ['approved repository only', 'read reports', 'submit repair result'] : [], available: configured(provider),
      lastSuccessfulCommunication: last.get(provider)?.successAt ?? null,
      note: configured(provider) ? 'The GitHub Actions bridge is configured; it is not a direct consumer-account connection.' : 'Requires owner-configured CODEX_REPAIR_ENABLED and the existing server OpenAI key.'
    };
    return {
      id: 'claude', provider, connection: configured(provider) ? 'configured' : 'external_not_connected', authentication: configured(provider) ? 'owner-configured bridge' : 'not connected',
      permissions: configured(provider) ? ['approved repository only', 'read reports', 'submit repair result'] : [], available: configured(provider),
      lastSuccessfulCommunication: last.get(provider)?.successAt ?? null,
      note: configured(provider) ? 'Owner-configured Claude bridge.' : 'The historical Claude fix loop is not an in-app authenticated connection.'
    };
  };
  return {
    snapshot(installId) { const selectedProvider = selected.get(clean(installId, 100)) ?? 'auto'; return { selectedProvider, connections: ['codex', 'claude'].map(describe), fallback: ['codex', 'claude'].filter(configured), at: new Date(now()).toISOString() }; },
    select(installId, provider) { if (!providers.includes(provider)) return false; selected.set(clean(installId, 100), provider); return true; },
    connect(provider) { return configured(provider) ? { ok: true, provider, message: 'The owner-configured repair bridge is available.' } : { ok: false, provider, message: describe(provider).note }; },
    disconnect(installId, provider) { if (selected.get(clean(installId, 100)) === provider) selected.delete(clean(installId, 100)); return { ok: true, provider, message: 'Alice will not select this repair provider for the installation.' }; },
    reconnect(provider) { return this.connect(provider); },
    test(provider) { const d = describe(provider); return { ok: d.available, provider, status: d.connection, message: d.available ? 'Configuration is present. A real repair handshake occurs only when the authorized workflow submits a task.' : d.note }; },
    recordSuccess(provider) { if (provider === 'codex' || provider === 'claude') last.set(provider, { successAt: new Date(now()).toISOString() }); },
  };
}
