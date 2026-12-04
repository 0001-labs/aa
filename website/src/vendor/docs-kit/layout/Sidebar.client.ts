import '@ds1/3-unit/ds-sidebar';
import type { Sidebar } from '@ds1/3-unit/ds-sidebar';
import { mountDocsSidebar } from './sidebar-navigation';

const sidebar = document.querySelector<Sidebar>('ds-sidebar[data-entries]');
if (sidebar) mountDocsSidebar(sidebar);
