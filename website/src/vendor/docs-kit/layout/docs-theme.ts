function applyDocsTheme() {
  let timer: ReturnType<typeof setTimeout>;
  function update() {
    const now = new Date();
    const light = now.getHours() >= 7 && now.getHours() < 19;
    const theme = light ? 'light' : 'dark';
    const root = document.documentElement;
    root.classList.toggle('light-theme', light);
    root.classList.toggle('dark-theme', !light);
    root.dataset.theme = theme;
    root.style.colorScheme = theme;
    const next = new Date(now);
    next.setHours(light ? 19 : 7, 0, 0, 0);
    if (next <= now) next.setDate(next.getDate() + 1);
    clearTimeout(timer);
    timer = setTimeout(update, next.getTime() - now.getTime());
  }
  update();
  window.addEventListener('focus', update);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) update(); });
}

export const docsTheme = `(${applyDocsTheme.toString()})();`;
