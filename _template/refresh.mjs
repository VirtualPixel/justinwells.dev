// Builds index.html from this folder, with what Thunderstore, the App Store and Google Play say today.
// .github/workflows/refresh.yml runs it daily. By hand: node _template/refresh.mjs
// A mod posted under the team shows up by itself. Its line comes from its Thunderstore description
// until settings.json has a better one. Nothing is written if a source is down.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'

process.chdir(new URL('..', import.meta.url).pathname)
const settings = JSON.parse(readFileSync('_template/settings.json', 'utf8'))
const seenFile = '_template/seen.json'
const seen = existsSync(seenFile) ? JSON.parse(readFileSync(seenFile, 'utf8')) : { downloads: 0, icons: {}, shots: {} }
const day = 86400e3, now = Date.now()

async function get(url) {
    const answer = await fetch(url, { signal: AbortSignal.timeout(30000) })
    if (!answer.ok) throw new Error(`${answer.status} from ${url}`)
    return answer
}
const plain = text => text.replace(/[\u2010-\u2015]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\u2026/g, '...')
const html = text => plain(String(text)).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const floor = (value, places) => String(Math.floor(value * 10 ** places + 1e-6) / 10 ** places)
const short = n => n >= 1e6 ? floor(n / 1e6, 2) + 'M' : n >= 1e3 ? floor(n / 1e3, 0) + 'K' : String(n)
const long = n => n >= 1e6 ? floor(n / 1e6, 1) + ' million' : Math.floor(n / 1e3) + ',000'

// Mods
const mods = []
for (const community of settings.mods.communities) {
    let url = `https://thunderstore.io/api/cyberstorm/listing/${community}/${settings.mods.team}/`
    while (url) {
        const page = await (await get(url)).json()
        mods.push(...page.results)
        url = page.next && new URL(page.next, url).href
    }
}
if (!mods.length) throw new Error('Thunderstore sent an empty list')
// A mod that gets retired leaves the list, but its downloads still happened.
const downloads = Math.max(seen.downloads, mods.reduce((sum, mod) => sum + mod.download_count, 0))
const isNew = mod => now - Date.parse(mod.datetime_created) < 45 * day
const shown = mods.filter(mod => !settings.mods.hide.includes(mod.name) && !mod.is_deprecated && !mod.is_nsfw)
    .sort((a, b) => isNew(b) - isNew(a) || b.download_count - a.download_count)

const nameOf = mod => settings.mods.names[mod.name] ?? mod.name.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2')
const lineOf = mod => settings.mods.lines[mod.name]
    ?? mod.description.replace(/ (for|in|on) (R\.E\.P\.O\.|REPO)( v[\d.]*\d)?/g, '').match(/^.*?[.!?](?=\s|$)|^.+$/s)[0]

mkdirSync('assets/mods', { recursive: true })
for (const mod of shown) {
    const file = `assets/mods/${mod.name}.webp`
    if (seen.icons[mod.name] === mod.icon_url && existsSync(file)) continue
    const raw = `${tmpdir()}/icon-${process.pid}.png`
    writeFileSync(raw, Buffer.from(await (await get(mod.icon_url)).arrayBuffer()))
    try { execFileSync('cwebp', ['-quiet', '-q', '84', '-resize', '128', '128', raw, '-o', file]) }
    catch (error) {
        if (error.code !== 'ENOENT') throw error
        execFileSync('magick', [raw, '-resize', '128x128', '-quality', '84', file])
    }
    unlinkSync(raw)
    seen.icons[mod.name] = mod.icon_url
}
const ledger = shown.map(mod => `<li><a href="https://thunderstore.io/c/${mod.community_identifier}/p/${mod.namespace}/${mod.name}/"><img src="/assets/mods/${mod.name}.webp" width="64" height="64" alt="" loading="lazy"><b>${html(nameOf(mod))}${isNew(mod) ? ' <i>New</i>' : ''}</b><span>${html(lineOf(mod))}</span><data value="${mod.download_count}">${short(mod.download_count)}</data></a></li>`).join('\n                ')

// Apps
const store = (await (await get(`https://itunes.apple.com/lookup?id=${settings.apps.appleArtist}&entity=software&country=us&limit=200`)).json())
    .results.filter(entry => entry.wrapperType === 'software')
const colorsense = store.find(app => app.bundleId === settings.apps.colorsense)
if (!colorsense) throw new Error('ColorSense is missing from the App Store answer')
const souper = store.find(app => app.bundleId === settings.apps.souper)

async function onPlay(id) {
    const url = `https://play.google.com/store/apps/details?id=${id}`
    const answer = await fetch(url, { signal: AbortSignal.timeout(30000) })
    if (answer.status === 404) return null
    if (!answer.ok) throw new Error(`${answer.status} from ${url}`)
    return url
}

