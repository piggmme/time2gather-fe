// Delegation keeps native header menus usable after Astro page transitions.
document.addEventListener('click', (event) => {
  if (!(event.target instanceof Node)) return
  document.querySelectorAll<HTMLDetailsElement>('.t2g-site-header details[open]').forEach((menu) => {
    if (!menu.contains(event.target as Node)) menu.open = false
  })
})
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return
  document.querySelectorAll<HTMLDetailsElement>('.t2g-site-header details[open]').forEach((menu) => {
    menu.open = false
    menu.querySelector<HTMLElement>('summary')?.focus()
  })
})

document.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return
  const dialog = document.querySelector<HTMLDialogElement>('[data-account-dialog]')
  if (!dialog) return
  if (event.target === dialog) dialog.close()
  const trigger = event.target.closest('[data-account-open]')
  if (!trigger) return
  const menu = trigger.closest('details')
  if (menu) {
    menu.open = false
    menu.querySelector('summary')?.focus()
  }
  dialog.showModal()
})
