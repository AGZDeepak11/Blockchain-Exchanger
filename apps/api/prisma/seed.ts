import { Algorithm, hash as argon2Hash } from '@node-rs/argon2';
import {
  AssetType,
  KycStatus,
  LedgerAccountType,
  LedgerEntryDirection,
  LedgerTransactionType,
  PairStatus,
  PrismaClient,
  RoleType,
  TransferStatus,
  UserStatus,
} from '@prisma/client';

const prisma = new PrismaClient();

async function ensureUserWithSimulatedBalances(params: {
  email: string;
  username: string;
  password: string;
  roles: RoleType[];
  feeTierId: string;
  assetsBySymbol: Record<string, { id: string; symbol: string }>;
  initialBalances: Record<string, string>;
  kycApproved?: boolean;
}) {
  const existing = await prisma.user.findUnique({ where: { email: params.email } });
  if (existing) {
    return existing;
  }

  const passwordHash = await argon2Hash(params.password, {
    algorithm: Algorithm.Argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });

  return prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email: params.email,
        username: params.username,
        passwordHash,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
        isSimulatedAccount: true,
        feeTierId: params.feeTierId,
        roles: {
          create: params.roles.map((role) => ({ role })),
        },
        kycRecords: {
          create: {
            status: params.kycApproved ? KycStatus.APPROVED : KycStatus.NOT_STARTED,
            level: params.kycApproved ? 2 : 0,
            fullName: params.username,
            countryCode: 'US',
            reviewedAt: params.kycApproved ? new Date() : null,
          },
        },
      },
    });

    for (const [symbol, asset] of Object.entries(params.assetsBySymbol)) {
      const amount = params.initialBalances[symbol] ?? '0';
      const hasCredit = Number(amount) > 0;

      const availAcc = await tx.ledgerAccount.create({
        data: {
          userId: user.id,
          assetId: asset.id,
          accountType: LedgerAccountType.USER_AVAILABLE,
          code: `USR:${user.id}:${symbol}:AVAILABLE`,
          balance: amount,
        },
      });

      await tx.ledgerAccount.create({
        data: {
          userId: user.id,
          assetId: asset.id,
          accountType: LedgerAccountType.USER_LOCKED,
          code: `USR:${user.id}:${symbol}:LOCKED`,
          balance: '0',
        },
      });

      await tx.wallet.create({
        data: {
          userId: user.id,
          assetId: asset.id,
          availableBalance: amount,
          lockedBalance: '0',
          isSimulated: true,
        },
      });

      if (hasCredit) {
        const poolAcc = await tx.ledgerAccount.findUniqueOrThrow({
          where: { code: `SYS:${symbol}:${LedgerAccountType.SIMULATED_DEPOSIT_POOL}` },
        });
        const nextPoolBal = (Number(poolAcc.balance.toFixed()) - Number(amount)).toString();

        await tx.ledgerAccount.update({
          where: { id: poolAcc.id },
          data: { balance: nextPoolBal },
        });

        const deposit = await tx.deposit.create({
          data: {
            userId: user.id,
            assetId: asset.id,
            amount,
            status: TransferStatus.COMPLETED,
            idempotencyKey: `seed-dep:${user.id}:${symbol}`,
            isSimulated: true,
            referenceNote: 'SEEDED_DEV_SIMULATION_FIXTURE',
            completedAt: new Date(),
          },
        });

        await tx.ledgerTransaction.create({
          data: {
            idempotencyKey: `seed-ledger:${user.id}:${symbol}`,
            txType: LedgerTransactionType.SIMULATED_DEPOSIT,
            referenceType: 'DEPOSIT',
            referenceId: deposit.id,
            description: `Seeded simulation balance: ${amount} ${symbol}`,
            entries: {
              create: [
                {
                  accountId: poolAcc.id,
                  assetId: asset.id,
                  direction: LedgerEntryDirection.DEBIT,
                  amount,
                  balanceAfter: nextPoolBal,
                },
                {
                  accountId: availAcc.id,
                  assetId: asset.id,
                  direction: LedgerEntryDirection.CREDIT,
                  amount,
                  balanceAfter: amount,
                },
              ],
            },
          },
        });
      }
    }

    return user;
  });
}

