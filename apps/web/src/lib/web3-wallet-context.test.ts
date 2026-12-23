import { describe, expect, it } from 'vitest';
import {
  formatWalletError,
  shortenWalletAddress,
  validateWatchAddress,
} from './web3-wallet-context';

describe('Web3 Wallet Helpers', () => {
  it('shortens long wallet addresses cleanly', () => {
    expect(shortenWalletAddress('0x1234567890abcdef1234567890abcdef12345678')).toBe('0x1234…5678');
    expect(shortenWalletAddress('short')).toBe('short');
  });

  it('validates EVM, Bitcoin, and Solana watch-only public addresses', () => {
    expect(validateWatchAddress('0x71C7656EC7ab88b098defB751B7401B5f6d8976F')).toEqual({
      valid: true,
      family: 'evm',
      chainName: 'EVM (Watch-Only)',
    });
    expect(validateWatchAddress('bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4')).toEqual({
      valid: true,
      family: 'bitcoin',
      chainName: 'Bitcoin (Watch-Only)',
    });
    expect(validateWatchAddress('7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV')).toEqual({
      valid: true,
      family: 'solana',
      chainName: 'Solana (Watch-Only)',
    });
    expect(validateWatchAddress('not-a-valid-address').valid).toBe(false);
  });

  it('formats EIP-1193 plain object error codes cleanly', () => {
    expect(formatWalletError({ code: 4001, message: 'User rejected' }, 'fallback')).toContain(
      'rejected',
    );
    expect(formatWalletError({ code: -32002 }, 'fallback')).toContain('already open');
    expect(formatWalletError({ code: 4902 }, 'fallback')).toContain('not added');
    expect(formatWalletError({ message: 'Custom wallet error' }, 'fallback')).toBe(
      'Custom wallet error',
    );
    expect(formatWalletError(null, 'fallback')).toBe('fallback');
  });
});
