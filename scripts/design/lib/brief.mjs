// design/brief.md: front matter parsing, the stage-1 gate, and the tier
// (PROCESS.md "Stage 0" and "Stage 1"). The tier and the number of
// directions are computed here from facts the brief states; the agent may
// draw a different number of directions with a one-line reason recorded by
// design:choose (--reason).

import { existsSync, readFileSync } from "node:fs"
import { config, loadYaml, readJson } from "./common.mjs"

const PROSE_SECTIONS = ["Audience", "What this category must have", "Tone", "Invented world", "Done means"]

export function parseBrief(text, root) {
    const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/)
    if (!match) return { error: "design/brief.md has no front matter (a block between two --- lines at the top)" }
    let front
    try {
        front = loadYaml(root).parse(match[1])
    } catch (error) {
        return { error: `design/brief.md front matter does not parse: ${String(error.message).split("\n")[0]}` }
    }
    if (front === null || typeof front !== "object") return { error: "design/brief.md front matter is empty" }
    return { front, prose: match[2] }
}

export function readBrief(paths) {
    if (!existsSync(paths.brief)) return { error: "design/brief.md does not exist yet" }
    return parseBrief(readFileSync(paths.brief, "utf8"), paths.root)
}

/** Screens with defaults filled in: url, widths, states, surface, signed-in. */
export function normaliseScreens(front) {
    const surfaces = new Map((front.surfaces ?? []).map((surface) => [surface.id, surface]))
    return (front.screens ?? []).map((screen) => {
        const surface = surfaces.get(screen.surface)
        const form = screen.surface === "site" ? "page" : (surface?.form ?? "page")
        const defaultWidths = [config.widths.phone, config.widths.desktop]
        return {
            ...screen,
            url: screen.url ?? screen.route,
            widths: Array.isArray(screen.widths) && screen.widths.length > 0 ? screen.widths : defaultWidths,
            states: Array.isArray(screen.states) ? screen.states : [],
            form,
            signedIn: screen.auth !== undefined ? screen.auth === "signed-in" : screen.surface !== "site",
            name: screen.name ?? screen.id,
        }
    })
}

/** The stage-1 gate. Returns { problems: [...], warnings: [...] }. */
export function validateBrief(front, prose, { starterSiteNames = [] } = {}) {
    const problems = []
    const warnings = []
    const need = (condition, message) => {
        if (!condition) problems.push(message)
    }
    need(typeof front.prompt === "string" && front.prompt.trim() !== "", "prompt: the user's line, verbatim, is missing")
    const name = typeof front.name === "string" ? front.name.trim() : ""
    need(name !== "", "name: the product needs an original name")
    const defaults = new Set([...config.starterNames, ...starterSiteNames.map((n) => n.toLowerCase())])
    need(!defaults.has(name.toLowerCase()), `name: "${name}" is a starter default; invent the product's own name`)
    need(config.kinds.includes(front.kind), `kind: must be one of ${config.kinds.join(", ")}`)

    const surfaces = Array.isArray(front.surfaces) ? front.surfaces : []
    need(surfaces.length > 0, "surfaces: list at least one surface (id, form, primary)")
    const screens = Array.isArray(front.screens) ? front.screens : []
    need(screens.length > 0, "screens: list every route a serious product in this category has")
    const ids = new Set()
    for (const screen of screens) {
        if (!screen || typeof screen !== "object") {
            problems.push("screens: every entry needs id, route and surface")
            continue
        }
        need(typeof screen.id === "string" && screen.id !== "", "screens: an entry has no id")
        need(!ids.has(screen.id), `screens: id "${screen.id}" is listed twice`)
        ids.add(screen.id)
        need(typeof screen.route === "string" && screen.route.startsWith("/"), `screens.${screen.id}: route must start with /`)
        need(
            screen.surface === "site" || surfaces.some((surface) => surface.id === screen.surface),
            `screens.${screen.id}: surface "${screen.surface}" is not a listed surface (or "site")`,
        )
        for (const state of screen.states ?? []) {
            need(config.stateNames.includes(state), `screens.${screen.id}: state "${state}" must be one of ${config.stateNames.join(", ")}`)
        }
        if (typeof screen.route === "string" && screen.route.includes(":") && !screen.url) {
            problems.push(`screens.${screen.id}: route ${screen.route} has a parameter; add url: with a real id from the invented world`)
        }
    }
    for (const surface of surfaces) {
        need(config.forms.includes(surface.form), `surfaces.${surface.id}: form must be one of ${config.forms.join(", ")}`)
        need(ids.has(surface.primary), `surfaces.${surface.id}: primary screen "${surface.primary}" is not in screens`)
    }
    for (const flow of front.flows ?? []) {
        for (const step of flow.steps ?? []) {
            need(ids.has(step), `flows.${flow.id}: step "${step}" is not in screens`)
        }
    }
    const landing = front.landing ?? "required"
    need(landing === "required" || landing === "none", "landing: must be required or none")
    need(landing === "required" || front.kind === "internal", "landing: none is allowed only for kind internal")
    if (landing === "required") {
        need(screens.some((screen) => screen.route === "/"), "landing: required, so list a screen with route /")
    }

    const minimum = config.minScreens[front.kind]
    if (minimum !== undefined) {
        const productScreens = screens.filter((screen) => screen.surface !== "site")
        if (front.kind === "consumer" && config.minScreens.consumerPerSurface) {
            for (const surface of surfaces) {
                const count = productScreens.filter((screen) => screen.surface === surface.id).length
                need(count >= minimum, `screens: a ${front.kind} surface lists at least ${minimum} screens; ${surface.id} has ${count}`)
            }
        } else {
            need(
                productScreens.length >= minimum,
                `screens: a ${front.kind} product lists at least ${minimum} screens besides the landing page; this brief has ${productScreens.length}`,
            )
        }
    }

    const lines = String(prose ?? "").split("\n").filter((line) => line.trim() !== "")
    if (lines.length > 60) warnings.push(`the prose is ${lines.length} lines; keep it to 60`)
    for (const section of PROSE_SECTIONS) {
        if (!new RegExp(`^#+\\s*${section}`, "im").test(prose ?? "")) warnings.push(`prose: no "${section}" section`)
    }
    return { problems, warnings }
}

