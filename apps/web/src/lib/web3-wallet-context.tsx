import { createContext, useCallback, useContext, useEffect, useState } from 'react';

export type WalletFamily = 'evm' | 'solana' | 'bitcoin' | 'watch';

export interface EvmChainInfo {
  id: string;
  chainIdDecimal: number;
  name: string;
  shortName: string;
  symbol: string;
  rpcUrl?: string;
  explorerUrl?: string;
}

export const SUPPORTED_EVM_CHAINS: EvmChainInfo[] = [
  {
    id: '0x1',
    chainIdDecimal: 1,
    name: 'Ethereum Mainnet',
    shortName: 'Ethereum',
    symbol: 'ETH',
    explorerUrl: 'https://etherscan.io',
  },
  {
    id: '0xa4b1',
    chainIdDecimal: 42161,
    name: 'Arbitrum One',
    shortName: 'Arbitrum',
    symbol: 'ETH',
    explorerUrl: 'https://arbiscan.io',
  },
  {
    id: '0x2105',
    chainIdDecimal: 8453,
    name: 'Base Mainnet',
    shortName: 'Base',
    symbol: 'ETH',
    explorerUrl: 'https://basescan.org',
  },
  {
    id: '0x89',
    chainIdDecimal: 137,
    name: 'Polygon PoS',
    shortName: 'Polygon',
    symbol: 'POL',
    explorerUrl: 'https://polygonscan.com',
  },
  {
    id: '0xa',
    chainIdDecimal: 10,
    name: 'OP Mainnet',
    shortName: 'Optimism',
    symbol: 'ETH',
    explorerUrl: 'https://optimistic.etherscan.io',
  },
  {
    id: '0x38',
    chainIdDecimal: 56,
    name: 'BNB Smart Chain',
    shortName: 'BSC',
    symbol: 'BNB',
    explorerUrl: 'https://bscscan.com',
  },
];

export interface WalletCatalogEntry {
  id: string;
  name: string;
  family: Exclude<WalletFamily, 'watch'>;
  subtitle: string;
  installUrl: string;
  accent: string;
  rdnsHints?: string[];
}

