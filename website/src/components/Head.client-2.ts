  import { configureI18n } from '@0001-labs/design-system-1/ds1/1-root/i18n';
  configureI18n({ languages: ['en'], autoLoad: false, sharedWords: true });
  import '../../../src/aa.css';
  import { startScaling } from '@0001-labs/design-system-1/ds1/1-root/scaling';
  import '@0001-labs/design-system-1/ds1/1-root/grid';
  startScaling({ snap: 'layout' });
