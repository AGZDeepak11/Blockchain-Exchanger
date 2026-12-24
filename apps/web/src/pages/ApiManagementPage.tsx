import {
  Copy,
  KeyRound,
  Plus,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { GlassPanel } from '../components/GlassPrimitives';
import { useToast } from '../components/ToastProvider';
import { useAuth } from '../lib/auth-context';

interface ApiKeyEntry {
  id: string;
  label: string;
  apiKeyPrefix: string;
  permissions: Array<'READ' | 'SPOT_TRADE'>;
  ipAllowlist: string;
  createdAt: string;
}

const STORAGE_PREFIX = 'exchanger_api_keys_v1_';

function generateHex(length: number): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function ApiManagementPage() {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const storageKey = `${STORAGE_PREFIX}${user?.id ?? 'guest'}`;

  const [keys, setKeys] = useState<ApiKeyEntry[]>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      return raw ? (JSON.parse(raw) as ApiKeyEntry[]) : [];
    } catch {
      return [];
    }
  });

  const [label, setLabel] = useState('');
  const [canTrade, setCanTrade] = useState(false);
  const [ipAllowlist, setIpAllowlist] = useState('');
  const [revealedSecret, setRevealedSecret] = useState<{
    label: string;
    apiKey: string;
    secretKey: string;
  } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(keys));
    } catch {
      // ignore storage errors
    }
  }, [keys, storageKey]);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = label.trim();
    if (!trimmed) {
      pushToast({ title: 'Label required', description: 'Name this API key first.', variant: 'error' });
      return;
    }

    const fullKey = `exk_${generateHex(16)}`;
    const fullSecret = `exs_${generateHex(24)}`;
    const entry: ApiKeyEntry = {
      id: `key-${Date.now()}`,
      label: trimmed,
      apiKeyPrefix: `${fullKey.slice(0, 10)}...${fullKey.slice(-4)}`,
      permissions: canTrade ? ['READ', 'SPOT_TRADE'] : ['READ'],
      ipAllowlist: ipAllowlist.trim() || 'Unrestricted (dev)',
      createdAt: new Date().toISOString(),
    };

    setKeys((prev) => [entry, ...prev]);
    setRevealedSecret({ label: trimmed, apiKey: fullKey, secretKey: fullSecret });
    setLabel('');
    setIpAllowlist('');
    setCanTrade(false);
    pushToast({
      title: 'API Key Generated',
      description: 'Copy the secret now — it will not be shown again.',
      variant: 'success',
    });
  };

  const handleCopy = async (val: string, field: string) => {
    try {
      await navigator.clipboard.writeText(val);
      pushToast({ title: 'Copied', description: `${field} copied to clipboard.`, variant: 'info' });
    } catch {
      pushToast({ title: 'Copy failed', description: 'Please copy manually.', variant: 'error' });
    }
  };

  const handleRevoke = (id: string) => {
    setKeys((prev) => prev.filter((k) => k.id !== id));
    pushToast({ title: 'API Key Revoked', description: 'Credential removed immediately.', variant: 'info' });
  };

  return (
    <div className="space-y-5">
      <GlassPanel className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <KeyRound className="h-5 w-5 text-[#EAECEF]" />
            <h1 className="text-xl font-bold text-[#EAECEF]">API Key Management</h1>
            <span className="rounded-full border border-[#F0B90B]/35 bg-[#F0B90B]/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#F0B90B]">
              LOCAL DEV SANDBOX
            </span>
          </div>
          <p className="mt-1 text-xs text-[#848E9C]">
            Generate scoped API credentials with read-only or spot-trade permissions and optional
            IP allowlisting. Withdrawal permissions remain permanently disabled in MVP mode.
          </p>
        </div>
      </GlassPanel>

      <div className="flex items-start gap-2 rounded-xl border border-[#2B3139] bg-[#161A1E] px-4 py-3 text-xs text-[#848E9C]">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#F0B90B]" />
        <span>
          <strong className="text-[#EAECEF]">Browser-Scoped Sandbox:</strong> Keys created here are
          stored locally in your browser session for integration prototyping. Production KMS vault
          storage &amp; HMAC enforcement are scheduled for backend production rollout.
        </span>
      </div>

      {revealedSecret && (
        <GlassPanel className="space-y-3 border-[#0ECB81]/50 p-5">
          <div className="flex items-center justify-between">
            <div className="font-mono text-xs font-bold text-[#0ECB81]">
              ONE-TIME CREDENTIAL DISPLAY — {revealedSecret.label}
            </div>
            <button
              type="button"
              onClick={() => setRevealedSecret(null)}
              className="font-mono text-[11px] text-[#848E9C] hover:text-[#EAECEF]"
            >
              I saved it · Dismiss
            </button>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-lg border border-[#2B3139] bg-[#0B0E11] p-3">
              <div className="mb-1 font-mono text-[10px] text-[#5E6673]">API KEY</div>
              <div className="flex items-center justify-between gap-2 font-mono text-xs text-[#EAECEF]">
                <span className="truncate">{revealedSecret.apiKey}</span>
                <button
                  type="button"
                  onClick={() => void handleCopy(revealedSecret.apiKey, 'API Key')}
                  className="shrink-0 text-[#848E9C] hover:text-[#EAECEF]"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            <div className="rounded-lg border border-[#2B3139] bg-[#0B0E11] p-3">
              <div className="mb-1 font-mono text-[10px] text-[#5E6673]">SECRET KEY (SHOWN ONCE)</div>
              <div className="flex items-center justify-between gap-2 font-mono text-xs text-[#F0B90B]">
                <span className="truncate">{revealedSecret.secretKey}</span>
                <button
                  type="button"
                  onClick={() => void handleCopy(revealedSecret.secretKey, 'Secret Key')}
                  className="shrink-0 text-[#848E9C] hover:text-[#EAECEF]"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </GlassPanel>
      )}

      {/* Create Key Form */}
      <GlassPanel className="p-5">
        <h2 className="mb-3 font-mono text-xs font-bold uppercase tracking-wider text-[#EAECEF]">
          Create New API Key
        </h2>
        <form onSubmit={handleCreate} className="grid gap-3 md:grid-cols-12">
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Key label (e.g. Portfolio Bot)"
            className="glass-input h-10 rounded-lg px-3 text-xs text-[#EAECEF] md:col-span-4"
          />
          <input
            type="text"
            value={ipAllowlist}
            onChange={(e) => setIpAllowlist(e.target.value)}
            placeholder="IP allowlist (optional, comma-separated)"
            className="glass-input h-10 rounded-lg px-3 font-mono text-xs text-[#EAECEF] md:col-span-4"
          />
          <label className="flex h-10 items-center gap-2 rounded-lg border border-[#2B3139] bg-[#0B0E11] px-3 text-xs text-[#848E9C] md:col-span-2">
            <input
              type="checkbox"
              checked={canTrade}
              onChange={(e) => setCanTrade(e.target.checked)}
              className="accent-[#0ECB81]"
            />
            Spot Trade
          </label>
          <button
            type="submit"
            className="vx-btn-gold inline-flex h-10 items-center justify-center gap-1.5 rounded-lg px-4 text-xs md:col-span-2"
          >
            <Plus className="h-3.5 w-3.5" />
            Create
          </button>
        </form>
      </GlassPanel>

      {/* Active Keys Table */}
      <GlassPanel className="overflow-hidden">
        <div className="border-b border-[#2B3139] px-5 py-3 font-mono text-xs font-semibold text-[#EAECEF]">
          Active API Keys ({keys.length})
        </div>
        {keys.length === 0 ? (
          <div className="py-10 text-center text-xs text-[#5E6673]">
            No API keys created yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left font-mono text-xs">
              <thead className="border-b border-[#2B3139] bg-[#0B0E11] text-[10px] uppercase text-[#5E6673]">
                <tr>
                  <th className="px-4 py-2.5">Label</th>
                  <th className="px-4 py-2.5">Key Prefix</th>
                  <th className="px-4 py-2.5">Permissions</th>
                  <th className="px-4 py-2.5">IP Allowlist</th>
                  <th className="px-4 py-2.5">Created</th>
                  <th className="px-4 py-2.5 text-right">Revoke</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2B3139]/70">
                {keys.map((k) => (
                  <tr key={k.id}>
                    <td className="px-4 py-3 font-bold text-[#EAECEF]">{k.label}</td>
                    <td className="px-4 py-3 text-[#848E9C]">{k.apiKeyPrefix}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {k.permissions.map((perm) => (
                          <span
                            key={perm}
                            className="rounded border border-[#2B3139] bg-[#0B0E11] px-1.5 py-0.5 text-[10px] text-[#0ECB81]"
                          >
                            {perm}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-[#848E9C]">{k.ipAllowlist}</td>
                    <td className="px-4 py-3 text-[#5E6673]">
                      {new Date(k.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleRevoke(k.id)}
                        className="inline-flex items-center gap-1 rounded border border-[#2B3139] px-2.5 py-1 text-[10px] text-[#848E9C] hover:border-[#F6465D] hover:text-[#F6465D]"
                      >
                        <Trash2 className="h-3 w-3" />
                        Revoke
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassPanel>
    </div>
  );
}
