import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  LogOut,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  SUPPORTED_EVM_CHAINS,
  WALLET_CATALOG,
  WalletFamily,
  shortenWalletAddress,
  useWeb3Wallet,
} from '../lib/web3-wallet-context';

type ModalTab = 'all' | WalletFamily;

const TABS: Array<{ id: ModalTab; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'evm', label: 'EVM' },
  { id: 'solana', label: 'Solana' },
  { id: 'bitcoin', label: 'Bitcoin' },
  { id: 'watch', label: 'Watch' },
];

export function ConnectWalletModal() {
  const {
    connected,
    modalOpen,
    connectingId,
    error,
    detectedWalletIds,
    closeModal,
    connectWallet,
    connectWatchAddress,
    switchEvmChain,
    disconnect,
    clearError,
  } = useWeb3Wallet();

  const [tab, setTab] = useState<ModalTab>('all');
  const [watchInput, setWatchInput] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!modalOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeModal();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [modalOpen, closeModal]);

  if (!modalOpen) return null;

  const filteredWallets =
    tab === 'all'
      ? WALLET_CATALOG
      : tab === 'watch'
        ? []
        : WALLET_CATALOG.filter((w) => w.family === tab);

  const handleCopy = async () => {
    if (!connected?.address) return;
    try {
      await navigator.clipboard.writeText(connected.address);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="connect-wallet-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeModal();
      }}
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-[#1F2937] bg-[#101522] text-[#F9FAFB]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#1F2937] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md border border-[#1F2937] bg-[#050814]">
              <Wallet className="h-4 w-4 text-[#10B981]" />
            </div>
            <div>
              <h2 id="connect-wallet-title" className="text-sm font-bold text-[#F9FAFB]">
                {connected ? 'Connected Web3 Wallet' : 'Connect Wallet'}
              </h2>
              <p className="font-mono text-[10px] text-[#6B7280]">
                All-in-one EVM · Solana · Bitcoin · Watch-Only
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeModal}
            aria-label="Close wallet dialog"
            className="rounded-md p-1.5 text-[#6B7280] transition-colors hover:bg-[#1F2937] hover:text-[#F9FAFB]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {connected ? (
            <div className="space-y-4">
              <div className="rounded-lg border border-[#1F2937] bg-[#050814] p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#F9FAFB]">
                    <span className="h-2 w-2 rounded-full bg-[#10B981]" />
                    {connected.walletName}
                  </span>
                  <span className="rounded border border-[#1F2937] bg-[#101522] px-2 py-0.5 font-mono text-[10px] text-[#9CA3AF]">
                    {connected.chainName}
                  </span>
                </div>

                <div className="mt-3 flex items-center justify-between gap-2 rounded-md border border-[#1F2937] bg-[#101522] px-3 py-2">
                  <span className="truncate font-mono text-xs text-[#F9FAFB]">
                    {connected.address}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="inline-flex shrink-0 items-center gap-1 rounded border border-[#1F2937] bg-[#050814] px-2 py-1 font-mono text-[10px] text-[#F9FAFB] hover:border-[#6B7280]"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3 w-3 text-[#10B981]" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        Copy
                      </>
                    )}
                  </button>
                </div>

                <div className="mt-3 flex items-center justify-between font-mono text-xs">
                  <span className="text-[#6B7280]">On-chain Balance</span>
                  <span className="font-semibold text-[#F9FAFB]">
                    {connected.nativeBalance !== null
                      ? `${connected.nativeBalance} ${connected.nativeSymbol}`
                      : connected.isReadOnly
                        ? 'Watch-only mode'
                        : 'Connected'}
                  </span>
                </div>
              </div>

              {connected.family === 'evm' && !connected.isReadOnly && (
                <div className="space-y-2">
                  <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                    Switch EVM Network
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {SUPPORTED_EVM_CHAINS.map((chain) => {
                      const active =
                        connected.chainId?.toLowerCase() === chain.id.toLowerCase();
                      return (
                        <button
                          key={chain.id}
                          type="button"
                          onClick={() => void switchEvmChain(chain.id)}
                          className={`rounded-md border px-2.5 py-2 text-left font-mono text-[11px] transition-colors ${
                            active
                              ? 'border-[#10B981]/50 bg-[#10B981]/10 text-[#10B981]'
                              : 'border-[#1F2937] bg-[#050814] text-[#9CA3AF] hover:border-[#6B7280] hover:text-[#F9FAFB]'
                          }`}
                        >
                          <div className="font-semibold">{chain.shortName}</div>
                          <div className="text-[10px] opacity-75">{chain.symbol}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {error && (
                <div className="rounded-lg border border-[#F6465D]/40 bg-[#F6465D]/10 px-3 py-2 text-xs text-[#F6465D]">
                  {error}
                </div>
              )}

              <div className="flex items-center justify-between gap-2 border-t border-[#1F2937] pt-3">
                <span className="font-mono text-[10px] text-[#6B7280]">
                  {shortenWalletAddress(connected.address)}
                </span>
                <button
                  type="button"
                  onClick={disconnect}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#F6465D]/40 bg-[#F6465D]/10 px-3 py-2 text-xs font-semibold text-[#F6465D] transition-colors hover:bg-[#F6465D]/20"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Disconnect
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Network Category Tabs */}
              <div className="flex items-center gap-1 overflow-x-auto rounded-md border border-[#1F2937] bg-[#050814] p-0.5">
                {TABS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      clearError();
                      setTab(t.id);
                    }}
                    className={`flex-1 whitespace-nowrap rounded px-3 py-1.5 font-mono text-[11px] font-semibold transition-colors ${
                      tab === t.id
                        ? 'bg-[#1F2937] text-[#F9FAFB]'
                        : 'text-[#6B7280] hover:text-[#F9FAFB]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {error && (
                <div className="rounded-lg border border-[#F6465D]/40 bg-[#F6465D]/10 px-3 py-2.5 text-xs text-[#F6465D]">
                  {error}
                </div>
              )}

              {tab === 'watch' ? (
                <form
                  className="space-y-3 rounded-lg border border-[#1F2937] bg-[#050814] p-4"
                  onSubmit={(e) => {
                    e.preventDefault();
                    connectWatchAddress(watchInput);
                  }}
                >
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#F9FAFB]">
                    <Eye className="h-4 w-4 text-[#10B981]" />
                    <span>Watch-Only Public Address</span>
                  </div>
                  <p className="text-[11px] text-[#9CA3AF]">
                    Track any public EVM (`0x...`), Solana, or Bitcoin (`bc1...`) address safely
                    without connecting an extension. Never enter private keys or seed phrases.
                  </p>
                  <input
                    type="text"
                    required
                    value={watchInput}
                    onChange={(e) => setWatchInput(e.target.value)}
                    placeholder="0x... / Solana pubkey / bc1..."
                    className="h-11 w-full rounded-md border border-[#1F2937] bg-[#101522] px-3 font-mono text-xs text-[#F9FAFB] placeholder:text-[#6B7280] focus:border-[#F9FAFB] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="h-10 w-full rounded-md bg-[#F9FAFB] text-xs font-semibold text-[#050814] transition-colors hover:bg-[#E5E7EB]"
                  >
                    Track Public Address
                  </button>
                </form>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {filteredWallets.map((w) => {
                    const detected = detectedWalletIds.has(w.id);
                    const isConnecting = connectingId === w.id;
                    return (
                      <div
                        key={w.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-[#1F2937] bg-[#050814] p-3 transition-colors hover:border-[#6B7280]"
                      >
                        <button
                          type="button"
                          disabled={Boolean(connectingId)}
                          onClick={() => void connectWallet(w.id)}
                          className="flex min-w-0 flex-1 items-center gap-2.5 text-left disabled:opacity-60"
                        >
                          <span
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#1F2937] font-mono text-xs font-bold"
                            style={{ color: w.accent, backgroundColor: '#101522' }}
                          >
                            {w.name.slice(0, 2).toUpperCase()}
                          </span>
                          <span className="min-w-0">
                            <span className="flex items-center gap-1.5 text-xs font-semibold text-[#F9FAFB]">
                              <span className="truncate">{w.name}</span>
                              {detected && (
                                <span className="rounded bg-[#10B981]/15 px-1.5 py-0.5 font-mono text-[9px] text-[#10B981]">
                                  Detected
                                </span>
                              )}
                            </span>
                            <span className="block truncate font-mono text-[10px] text-[#6B7280]">
                              {isConnecting ? 'Connecting...' : w.subtitle}
                            </span>
                          </span>
                        </button>
                        {!detected && (
                          <a
                            href={w.installUrl}
                            target="_blank"
                            rel="noreferrer"
                            title={`Install ${w.name}`}
                            className="shrink-0 rounded border border-[#1F2937] bg-[#101522] p-1.5 text-[#6B7280] hover:border-[#6B7280] hover:text-[#F9FAFB]"
                          >
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="space-y-2 rounded-lg border border-[#1F2937] bg-[#050814] p-3 text-[11px] text-[#9CA3AF]">
                <div className="flex items-start gap-2">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]" />
                  <span>
                    Non-custodial connections only. Private keys and recovery phrases never leave
                    your wallet and are never sent to EXCHANGER servers.
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 border-t border-[#1F2937] pt-2 font-mono text-[10px] sm:hidden">
                  <span className="text-[#6B7280]">Mobile apps:</span>
                  <a
                    href={`https://metamask.app.link/dapp/${typeof window !== 'undefined' ? window.location.host : ''}`}
                    className="rounded border border-[#1F2937] bg-[#101522] px-2 py-0.5 text-[#F9FAFB]"
                  >
                    MetaMask
                  </a>
                  <a
                    href={`https://phantom.app/ul/browse/${typeof window !== 'undefined' ? encodeURIComponent(window.location.href) : ''}`}
                    className="rounded border border-[#1F2937] bg-[#101522] px-2 py-0.5 text-[#F9FAFB]"
                  >
                    Phantom
                  </a>
                  <a
                    href={`https://link.trustwallet.com/open_url?coin_id=60&url=${typeof window !== 'undefined' ? encodeURIComponent(window.location.href) : ''}`}
                    className="rounded border border-[#1F2937] bg-[#101522] px-2 py-0.5 text-[#F9FAFB]"
                  >
                    Trust
                  </a>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
