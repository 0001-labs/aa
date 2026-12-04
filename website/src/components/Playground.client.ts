  import '@0001-labs/design-system-1/ds1/4-page/ds-page';
  import { mountFront } from '../lib/front';
  const root = document.querySelector<HTMLElement>('[data-front-root]');
  if (root) mountFront(root);
