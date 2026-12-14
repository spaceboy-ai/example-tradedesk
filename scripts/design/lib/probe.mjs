// The in-page measurement design:shoot runs on every rendered screen. It is
// passed to page.evaluate, so it must be self-contained (no imports, no
// closures). It records only facts; the checks (lib/checks.mjs) judge them,
// so a check can be re-run, tested and explained without a browser.

export function probePage() {
    const vw = window.innerWidth
    const vh = window.innerHeight
    const scrollY = window.scrollY
    const doc = document.scrollingElement ?? document.documentElement

    const isVisible = (el) => {
        const style = getComputedStyle(el)
        if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false
        const rect = el.getBoundingClientRect()
        return rect.width > 0 && rect.height > 0
    }
    const describe = (el) => {
        let text = el.tagName.toLowerCase()
        if (el.id) text += `#${el.id}`
        const region = el.closest("[data-region]")?.getAttribute("data-region")
        if (region) text += ` in ${region}`
        const label = (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40)
        if (label) text += ` "${label}"`
        return text
    }
    const box = (rect) => ({
        x: Math.round(rect.left),
        y: Math.round(rect.top + scrollY),
        w: Math.round(rect.width),
        h: Math.round(rect.height),
    })
    const inDialog = (el) => el.closest("dialog,[role=dialog],[aria-modal=true]") !== null
    // An inert subtree (a scaled preview of a page) is a picture: nothing in it can be tapped or read as text.
    const inArt = (el) => el.closest("[data-art],[inert]") !== null
    // Visually hidden text (an sr-only label: a 1px box, clipped, or moved
    // far off screen) is for screen readers: not overflow, not clipped text,
    // not a contrast finding (D2, D4).
    const srOnly = (el) => {
        for (let node = el, depth = 0; node && node !== document.body && depth < 4; node = node.parentElement, depth += 1) {
            const style = getComputedStyle(node)
            const rect = node.getBoundingClientRect()
            if (rect.width <= 1 && rect.height <= 1) return true
            if (/rect\((0|1)(px)?,? (0|1)(px)?,? (0|1)(px)?,? (0|1)(px)?\)/.test(style.clip)) return true
            if (/^inset\((50|100)%\)$/.test(style.clipPath)) return true
            if (style.position === "absolute" && (rect.right < -500 || rect.bottom < -500 || rect.left > vw + 500)) return true
        }
        return false
    }
    const all = [...document.body.querySelectorAll("*")]
    const visibleEls = all.filter(isVisible)

    // D2: overflow
    const offenders = []
    const clippedText = []
    for (const el of visibleEls) {
        const rect = el.getBoundingClientRect()
        let clippedByAncestor = false
        for (let parent = el.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
            const ox = getComputedStyle(parent).overflowX
            if (ox !== "visible") {
                clippedByAncestor = true
                break
            }
        }
        const fixedOrSticky = getComputedStyle(el).position === "fixed"
        if (!clippedByAncestor && !fixedOrSticky && rect.right > vw + 1 && offenders.length < 8 && !srOnly(el)) {
            offenders.push({ element: describe(el), right: Math.round(rect.right) })
        }
        const style = getComputedStyle(el)
        const hasOwnText = [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim() !== "")
        // Visually hidden text (an sr-only label: a 1px box, clipped) is for screen readers, not clipped.
        const visuallyHidden = srOnly(el)
        if (
            hasOwnText &&
            !visuallyHidden &&
            (style.overflowX === "hidden" || style.overflowX === "clip" || style.overflow === "hidden") &&
            style.textOverflow !== "ellipsis" &&
            el.scrollWidth > el.clientWidth + 1 &&
            clippedText.length < 8
        ) {
            clippedText.push({ element: describe(el), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth })
        }
    }

    // D4 and D12: text colour against what is actually behind it
    const parse = (value) => {
        // color-mix() and relative colours compute to color(srgb r g b / a), channels 0 to 1.
        const srgb = String(value).match(/color\(srgb\s+([^)]+)\)/)
        if (srgb) {
            const parts = srgb[1].split(/[\s/]+/).filter(Boolean).map(Number)
            return { r: parts[0] * 255, g: parts[1] * 255, b: parts[2] * 255, a: parts[3] === undefined ? 1 : parts[3] }
        }
        const match = String(value).match(/rgba?\(([^)]+)\)/)
        if (!match) return null
        const parts = match[1].split(/[\s,/]+/).filter(Boolean).map(Number)
        return { r: parts[0], g: parts[1], b: parts[2], a: parts[3] === undefined ? 1 : parts[3] }
    }
    const over = (top, bottom) => ({
        r: top.r * top.a + bottom.r * (1 - top.a),
        g: top.g * top.a + bottom.g * (1 - top.a),
        b: top.b * top.a + bottom.b * (1 - top.a),
        a: 1,
    })
    const MEDIA = new Set(["IMG", "CANVAS", "VIDEO", "PICTURE", "IFRAME", "svg"])
    // What is behind a text: its colour, or every colour it could be when a
    // gradient is in the stack (each stop is a candidate; the check takes the
    // worst). A url() image or media is an image: the check samples pixels.
    const backgroundBehind = (el, rect) => {
        const cx = Math.min(Math.max(rect.left + rect.width / 2, 0), vw - 1)
        const cy = Math.min(Math.max(rect.top + rect.height / 2, 0), vh - 1)
        let stack = []
        if (rect.top + rect.height / 2 >= 0 && rect.top + rect.height / 2 < vh) stack = document.elementsFromPoint(cx, cy)
        let start = stack.indexOf(el)
        if (start === -1) {
            // Off screen or not hit-testable: fall back to the ancestor chain.
            stack = []
            for (let node = el; node; node = node.parentElement) stack.push(node)
            start = 0
        }
        const layers = []
        let opaque = false
        for (const node of stack.slice(start)) {
            if (node !== el && (MEDIA.has(node.tagName) || node.closest("[data-art]") !== null && !el.closest("[data-art]"))) {
                return { overImage: true }
            }
            const style = getComputedStyle(node)
            const image = style.backgroundImage
            if (image && image !== "none") {
                if (/url\(|image-set\(|element\(|cross-fade\(/i.test(image)) return { overImage: true }
                const stops = (image.match(/(?:rgba?|color)\([^)]*\)/g) ?? []).map(parse).filter(Boolean)
                if (stops.length > 0) layers.push({ stops })
            }
            const colour = parse(style.backgroundColor)
            if (colour && colour.a > 0) {
                layers.push(colour)
                if (colour.a >= 0.999) {
                    opaque = true
                    break
                }
            }
        }
        let base = { r: 255, g: 255, b: 255, a: 1 }
        if (!opaque) {
            const canvas = parse(getComputedStyle(document.documentElement).backgroundColor)
            if (canvas && canvas.a > 0) base = over(canvas, base)
            const bodyBg = parse(getComputedStyle(document.body).backgroundColor)
            if (bodyBg && bodyBg.a > 0 && !layers.includes(bodyBg)) base = over(bodyBg, base)
        }
        let candidates = [base]
        for (const layer of layers.reverse()) {
            if (layer.stops) candidates = candidates.flatMap((below) => layer.stops.map((stop) => over(stop, below)))
            else candidates = candidates.map((below) => over(layer, below))
            if (candidates.length > 64) candidates = candidates.slice(0, 64)
        }
        return candidates.length > 1 ? { background: candidates[0], backgrounds: candidates } : { background: candidates[0] }
    }
    const texts = []
    for (const el of visibleEls) {
        const own = [...el.childNodes]
            .filter((node) => node.nodeType === 3)
            .map((node) => node.textContent)
            .join("")
            .trim()
        if (own === "" || srOnly(el)) continue
        const style = getComputedStyle(el)
        const rect = el.getBoundingClientRect()
        const disabled = el.closest("[disabled],[aria-disabled=true]") !== null
        const colour = parse(style.color)
        const behind = backgroundBehind(el, rect)
        texts.push({
            text: own.replace(/\s+/g, " ").slice(0, 60),
            element: describe(el),
            colour,
            background: behind.background ?? null,
            ...(behind.backgrounds ? { backgrounds: behind.backgrounds } : {}),
            overImage: behind.overImage === true,
            // Text drawn inside an SVG (street names on a map, chart labels)
            // is part of the illustration: the reviewer judges it, not D4.
            art: inArt(el) || el.closest("svg") !== null,
            disabled,
            fontSize: parseFloat(style.fontSize),
            fontWeight: Number(style.fontWeight) || 400,
            fontFamily: style.fontFamily,
            box: box(rect),
        })
    }

    // D9: controls
    const controlSelector = "a[href],button,input:not([type=hidden]),select,textarea,[role=button],[role=link],[role=tab]"
    const controls = []
    for (const el of document.querySelectorAll(controlSelector)) {
        if (!isVisible(el) || el.closest("[inert]") !== null) continue
        const rect = el.getBoundingClientRect()
        const parent = el.parentElement
        const style = getComputedStyle(el)
        // A link or text-styled button inside a sentence is sized by the line
        // (the WCAG 2.5.8 inline exception); a styled button in a sentence is not.
        const looksLikeText =
            style.display === "inline" ||
            (style.display === "inline-block" &&
                (parse(style.backgroundColor)?.a ?? 0) === 0 &&
                (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0) === 0)
        const inlineInText =
            ["A", "BUTTON"].includes(el.tagName) &&
            looksLikeText &&
            parent !== null &&
            [...parent.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim() !== "")
        controls.push({
            element: describe(el),
            tag: el.tagName.toLowerCase(),
            w: Math.round(rect.width),
            h: Math.round(rect.height),
            inline: inlineInText,
            inMain: el.closest("main,[role=main],[data-main]") !== null,
            inNav: el.closest("nav,[role=navigation],header,footer") !== null,
            href: el.getAttribute("href"),
            border: parse(style.borderTopColor),
            borderWidth: parseFloat(style.borderTopWidth) || 0,
            fill: parse(style.backgroundColor),
            background: ["INPUT", "SELECT", "TEXTAREA"].includes(el.tagName) ? (backgroundBehind(el.parentElement ?? el, rect).background ?? null) : null,
            box: box(rect),
        })
    }

    // D10: the primary action
    const primaries = [...document.querySelectorAll("[data-primary]")]
        .filter((el) => isVisible(el) && !inDialog(el))
        .map((el) => {
            const rect = el.getBoundingClientRect()
            return {
                element: describe(el),
                label: (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 60),
                href: el.getAttribute("href") ?? el.closest("a")?.getAttribute("href") ?? null,
                fill: parse(getComputedStyle(el).backgroundColor),
                aboveFold: rect.top < vh && rect.bottom > 0,
                box: box(rect),
            }
        })
    const buttonFills = [...document.querySelectorAll("a[href],button,[role=button]")]
        .filter((el) => isVisible(el) && !inDialog(el) && !el.hasAttribute("data-primary") && el.closest("[data-primary]") === null)
        .map((el) => {
            const rect = el.getBoundingClientRect()
            return { element: describe(el), fill: parse(getComputedStyle(el).backgroundColor), w: rect.width, h: rect.height }
        })
        .filter((entry) => entry.fill && entry.fill.a > 0.5 && entry.w >= 64 && entry.h >= 28)

    // D11: regions in DOM order, boxes as fractions of the first screenful
    const regions = [...document.querySelectorAll("[data-region]")]
        .filter((el) => isVisible(el) && el.parentElement?.closest("[data-region]") === null)
        .map((el) => {
            const rect = el.getBoundingClientRect()
            const top = Math.max(rect.top + scrollY, 0)
            const bottom = Math.min(rect.bottom + scrollY, vh)
            return {
                name: el.getAttribute("data-region"),
                x: +(Math.max(rect.left, 0) / vw).toFixed(4),
                y: +(Math.min(top, vh) / vh).toFixed(4),
                w: +(Math.min(rect.width, vw) / vw).toFixed(4),
                h: +(Math.max(bottom - top, 0) / vh).toFixed(4),
            }
        })

    // D12: everything painted outside art regions
    const colours = { text: [], background: [], border: [] }
    const families = new Set()
    const sizes = new Set()
    const radii = new Set()
    for (const el of visibleEls) {
        if (inArt(el) || el.closest("svg")) continue
        const style = getComputedStyle(el)
        const hasOwnText = [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim() !== "")
        if (hasOwnText) {
            colours.text.push(style.color)
            families.add(style.fontFamily)
            sizes.add(parseFloat(style.fontSize))
        }
        if (parse(style.backgroundColor)?.a > 0) colours.background.push(style.backgroundColor)
        if (parseFloat(style.borderTopWidth) > 0 && style.borderTopStyle !== "none") colours.border.push(style.borderTopColor)
        const radius = parseFloat(style.borderTopLeftRadius)
        if (radius > 0) radii.add(radius)
    }
    const unique = (list) => [...new Set(list)]

    // D6: landing structure
    const visibleOne = (selector) => [...document.querySelectorAll(selector)].find(isVisible)
    const header = visibleOne("header,[role=banner]")
    const footer = [...document.querySelectorAll("footer,[role=contentinfo]")].filter(isVisible).pop()
    const h1 = visibleOne("h1")
    const main = visibleOne("main,[role=main]")
    const footerBottom = footer ? footer.getBoundingClientRect().bottom + scrollY : null

    // Nav duplicates (console standing check, advisory)
    const navTargets = [...document.querySelectorAll("nav a[href],aside a[href]")]
        .filter(isVisible)
        .map((el) => el.getAttribute("href"))
    const duplicateNav = unique(navTargets.filter((href, index) => navTargets.indexOf(href) !== index))

    const altTexts = [...document.querySelectorAll("[alt],[title]")]
        .filter((el) => el.tagName === "IMG" || isVisible(el))
        .flatMap((el) => [el.getAttribute("alt"), el.getAttribute("title")])
        .filter((value) => value && value.trim() !== "")

    // D15: the marks on screen (the kernel's BrandMark says data-brand-mark;
    // any image served from /brand/ counts) and the roots that paint the
    // theme's direction tokens (data-direction="auth|console|checkout").
    const brandMarks = [...document.querySelectorAll("[data-brand-mark],img[src*='/brand/']")]
        // An image inside a data-brand-mark element is reported with it, once.
        .filter((el) => isVisible(el) && (el.matches("[data-brand-mark]") || el.closest("[data-brand-mark]") === null))
        .map((el) => {
            const image = el.tagName === "IMG" ? el : el.querySelector("img")
            let src = null
            if (image) {
                try {
                    src = new URL(image.getAttribute("src") ?? "", location.href).pathname
                } catch {
                    src = image.getAttribute("src")
                }
            }
            return { element: describe(el), kind: el.getAttribute("data-brand-mark") || "image", src }
        })
    const directionRoots = [...document.querySelectorAll("[data-direction]")].map((el) => {
        const style = getComputedStyle(el)
        return {
            surface: el.getAttribute("data-direction"),
            element: describe(el),
            background: parse(style.backgroundColor),
            ground: style.getPropertyValue("--sb-ground").trim() || null,
            accent: style.getPropertyValue("--sb-accent").trim() || null,
            fontFamily: style.fontFamily,
        }
    })

    return {
        url: location.href,
        title: document.title,
        brandMarks,
        directionRoots,
        viewport: { width: vw, height: vh },
        scrollWidth: doc.scrollWidth,
        documentHeight: doc.scrollHeight,
        overflow: { offenders, clippedText },
        texts,
        controls,
        primaries,
        buttonFills,
        regions,
        colours: { text: unique(colours.text), background: unique(colours.background), border: unique(colours.border) },
        families: [...families],
        sizes: [...sizes],
        radii: [...radii],
        landing: {
            header: header !== undefined,
            footer: footer !== undefined,
            h1: h1 ? h1.textContent.trim().slice(0, 120) : null,
            footerBottom,
        },
        mainText: (main ?? document.body).innerText.trim().length,
        visibleText: document.body.innerText,
        altTexts,
        duplicateNav,
    }
}