export const WALLET_CATALOG: WalletCatalogEntry[] = [
  {
    id: 'metamask',
    name: 'MetaMask',
    family: 'evm',
    subtitle: 'Ethereum, L2s, BSC & Polygon',
    installUrl: 'https://metamask.io/download/',
    accent: '#F6851B',
    rdnsHints: ['io.metamask'],
  },
  {
    id: 'coinbase',
    name: 'Coinbase Wallet',
    family: 'evm',
    subtitle: 'Base, Ethereum & Multi-chain',
    installUrl: 'https://www.coinbase.com/wallet/downloads',
    accent: '#0052FF',
    rdnsHints: ['com.coinbase.wallet'],
  },
  {
    id: 'rabby',
    name: 'Rabby Wallet',
    family: 'evm',
    subtitle: 'Security-first EVM & L2s',
    installUrl: 'https://rabby.io/',
    accent: '#8697FF',
    rdnsHints: ['io.rabby'],
  },
  {
    id: 'trust',
    name: 'Trust Wallet',
    family: 'evm',
    subtitle: 'Multi-chain mobile & extension',
    installUrl: 'https://trustwallet.com/download',
    accent: '#0500FF',
    rdnsHints: ['com.trustwallet.app'],
  },
  {
    id: 'okx-evm',
    name: 'OKX Wallet',
    family: 'evm',
    subtitle: 'Universal EVM & Web3',
    installUrl: 'https://www.okx.com/web3',
    accent: '#F9FAFB',
    rdnsHints: ['com.okex.wallet'],
  },
  {
    id: 'brave',
    name: 'Brave Wallet',
    family: 'evm',
    subtitle: 'Built-in browser wallet',
    installUrl: 'https://brave.com/wallet/',
    accent: '#FB542B',
    rdnsHints: ['com.brave.wallet'],
  },
  {
    id: 'rainbow',
    name: 'Rainbow',
    family: 'evm',
    subtitle: 'Ethereum & L2 wallet',
    installUrl: 'https://rainbow.me/',
    accent: '#10B981',
    rdnsHints: ['me.rainbow'],
  },
  {
    id: 'phantom',
    name: 'Phantom',
    family: 'solana',
    subtitle: 'Solana, SPL & Multi-chain',
    installUrl: 'https://phantom.app/download',
    accent: '#AB9FF2',
  },
  {
    id: 'solflare',
    name: 'Solflare',
    family: 'solana',
    subtitle: 'Solana native Web3 wallet',
    installUrl: 'https://solflare.com/download',
    accent: '#FC7226',
  },
  {
    id: 'backpack',
    name: 'Backpack',
    family: 'solana',
    subtitle: 'Solana & xNFT wallet',
    installUrl: 'https://backpack.app/downloads',
    accent: '#E33E3F',
  },
  {
    id: 'okx-sol',
    name: 'OKX Solana',
    family: 'solana',
    subtitle: 'OKX Solana connector',
    installUrl: 'https://www.okx.com/web3',
    accent: '#F9FAFB',
  },
  {
    id: 'unisat',
    name: 'Unisat',
    family: 'bitcoin',
    subtitle: 'Bitcoin SegWit / Taproot',
    installUrl: 'https://unisat.io/download',
    accent: '#F59E0B',
  },
  {
    id: 'xverse',
    name: 'Xverse',
    family: 'bitcoin',
    subtitle: 'Bitcoin, Ordinals & Stacks',
    installUrl: 'https://www.xverse.app/download',
    accent: '#EE7A30',
  },
  {
    id: 'leather',
    name: 'Leather',
    family: 'bitcoin',
    subtitle: 'Bitcoin & Stacks wallet',
    installUrl: 'https://leather.io/install-extension',
    accent: '#9CA3AF',
  },
];

export interface ConnectedWeb3Wallet {
  walletId: string;
  walletName: string;
  family: WalletFamily;
  address: string;
  chainId: string | null;
  chainName: string;
  nativeBalance: string | null;
  nativeSymbol: string;
  isReadOnly: boolean;
}

interface Eip1193Provider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  on?: (event: string, handler: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, handler: (...args: unknown[]) => void) => void;
  isMetaMask?: boolean;
  isCoinbaseWallet?: boolean;
  isRabby?: boolean;
  isTrust?: boolean;
  isBraveWallet?: boolean;
  isOkxWallet?: boolean;
  isRainbow?: boolean;
}

interface Eip6963ProviderDetail {
  info: { uuid: string; name: string; icon: string; rdns: string };
  provider: Eip1193Provider;
}

interface Web3Window {
  ethereum?: Eip1193Provider & { providers?: Eip1193Provider[] };
  phantom?: { solana?: { isPhantom?: boolean; connect: () => Promise<{ publicKey: { toString(): string } }>; disconnect?: () => Promise<void> } };
  solana?: { isPhantom?: boolean; connect: () => Promise<{ publicKey: { toString(): string } }>; disconnect?: () => Promise<void> };
  solflare?: { connect: () => Promise<boolean>; publicKey?: { toString(): string }; disconnect?: () => Promise<void> };
  backpack?: { connect: () => Promise<{ publicKey: { toString(): string } }>; disconnect?: () => Promise<void> };
  okxwallet?: { solana?: { connect: () => Promise<{ publicKey: { toString(): string } }>; disconnect?: () => Promise<void> } };
  unisat?: { requestAccounts: () => Promise<string[]>; getBalance?: () => Promise<{ total?: number }> };
  XverseProviders?: { BitcoinProvider?: { request?: (method: string, params: unknown) => Promise<unknown> } };
  LeatherProvider?: { request: (method: string, params?: unknown) => Promise<{ result?: { addresses?: Array<{ address?: string; type?: string }> } }> };
}

