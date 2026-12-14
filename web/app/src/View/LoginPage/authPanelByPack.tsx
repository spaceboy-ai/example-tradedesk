import React from "react"
import { activePack, type PackKey } from "../../Config/activePack"

/**
 * Pack-provided art for the sign-in panel (the AuthShell `panelSlot` /
 * `panelFooter`), keyed like packShell's chromeByPack: real components over
 * the pack's own demo data, so the front door previews the product in the
 * live theme — never a screenshot that can drift. Packs without an entry
 * keep the plain copy-only panel.
 */

export interface AuthPanelArt {
    panelSlot?: React.ReactNode
    panelFooter?: React.ReactNode
}

const artByPack: Partial<Record<PackKey, () => AuthPanelArt>> = {}

/** The active pack's panel art, or an empty object for copy-only panels. */
export function authPanelArt(): AuthPanelArt {
    return artByPack[activePack.key]?.() ?? {}
}