async function main() {
  console.log('[SEED] Initializing VISIONX EXCHANGE simulation fixtures...');

  const standardTier = await prisma.feeTier.upsert({
    where: { name: 'VIP_0_STANDARD' },
    update: {},
    create: {
      name: 'VIP_0_STANDARD',
      minVolume30d: '0',
      makerFeeRate: '0.00100000',
      takerFeeRate: '0.00150000',
      isDefault: true,
    },
  });

  const assetDefs = [
    {
      symbol: 'USDT',
      name: 'Tether USD (Simulated)',
      assetType: AssetType.STABLECOIN,
      decimals: 6,
      minSimulatedDeposit: '10',
      minSimulatedWithdraw: '10',
    },
    {
      symbol: 'BTC',
      name: 'Bitcoin (Simulated)',
      assetType: AssetType.CRYPTO,
      decimals: 8,
      minSimulatedDeposit: '0.0001',
      minSimulatedWithdraw: '0.0005',
    },
    {
      symbol: 'ETH',
      name: 'Ethereum (Simulated)',
      assetType: AssetType.CRYPTO,
      decimals: 8,
      minSimulatedDeposit: '0.005',
      minSimulatedWithdraw: '0.01',
    },
    {
      symbol: 'SOL',
      name: 'Solana (Simulated)',
      assetType: AssetType.CRYPTO,
      decimals: 6,
      minSimulatedDeposit: '0.1',
      minSimulatedWithdraw: '0.2',
    },
  ];

  const assetsBySymbol: Record<string, { id: string; symbol: string }> = {};
  for (const def of assetDefs) {
    const asset = await prisma.asset.upsert({
      where: { symbol: def.symbol },
      update: { name: def.name, decimals: def.decimals },
      create: def,
    });
    assetsBySymbol[def.symbol] = asset;

    const systemAccountTypes: LedgerAccountType[] = [
      LedgerAccountType.SYSTEM_CLEARING,
      LedgerAccountType.SYSTEM_FEE_REVENUE,
      LedgerAccountType.SIMULATED_DEPOSIT_POOL,
      LedgerAccountType.SIMULATED_WITHDRAWAL_POOL,
    ];

    for (const accountType of systemAccountTypes) {
      const code = `SYS:${def.symbol}:${accountType}`;
      await prisma.ledgerAccount.upsert({
        where: { code },
        update: {},
        create: {
          assetId: asset.id,
          accountType,
          code,
          balance: '0',
        },
      });
    }
  }

  const pairDefs = [
    {
      symbol: 'BTC/USDT',
      baseSymbol: 'BTC',
      quoteSymbol: 'USDT',
      basePrecision: 6,
      quotePrecision: 2,
      tickSize: '0.01',
      stepSize: '0.00001',
      minOrderQty: '0.0001',
      maxOrderQty: '100',
      minNotional: '10',
      makerFeeRate: '0.001',
      takerFeeRate: '0.0015',
    },
    {
      symbol: 'ETH/USDT',
      baseSymbol: 'ETH',
      quoteSymbol: 'USDT',
      basePrecision: 5,
      quotePrecision: 2,
      tickSize: '0.01',
      stepSize: '0.0001',
      minOrderQty: '0.001',
      maxOrderQty: '1000',
      minNotional: '10',
      makerFeeRate: '0.001',
      takerFeeRate: '0.0015',
    },
    {
      symbol: 'SOL/USDT',
      baseSymbol: 'SOL',
      quoteSymbol: 'USDT',
      basePrecision: 3,
      quotePrecision: 2,
      tickSize: '0.01',
      stepSize: '0.01',
      minOrderQty: '0.1',
      maxOrderQty: '10000',
      minNotional: '10',
      makerFeeRate: '0.001',
      takerFeeRate: '0.0015',
    },
  ];

  for (const p of pairDefs) {
    await prisma.tradingPair.upsert({
      where: { symbol: p.symbol },
      update: {},
      create: {
        symbol: p.symbol,
        baseAssetId: assetsBySymbol[p.baseSymbol].id,
        quoteAssetId: assetsBySymbol[p.quoteSymbol].id,
        status: PairStatus.ACTIVE,
        basePrecision: p.basePrecision,
        quotePrecision: p.quotePrecision,
        tickSize: p.tickSize,
        stepSize: p.stepSize,
        minOrderQty: p.minOrderQty,
        maxOrderQty: p.maxOrderQty,
        minNotional: p.minNotional,
        makerFeeRate: p.makerFeeRate,
        takerFeeRate: p.takerFeeRate,
      },
    });
  }

  // Internal liquidity bot fixture only (for order-book depth quotes; never surfaced as a demo user login).
  // Real users register via Sign Up, Google OAuth, or Email verification with $0.00 starting balances.
  await ensureUserWithSimulatedBalances({
    email: 'liquidity-bot@visionx.local',
    username: 'sandbox_liquidity',
    password: 'LiquidityBot!2026',
    roles: [RoleType.LIQUIDITY_BOT],
    feeTierId: standardTier.id,
    assetsBySymbol,
    kycApproved: true,
    initialBalances: {
      USDT: '2000000',
      BTC: '25',
      ETH: '500',
      SOL: '10000',
    },
  });

  console.log('[SEED] Market pairs, assets, fee tiers, and internal liquidity seeded successfully.');
}

main()
  .catch((err) => {
    console.error('[SEED] Failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
