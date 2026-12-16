export interface FeatureFlagConfig {
  name: string;
  enabled: boolean;
  rolloutPercentage: number; // 0-100
  allowedTenants?: string[];
}

const DEFAULT_FLAGS: Record<string, FeatureFlagConfig> = {
  online_payment_v2: {
    name: 'online_payment_v2',
    enabled: true,
    rolloutPercentage: 100,
  },
  waitlist_auto_offer: {
    name: 'waitlist_auto_offer',
    enabled: true,
    rolloutPercentage: 100,
  },
  gradual_new_calendar_ui: {
    name: 'gradual_new_calendar_ui',
    enabled: true,
    rolloutPercentage: 25,
  },
};

function hashSeed(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 100;
}

export function isFeatureEnabled(
  flagName: string,
  context?: { tenantId?: string; userId?: string },
  overrides?: Record<string, FeatureFlagConfig>,
): boolean {
  const registry = { ...DEFAULT_FLAGS, ...overrides };
  const flag = registry[flagName];
  if (!flag || !flag.enabled) {
    return false;
  }

  if (context?.tenantId && flag.allowedTenants?.includes(context.tenantId)) {
    return true;
  }

  if (flag.rolloutPercentage >= 100) return true;
  if (flag.rolloutPercentage <= 0) return false;

  const seed = context?.userId ?? context?.tenantId ?? 'anonymous';
  return hashSeed(`${flagName}:${seed}`) < flag.rolloutPercentage;
}
