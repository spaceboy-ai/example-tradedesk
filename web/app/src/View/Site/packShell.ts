import type { MarketingPresetName, MarketingShellConfig } from "@ui"
import { activePack, PackKey } from "../../Config/activePack"

/**
 * Pack-owned chrome for manifest pages. Packs whose marketing pages are
 * code (photography's Work/About/Inquire) render their own shell and style
 * preset instead of the blueprint-derived ones — so a page added from the
 * platform's Pages panel wears the same masthead and register as the pack's
 * own pages, not different chrome over a clashing style. Packs absent here
 * (all manifest-driven templates) keep the blueprint shell, whose links
 * already derive from the manifest.
 *
 * Only chrome *builders* belong here (they must stay light — this rides in
 * the shared SitePage chunk); never a pack's page content.
 */
export interface PackSiteChrome {
    shell: MarketingShellConfig
    /** The pack pages' own preset — manifest pages match it, not the manifest default. */
    preset: MarketingPresetName
}

const chromeByPack: Partial<Record<PackKey, (pagePath: string) => PackSiteChrome>> = {}

/** Packs that own their site chrome — conformance tests assert every
 * doc-aware pack (catalog `landing.routes`) appears here, so its manifest
 * pages wear the pack's masthead instead of the blueprint default. */
export const packsWithSiteChrome: readonly PackKey[] = Object.keys(chromeByPack) as PackKey[]

/** The active pack's chrome for a manifest page at `pagePath`, if the pack owns its site chrome. */
export function packSiteChrome(pagePath: string): PackSiteChrome | undefined {
    return chromeByPack[activePack.key]?.(pagePath)
}
