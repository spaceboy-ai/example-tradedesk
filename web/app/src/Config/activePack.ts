import activePackJson from "../../../../packs/active.json"

export type PackKey = "blank" | "auth"

export interface ActivePack {
    key: PackKey
}

/** Which pack owns `/` — mirrors packs/active.json (set on project create when a pack is applied). */
export const activePack = activePackJson as ActivePack
