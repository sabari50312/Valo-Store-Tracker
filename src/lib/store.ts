// Turns Riot's raw storefront into what the screens render.
import { Accessory, Catalog, lookupAccessory } from './catalog';
import { CURRENCY, fetchPenalties, fetchStorefront, fetchWallet, json, Session } from './riot';

export type Item = {
  skinId: string | null;
  levelId: string;
  name: string;
  image: string | null;
  tierColor: string | null;
  tierIcon: string | null;
  price: number;
  basePrice?: number;
  discount?: number;
};

export type AccessoryOffer = Accessory & { id: string; price: number };

export type Bundle = { id: string; name: string; image: string | null; price: number; remaining: number; items: string[] };

export type Penalty = {
  id: string;
  kind: string;
  queues: string[];
  expiresAt: number | null;
  reason: string | null;
};

export type Store = {
  fetchedAt: number;
  wallet: { vp: number; kc: number; rad: number } | null; // null if the wallet call failed
  penalties: Penalty[];
  catalogMissing: boolean; // skin names/images unavailable (valorant-api.com down)
  daily: { remaining: number; items: Item[] };
  nightMarket: { remaining: number; items: Item[] } | null;
  accessories: { remaining: number; items: AccessoryOffer[] } | null;
  bundles: Bundle[];
};

const PENALTY_KINDS: [string, string][] = [
  ['QueueRestrictionEffect', 'Queue ban'],
  ['RiotRestrictionEffect', 'Account ban'],
  ['GameBanEffect', 'Game ban'],
  ['TextChatRestrictionEffect', 'Chat restriction'],
  ['VoiceChatRestrictionEffect', 'Voice restriction'],
  ['WarningEffect', 'Warning'],
];

const formatLabel = (raw: string) =>
  raw
    .toLowerCase()
    .split('_')
    .filter(Boolean)
    .map((w, i) => (i === 0 ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');

function parseExpiry(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw < 1e12 ? raw * 1000 : raw;
  if (typeof raw === 'string' && raw) {
    const ms = Date.parse(raw);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

function parsePenalties(raw: any): Penalty[] {
  const now = Date.now();
  const byKey = new Map<string, Penalty>();
  for (const [i, p] of (raw?.Penalties ?? []).entries()) {
    const expiresAt = parseExpiry(p?.Expiry);
    if (expiresAt !== null && expiresAt <= now) continue;

    const matched = PENALTY_KINDS.find(([key]) => p?.[key] != null);
    const kind = matched?.[1] ?? (typeof p?.PenaltyType === 'string' ? formatLabel(p.PenaltyType) : 'Restriction');
    const queues: string[] = Array.isArray(p?.QueueRestrictionEffect?.Queues)
      ? p.QueueRestrictionEffect.Queues.map((q: unknown) => formatLabel(String(q)))
      : [];
    const reason = typeof p?.Reason === 'string' && p.Reason ? formatLabel(p.Reason) : null;

    // Riot often returns separate penalty entries per queue/infraction with the same kind & expiry.
    const key = `${kind}:${expiresAt !== null ? Math.round(expiresAt / 1000) : 'perm'}`;
    const existing = byKey.get(key);
    if (existing) {
      for (const q of queues) if (!existing.queues.includes(q)) existing.queues.push(q);
      if (reason && existing.reason && !existing.reason.includes(reason)) existing.reason += `, ${reason}`;
      else existing.reason ??= reason;
    } else {
      byKey.set(key, { id: String(p?.ID ?? `${kind}-${i}`), kind, queues, expiresAt, reason });
    }
  }
  return Array.from(byKey.values()).sort((a, b) => (a.expiresAt ?? Infinity) - (b.expiresAt ?? Infinity));
}

/** Skin level ids currently on offer (daily + night market). Used by alerts too. */
export function offeredLevelIds(raw: any): string[] {
  const daily = raw.SkinsPanelLayout.SingleItemStoreOffers.map((o: any) => o.Rewards[0].ItemID);
  const night = (raw.BonusStore?.BonusStoreOffers ?? []).map((o: any) => o.Offer.Rewards[0].ItemID);
  return [...daily, ...night];
}

/** The storefront is required; the wallet, penalties and skin catalog are optional extras. */
export async function loadStore(session: Session, catalog: Catalog | null): Promise<{ store: Store; raw: any }> {
  const [raw, balances, rawPenalties] = await Promise.all([
    fetchStorefront(session),
    fetchWallet(session).catch(() => null),
    fetchPenalties(session).catch(() => null),
  ]);

  const item = (levelId: string, price: number): Item => {
    const skin = catalog?.byLevel.get(levelId);
    return {
      skinId: skin?.id ?? null,
      levelId,
      name: skin?.name ?? 'Unknown item',
      image: skin?.image ?? null,
      tierColor: skin?.tierColor ?? null,
      tierIcon: skin?.tierIcon ?? null,
      price,
    };
  };

  const panel = raw.SkinsPanelLayout;
  const daily = panel.SingleItemStoreOffers.map((o: any) => item(o.Rewards[0].ItemID, o.Cost[CURRENCY.VP]));

  const bonus = raw.BonusStore;
  const nightMarket = bonus
    ? {
        remaining: bonus.BonusStoreRemainingDurationInSeconds,
        items: bonus.BonusStoreOffers.map((o: any) => ({
          ...item(o.Offer.Rewards[0].ItemID, o.DiscountCosts[CURRENCY.VP]),
          basePrice: o.Offer.Cost[CURRENCY.VP],
          discount: o.DiscountPercent,
        })),
      }
    : null;

  const acc = raw.AccessoryStore;
  const accessories = acc
    ? {
        remaining: acc.AccessoryStoreRemainingDurationInSeconds,
        items: await Promise.all(
          acc.AccessoryStoreOffers.map(async (o: any) => {
            const reward = o.Offer.Rewards[0];
            const info = await lookupAccessory(reward.ItemTypeID, reward.ItemID);
            return { ...info, id: reward.ItemID, price: o.Offer.Cost[CURRENCY.KC] ?? Object.values<number>(o.Offer.Cost)[0] ?? 0 };
          }),
        ),
      }
    : null;

  const bundles = await Promise.all(
    (raw.FeaturedBundle?.Bundles ?? []).map(async (b: any) => {
      const info = await json(`https://valorant-api.com/v1/bundles/${b.DataAssetID}`).catch(() => null);
      return {
        id: b.DataAssetID,
        name: info?.data.displayName ?? 'Bundle',
        image: info?.data.displayIcon ?? null,
        price: b.TotalDiscountedCost?.[CURRENCY.VP] ?? 0,
        remaining: b.DurationRemainingInSeconds,
        items: b.Items.map((i: any) => catalog?.byLevel.get(i.Item.ItemID)?.name).filter(Boolean),
      };
    }),
  );

  return {
    raw,
    store: {
      fetchedAt: Date.now(),
      wallet: balances && {
        vp: balances[CURRENCY.VP] ?? 0,
        kc: balances[CURRENCY.KC] ?? 0,
        rad: balances[CURRENCY.RAD] ?? 0,
      },
      penalties: parsePenalties(rawPenalties),
      catalogMissing: !catalog,
      daily: { remaining: panel.SingleItemOffersRemainingDurationInSeconds, items: daily },
      nightMarket,
      accessories,
      bundles,
    },
  };
}