interface Web3WalletContextValue {
  connected: ConnectedWeb3Wallet | null;
  modalOpen: boolean;
  connectingId: string | null;
  error: string | null;
  detectedWalletIds: Set<string>;
  openModal: () => void;
  closeModal: () => void;
  connectWallet: (walletId: string) => Promise<void>;
  connectWatchAddress: (address: string) => void;
  switchEvmChain: (chainIdHex: string) => Promise<void>;
  disconnect: () => void;
  clearError: () => void;
}

const STORAGE_KEY = 'exchanger_web3_wallet_v1';

const Web3WalletContext = createContext<Web3WalletContextValue | null>(null);

export function shortenWalletAddress(address: string, chars = 4): string {
  if (!address || address.length <= chars * 2 + 3) return address;
  return `${address.slice(0, chars + 2)}…${address.slice(-chars)}`;
}

function getChainMeta(chainIdHex: string | null): EvmChainInfo | undefined {
  if (!chainIdHex) return undefined;
  const normalized = chainIdHex.toLowerCase();
  return SUPPORTED_EVM_CHAINS.find((c) => c.id.toLowerCase() === normalized);
}

function formatWeiToEth(weiHex: string): string {
  try {
    const wei = BigInt(weiHex);
    const whole = wei / 10n ** 18n;
    const frac = (wei % 10n ** 18n).toString().padStart(18, '0').slice(0, 4);
    return `${whole.toString()}.${frac}`;
  } catch {
    return '0.0000';
  }
}

export function validateWatchAddress(raw: string): { valid: boolean; family: WalletFamily; chainName: string } {
  const addr = raw.trim();
  if (/^0x[a-fA-F0-9]{40}$/.test(addr)) {
    return { valid: true, family: 'evm', chainName: 'EVM (Watch-Only)' };
  }
  if (/^(bc1[ac-hj-np-z02-9]{11,71}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/.test(addr)) {
    return { valid: true, family: 'bitcoin', chainName: 'Bitcoin (Watch-Only)' };
  }
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr)) {
    return { valid: true, family: 'solana', chainName: 'Solana (Watch-Only)' };
  }
  return { valid: false, family: 'watch', chainName: 'Unknown' };
}

export function formatWalletError(err: unknown, fallback: string): string {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? (err as { code?: unknown }).code
      : undefined;
  const rawMsg =
    err instanceof Error
      ? err.message
      : err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string'
        ? (err as { message: string }).message
        : '';

  if (code === 4001) {
    return 'Connection rejected in your wallet popup. Open your wallet and approve the request to connect.';
  }
  if (code === -32002) {
    return 'A connection request is already open in your wallet extension. Click the extension icon to approve it.';
  }
  if (code === 4902) {
    return 'This network is not added in your wallet yet. Add it inside your wallet extension first.';
  }
  if (rawMsg) return rawMsg;
  return fallback;
}

function loadSavedWallet(): ConnectedWeb3Wallet | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as ConnectedWeb3Wallet;
  } catch {
    return null;
  }
}

