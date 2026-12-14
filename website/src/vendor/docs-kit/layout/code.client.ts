import { copyText } from '@ds1/1-root/copy-text';

document.addEventListener('click', async event => {
  const button = (event.target as Element | null)?.closest<HTMLButtonElement>('.code-block .code-copy, [data-copy-example]');
  if (!button) return;
  const lines = button.previousElementSibling?.querySelectorAll('code > .line');
  const text = lines?.length ? Array.from(lines, line => line.textContent).join('\n') : button.nextElementSibling?.textContent;
  if (!text || !await copyText(text)) return;
  button.dataset.copied = '';
  setTimeout(() => { delete button.dataset.copied; }, 1500);
});
