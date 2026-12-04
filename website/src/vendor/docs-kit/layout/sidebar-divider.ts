type Page = Element & { updateComplete?: Promise<unknown> };

export async function extendSidebarDividers(app: HTMLElement & { updateComplete: Promise<unknown>; page: Page | null }) {
  await app.updateComplete;
  const page = app.page;
  if (!page || !app.isConnected) return;
  const columns = app.querySelector<Page>('ds-page.docs-columns');
  await columns?.updateComplete;
  const nav = page.shadowRoot?.querySelector('[part="nav"]');
  const leftHandle = page.shadowRoot?.querySelector('[part="resize"]');
  const rightHandle = page.shadowRoot?.querySelector('[part="resize-aside"]');
  const contentsHandle = columns?.shadowRoot?.querySelector('[part="resize-aside"]');
  const article = columns?.shadowRoot?.querySelector('[part="main"]');
  const contents = columns?.shadowRoot?.querySelector('[part="aside"]');
  const flow = app.hasAttribute('flow');

  function makeRail(getHandle: () => Element | null | undefined) {
    const rail = document.createElement('span');
    rail.slot = 'bar';
    rail.className = 'docs-resize-rail';
    rail.setAttribute('aria-hidden', 'true');
    Object.assign(rail.style, {
      position: flow ? 'fixed' : 'absolute', top: '0', cursor: 'col-resize', touchAction: 'none',
      background: 'linear-gradient(to right, transparent 50%, var(--docs-divider-ink, var(--ds-line-color, var(--ds-app-line))) 50% calc(50% + 1px), transparent calc(50% + 1px))',
    });
    rail.addEventListener('pointerdown', event => {
      const handle = getHandle();
      if (!handle || event.button !== 0) return;
      event.preventDefault();
      handle.dispatchEvent(new PointerEvent('pointerdown', event));
    });
    rail.addEventListener('dblclick', event => {
      getHandle()?.dispatchEvent(new MouseEvent('dblclick', event));
    });
    app.append(rail);
    return rail;
  }

  const activeRightHandle = () => {
    const outerContents = app.querySelector('[slot="aside"]');
    return rightHandle?.getBoundingClientRect().width && outerContents?.getBoundingClientRect().width
      ? rightHandle : contentsHandle;
  };
  const left = makeRail(() => leftHandle);
  const right = makeRail(activeRightHandle);
  function align() {
    const frame = app.getBoundingClientRect();
    const offset = flow ? 0 : frame.left;
    const height = flow ? window.innerHeight : frame.height;
    const edges = [[left, leftHandle], [right, activeRightHandle()]] as const;
    for (const [rail, handle] of edges) {
      const box = handle?.getBoundingClientRect();
      rail.hidden = !box?.width;
      rail.toggleAttribute("data-active", Boolean(handle?.hasAttribute("data-dragging") || handle?.matches(":focus-visible")));
      if (!box?.width) continue;
      rail.style.left = `${box.left - offset}px`;
      rail.style.width = `${box.width}px`;
      rail.style.height = `${height}px`;
    }
  }
  const resize = new ResizeObserver(align);
  for (const element of [app, nav, leftHandle, rightHandle, contentsHandle, article, contents]) if (element) resize.observe(element);
  const active = new MutationObserver(align);
  for (const handle of [leftHandle, rightHandle, contentsHandle]) {
    if (!handle) continue;
    active.observe(handle, { attributes: true, attributeFilter: ["data-dragging"] });
    handle.addEventListener("focus", align);
    handle.addEventListener("blur", align);
  }
  align();
}