/** Tier, directions and the screens to mock per direction (plan.json). */
export function computePlan(front, { hasChoice = false } = {}) {
    const screens = normaliseScreens(front)
    const surfaces = front.surfaces ?? []
    const routes = new Set(screens.map((screen) => screen.route)).size
    const { S, L } = config.tiers
    let tier = "M"
    let reason
    if (routes <= S.maxRoutes && surfaces.length <= S.maxSurfaces && S.kinds.includes(front.kind)) {
        tier = "S"
        reason = `${routes} routes, one surface, kind ${front.kind}`
    } else if (routes >= L.minRoutes || surfaces.length >= L.minSurfaces || L.kinds.includes(front.kind)) {
        tier = "L"
        reason =
            routes >= L.minRoutes
                ? `${routes} routes`
                : surfaces.length >= L.minSurfaces
                  ? `${surfaces.length} surfaces`
                  : `kind ${front.kind}`
    } else {
        reason = `${routes} routes, one surface`
    }
    if (front.options === true) {
        tier = "L"
        reason = "the user asked for options"
    }
    let directions = config.tiers[tier].directions
    let directionsReason = `tier ${tier}`
    const userDirection = front.user_direction
    if (userDirection !== null && userDirection !== undefined && userDirection !== "") {
        const partial = typeof userDirection === "object" && userDirection.scope === "partial"
        if (!partial) {
            directions = 1
            directionsReason = "user-supplied direction"
        } else {
            directionsReason = "partial user direction: every direction honours it"
        }
    }
    const mode = hasChoice ? "change" : "new"
    if (mode === "change") {
        directions = 0
        directionsReason = "change to an existing project: new screens are mocked in design/spec/ in the chosen direction"
    }

    const byId = new Map(screens.map((screen) => [screen.id, screen]))
    const mock = []
    const addMock = (id) => {
        const screen = byId.get(id)
        if (screen === undefined || mock.some((entry) => entry.id === id)) return
        const widths = screen.route === "/" ? [config.widths.phone, config.widths.desktop] : screen.form === "phone" ? [config.widths.phone] : [config.widths.desktop]
        mock.push({ id, widths })
    }
    const landing = screens.find((screen) => screen.route === "/")
    if (tier !== "S" && landing !== undefined && (front.landing ?? "required") === "required") addMock(landing.id)
    for (const surface of tier === "S" ? surfaces.slice(0, 1) : surfaces) addMock(surface.primary)

    return {
        name: front.name,
        kind: front.kind,
        tier,
        tier_reason: reason,
        mode,
        directions,
        reason: directionsReason,
        directions_default: true,
        review_rounds: config.tiers[tier].reviewRounds,
        mock,
        screens: screens.map((screen) => ({
            id: screen.id,
            route: screen.route,
            url: screen.url,
            surface: screen.surface,
            form: screen.form,
            widths: screen.widths,
            states: screen.states,
            signed_in: screen.signedIn,
            spec: tier === "S" && screen.recipe ? `recipe:${screen.recipe}` : `design/spec/${screen.id}.html`,
        })),
        landing: front.landing ?? "required",
    }
}

export function readPlan(paths) {
    return readJson(paths.plan, null)
}
