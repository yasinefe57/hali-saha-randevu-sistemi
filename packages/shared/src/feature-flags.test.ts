import { describe, it, expect } from 'vitest';
import { isFeatureEnabled } from './feature-flags';

describe('Faz 13 — Feature Flag ve Kademeli Yayın', () => {
  it('devre dışı flag için false döndürmelidir', () => {
    const enabled = isFeatureEnabled(
      'disabled_flag',
      { userId: 'u-1' },
      {
        disabled_flag: { name: 'disabled_flag', enabled: false, rolloutPercentage: 100 },
      },
    );
    expect(enabled).toBe(false);
  });

  it('allowedTenants listesindeki tenant için kademeli oran düşük olsa bile true döndürmelidir', () => {
    const enabled = isFeatureEnabled(
      'canary_feature',
      { tenantId: 'tenant-vip' },
      {
        canary_feature: {
          name: 'canary_feature',
          enabled: true,
          rolloutPercentage: 0,
          allowedTenants: ['tenant-vip'],
        },
      },
    );
    expect(enabled).toBe(true);
  });

  it('aynı kullanıcı için deterministik kademeli yayın sonucu üretmelidir', () => {
    const first = isFeatureEnabled('gradual_new_calendar_ui', { userId: 'user-42' });
    const second = isFeatureEnabled('gradual_new_calendar_ui', { userId: 'user-42' });
    expect(first).toBe(second);
  });
});
