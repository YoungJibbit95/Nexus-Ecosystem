// Do not block first paint or request unused typefaces on mobile connections.
const faces = ['Inter', 'Poppins', 'Outfit', 'Space Grotesk', 'DM Sans', 'Manrope', 'Sora', 'Fira Code', 'JetBrains Mono']
export function loadMobileFont(family: string) {
  const name = family.split(',')[0].replace(/['"]/g, '').trim()
  if (!faces.includes(name) || document.querySelector('link[data-nx-font="' + name + '"]')) return
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.dataset.nxFont = name
  link.href = 'https://fonts.googleapis.com/css2?family=' + name.replace(/ /g, '+') + ':wght@400;500;600;700&display=swap'
  link.onerror = () => link.remove()
  document.head.appendChild(link)
}