export function Web3WalletProvider({ children }: { children: React.ReactNode }) {
  const [connected, setConnected] = useState<ConnectedWeb3Wallet | null>(() => loadSavedWallet());
  const [modalOpen, setModalOpen] = useState(false);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [eip6963Providers, setEip6963Providers] = useState<Eip6963ProviderDetail[]>([]);
  const [activeEvmProvider, setActiveEvmProvider] = useState<Eip1193Provider | null>(null);

  // Discover EIP-6963 injected EVM wallets cleanly without collisions
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onAnnounce = (ev: Event) => {
      const detail = (ev as CustomEvent<Eip6963ProviderDetail>).detail;
      if (!detail?.info?.uuid || !detail?.provider) return;
      setEip6963Providers((prev) =>
        prev.some((p) => p.info.uuid === detail.info.uuid) ? prev : [...prev, detail],
      );
    };
    window.addEventListener('eip6963:announceProvider', onAnnounce);
    window.dispatchEvent(new Event('eip6963:requestProvider'));
    return () => {
      window.removeEventListener('eip6963:announceProvider', onAnnounce);
    };
  }, []);

  // Persist public metadata only (never keys/secrets)
  useEffect(() => {
    try {
      if (connected) {
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(connected));
      } else {
        sessionStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }, [connected]);

  const resolveEvmProvider = useCallback(
    (walletId: string): Eip1193Provider | null => {
      const meta = WALLET_CATALOG.find((w) => w.id === walletId);
      if (meta?.rdnsHints) {
        const match = eip6963Providers.find((p) =>
          meta.rdnsHints!.some((hint) => p.info.rdns?.toLowerCase().includes(hint)),
        );
        if (match) return match.provider;
      }
      const w = window as unknown as Web3Window;
      const list = w.ethereum?.providers ?? (w.ethereum ? [w.ethereum] : []);
      if (walletId === 'metamask') return list.find((p) => p.isMetaMask && !p.isRabby && !p.isBraveWallet) ?? null;
      if (walletId === 'coinbase') return list.find((p) => p.isCoinbaseWallet) ?? null;
      if (walletId === 'rabby') return list.find((p) => p.isRabby) ?? null;
      if (walletId === 'trust') return list.find((p) => p.isTrust) ?? null;
      if (walletId === 'brave') return list.find((p) => p.isBraveWallet) ?? null;
      if (walletId === 'rainbow') return list.find((p) => p.isRainbow) ?? null;
      if (walletId === 'okx-evm') return list.find((p) => p.isOkxWallet) ?? null;
      return list[0] ?? null;
    },
    [eip6963Providers],
  );

  // Detect installed browser extensions
  const detectedWalletIds = new Set<string>();
  if (typeof window !== 'undefined') {
    const w = window as unknown as Web3Window;
    for (const entry of WALLET_CATALOG) {
      if (entry.family === 'evm' && resolveEvmProvider(entry.id)) {
        detectedWalletIds.add(entry.id);
      }
      if (entry.id === 'phantom' && (w.phantom?.solana || w.solana?.isPhantom)) {
        detectedWalletIds.add(entry.id);
      }
      if (entry.id === 'solflare' && w.solflare) detectedWalletIds.add(entry.id);
      if (entry.id === 'backpack' && w.backpack) detectedWalletIds.add(entry.id);
      if (entry.id === 'okx-sol' && w.okxwallet?.solana) detectedWalletIds.add(entry.id);
      if (entry.id === 'unisat' && w.unisat) detectedWalletIds.add(entry.id);
      if (entry.id === 'xverse' && w.XverseProviders?.BitcoinProvider) {
        detectedWalletIds.add(entry.id);
      }
      if (entry.id === 'leather' && w.LeatherProvider) detectedWalletIds.add(entry.id);
    }
  }

  // Listen for live EVM account/network switches
  useEffect(() => {
    if (!activeEvmProvider?.on) return;
    const handleAccounts = (accountsRaw: unknown) => {
      const accounts = Array.isArray(accountsRaw) ? (accountsRaw as string[]) : [];
      if (accounts.length === 0) {
        setConnected(null);
        setActiveEvmProvider(null);
        return;
      }
      setConnected((prev) => (prev ? { ...prev, address: accounts[0] } : prev));
    };
    const handleChain = (chainIdRaw: unknown) => {
      const cid = typeof chainIdRaw === 'string' ? chainIdRaw : null;
      const meta = getChainMeta(cid);
      setConnected((prev) =>
        prev
          ? {
              ...prev,
              chainId: cid,
              chainName: meta?.name ?? `Chain ${cid ?? ''}`,
              nativeSymbol: meta?.symbol ?? 'ETH',
            }
          : prev,
      );
    };
    activeEvmProvider.on('accountsChanged', handleAccounts);
    activeEvmProvider.on('chainChanged', handleChain);
    return () => {
      activeEvmProvider.removeListener?.('accountsChanged', handleAccounts);
      activeEvmProvider.removeListener?.('chainChanged', handleChain);
    };
  }, [activeEvmProvider]);

  const connectWallet = useCallback(
    async (walletId: string) => {
      setError(null);
      const meta = WALLET_CATALOG.find((w) => w.id === walletId);
      if (!meta) return;

      setConnectingId(walletId);
      try {
        const w = window as unknown as Web3Window;

        if (meta.family === 'evm') {
          const provider = resolveEvmProvider(walletId);
          if (!provider) {
            throw new Error(
              `${meta.name} extension was not detected in this browser. Install it to connect directly or use Watch-Only Address mode.`,
            );
          }
          const accounts = (await provider.request({ method: 'eth_requestAccounts' })) as string[];
          if (!accounts?.[0]) throw new Error('No account returned by wallet.');
          const chainIdHex = (await provider.request({ method: 'eth_chainId' })) as string;
          const chainMeta = getChainMeta(chainIdHex);
          let nativeBalance: string | null = null;
          try {
            const balHex = (await provider.request({
              method: 'eth_getBalance',
              params: [accounts[0], 'latest'],
            })) as string;
            nativeBalance = formatWeiToEth(balHex);
          } catch {
            nativeBalance = null;
          }
          setActiveEvmProvider(provider);
          setConnected({
            walletId: meta.id,
            walletName: meta.name,
            family: 'evm',
            address: accounts[0],
            chainId: chainIdHex,
            chainName: chainMeta?.name ?? `EVM Chain ${chainIdHex}`,
            nativeBalance,
            nativeSymbol: chainMeta?.symbol ?? 'ETH',
            isReadOnly: false,
          });
          setModalOpen(false);
          return;
        }

        if (meta.family === 'solana') {
          let address = '';
          if (walletId === 'phantom') {
            const sol = w.phantom?.solana ?? (w.solana?.isPhantom ? w.solana : undefined);
            if (!sol) throw new Error('Phantom extension not detected. Install Phantom or use Watch-Only.');
            const resp = await sol.connect();
            address = resp.publicKey.toString();
          } else if (walletId === 'solflare') {
            if (!w.solflare) throw new Error('Solflare extension not detected. Install Solflare or use Watch-Only.');
            await w.solflare.connect();
            address = w.solflare.publicKey?.toString() ?? '';
          } else if (walletId === 'backpack') {
            if (!w.backpack) throw new Error('Backpack extension not detected. Install Backpack or use Watch-Only.');
            const resp = await w.backpack.connect();
            address = resp.publicKey.toString();
          } else if (walletId === 'okx-sol') {
            if (!w.okxwallet?.solana) throw new Error('OKX Solana wallet not detected.');
            const resp = await w.okxwallet.solana.connect();
            address = resp.publicKey.toString();
          }
          if (!address) throw new Error('No Solana public key returned.');
          setConnected({
            walletId: meta.id,
            walletName: meta.name,
            family: 'solana',
            address,
            chainId: 'solana-mainnet',
            chainName: 'Solana Mainnet-Beta',
            nativeBalance: null,
            nativeSymbol: 'SOL',
            isReadOnly: false,
          });
          setModalOpen(false);
          return;
        }

        if (meta.family === 'bitcoin') {
          let address = '';
          let balanceBtc: string | null = null;
          if (walletId === 'unisat') {
            if (!w.unisat) throw new Error('Unisat extension not detected. Install Unisat or use Watch-Only.');
            const accounts = await w.unisat.requestAccounts();
            address = accounts[0] ?? '';
            try {
              const b = await w.unisat.getBalance?.();
              if (typeof b?.total === 'number') {
                balanceBtc = (b.total / 1e8).toFixed(6);
              }
            } catch {
              balanceBtc = null;
            }
          } else if (walletId === 'leather') {
            if (!w.LeatherProvider) throw new Error('Leather extension not detected. Install Leather or use Watch-Only.');
            const resp = await w.LeatherProvider.request('getAddresses');
            const btc = resp?.result?.addresses?.find((a) => a.address?.startsWith('bc1') || a.type === 'p2wpkh');
            address = btc?.address ?? resp?.result?.addresses?.[0]?.address ?? '';
          } else if (walletId === 'xverse') {
            if (!w.XverseProviders?.BitcoinProvider) {
              throw new Error('Xverse extension not detected. Install Xverse or use Watch-Only.');
            }
            const resp = (await w.XverseProviders.BitcoinProvider.request?.('getAddresses', {
              purposes: ['payment', 'ordinals'],
            })) as { result?: { addresses?: Array<{ address?: string }> } } | undefined;
            address = resp?.result?.addresses?.[0]?.address ?? '';
          }
          if (!address) throw new Error('No Bitcoin address returned.');
          setConnected({
            walletId: meta.id,
            walletName: meta.name,
            family: 'bitcoin',
            address,
            chainId: 'bitcoin-mainnet',
            chainName: 'Bitcoin Mainnet',
            nativeBalance: balanceBtc,
            nativeSymbol: 'BTC',
            isReadOnly: false,
          });
          setModalOpen(false);
        }
      } catch (err) {
        setError(formatWalletError(err, 'Wallet connection rejected or failed.'));
      } finally {
        setConnectingId(null);
      }
    },
    [resolveEvmProvider],
  );

  const connectWatchAddress = useCallback((rawAddress: string) => {
    setError(null);
    const trimmed = rawAddress.trim();
    const check = validateWatchAddress(trimmed);
    if (!check.valid) {
      setError('Enter a valid public EVM (0x...), Solana, or Bitcoin (bc1.../1.../3...) address.');
      return;
    }
    setConnected({
      walletId: 'watch',
      walletName: 'Watch-Only Address',
      family: check.family,
      address: trimmed,
      chainId: null,
      chainName: check.chainName,
      nativeBalance: null,
      nativeSymbol: check.family === 'bitcoin' ? 'BTC' : check.family === 'solana' ? 'SOL' : 'ETH',
      isReadOnly: true,
    });
    setModalOpen(false);
  }, []);

  const switchEvmChain = useCallback(
    async (chainIdHex: string) => {
      if (!activeEvmProvider) return;
      setError(null);
      try {
        await activeEvmProvider.request({
          method: 'wallet_switchEthereumChain',
          params: [{ chainId: chainIdHex }],
        });
        const meta = getChainMeta(chainIdHex);
        setConnected((prev) =>
          prev
            ? {
                ...prev,
                chainId: chainIdHex,
                chainName: meta?.name ?? `EVM Chain ${chainIdHex}`,
                nativeSymbol: meta?.symbol ?? 'ETH',
              }
            : prev,
        );
      } catch (err) {
        setError(formatWalletError(err, 'Unable to switch network in connected wallet.'));
      }
    },
    [activeEvmProvider],
  );

  const disconnect = useCallback(() => {
    const w = window as unknown as Web3Window;
    try {
      if (connected?.walletId === 'phantom') void w.phantom?.solana?.disconnect?.();
      if (connected?.walletId === 'solflare') void w.solflare?.disconnect?.();
      if (connected?.walletId === 'backpack') void w.backpack?.disconnect?.();
    } catch {
      // ignore provider disconnect failure
    }
    setActiveEvmProvider(null);
    setConnected(null);
    setError(null);
  }, [connected?.walletId]);

  return (
    <Web3WalletContext.Provider
      value={{
        connected,
        modalOpen,
        connectingId,
        error,
        detectedWalletIds,
        openModal: () => {
          setError(null);
          setModalOpen(true);
        },
        closeModal: () => setModalOpen(false),
        connectWallet,
        connectWatchAddress,
        switchEvmChain,
        disconnect,
        clearError: () => setError(null),
      }}
    >
      {children}
    </Web3WalletContext.Provider>
  );
}

export function useWeb3Wallet(): Web3WalletContextValue {
  const ctx = useContext(Web3WalletContext);
  if (!ctx) throw new Error('useWeb3Wallet must be used inside Web3WalletProvider');
  return ctx;
}
