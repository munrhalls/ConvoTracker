// Copies the command. Without this file the command can still be selected by hand.
const button = document.getElementById('copy'), command = document.getElementById('command')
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
