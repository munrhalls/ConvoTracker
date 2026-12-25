// Copies a command. Without this file it can still be selected by hand.
for (const button of document.querySelectorAll('.command button')) {
  const command = button.parentNode.querySelector('code')
  button.hidden = !navigator.clipboard
  button.addEventListener('click',async () => {
    try {
      await navigator.clipboard.writeText(command.textContent)
      button.textContent = 'Copied'
    } catch {
      getSelection().selectAllChildren(command)
      button.textContent = 'Selected'
    }
    setTimeout(() => { button.textContent = 'Copy' },2000)
  })
}
