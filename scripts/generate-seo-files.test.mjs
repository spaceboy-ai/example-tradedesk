import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { test } from "node:test"
import {
    buildRobotsTxt,
    buildSitemapXml,
    collectDetailSlugs,
    collectDisallowedPaths,
    collectPackPublicPaths,
    collectPublicPaths,
    resolveBaseUrl,
    KERNEL_DISALLOWED_PATHS,
} from "./generate-seo-files.mjs"

const SCRIPT = fileURLToPath(new URL("./generate-seo-files.mjs", import.meta.url))

const MANIFEST = {
    marketing: {
        pages: [
            { id: "home", path: "/", title: "Home" },
            { id: "pricing", path: "/pricing", title: "Pricing" },
            { id: "contact", path: "/contact", title: "Contact" },
        ],
    },
    dashboard: {
        destinations: [{ id: "overview", path: "/overview", label: "Overview" }],
    },
}

test("collectPublicPaths: '/' always, then the manifest pages, deduped", () => {
    assert.deepEqual(collectPublicPaths(MANIFEST), ["/", "/pricing", "/contact"])
    // A pack-owned home with no manifest pages still yields the home page.
    assert.deepEqual(collectPublicPaths({ marketing: { pages: [] } }), ["/"])
    assert.deepEqual(collectPublicPaths(undefined), ["/"])
})

test("collectDisallowedPaths: kernel journeys plus dashboard destinations", () => {
    const disallowed = collectDisallowedPaths(MANIFEST)
    for (const kernelPath of KERNEL_DISALLOWED_PATHS) {
        assert.ok(disallowed.includes(kernelPath), `missing kernel path ${kernelPath}`)
    }
    assert.ok(disallowed.includes("/overview"))
    // Public marketing pages are never disallowed.
    assert.ok(!disallowed.includes("/pricing"))
})

test("sitemap with a canonical host emits absolute locs", () => {
    const xml = buildSitemapXml(["/", "/pricing"], "https://fieldbook.example/")
    assert.match(xml, /<loc>https:\/\/fieldbook\.example\/<\/loc>/)
    assert.match(xml, /<loc>https:\/\/fieldbook\.example\/pricing<\/loc>/)
    assert.match(xml, /do not hand-edit/)
    assert.doesNotMatch(xml, /No canonical host/)
})

test("sitemap without a host falls back to root-relative locs and says so", () => {
    const xml = buildSitemapXml(["/", "/pricing"], undefined)
    assert.match(xml, /<loc>\/pricing<\/loc>/)
    assert.match(xml, /No canonical host/)
})

test("sitemap escapes XML-special characters in paths", () => {
    const xml = buildSitemapXml(["/blog?post=a&b"], "https://x.example")
    assert.match(xml, /<loc>https:\/\/x\.example\/blog\?post=a&amp;b<\/loc>/)
})

test("robots disallows the signed-in surface and links the sitemap when the host is known", () => {
    const robots = buildRobotsTxt(collectDisallowedPaths(MANIFEST), "https://fieldbook.example")
    assert.match(robots, /User-agent: \*/)
    assert.match(robots, /Disallow: \/login/)
    assert.match(robots, /Disallow: \/settings/)
    assert.match(robots, /Disallow: \/overview/)
    assert.match(robots, /Sitemap: https:\/\/fieldbook\.example\/sitemap\.xml/)
})

test("robots omits the Sitemap line when the host is unknown (it must be absolute)", () => {
    const robots = buildRobotsTxt(KERNEL_DISALLOWED_PATHS, undefined)
    assert.doesNotMatch(robots, /Sitemap:/)
})

test("resolveBaseUrl: flag wins, then SITE_BASE_URL, then APP_BASE_URL; junk is ignored", () => {
    assert.equal(
        resolveBaseUrl(["--base-url", "https://flag.example"], { SITE_BASE_URL: "https://site.example" }),
        "https://flag.example",
    )
    assert.equal(resolveBaseUrl([], { SITE_BASE_URL: "https://site.example/" }), "https://site.example")
    assert.equal(resolveBaseUrl([], { APP_BASE_URL: "https://app.example" }), "https://app.example")
    assert.equal(resolveBaseUrl([], { APP_BASE_URL: "not a url" }), undefined)
    assert.equal(resolveBaseUrl([], {}), undefined)
})

