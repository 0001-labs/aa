import type { Sidebar, SidebarItem } from '@ds1/3-unit/ds-sidebar';
import { openSections } from './open-sections';
type Entry = { label: string; href?: string; isCurrent?: boolean; entries?: Entry[] };

export function mountDocsSidebar(sidebar: Sidebar) {
  const entries: Entry[] = JSON.parse(sidebar.dataset.entries ?? '[]');
  const open = openSections('docs-sidebar-open');
  const idOf = (entry: Entry, parent: string) => entry.href ?? `${parent}/${entry.label}`;
  function showCurrent(entries: Entry[], parent = ''): boolean {
    return entries.reduce((found, entry) => {
      const id = idOf(entry, parent);
      const holds = entry.entries ? showCurrent(entry.entries, id) : entry.isCurrent === true;
      if (holds && entry.entries) open.show(id);
      return found || holds;
    }, false);
  }
  function rows(entries: Entry[], depth = 0, parent = ''): SidebarItem[] {
    return entries.flatMap(entry => {
      const id = idOf(entry, parent);
      const item: SidebarItem = { id, label: entry.label, depth, href: entry.href, current: entry.isCurrent };
      if (!entry.entries) return [item];
      item.expanded = open.has(id);
      return [item, ...(item.expanded ? rows(entry.entries, depth + 1, id) : [])];
    });
  }
  const draw = () => { sidebar.items = rows(entries); };
  sidebar.addEventListener('sidebar-toggle', event => {
    const { id, expanded } = (event as CustomEvent).detail;
    open.set(id, expanded);
    draw();
    void sidebar.updateComplete.then(() => sidebar.focusItem(id));
  });
  showCurrent(entries);
  draw();
  void sidebar.updateComplete.then(() => sidebar.scrollToCurrent());
}
