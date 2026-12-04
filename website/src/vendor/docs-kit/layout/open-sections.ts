const read = (key: string): string[] => { try { return JSON.parse(localStorage.getItem(key) ?? '[]') as string[]; } catch { return []; } };
const write = (key: string, ids: string[]) => { try { localStorage.setItem(key, JSON.stringify(ids)); return true; } catch { return false; } };

export function openSections(key: string) {
  const open = new Set(read(key));
  const here = new Set<string>();
  return {
    has: (id: string) => open.has(id) || here.has(id),
    show(id: string) { here.add(id); },
    set(id: string, expanded: boolean) {
      here.delete(id);
      if (expanded) open.add(id); else open.delete(id);
      write(key, [...open]);
    },
  };
}