test("CLI writes both files into web/app/public from the repo's manifest", () => {
    const root = mkdtempSync(path.join(tmpdir(), "seo-files-"))
    try {
        writeFileSync(path.join(root, "repobot.project.json"), JSON.stringify(MANIFEST))
        mkdirSync(path.join(root, "web", "app", "public"), { recursive: true })
        execFileSync(process.execPath, [SCRIPT, "--base-url", "https://cli.example", root], {
            encoding: "utf8",
        })
        const sitemap = readFileSync(path.join(root, "web", "app", "public", "sitemap.xml"), "utf8")
        const robots = readFileSync(path.join(root, "web", "app", "public", "robots.txt"), "utf8")
        assert.match(sitemap, /<loc>https:\/\/cli\.example\/pricing<\/loc>/)
        assert.match(robots, /Disallow: \/overview/)
        assert.match(robots, /Sitemap: https:\/\/cli\.example\/sitemap\.xml/)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

test("CLI never overwrites a project's own robots.txt or sitemap.xml; regenerates its own output", () => {
    const root = mkdtempSync(path.join(tmpdir(), "seo-files-own-"))
    try {
        writeFileSync(path.join(root, "repobot.project.json"), JSON.stringify(MANIFEST))
        const publicDir = path.join(root, "web", "app", "public")
        mkdirSync(publicDir, { recursive: true })
        const ownRobots = "User-agent: *\nAllow: /\nSitemap: https://game.example/sitemap.xml\n"
        writeFileSync(path.join(publicDir, "robots.txt"), ownRobots)
        // A stale generated sitemap (it carries the marker) is regenerated.
        writeFileSync(
            path.join(publicDir, "sitemap.xml"),
            "<!-- Generated by scripts/generate-seo-files.mjs from repobot.project.json - do not hand-edit (docs/seo.md). -->\n<urlset/>\n",
        )
        const out = execFileSync(process.execPath, [SCRIPT, "--base-url", "https://cli.example", root], {
            encoding: "utf8",
        })
        assert.equal(readFileSync(path.join(publicDir, "robots.txt"), "utf8"), ownRobots)
        assert.match(out, /kept the project's own robots\.txt/)
        assert.match(readFileSync(path.join(publicDir, "sitemap.xml"), "utf8"), /cli\.example\/pricing/)

        const ownSitemap =
            '<?xml version="1.0"?>\n<urlset><url><loc>https://game.example/</loc></url></urlset>\n'
        writeFileSync(path.join(publicDir, "sitemap.xml"), ownSitemap)
        execFileSync(process.execPath, [SCRIPT, root], { encoding: "utf8" })
        assert.equal(readFileSync(path.join(publicDir, "sitemap.xml"), "utf8"), ownSitemap)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

const PACK_CATALOG = {
    key: "supply",
    landing: { routes: { "/": "home", "/products": "products", "/projects": "projects" } },
    content: {
        catalog: {
            categories: [{ slug: "framing", name: "Framing" }],
            entries: [
                {
                    slug: "storefront",
                    name: "Storefront",
                    category: "framing",
                    industries: ["Retail", "K-12 Education"],
                },
                {
                    slug: "curtain-wall",
                    name: "Curtain Wall",
                    category: "framing",
                    industries: ["k 12 education"],
                },
            ],
        },
        projects: { entries: [{ slug: "mill-plaza", title: "One Mill Plaza" }] },
    },
    seo: {
        routes: true,
        detailRoutes: {
            "/products/:slug": "catalog.entries",
            "/industries/:slug": "catalog.industries",
            "/projects/:slug": "projects.entries",
        },
        publicPaths: ["/projects"],
    },
}

test("collectPackPublicPaths: nothing without an seo block (other packs unchanged)", () => {
    const { seo: _seo, ...plain } = PACK_CATALOG
    assert.deepEqual(collectPackPublicPaths(plain, undefined, undefined), [])
    assert.deepEqual(collectPackPublicPaths(undefined, undefined, undefined), [])
})

test("collectPackPublicPaths: static routes, then one URL per family, industry, project", () => {
    assert.deepEqual(
        collectPackPublicPaths(PACK_CATALOG, { routes: { "/resources": "resources" } }, undefined),
        [
            "/",
            "/products",
            "/projects",
            "/resources",
            "/products/storefront",
            "/products/curtain-wall",
            "/industries/retail",
            "/industries/k-12-education",
            "/projects/mill-plaza",
        ],
    )
})

test("collectDetailSlugs: the live document wins over the seed; junk entries are skipped", () => {
    const content = {
        catalog: {
            categories: [],
            entries: [
                { slug: "igu", name: "Insulating Glass" },
                { slug: "igu", name: "Duplicate" },
                { slug: "Bad Slug", name: "Nope" },
                { slug: "nameless", name: "" },
                "junk",
            ],
        },
    }
    assert.deepEqual(collectDetailSlugs("catalog.entries", content, PACK_CATALOG.content), ["igu"])
    // A document without the domain falls back to the pack's seed.
    assert.deepEqual(collectDetailSlugs("projects.entries", content, PACK_CATALOG.content), ["mill-plaza"])
    assert.deepEqual(collectDetailSlugs("unknown.source", content, PACK_CATALOG.content), [])
})

test("collectDisallowedPaths: a pack's publicPaths lift only the kernel exclusions it names", () => {
    const disallowed = collectDisallowedPaths(MANIFEST, PACK_CATALOG)
    assert.ok(!disallowed.includes("/projects"))
    assert.ok(disallowed.includes("/login"))
    assert.ok(disallowed.includes("/overview"))
    assert.deepEqual(collectDisallowedPaths(MANIFEST, { key: "plain" }), collectDisallowedPaths(MANIFEST))
})

test("CLI adds the active pack's opt-in paths; a pack without seo emits the manifest-only files", () => {
    const root = mkdtempSync(path.join(tmpdir(), "seo-files-pack-"))
    const run = () => {
        execFileSync(process.execPath, [SCRIPT, root], { encoding: "utf8" })
        return {
            sitemap: readFileSync(path.join(root, "web", "app", "public", "sitemap.xml"), "utf8"),
            robots: readFileSync(path.join(root, "web", "app", "public", "robots.txt"), "utf8"),
        }
    }
    try {
        writeFileSync(path.join(root, "repobot.project.json"), JSON.stringify(MANIFEST))
        mkdirSync(path.join(root, "web", "app", "public"), { recursive: true })
        const baseline = run()

        mkdirSync(path.join(root, "packs", "plain"), { recursive: true })
        writeFileSync(path.join(root, "packs", "plain", "catalog.json"), JSON.stringify({ key: "plain" }))
        writeFileSync(path.join(root, "packs", "active.json"), JSON.stringify({ key: "plain" }))
        assert.deepEqual(run(), baseline, "a pack without an seo block must not change either file")

        mkdirSync(path.join(root, "packs", "supply"), { recursive: true })
        writeFileSync(path.join(root, "packs", "supply", "catalog.json"), JSON.stringify(PACK_CATALOG))
        writeFileSync(path.join(root, "packs", "active.json"), JSON.stringify({ key: "supply" }))
        writeFileSync(
            path.join(root, "repobot.content.json"),
            JSON.stringify({
                catalog: { categories: [], entries: [{ slug: "sealants", name: "Sealants" }] },
            }),
        )
        const { sitemap, robots } = run()
        assert.match(sitemap, /<loc>\/pricing<\/loc>/)
        assert.match(sitemap, /<loc>\/products\/sealants<\/loc>/)
        assert.doesNotMatch(sitemap, /<loc>\/products\/storefront<\/loc>/)
        assert.match(sitemap, /<loc>\/projects\/mill-plaza<\/loc>/)
        assert.doesNotMatch(robots, /Disallow: \/projects\n/)
        assert.match(robots, /Disallow: \/login/)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})