// Store pictures live in this repo, so nobody's visit is reported to Apple.
async function pictures(app, folder) {
    const urls = app.screenshotUrls.map(url => url.replace(/[^/]+$/, '620x1344bb.webp'))
    const dir = `assets/apps/${folder}`
    if (JSON.stringify(seen.shots[folder]) !== JSON.stringify(urls) || !existsSync(dir)) {
        const files = await Promise.all(urls.map(async url => Buffer.from(await (await get(url)).arrayBuffer())))
        mkdirSync(dir, { recursive: true })
        for (const old of readdirSync(dir)) unlinkSync(`${dir}/${old}`)
        files.forEach((bytes, i) => writeFileSync(`${dir}/${pictureName(urls[i], i)}`, bytes))
        seen.shots[folder] = urls
    }
    return urls.map((url, i) => {
        const stem = url.split('/').at(-2).replace(/\.\w+$/, '')
        return { src: `/${dir}/${pictureName(url, i)}`, alt: settings.apps.alt[stem] ?? `${app.trackName}, picture ${i + 1} of ${urls.length}` }
    })
}
// Part of the store's own id is in the name, so a new picture is never hidden by an old cached one.
const pictureName = (url, i) => `${i + 1}-${url.match(/([0-9a-f]{8})-[0-9a-f-]{27}/)?.[1] ?? 'a'}.webp`

const reel = (name, shots, height = 1344) => `<div class="reel" role="group" aria-label="Pictures of ${html(name)}">
                    <div class="strip" tabindex="0">
                        ${shots.map(shot => `<img src="${shot.src}" width="620" height="${height}" alt="${html(shot.alt)}" loading="lazy">`).join('\n                        ')}
                    </div>
                    <button type="button" hidden>Pause</button>
                </div>`
const buttons = (apple, play) => [apple && `<a class="button" href="${html(apple.split('?')[0])}">App Store</a>`, play && `<a class="button" href="${html(play)}">Google Play</a>`].filter(Boolean).join('\n                        ')
const released = app => `Version ${html(app.version)}, ${new Date(app.currentVersionReleaseDate).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' })}`

const souperPlay = await onPlay(settings.apps.souper)
const souperOut = Boolean(souper || souperPlay)
const souperShots = souper?.screenshotUrls.length ? reel('Souper', await pictures(souper, 'souper')) : reel('Souper', [
    { src: '/assets/souper-shopping.webp', alt: 'A shared shopping list in Souper, with prices and what is already in the cart' },
    { src: '/assets/souper-step.webp', alt: "One cooking step in large type, marked as Dad's to do" },
], 1010)

const others = []
for (const app of store.filter(app => app !== colorsense && app !== souper)) {
    const folder = String(app.trackId), play = await onPlay(app.bundleId)
    others.push(`<section class="another" id="app-${folder}">
        <div class="wrap split">
            <div>
                <h2>${html(app.trackName)}</h2>
                <p class="lead">${html(app.description.split('\n')[0])}</p>
                <p class="small">${released(app)}</p>
                <p class="links">
                        ${buttons(app.trackViewUrl, play)}
                </p>
            </div>
            ${app.screenshotUrls.length ? reel(app.trackName, await pictures(app, folder)) : ''}
        </div>
    </section>`)
}

const today = new Date(now), since = new Date(settings.codingSince)
const birthday = today.getUTCMonth() * 100 + today.getUTCDate() >= since.getUTCMonth() * 100 + since.getUTCDate()
const values = {
    years: today.getUTCFullYear() - since.getUTCFullYear() - (birthday ? 0 : 1),
    year: today.getUTCFullYear(),
    downloads: long(downloads),
    modCount: mods.length,
    mods: ledger,
    heroApps: souperOut ? 'My color app and my dinner planner are in the stores.' : 'My color app is on the App Store and Google Play, and the next app is almost out.',
    colorsenseLinks: buttons(colorsense.trackViewUrl, 'https://play.google.com/store/apps/details?id=dev.justinwells.colorsense'),
    colorsenseVersion: released(colorsense),
    colorsenseShots: reel('ColorSense', await pictures(colorsense, 'colorsense')),
    souperStatus: souperOut ? '' : '<p class="soon">Releasing soon</p>',
    souperWhere: souperOut ? '' : " It's coming to iPhone and Android.",
    souperLinks: souperOut ? `<p class="links">${buttons(souper?.trackViewUrl, souperPlay)}</p>` : '',
    souperShots,
    otherApps: others.join('\n\n    '),
}
const page = readFileSync('_template/index.html', 'utf8').replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!(key in values)) throw new Error(`index.html asks for {{${key}}}`)
    return values[key]
})

// The exact counts change every hour. Only a number a visitor can see is worth a new version.
const visible = text => text.replace(/<data value="\d+">/g, '')
if (!existsSync('index.html') || visible(readFileSync('index.html', 'utf8')) !== visible(page)) {
    seen.downloads = downloads
    writeFileSync('index.html', page)
    writeFileSync(seenFile, JSON.stringify(seen, null, 2) + '\n')
    console.log(`index.html changed: ${downloads} downloads, ${mods.length} mods, ${store.length} apps`)
} else console.log('nothing new')
