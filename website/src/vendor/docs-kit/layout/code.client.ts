document.addEventListener('click', event => {
const button = (event.target as Element | null)?.closest<HTMLButtonElement>('.code-copy');
if (!button?.dataset.code) return;
void navigator.clipboard.writeText(button.dataset.code).then(() => { button.dataset.copied = ''; setTimeout(() => { delete button.dataset.copied; }, 1500); });
});
