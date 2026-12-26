for (const box of document.querySelectorAll('.compare')) {
    const slider = box.querySelector('input')
    slider.addEventListener('input', () => box.style.setProperty('--x', slider.value + '%'))
}

// Clips only run while they are on screen. With reduced motion they wait for the play button.
const still = matchMedia('(prefers-reduced-motion: reduce)').matches
const seen = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) isIntersecting ? target.play().catch(() => { target.controls = true }) : target.pause()
}, { threshold: 0.4 })
for (const clip of document.querySelectorAll('video')) still ? clip.controls = true : seen.observe(clip)

// App pictures move along by one while they are on screen, unless someone is looking closer or pressed Pause.
for (const reel of document.querySelectorAll('.reel')) {
    const strip = reel.querySelector('.strip'), button = reel.querySelector('button')
    if (still || strip.scrollWidth <= strip.clientWidth + 1) continue
    let paused = false, onScreen = false, touched = 0
    button.hidden = false
    button.addEventListener('click', () => { paused = !paused; button.textContent = paused ? 'Play' : 'Pause' })
    for (const kind of ['pointerdown', 'wheel', 'keydown']) strip.addEventListener(kind, () => { touched = Date.now() }, { passive: true })
    new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting }, { threshold: 0.4 }).observe(strip)
    setInterval(() => {
        if (paused || !onScreen || document.hidden || strip.matches(':hover, :focus-visible') || Date.now() - touched < 8000) return
        const step = strip.children[1].offsetLeft - strip.children[0].offsetLeft
        const atEnd = strip.scrollLeft + strip.clientWidth >= strip.scrollWidth - step / 2
        strip.scrollTo({ left: atEnd ? 0 : strip.scrollLeft + step, behavior: 'smooth' })
    }, 3500)
}

// Point at the photo and read its color, like the app does with the camera.
const portrait = document.getElementById('portrait'), photo = portrait.querySelector('img'), ring = portrait.querySelector('.ring')
const canvas = document.createElement('canvas'), size = 200
let pixels
function read(event) {
    if (!photo.complete || !photo.naturalWidth) return
    if (!pixels) {
        canvas.width = canvas.height = size
        const context = canvas.getContext('2d', { willReadFrequently: true })
        context.drawImage(photo, 0, 0, size, size)
        pixels = context.getImageData(0, 0, size, size).data
    }
    const box = photo.getBoundingClientRect(), x = (event.clientX - box.left) / box.width, y = (event.clientY - box.top) / box.height
    if (x < 0 || y < 0 || x >= 1 || y >= 1) return
    const at = (Math.floor(y * size) * size + Math.floor(x * size)) * 4
    const hex = '#' + [...pixels.slice(at, at + 3)].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase()
    ring.style.left = x * 100 + '%'
    ring.style.top = y * 100 + '%'
    portrait.style.setProperty('--pick', hex)
    document.getElementById('reading').textContent = hex
}
portrait.addEventListener('pointermove', read)
portrait.addEventListener('pointerdown', read)
